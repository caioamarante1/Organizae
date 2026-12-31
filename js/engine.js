/* Regras financeiras: gera os lançamentos de cada mês, faturas, saldos, projeção e orçamento. Não acessa a tela.
 *
 * Ocorrência = { key, kind: 'ev'|'card'|'debt', type, title, tag, amount, date, refId, accountId, done }
 * Chaves: ev:<id>|<data> · card:<id>|<AAAA-MM> · debt:<id>|<AAAA-MM>
 * S.done[key] = { amount, accountId } marca como pago/recebido; em transferências, { amount, fromId, toId }.
 * `nobal: true` indica uma baixa que não mexeu no saldo (importação de extrato). */
import { CASH, COLORS, S, replaceState, sampleData } from './state.js';
import { accrue } from './yield.js';
import { addDays, cents, dateIn, dayOf, daysBetween, norm, sum, todayStr, uid, ymAdd, ymDiff, ymOf } from './util.js';

/* ── Buscas ── */
export const accountById = id => S.accounts.find(a => a.id === id);
export const cardById = id => S.cards.find(c => c.id === id);
export const debtById = id => S.debts.find(d => d.id === id);
export const eventById = id => S.events.find(e => e.id === id);
export const catById = id => S.categories.find(c => c.id === id);
export const accName = id => accountById(id)?.name || 'conta excluída';
export const totalBalance = () => cents(sum(S.accounts, a => a.balance));
/** Conta que guarda o dinheiro vivo, se já existir. */
export const cashAccount = () => S.accounts.find(a => a.type === 'Carteira');
/** Troca a escolha "Dinheiro em mãos" pelo id da conta, criando-a na primeira vez. */
export function resolveAccount(id) {
  if (id !== CASH) return id || null;
  if (!cashAccount())
    S.accounts.push({
      id: uid(),
      name: 'Dinheiro em mãos',
      type: 'Carteira',
      balance: 0,
      color: COLORS[S.accounts.length % COLORS.length],
    });
  return cashAccount().id;
}
const repeats = e => e.repeat === 'monthly' || e.repeat === 'installments';

/* ── Faturas do cartão ── */
/** Mês de vencimento da fatura em que cai a k-ésima parcela de uma compra feita em `date`. */
export function faturaYm(card, date, k = 0) {
  const closesNextMonth = dayOf(date) >= card.closingDay ? 1 : 0;
  const dueNextMonth = card.dueDay > card.closingDay ? 0 : 1;
  return ymAdd(ymOf(date), closesNextMonth + k + dueNextMonth);
}
/** Mês de vencimento da fatura que está recebendo compras hoje. */
export const openFaturaYm = card => faturaYm(card, todayStr());
const lastFaturaYm = (card, e) => (e.endYm ? faturaYm(card, dateIn(e.endYm, dayOf(e.date))) : null);

/** Compras do cartão na fatura que vence em `ym`. */
export function faturaItems(card, ym) {
  const items = [];
  if (card.openingInvoice && card.openingYm === ym) items.push({ title: 'Saldo anterior da fatura', amount: card.openingInvoice });
  for (const ev of S.events) {
    if (ev.cardId !== card.id) continue;
    const first = ev.fatYm && !repeats(ev) ? ev.fatYm : faturaYm(card, ev.date);
    const k = ymDiff(first, ym);
    if (ev.repeat === 'installments') {
      if (k >= 0 && k < (ev.count || 1)) items.push({ title: ev.title, tag: `${k + 1}/${ev.count}`, amount: ev.amount, ev });
    } else if (ev.repeat === 'monthly') {
      const last = lastFaturaYm(card, ev);
      if (k >= 0 && (!last || ym <= last)) items.push({ title: ev.title, tag: 'mensal', amount: ev.amount, ev });
    } else if (k === 0) items.push({ title: ev.title, amount: ev.amount, ev });
  }
  return items;
}
export const faturaTotal = (card, ym) => cents(sum(faturaItems(card, ym), i => i.amount));
const cardKey = (card, ym) => `card:${card.id}|${ym}`;
export const faturaPaid = (card, ym) => S.done[cardKey(card, ym)];

/** Limite comprometido: faturas não pagas do último ano e todas as parcelas futuras. Assinaturas contam até a fatura aberta. */
export function cardUsed(card) {
  const open = openFaturaYm(card),
    from = ymAdd(open, -12);
  const counts = ym => ym >= from && !faturaPaid(card, ym);
  let used = card.openingInvoice && card.openingYm && counts(card.openingYm) ? card.openingInvoice : 0;
  for (const ev of S.events) {
    if (ev.cardId !== card.id) continue;
    const first = ev.fatYm && !repeats(ev) ? ev.fatYm : faturaYm(card, ev.date);
    let months = 1;
    if (ev.repeat === 'installments') months = ev.count || 1;
    if (ev.repeat === 'monthly') {
      const last = lastFaturaYm(card, ev);
      months = ymDiff(first, last && last < open ? last : open) + 1;
    }
    for (let k = 0; k < months; k++) if (counts(ymAdd(first, k))) used += ev.amount;
  }
  return cents(used);
}

/* ── Ocorrências ── */
// Durante um desenho de tela o mesmo mês é pedido várias vezes; o cache só existe dentro de `cached()`.
let cache = null;
export function cached(fn) {
  if (cache) return fn();
  cache = new Map();
  try {
    return fn();
  } finally {
    cache = null;
  }
}
export function occurrencesFor(ym) {
  if (cache?.has(ym)) return cache.get(ym);
  const out = buildMonth(ym);
  cache?.set(ym, out);
  return out;
}

function eventOccurrence(e, ym) {
  const base = {
    kind: 'ev',
    type: e.type,
    title: e.title,
    tag: null,
    amount: e.amount || 0,
    refId: e.id,
    accountId: e.accountId || null,
    fromId: e.fromId,
    toId: e.toId,
  };
  if (!repeats(e)) return ymOf(e.date) === ym ? { ...base, key: `ev:${e.id}|${e.date}`, date: e.date } : null;
  const k = ymDiff(ymOf(e.date), ym);
  if (k < 0 || (e.repeat === 'installments' && k >= (e.count || 1)) || (e.repeat === 'monthly' && e.endYm && ym > e.endYm)) return null;
  const date = dateIn(ym, dayOf(e.date));
  return { ...base, key: `ev:${e.id}|${date}`, date, tag: e.repeat === 'installments' ? `${k + 1}/${e.count}` : null };
}
function buildMonth(ym) {
  const out = [];
  for (const e of S.events) {
    const o = e.cardId ? null : eventOccurrence(e, ym); // compras no cartão entram pela fatura
    if (o) out.push(o);
  }
  for (const c of S.cards) {
    const amount = faturaTotal(c, ym);
    if (amount > 0)
      out.push({
        key: cardKey(c, ym),
        kind: 'card',
        type: 'pagar',
        title: `Fatura ${c.name}`,
        tag: null,
        amount,
        date: dateIn(ym, c.dueDay),
        refId: c.id,
        accountId: c.accountId || null,
      });
  }
  for (const d of S.debts) {
    const n = ymDiff(d.firstYm, ym) + 1;
    if (n < 1 || n > d.installments || n <= d.paidBefore) continue;
    out.push({
      key: `debt:${d.id}|${ym}`,
      kind: 'debt',
      type: 'pagar',
      title: d.name,
      tag: `${n}/${d.installments}`,
      amount: d.installmentValue,
      date: dateIn(ym, d.dueDay),
      refId: d.id,
      accountId: d.accountId || null,
    });
  }
  for (const o of out) {
    const dn = S.done[o.key];
    o.done = !!dn;
    if (dn && o.type !== 'lembrete') o.amount = dn.amount;
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
export const findOcc = key => occurrencesFor(ymOf(key.split('|')[1])).find(o => o.key === key);
export function occRange(fromYm, toYm) {
  const out = [];
  for (let ym = fromYm; ym <= toYm; ym = ymAdd(ym, 1)) out.push(...occurrencesFor(ym));
  return out;
}
/** Vencidos e não marcados nos últimos 3 meses. */
export function overdueList() {
  const t = todayStr(),
    cur = ymOf(t);
  return occRange(ymAdd(cur, -3), cur).filter(o => !o.done && o.date < t);
}

/* ── Dívidas e metas ── */
export function debtStatus(d) {
  let paid = d.paidBefore,
    next = null;
  for (let n = d.paidBefore + 1; n <= d.installments; n++) {
    const ym = ymAdd(d.firstYm, n - 1);
    if (S.done[`debt:${d.id}|${ym}`]) paid++;
    else next ??= { n, date: dateIn(ym, d.dueDay) };
  }
  const left = d.installments - paid;
  return { paid, left, leftValue: cents(left * d.installmentValue), next };
}
export function goalStatus(g) {
  const saved = g.accountId ? Math.max(0, accountById(g.accountId)?.balance || 0) : g.saved;
  const left = Math.max(0, cents(g.target - saved));
  const months = g.byYm ? Math.max(1, ymDiff(ymOf(todayStr()), g.byYm)) : null;
  return {
    saved,
    left,
    reached: left === 0,
    late: !!g.byYm && left > 0 && g.byYm < ymOf(todayStr()),
    perMonth: months && left ? cents(left / months) : null,
  };
}

/* ── Baixas e saldo ── */
export function adjust(accountId, delta) {
  const a = accountById(accountId);
  if (!a) return;
  accrue(a); // o que estava lá rende até hoje antes de o saldo mudar
  a.balance = cents(a.balance + delta);
}
/** Aplica (dir = 1) ou desfaz (dir = −1) no saldo o efeito de uma baixa. */
export function applyDone(type, dn, dir = 1) {
  if (dn.nobal) return;
  if (type === 'transferir') {
    adjust(dn.fromId, -dir * dn.amount);
    adjust(dn.toId, dir * dn.amount);
  } else if (dn.accountId) adjust(dn.accountId, (type === 'receber' ? dir : -dir) * dn.amount);
}
export function markDone(o, dn) {
  S.done[o.key] = dn;
  applyDone(o.type, dn);
}
export function unmarkDone(o) {
  const dn = S.done[o.key];
  if (!dn) return;
  applyDone(o.type, dn, -1);
  delete S.done[o.key];
}
const doneKeys = prefix => Object.keys(S.done).filter(k => k.startsWith(prefix));
const clearDone = prefix => doneKeys(prefix).forEach(k => delete S.done[k]);

/** Baixa inicial de um lançamento avulso que já aconteceu. */
export function settleEvent(ev) {
  const dn =
    ev.type === 'transferir'
      ? { amount: ev.amount, fromId: ev.fromId, toId: ev.toId }
      : { amount: ev.amount, accountId: ev.accountId || null };
  markDone({ key: `ev:${ev.id}|${ev.date}`, type: ev.type }, dn);
}

/** Carrega o exemplo com tudo que venceu antes de hoje já pago (os saldos do exemplo são os atuais). */
export function loadSample() {
  replaceState(sampleData());
  const t = todayStr();
  for (const o of occRange(ymAdd(ymOf(t), -5), ymOf(t))) {
    if (o.date >= t || o.done) continue;
    S.done[o.key] =
      o.type === 'transferir' ? { amount: o.amount, fromId: o.fromId, toId: o.toId } : { amount: o.amount, accountId: o.accountId };
  }
}

/** Troca um lançamento mantendo o que já foi pago: as baixas acompanham a nova data. */
export function updateEvent(old, next) {
  const paid = doneKeys(`ev:${old.id}|`).map(k => ({ ym: ymOf(k.split('|')[1]), dn: S.done[k] }));
  clearDone(`ev:${old.id}|`);
  S.events[S.events.findIndex(e => e.id === old.id)] = next;
  const single = !repeats(old) && !repeats(next);
  for (const { ym, dn } of paid) {
    // Virou compra no cartão ou mudou de natureza: a baixa antiga deixa de valer.
    if (next.cardId || (old.type === 'lembrete') !== (next.type === 'lembrete')) {
      applyDone(old.type, dn, -1);
      continue;
    }
    const o = eventOccurrence(next, repeats(next) ? ym : ymOf(next.date));
    if (!o || S.done[o.key]) continue; // o mês saiu da série, mas o dinheiro já se moveu: o saldo fica como está
    const updated = { ...dn };
    if (single) {
      if (dn.amount === old.amount) updated.amount = next.amount;
      for (const field of ['accountId', 'fromId', 'toId'])
        if (field in dn && (dn[field] || null) === (old[field] || null)) updated[field] = next[field] || null;
    }
    applyDone(old.type, dn, -1);
    markDone({ key: o.key, type: next.type }, updated);
  }
}
/** Aplica a edição só do mês `ym` em diante: a série antiga termina antes e uma nova começa. */
export function splitSeries(old, next, ym) {
  if (ym <= ymOf(old.date)) {
    updateEvent(old, { ...next, id: old.id });
    return;
  }
  const fresh = { ...next, id: uid(), date: dateIn(ym, dayOf(next.date)) };
  S.events.push(fresh);
  for (const key of doneKeys(`ev:${old.id}|`)) {
    const month = ymOf(key.split('|')[1]);
    if (month < ym) continue;
    S.done[`ev:${fresh.id}|${dateIn(month, dayOf(fresh.date))}`] = S.done[key];
    delete S.done[key];
  }
  S.events[S.events.indexOf(old)] = { ...old, endYm: ymAdd(ym, -1) };
}
/** Encerra uma série mensal a partir de `ym`, mantendo o histórico. */
export function endSeries(ev, ym) {
  if (ym <= ymOf(ev.date)) {
    deleteItem('event', ev.id);
    return;
  }
  for (const key of doneKeys(`ev:${ev.id}|`)) if (ymOf(key.split('|')[1]) >= ym) unmarkDone({ key, type: ev.type });
  ev.endYm = ymAdd(ym, -1);
}

export function deleteItem(kind, id) {
  const without = items => items.filter(x => x.id !== id);
  const forget = (items, field) =>
    items.forEach(x => {
      if (x[field] === id) x[field] = null;
    });
  if (kind === 'event') {
    const ev = eventById(id);
    // Avulso: desfaz o efeito no saldo. Série: os pagamentos já aconteceram, então o saldo não muda.
    if (ev && !repeats(ev)) doneKeys(`ev:${id}|`).forEach(key => unmarkDone({ key, type: ev.type }));
    S.events = without(S.events);
    clearDone(`ev:${id}|`);
  } else if (kind === 'account') {
    S.events.filter(e => e.fromId === id || e.toId === id).forEach(e => clearDone(`ev:${e.id}|`));
    S.events = S.events.filter(e => e.fromId !== id && e.toId !== id);
    S.adjusts = S.adjusts.filter(x => x.accountId !== id);
    S.accounts = without(S.accounts);
    [S.events, S.cards, S.debts, S.goals, Object.values(S.done)].forEach(items => forget(items, 'accountId'));
  } else if (kind === 'card') {
    S.cards = without(S.cards);
    S.events = S.events.filter(e => e.cardId !== id);
    clearDone(`card:${id}|`);
  } else if (kind === 'debt') {
    S.debts = without(S.debts);
    clearDone(`debt:${id}|`);
  } else if (kind === 'goal') S.goals = without(S.goals);
  else if (kind === 'category') {
    S.categories = without(S.categories);
    delete S.budgets[id];
    forget([...S.events, ...S.debts], 'categoryId');
  }
}

/** Extrato da conta: baixas, transferências e ajustes manuais, do mais recente ao mais antigo. */
export function movements(accId) {
  return cached(() => {
    const out = [];
    for (const [key, dn] of Object.entries(S.done)) {
      if (![dn.accountId, dn.fromId, dn.toId].includes(accId)) continue;
      const o = findOcc(key);
      if (!o) continue;
      if (o.type === 'transferir') {
        const leaving = dn.fromId === accId;
        out.push({
          date: o.date,
          title: o.title,
          sub: leaving ? `Para ${accName(dn.toId)}` : `De ${accName(dn.fromId)}`,
          amount: leaving ? -dn.amount : dn.amount,
          xfer: true,
        });
      } else {
        const sub = { card: 'Fatura do cartão', debt: 'Parcela de dívida' }[o.kind] || (o.type === 'receber' ? 'Recebimento' : 'Pagamento');
        out.push({
          date: o.date,
          title: o.title + (o.tag ? ` (${o.tag})` : ''),
          sub,
          amount: o.type === 'receber' ? dn.amount : -dn.amount,
        });
      }
    }
    for (const ad of S.adjusts)
      if (ad.accountId === accId) {
        const text =
          ad.kind === 'yield'
            ? { title: 'Rendimento', sub: 'Soma do mês, antes do imposto' }
            : { title: 'Ajuste de saldo', sub: 'Saldo editado manualmente' };
        out.push({ date: ad.date, ...text, amount: ad.delta });
      }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  });
}

/* ── Categorias, gastos do mês e orçamento ── */
const CAT_HINTS = [
  [/aluguel|condom|iptu|imobili/, 'moradia'],
  [
    /\bluz\b|energia|\bagua\b|internet|\bgas\b|telefone|celular|\bvivo\b|\bclaro\b|\btim\b|\boi\b|\benel\b|sabesp|cemig|copel|\blight\b|comgas/,
    'contas',
  ],
  [/mercado|ifood|restaurante|padaria|lanche|almoco|jantar|feira|acougue|pizza|cafe\b/, 'alimentacao'],
  [/\buber\b|\b99\b|combust|gasolina|\bposto\b|shell|ipiranga|onibus|metro\b|estacion|ipva|pedagio|sem parar/, 'transporte'],
  [/farmacia|drogaria|droga raia|drogasil|pague menos|medic|consulta|dentista|plano de saude|unimed|academia|exame/, 'saude'],
  [/cinema|viagem|\bshow\b|\bbar\b|netflix|spotify|streaming|\bprime\b|disney|youtube|jogo|assinatura/, 'lazer'],
  [/roupa|\bloja\b|shopping|notebook|amazon|shopee|eletron|presente/, 'compras'],
  [/emprestimo|financiamento/, 'dividas'],
  [/salario|decimo terceiro|\b13o?\b/, 'salario'],
  [/freela|\bbico\b|extra|venda/, 'extra'],
];
export const kindOf = type => (type === 'receber' ? 'receita' : 'gasto');
export function guessCat(title, type) {
  const kind = kindOf(type),
    text = norm(title || '');
  return CAT_HINTS.find(([re, id]) => catById(id)?.kind === kind && re.test(text))?.[1] || '';
}
export function fallbackCat(kind) {
  const id = kind === 'receita' ? 'outras-receitas' : 'outros';
  return catById(id) ? id : '';
}
/** Categoria efetiva: a escolhida, senão a sugerida pelo nome, senão "Outros". */
export const catOf = e => (catById(e.categoryId) ? e.categoryId : guessCat(e.title, e.type) || fallbackCat(kindOf(e.type)));
const debtCat = d => [d.categoryId, 'dividas'].find(id => catById(id)) || fallbackCat('gasto');

const NO_CAT = { id: '', name: 'Sem categoria', kind: 'gasto', slot: 0 };
/** Gastos (ou receitas) do mês por categoria. Compras no cartão contam no mês em que a fatura vence. */
export function breakdown(ym, kind) {
  const wanted = kind === 'receita' ? 'receber' : 'pagar';
  const rows = occurrencesFor(ym)
    .filter(o => o.type === wanted)
    .flatMap(o => {
      const row = { title: o.title, tag: o.tag, amount: o.amount, date: o.date };
      if (o.kind === 'debt') return { ...row, cat: debtCat(debtById(o.refId)) };
      if (o.kind === 'ev') return { ...row, cat: catOf(eventById(o.refId)) };
      const card = cardById(o.refId);
      return faturaItems(card, ym).map(i => ({
        title: i.title,
        tag: i.tag,
        amount: i.amount,
        date: o.date,
        card: card.name,
        cat: i.ev ? catOf(i.ev) : fallbackCat('gasto'),
      }));
    });
  const groups = new Map();
  for (const row of rows) {
    const g = groups.get(row.cat) || { cat: catById(row.cat) || NO_CAT, total: 0, items: [] };
    g.total = cents(g.total + row.amount);
    g.items.push(row);
    groups.set(row.cat, g);
  }
  for (const g of groups.values()) g.items.sort((a, b) => b.amount - a.amount);
  return [...groups.values()].sort((a, b) => b.total - a.total);
}
export const monthTotal = (ym, kind) => cents(sum(breakdown(ym, kind), g => g.total));

/** Categorias com limite mensal, da mais apertada para a mais folgada. */
export function budgetStatus(ym) {
  const spent = new Map(breakdown(ym, 'gasto').map(g => [g.cat.id, g.total]));
  return Object.entries(S.budgets)
    .filter(([id]) => catById(id))
    .map(([id, limit]) => {
      const used = Math.max(0, spent.get(id) || 0);
      return { cat: catById(id), limit, spent: used, left: cents(limit - used), pct: (used / limit) * 100 };
    })
    .sort((a, b) => b.pct - a.pct);
}
/** Média de gasto por categoria nos 3 meses anteriores a `ym`, para sugerir limites. */
export function averageSpending(ym) {
  const avg = {};
  for (let k = 1; k <= 3; k++) for (const g of breakdown(ymAdd(ym, -k), 'gasto')) avg[g.cat.id] = (avg[g.cat.id] || 0) + g.total / 3;
  return avg;
}

/* ── Projeção do saldo ── */
/** Saldo ao fim de cada dia, de hoje até `days` dias à frente, se tudo que está agendado acontecer.
 *  Atrasados entram hoje, porque ainda precisam ser pagos ou recebidos.
 *  O total reúne todo o dinheiro da pessoa, então itens sem conta também contam; `loose` lista os recebimentos
 *  que ainda precisam de uma conta, para a tela destacá-los. */
export function projectBalance(days) {
  const t = todayStr(),
    end = addDays(t, days);
  const start = totalBalance();
  const points = Array.from({ length: days + 1 }, (_, i) => ({ date: addDays(t, i), delta: 0, items: [] }));
  const pending = [...overdueList(), ...occRange(ymOf(t), ymOf(end)).filter(o => !o.done && o.date >= t && o.date <= end)];
  const loose = [];
  for (const o of pending) {
    if (o.type !== 'pagar' && o.type !== 'receber') continue;
    if (o.type === 'receber' && !o.accountId) loose.push(o);
    const p = points[Math.max(0, daysBetween(t, o.date))];
    p.delta += o.type === 'receber' ? o.amount : -o.amount;
    p.items.push(o);
  }
  let balance = start;
  for (const p of points) p.balance = balance = cents(balance + p.delta);
  const lowest = points.reduce((a, p) => (p.balance < a.balance ? p : a), points[0]);
  return { start, points, loose, lowest, firstNegative: points.find(p => p.balance < 0) || null };
}

/** A conta por trás da previsão até `date`: saldo de hoje + entradas − saídas = saldo final. */
export function forecast(projection, date) {
  const points = projection.points.filter(p => p.date <= date),
    items = points.flatMap(p => p.items);
  const income = items.filter(o => o.type === 'receber'),
    expenses = items.filter(o => o.type === 'pagar');
  return {
    date,
    income,
    expenses,
    loose: projection.loose.filter(o => o.date <= date),
    totalIn: cents(sum(income, o => o.amount)),
    totalOut: cents(sum(expenses, o => o.amount)),
    balance: points.at(-1).balance,
  };
}

/* ── Busca ── */
/** Procura por nome, observação, categoria, conta, cartão ou valor. */
export function search(query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const entries = [
    ...S.events.map(e => ({
      kind: 'event',
      id: e.id,
      title: e.title,
      type: e.type,
      amount: e.amount,
      date: e.date,
      repeat: e.repeat,
      count: e.count,
      place:
        e.type === 'transferir'
          ? `${accName(e.fromId)} para ${accName(e.toId)}`
          : cardById(e.cardId)?.name || accountById(e.accountId)?.name || '',
      extra: `${e.notes || ''} ${e.type === 'lembrete' || e.type === 'transferir' ? '' : catById(catOf(e))?.name || ''}`,
    })),
    ...S.debts.map(d => ({
      kind: 'debt',
      id: d.id,
      title: d.name,
      type: 'pagar',
      amount: d.installmentValue,
      date: dateIn(d.firstYm, d.dueDay),
      repeat: 'installments',
      count: d.installments,
      place: d.creditor,
      extra: 'divida',
    })),
  ];
  return entries
    .filter(x => {
      const text = norm(`${x.title} ${x.place} ${x.extra} ${x.amount.toFixed(2).replace('.', ',')}`);
      return words.every(w => text.includes(w));
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
