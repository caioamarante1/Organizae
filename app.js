/* Organizaê — controle financeiro pessoal (offline, dados no aparelho).
 * Organização:
 *   1. Utilidades (datas, dinheiro, html)
 *   2. Estado + persistência (localStorage)
 *   3. Motor de lançamentos (gera ocorrências por mês: eventos, faturas, parcelas de dívidas)
 *   4. Views (resumo, agenda, contas, cartões, dívidas)
 *   5. Formulários (painel inferior)
 *   6. Eventos de UI
 */
(() => {
'use strict';

/* ───────────── 1. Utilidades ───────────── */
const pad = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ymOf = d => d.slice(0, 7);
const ymAdd = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return `${y}-${pad(m)}`; };
const ymDiff = (a, b) => { const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am); };
const daysIn = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const dateIn = (ym, day) => `${ym}-${pad(Math.min(day, daysIn(ym)))}`;
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = s => toDate(s).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, '');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtMonth = ym => toDate(ym + '-01').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
const fmtMonthShort = ym => toDate(ym + '-01').toLocaleDateString('pt-BR', { month: 'short' }).replace(/\./g, '') + '/' + ym.slice(2, 4);
const nz = (cls, v) => Math.abs(Number(v) || 0) >= 0.005 ? cls : '';  // cor só quando há valor
const brl = n => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const parseMoney = v => {
  let s = String(v ?? '').replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const moneyIn = n => n ? String(n.toFixed(2)).replace('.', ',') : '';
const sum = arr => arr.reduce((a, b) => a + (Number(b) || 0), 0);
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);

const COLORS = ['#2a52c4', '#7b3fe4', '#e0712c', '#1c8551', '#c2332f', '#0f8a9a', '#c79a12', '#5b6a67'];
const ACC_TYPES = ['Conta corrente', 'Poupança', 'Carteira', 'Investimento', 'Conta digital'];

/* Categorias: `slot` é uma das 8 cores da paleta de gráficos (--s1…--s8, validada para daltonismo) ou 0 = cinza. */
const DEFAULT_CATS = [
  ['moradia', 'Moradia', 'gasto', 1], ['alimentacao', 'Alimentação', 'gasto', 2], ['transporte', 'Transporte', 'gasto', 3],
  ['contas', 'Contas da casa', 'gasto', 4], ['lazer', 'Lazer e assinaturas', 'gasto', 5], ['saude', 'Saúde', 'gasto', 6],
  ['compras', 'Compras', 'gasto', 7], ['dividas', 'Dívidas', 'gasto', 8], ['outros', 'Outros gastos', 'gasto', 0],
  ['salario', 'Salário', 'receita', 1], ['extra', 'Renda extra', 'receita', 3], ['outras-receitas', 'Outras receitas', 'receita', 0],
];
const defaultCategories = () => DEFAULT_CATS.map(([id, name, kind, slot]) => ({ id, name, kind, slot }));
// Palavras-chave para sugerir a categoria pelo nome do lançamento.
const CAT_HINTS = [
  [/aluguel|condom|iptu|imobili/i, 'moradia'],
  [/luz|energia|água|agua|internet|g[áa]s\b|telefone|celular|\bvivo\b|claro|\btim\b|\boi\b|enel|sabesp|cemig|copel|light\b|comgas|net claro/i, 'contas'],
  [/mercado|ifood|restaurante|padaria|lanche|almoço|almoco|feira|açougue/i, 'alimentacao'],
  [/uber|\b99\b|combust|gasolina|posto|shell|ipiranga|[ôo]nibus|metr[ôo]|estacion|ipva|ped[áa]gio|sem parar/i, 'transporte'],
  [/farm[áa]cia|drogaria|droga raia|drogasil|pague menos|m[ée]dic|consulta|dentista|plano de sa[úu]de|unimed|academia|exame/i, 'saude'],
  [/cinema|viagem|show|\bbar\b|netflix|spotify|streaming|prime|disney|youtube|jogo|assinatura/i, 'lazer'],
  [/roupa|loja|shopping|notebook|amazon|shopee|eletr[ôo]n/i, 'compras'],
  [/empr[ée]stimo|financiamento/i, 'dividas'],
  [/sal[áa]rio/i, 'salario'],
  [/freela|bico|extra|venda/i, 'extra'],
];

/* ───────────── 2. Estado ───────────── */
const KEY = 'meucaixa.v1';
let S = null;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* storage bloqueado */ }
if (!S || !Array.isArray(S.accounts)) S = sampleData();
S.profile ||= { name: '', photo: '', theme: 'auto' };
S.categories ||= defaultCategories();
S.prefs ||= { chart: 'pie', kind: 'gasto' };
S.security ||= { enabled: false, credId: '', pinHash: '', pinSalt: '', lockAfter: 60 };
// Quem já usava o app antes da tela de boas-vindas não precisa passar por ela.
if (S.onboarded === undefined && (S.profile.name || (!S.example && S.accounts.length))) S.onboarded = true;

function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignora */ } }
// O perfil (nome, foto, tema) é mantido ao limpar os dados.
function emptyData() { return { version: 1, example: false, security: S?.security, onboarded: S?.onboarded, profile: S?.profile || { name: '', photo: '', theme: 'auto' }, categories: S?.categories || defaultCategories(), prefs: S?.prefs || { chart: 'pie', kind: 'gasto' }, accounts: [], cards: [], debts: [], events: [], done: {} }; }

function sampleData() {
  const t = todayStr(), cur = ymOf(t);
  const a1 = uid(), a2 = uid(), c1 = uid(), c2 = uid();
  const card1Due = nextDueYm({ closingDay: 3, dueDay: 10 }, t);
  const data = {
    version: 1, example: true, security: S?.security, onboarded: S?.onboarded, profile: S?.profile || { name: '', photo: '', theme: 'auto' }, categories: S?.categories || defaultCategories(), prefs: S?.prefs || { chart: 'pie', kind: 'gasto' },
    accounts: [
      { id: a1, name: 'Banco Azul', type: 'Conta corrente', balance: 2340.5, color: COLORS[0] },
      { id: a2, name: 'Banco Roxo', type: 'Conta digital', balance: 860.15, color: COLORS[1] },
      { id: uid(), name: 'Carteira', type: 'Carteira', balance: 120, color: COLORS[6] },
    ],
    cards: [
      { id: c1, name: 'Cartão Roxo', limit: 4000, closingDay: 3, dueDay: 10, color: COLORS[1], openingInvoice: 312.6, openingYm: card1Due, accountId: a2 },
      { id: c2, name: 'Cartão Azul', limit: 2500, closingDay: 25, dueDay: 5, color: COLORS[0], openingInvoice: 0, openingYm: null, accountId: a1 },
    ],
    debts: [
      { id: uid(), name: 'Empréstimo pessoal', creditor: 'Banco Azul', installmentValue: 512.4, installments: 24, paidBefore: 7, firstYm: ymAdd(cur, -7), dueDay: 20, accountId: a1 },
      { id: uid(), name: 'Devolver para a Ana', creditor: 'Ana', installmentValue: 150, installments: 2, paidBefore: 0, firstYm: cur, dueDay: 28, accountId: null },
    ],
    events: [
      { id: uid(), type: 'receber', title: 'Salário', amount: 4200, date: dateIn(ymAdd(cur, -2), 5), repeat: 'monthly', accountId: a1 },
      { id: uid(), type: 'pagar', title: 'Aluguel', amount: 1400, date: dateIn(ymAdd(cur, -2), 10), repeat: 'monthly', accountId: a1 },
      { id: uid(), type: 'pagar', title: 'Internet', amount: 119.9, date: dateIn(ymAdd(cur, -2), 15), repeat: 'monthly', accountId: a2 },
      { id: uid(), type: 'pagar', title: 'Conta de luz', amount: 210.37, date: addDays(t, 4), repeat: 'none', accountId: a1 },
      { id: uid(), type: 'receber', title: 'Freela site', amount: 1200, date: addDays(t, 9), repeat: 'none', accountId: a2 },
      { id: uid(), type: 'lembrete', title: 'Renegociar plano do celular', amount: 0, date: addDays(t, 2), repeat: 'none' },
      { id: uid(), type: 'pagar', title: 'Notebook', amount: 389.9, date: dateIn(ymAdd(cur, -2), 12), repeat: 'installments', count: 10, cardId: c1 },
      { id: uid(), type: 'pagar', title: 'Streaming', amount: 39.9, date: dateIn(ymAdd(cur, -1), 8), repeat: 'monthly', cardId: c2 },
      { id: uid(), type: 'pagar', title: 'Mercado', amount: 486.2, date: addDays(t, -3), repeat: 'none', cardId: c2 },
      { id: uid(), type: 'pagar', title: 'Combustível', amount: 250, date: dateIn(ymAdd(cur, -3), 6), repeat: 'monthly', cardId: c1 },
      { id: uid(), type: 'pagar', title: 'Farmácia', amount: 86.5, date: dateIn(ymAdd(cur, -2), 18), repeat: 'none', accountId: a1 },
      { id: uid(), type: 'pagar', title: 'Restaurante', amount: 132, date: dateIn(ymAdd(cur, -1), 14), repeat: 'none', accountId: a2 },
      { id: uid(), type: 'pagar', title: 'Cinema', amount: 64, date: dateIn(ymAdd(cur, -1), 20), repeat: 'none', cardId: c2 },
      { id: uid(), type: 'pagar', title: 'Feira e açougue', amount: 178.4, date: addDays(t, 1), repeat: 'none', accountId: a2 },
      { id: uid(), type: 'transferir', title: 'Guardar na reserva', amount: 300, date: dateIn(ymAdd(cur, -2), 6), repeat: 'monthly', fromId: a1, toId: a2 },
    ],
    done: {},
  };
  // No exemplo, tudo que venceu antes de hoje já aparece como pago/recebido.
  const prev = S; S = data;
  occRange(ymAdd(cur, -3), cur).filter(o => o.date < t).forEach(o => { data.done[o.key] = o.type === 'transferir' ? { amount: o.amount, fromId: o.fromId, toId: o.toId } : { amount: o.amount, accountId: o.accountId }; });
  S = prev;
  return data;
}

/* ───────────── 3. Motor de lançamentos ─────────────
 * Ocorrência = { key, kind:'ev'|'card'|'debt', type:'pagar'|'receber'|'lembrete', title, tag, amount, date, refId, accountId }
 * Chaves: ev:<id>|<data> · card:<id>|<AAAA-MM> · debt:<id>|<AAAA-MM>
 * S.done[key] = { amount, accountId } marca como pago/recebido (e registra o movimento no saldo). */

// Mês de vencimento da fatura em que cai a k-ésima parcela de uma compra feita em `date`.
function faturaYm(card, date, k = 0) {
  let close = ymOf(date);
  if (+date.slice(8) >= card.closingDay) close = ymAdd(close, 1);
  close = ymAdd(close, k);
  return card.dueDay > card.closingDay ? close : ymAdd(close, 1);
}
function nextDueYm(card, date) { return faturaYm(card, date, 0); }

// Itens de uma fatura (compras do cartão que caem no mês `ym`).
function faturaItems(card, ym) {
  const items = [];
  if (card.openingInvoice && card.openingYm === ym) items.push({ title: 'Saldo anterior da fatura', amount: card.openingInvoice });
  for (const e of S.events) {
    if (e.cardId !== card.id) continue;
    if (e.repeat === 'installments') {
      for (let k = 0; k < (e.count || 1); k++) if (faturaYm(card, e.date, k) === ym) items.push({ title: e.title, tag: `${k + 1}/${e.count}`, amount: e.amount, ev: e });
    } else if (e.repeat === 'monthly') {
      const k = ymDiff(faturaYm(card, e.date, 0), ym);
      if (k >= 0 && (!e.endYm || ym <= faturaYm(card, dateIn(e.endYm, +e.date.slice(8)), 0))) items.push({ title: e.title, tag: 'mensal', amount: e.amount, ev: e, recurring: true });
    } else if ((e.fatYm || faturaYm(card, e.date, 0)) === ym) items.push({ title: e.title, amount: e.amount, ev: e });
  }
  return items;
}

function occurrencesFor(ym) {
  const out = [];
  for (const e of S.events) {
    if (e.cardId) continue; // compras no cartão entram na fatura
    let date = null, tag = null;
    if (e.repeat === 'none' || !e.repeat) { if (ymOf(e.date) === ym) date = e.date; }
    else {
      const k = ymDiff(ymOf(e.date), ym);
      if (k < 0) continue;
      if (e.repeat === 'installments' && k >= (e.count || 1)) continue;
      if (e.repeat === 'monthly' && e.endYm && ym > e.endYm) continue;
      date = dateIn(ym, +e.date.slice(8));
      if (e.repeat === 'installments') tag = `${k + 1}/${e.count}`;
    }
    if (date) out.push({ key: `ev:${e.id}|${date}`, kind: 'ev', type: e.type, title: e.title, tag, amount: e.amount || 0, date, refId: e.id, accountId: e.accountId || null, fromId: e.fromId, toId: e.toId });
  }
  for (const c of S.cards) {
    const amount = Math.round(sum(faturaItems(c, ym).map(i => i.amount)) * 100) / 100;
    if (amount > 0) out.push({ key: `card:${c.id}|${ym}`, kind: 'card', type: 'pagar', title: `Fatura ${c.name}`, tag: null, amount, date: dateIn(ym, c.dueDay), refId: c.id, accountId: c.accountId || null });
  }
  for (const d of S.debts) {
    const n = ymDiff(d.firstYm, ym) + 1;
    if (n < 1 || n > d.installments || n <= (d.paidBefore || 0)) continue;
    out.push({ key: `debt:${d.id}|${ym}`, kind: 'debt', type: 'pagar', title: d.name, tag: `${n}/${d.installments}`, amount: d.installmentValue, date: dateIn(ym, d.dueDay), refId: d.id, accountId: d.accountId || null });
  }
  for (const o of out) { const dn = S.done[o.key]; o.done = !!dn; if (dn && o.type !== 'lembrete') o.amount = dn.amount; }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
function findOcc(key) { const ym = key.split('|')[1].slice(0, 7); return occurrencesFor(ym).find(o => o.key === key); }
function occRange(fromYm, toYm) { const out = []; for (let ym = fromYm; ym <= toYm; ym = ymAdd(ym, 1)) out.push(...occurrencesFor(ym)); return out; }

function cardUsed(card) {
  const cur = nextDueYm(card, todayStr());
  let used = 0;
  for (let ym = ymAdd(cur, -12); ym <= ymAdd(cur, 48); ym = ymAdd(ym, 1)) {
    if (S.done[`card:${card.id}|${ym}`]) continue;
    used += sum(faturaItems(card, ym).filter(i => !i.recurring || ym <= cur).map(i => i.amount));
  }
  return Math.round(used * 100) / 100;
}
function debtStatus(d) {
  let paid = d.paidBefore || 0, next = null;
  for (let n = (d.paidBefore || 0) + 1; n <= d.installments; n++) {
    const ym = ymAdd(d.firstYm, n - 1);
    if (S.done[`debt:${d.id}|${ym}`]) paid++; else if (!next) next = { n, date: dateIn(ym, d.dueDay) };
  }
  return { paid, left: d.installments - paid, leftValue: (d.installments - paid) * d.installmentValue, next };
}
function adjust(accountId, delta) { const a = S.accounts.find(x => x.id === accountId); if (a) a.balance = Math.round((a.balance + delta) * 100) / 100; }

/* ───────────── 4. Views ───────────── */
/* Categorias e relatório */
const NO_CAT = { id: '', name: 'Sem categoria', kind: 'gasto', slot: 0 };
const catById = id => S.categories.find(c => c.id === id);
const catColor = c => `var(--s${c?.slot || 0})`;
const kindOf = type => type === 'receber' ? 'receita' : 'gasto';
function guessCat(title, type) {
  const kind = kindOf(type);
  for (const [re, id] of CAT_HINTS) { const c = catById(id); if (c && c.kind === kind && re.test(title || '')) return id; }
  return '';
}
function fallbackCat(kind) { const id = kind === 'receita' ? 'outras-receitas' : 'outros'; return catById(id) ? id : ''; }
// Categoria efetiva de um lançamento: a escolhida, senão a sugerida pelo nome, senão "Outros".
function catOf(e) { return (e.categoryId && catById(e.categoryId)) ? e.categoryId : (guessCat(e.title, e.type) || fallbackCat(kindOf(e.type))); }

// Gastos (ou receitas) de um mês agrupados por categoria.
// Compras no cartão contam no mês em que a fatura vence (é quando o dinheiro sai).
function breakdown(ym, kind) {
  const rows = [];
  for (const o of occurrencesFor(ym)) {
    if (kind === 'receita') {
      if (o.type === 'receber') rows.push({ cat: catOf(S.events.find(x => x.id === o.refId)), title: o.title, tag: o.tag, amount: o.amount, date: o.date });
      continue;
    }
    if (o.type !== 'pagar') continue;
    if (o.kind === 'ev') rows.push({ cat: catOf(S.events.find(x => x.id === o.refId)), title: o.title, tag: o.tag, amount: o.amount, date: o.date });
    else if (o.kind === 'debt') { const d = S.debts.find(x => x.id === o.refId); rows.push({ cat: catById(d.categoryId) ? d.categoryId : (catById('dividas') ? 'dividas' : fallbackCat('gasto')), title: o.title, tag: o.tag, amount: o.amount, date: o.date }); }
    else if (o.kind === 'card') {
      const c = S.cards.find(x => x.id === o.refId);
      for (const it of faturaItems(c, ym)) rows.push({ cat: it.ev ? catOf(it.ev) : fallbackCat('gasto'), title: it.title, tag: it.tag, amount: it.amount, date: o.date, card: c.name });
    }
  }
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.cat)) map.set(r.cat, { cat: catById(r.cat) || NO_CAT, total: 0, items: [] });
    const g = map.get(r.cat); g.total += r.amount; g.items.push(r);
  }
  return [...map.values()].map(g => ({ ...g, total: Math.round(g.total * 100) / 100, items: g.items.sort((a, b) => b.amount - a.amount) })).sort((a, b) => b.total - a.total);
}

const UI = { tab: 'resumo', ym: ymOf(todayStr()), sel: todayStr(), mode: 'mes', gym: ymOf(todayStr()), gend: ymOf(todayStr()), gsel: null };
const ICON = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
};
const typeLabel = { pagar: 'A pagar', receber: 'A receber', lembrete: 'Lembrete', transferir: 'Transferência' };
const accName = id => S.accounts.find(a => a.id === id)?.name || 'conta excluída';

function occItem(o, { showDate = true } = {}) {
  const late = !o.done && o.date < todayStr();
  const sign = o.type === 'receber' ? '+' : o.type === 'pagar' ? '−' : '';
  const src = o.type === 'transferir' ? `${esc(accName(o.fromId))} → ${esc(accName(o.toId))}` : o.kind === 'card' ? 'Cartão' : o.kind === 'debt' ? 'Dívida' : typeLabel[o.type];
  return `<div class="occ t-${o.type}${o.done ? ' is-done' : ''}">
    <button class="chk" data-act="toggle" data-key="${esc(o.key)}" aria-label="${o.done ? 'Desmarcar' : 'Marcar como feito'}: ${esc(o.title)}">${ICON.check}</button>
    <button class="occ-main" data-act="open-occ" data-key="${esc(o.key)}">
      <div class="occ-title">${esc(o.title)}${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ''}</div>
      <div class="occ-sub">${showDate ? fmtDate(o.date) + ' · ' : ''}${src}${late ? ' · <span class="pill-late">atrasado</span>' : ''}</div>
    </button>
    <div class="amt">${o.type === 'lembrete' ? '' : o.type === 'transferir' ? '⇄ ' + brl(o.amount) : sign + brl(o.amount)}</div>
  </div>`;
}
const listOrEmpty = (arr, msg, opts) => arr.length ? `<div class="list">${arr.map(o => occItem(o, opts)).join('')}</div>` : `<div class="empty">${msg}</div>`;

function vResumo() {
  const t = todayStr(), cur = ymOf(t);
  const saldo = sum(S.accounts.map(a => a.balance));
  const month = occurrencesFor(cur);
  const overdue = occRange(ymAdd(cur, -3), cur).filter(o => !o.done && o.date < t);
  const pendMonth = month.filter(o => !o.done);
  const pendAll = [...overdue.filter(o => ymOf(o.date) < cur), ...pendMonth];
  const aPagar = sum(pendMonth.filter(o => o.type === 'pagar').map(o => o.amount));
  const aReceber = sum(pendMonth.filter(o => o.type === 'receber').map(o => o.amount));
  const previsto = saldo + sum(pendAll.filter(o => o.type === 'receber').map(o => o.amount)) - sum(pendAll.filter(o => o.type === 'pagar').map(o => o.amount));
  const dividas = sum(S.debts.map(d => debtStatus(d).leftValue));
  const until = addDays(t, 15);
  const next = occRange(cur, ymAdd(cur, 1)).filter(o => !o.done && o.date >= t && o.date <= until);
  const h = new Date().getHours(), hello = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  return `${S.profile.name ? `<p class="hello">${hello}, <b>${esc(S.profile.name.split(' ')[0])}</b></p>` : ''}
  <section class="hero">
    <div class="eyebrow">Saldo em contas</div>
    <div class="big num">${brl(saldo)}</div>
    <div class="forecast">Previsto para o fim de ${fmtMonth(cur).split(' ')[0]}: <b class="num">${brl(previsto)}</b></div>
    <div class="hero-row">
      <div class="stat ${nz('pay', aPagar)}"><div class="eyebrow">A pagar no mês</div><div class="v num">${brl(aPagar)}</div></div>
      <div class="stat ${nz('recv', aReceber)}"><div class="eyebrow">A receber</div><div class="v num">${brl(aReceber)}</div></div>
      <div class="stat"><div class="eyebrow">Dívidas</div><div class="v num">${brl(dividas)}</div></div>
    </div>
  </section>
  ${overdue.length ? `<h2 class="h">Atrasados <small>${overdue.length}</small></h2>${listOrEmpty(overdue, '')}` : ''}
  <h2 class="h">Próximos 15 dias <small>até ${fmtDate(until)}</small></h2>
  ${listOrEmpty(next, 'Nada vencendo nos próximos 15 dias.')}
  <h2 class="h">Contas <small><button class="btn ghost sm" data-go="contas">Ver todas</button></small></h2>
  <div class="list">${S.accounts.map(a => `<button class="card-item" data-act="acc-detail" data-id="${a.id}"><div class="row"><div class="ci-name"><i class="swatch" style="background:${a.color}"></i><span>${esc(a.name)}</span></div><div class="ci-val num">${brl(a.balance)}</div></div></button>`).join('') || '<div class="empty">Cadastre seu primeiro banco na aba Contas.</div>'}</div>`;
}

// Aviso de atrasados (pagamentos e recebimentos vencidos e não marcados, últimos 3 meses).
function overdueList() { const t = todayStr(), cur = ymOf(t); return occRange(ymAdd(cur, -3), cur).filter(o => !o.done && o.date < t && o.type !== 'lembrete'); }
function overdueAlert() {
  const od = overdueList(); if (!od.length) return '';
  const pay = od.filter(o => o.type !== 'receber'), rec = od.filter(o => o.type === 'receber');
  const parts = [];
  if (pay.length) parts.push(`<b>${pay.length} ${pay.length > 1 ? 'contas atrasadas' : 'conta atrasada'}</b> · <span class="num">${brl(sum(pay.map(o => o.amount)))}</span>`);
  if (rec.length) parts.push(`${rec.length} ${rec.length > 1 ? 'recebimentos pendentes' : 'recebimento pendente'}`);
  const oldest = od.reduce((a, o) => o.date < a ? o.date : a, od[0].date);
  const days = Math.round((toDate(todayStr()) - toDate(oldest)) / 864e5);
  return `<button class="alert" data-act="overdue">
    <span class="alert-ic" aria-hidden="true">!</span>
    <span class="alert-txt">${parts.join('<br>')}<small>A mais antiga venceu há ${days} ${days === 1 ? 'dia' : 'dias'}</small></span>
    <span class="alert-go">Ver</span></button>`;
}
function overdueSheet() {
  const od = overdueList();
  openSheet(`<h3>Atrasados</h3>
    <p class="muted" style="margin:-6px 0 14px">Toque no círculo para marcar como pago ou recebido. Se já não vale mais, toque no item para editar ou excluir.</p>
    ${listOrEmpty(od, 'Nada atrasado. Tudo em dia!')}
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button></div>`);
}

function vAgenda() {
  const ym = UI.ym, t = todayStr();
  const occ = occurrencesFor(ym);
  const byDay = {};
  occ.forEach(o => (byDay[o.date] ||= []).push(o));
  const first = toDate(ym + '-01').getDay(), n = daysIn(ym);
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<div class="day out"></div>';
  for (let d = 1; d <= n; d++) {
    const ds = `${ym}-${pad(d)}`, items = byDay[ds] || [];
    const types = [...new Set(items.filter(o => !o.done).map(o => o.type))];
    cells += `<button class="day${ds === t ? ' today' : ''}${ds === UI.sel ? ' sel' : ''}" data-act="sel-day" data-date="${ds}" aria-label="${fmtDate(ds)}, ${items.length} lançamentos">
      <span class="n">${d}</span><span class="dots">${types.map(ty => `<i class="t-${ty}"></i>`).join('')}</span></button>`;
  }
  const ent = sum(occ.filter(o => o.type === 'receber').map(o => o.amount)), sai = sum(occ.filter(o => o.type === 'pagar').map(o => o.amount));
  let body;
  if (UI.mode === 'mes') {
    const sel = ymOf(UI.sel) === ym ? UI.sel : null;
    body = `<div class="cal"><div class="cal-head">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(x => `<div>${x}</div>`).join('')}</div><div class="cal-grid">${cells}</div></div>
      <div class="month-sum"><div><div class="eyebrow">Entradas</div><div class="v num ${nz('in', ent)}">${brl(ent)}</div></div><div><div class="eyebrow">Saídas</div><div class="v num ${nz('out', sai)}">${brl(sai)}</div></div><div><div class="eyebrow">Resultado</div><div class="v num">${brl(ent - sai)}</div></div></div>
      ${sel ? `<h2 class="h">${fmtDate(sel)} <small><button class="btn sm" data-act="new-ev" data-date="${sel}">${ICON.plus.replace('<svg', '<svg width="14" height="14"')} Adicionar</button></small></h2>${listOrEmpty(byDay[sel] || [], 'Nada agendado neste dia.', { showDate: false })}` : ''}`;
  } else {
    const days = Object.keys(byDay).sort();
    body = `<div class="month-sum" style="margin-top:0"><div><div class="eyebrow">Entradas</div><div class="v num ${nz('in', ent)}">${brl(ent)}</div></div><div><div class="eyebrow">Saídas</div><div class="v num ${nz('out', sai)}">${brl(sai)}</div></div><div><div class="eyebrow">Resultado</div><div class="v num">${brl(ent - sai)}</div></div></div>` +
      (days.length ? days.map(d => `<h2 class="h">${fmtDate(d)}</h2>${listOrEmpty(byDay[d], '', { showDate: false })}`).join('') : '<div class="empty" style="margin-top:14px">Nenhum lançamento neste mês.</div>');
  }
  return `${overdueAlert()}<div class="month-nav">
      <button class="icon-btn" data-act="month" data-d="-1" aria-label="Mês anterior">${ICON.left}</button>
      <div style="text-align:center"><div class="ttl">${cap(fmtMonth(ym))}</div>
        <div class="seg" role="group" aria-label="Modo de exibição"><button class="${UI.mode === 'mes' ? 'on' : ''}" data-act="mode" data-m="mes">Mês</button><button class="${UI.mode === 'lista' ? 'on' : ''}" data-act="mode" data-m="lista">Lista</button></div></div>
      <button class="icon-btn" data-act="month" data-d="1" aria-label="Próximo mês">${ICON.right}</button>
    </div>${body}
    ${ym !== ymOf(t) ? `<div style="text-align:center;margin-top:14px"><button class="btn sm" data-act="today">Voltar para hoje</button></div>` : ''}`;
}

function vContas() {
  return `<h2 class="h" style="margin-top:6px">Contas e bancos <span class="h-actions">${S.accounts.length > 1 ? '<button class="btn sm add-inline" data-act="add-transfer">⇄ Transferir</button>' : ''}<button class="btn sm add-inline" data-act="new-acc">+ Banco</button></span></h2>
  <p class="sub">Sem dados bancários: só o nome e o saldo. Toque em uma conta para ver o extrato. <button class="btn ghost sm" data-act="import">Importar extrato</button></p>
  <div class="list">${S.accounts.map(a => `<button class="card-item" data-act="acc-detail" data-id="${a.id}">
    <div class="row"><div class="ci-name"><i class="swatch" style="background:${a.color}"></i><span>${esc(a.name)}</span></div><div class="ci-val num">${brl(a.balance)}</div></div>
    <div class="muted" style="font-size:.82rem">${esc(a.type)}</div></button>`).join('') || '<div class="empty">Nenhuma conta ainda.<br><button class="btn primary sm" data-act="new-acc" style="margin-top:10px">+ Adicionar banco</button></div>'}</div>
  ${S.accounts.length ? `<div class="total-line"><span>Total</span><span class="ci-val num">${brl(sum(S.accounts.map(a => a.balance)))}</span></div>` : ''}`;
}

function vCartoes() {
  const t = todayStr();
  return `<h2 class="h" style="margin-top:6px">Cartões de crédito <button class="btn sm add-inline" data-act="new-card">+ Cartão</button></h2>
  <p class="sub">Toque em um cartão para ver as faturas e lançar compras.</p>
  <div class="list">${S.cards.map(c => {
    const used = cardUsed(c), pct = c.limit ? Math.min(100, used / c.limit * 100) : 0;
    const due = nextDueYm(c, t), fat = sum(faturaItems(c, due).map(i => i.amount)), paid = !!S.done[`card:${c.id}|${due}`];
    return `<button class="card-item" data-act="card-detail" data-id="${c.id}" style="--c:${c.color}">
      <div class="row"><div class="ci-name"><i class="swatch" style="background:${c.color}"></i><span>${esc(c.name)}</span></div><div class="ci-val num">${brl(fat)}</div></div>
      <div class="muted" style="font-size:.8rem;margin-top:-6px;text-align:right">Fatura vence ${fmtDate(dateIn(due, c.dueDay))}${paid ? ' · paga' : ''}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="kv"><div>Limite<b class="num">${brl(c.limit)}</b></div><div>Usado<b class="num">${brl(used)}</b></div><div>Disponível<b class="num">${brl(c.limit - used)}</b></div><div>Fecha / vence<b class="num">dia ${c.closingDay} / ${c.dueDay}</b></div></div>
    </button>`;
  }).join('') || '<div class="empty">Nenhum cartão ainda.<br><button class="btn primary sm" data-act="new-card" style="margin-top:10px">+ Adicionar cartão</button></div>'}</div>`;
}

function vDividas() {
  const total = sum(S.debts.map(d => debtStatus(d).leftValue));
  return `<h2 class="h" style="margin-top:6px">Dívidas e empréstimos <button class="btn sm add-inline" data-act="new-debt">+ Dívida</button></h2>
  <p class="sub">Cada parcela aparece na agenda no dia do vencimento.</p>
  <div class="list">${S.debts.map(d => {
    const st = debtStatus(d), pct = st.paid / d.installments * 100;
    return `<button class="card-item" data-act="edit-debt" data-id="${d.id}" style="--c:var(--recv)">
      <div class="row"><div class="ci-name"><span>${esc(d.name)}</span></div><div class="ci-val num">${brl(st.leftValue)}</div></div>
      ${d.creditor ? `<div class="muted" style="font-size:.82rem;margin-top:-6px">${esc(d.creditor)}</div>` : ''}
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="kv"><div>Pagas<b class="num">${st.paid} de ${d.installments}</b></div><div>Parcela<b class="num">${brl(d.installmentValue)}</b></div><div>Próxima<b class="num">${st.next ? fmtDate(st.next.date) : 'quitada'}</b></div></div>
    </button>`;
  }).join('') || '<div class="empty">Nenhuma dívida cadastrada. Ótimo sinal!<br><button class="btn sm" data-act="new-debt" style="margin-top:10px">+ Adicionar dívida</button></div>'}</div>
  ${S.debts.length ? `<div class="total-line"><span>Total restante</span><span class="ci-val num">${brl(total)}</span></div>` : ''}`;
}

const brlShort = v => v >= 1000 ? 'R$ ' + (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const pct = (v, t) => t ? (v / t * 100) : 0;
const fmtPct = p => (p < 10 ? p.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : Math.round(p).toLocaleString('pt-BR')) + '%';

// Fatia de rosca (donut) entre os ângulos a0 e a1, em radianos, a partir do topo.
function arcPath(cx, cy, R, r, a0, a1) {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) return arcPath(cx, cy, R, r, a0, a0 + Math.PI) + arcPath(cx, cy, R, r, a0 + Math.PI, a1 - 1e-6);
  const p = (rad, a) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)].map(n => n.toFixed(2)).join(' ');
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)} A${R} ${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r} ${r} 0 ${large} 0 ${p(r, a0)} Z`;
}

function vGraficos() {
  const ym = UI.gym, kind = S.prefs.kind, chart = S.prefs.chart;
  const all = breakdown(ym, kind), total = sum(all.map(g => g.total));
  // Mais de 8 categorias: as menores viram "Outras" (cinza), para as cores continuarem distinguíveis.
  let groups = all;
  if (all.length > 8) { const rest = all.slice(7); groups = [...all.slice(0, 7), { cat: { id: '_rest', name: `Outras (${rest.length})`, slot: 0 }, total: sum(rest.map(g => g.total)), items: rest.flatMap(g => g.items) }]; }
  const prevTotal = sum(breakdown(ymAdd(ym, -1), kind).map(g => g.total));
  const diff = prevTotal ? (total - prevTotal) / prevTotal * 100 : null;
  const sel = groups.find(g => g.cat.id === UI.gsel) || null;
  const word = kind === 'gasto' ? 'gastos' : 'receitas';

  let chartHtml = '';
  if (!groups.length) chartHtml = `<div class="empty">Nenhum lançamento de ${word} em ${fmtMonth(ym)}.</div>`;
  else if (chart === 'pie') {
    let a = 0;
    const slices = groups.map(g => {
      const a0 = a, a1 = a + g.total / total * Math.PI * 2; a = a1;
      const dim = sel && sel !== g ? ' dim' : '';
      return `<path class="slice${dim}" d="${arcPath(110, 110, 100, 62, a0, a1)}" fill="${catColor(g.cat)}" data-act="gsel" data-id="${esc(g.cat.id)}"><title>${esc(g.cat.name)}: ${brl(g.total)} (${fmtPct(pct(g.total, total))})</title></path>`;
    }).join('');
    const center = sel
      ? `<text x="110" y="96" class="pc-l">${esc(sel.cat.name.length > 18 ? sel.cat.name.slice(0, 17) + '…' : sel.cat.name)}</text><text x="110" y="122" class="pc-v">${fmtPct(pct(sel.total, total))}</text><text x="110" y="142" class="pc-s">${brl(sel.total)}</text>`
      : `<text x="110" y="100" class="pc-l">Total</text><text x="110" y="126" class="pc-v sm">${brlShort(total)}</text>`;
    chartHtml = `<div class="pie-wrap"><svg viewBox="0 0 220 220" class="pie" role="img" aria-label="Gráfico de setores de ${word} por categoria">${slices}${center}</svg></div>`;
  }
  const max = Math.max(...groups.map(g => g.total), 1);
  const rows = groups.map(g => {
    const p = pct(g.total, total), on = sel === g ? ' on' : '';
    return `<details class="cat-row${on}"${sel === g ? ' open' : ''}>
      <summary data-act="gsel" data-id="${esc(g.cat.id)}">
        <span class="cr-top"><i class="swatch" style="background:${catColor(g.cat)}"></i><span class="cr-name">${esc(g.cat.name)}</span><span class="cr-pct num">${fmtPct(p)}</span><span class="cr-val num">${brl(g.total)}</span></span>
        ${chart === 'bars' ? `<span class="cr-bar"><i style="width:${(g.total / max * 100).toFixed(1)}%;background:${catColor(g.cat)}"></i></span>` : ''}
      </summary>
      <ul class="cr-items">${g.items.map(it => `<li><span>${esc(it.title)}${it.tag ? ` <span class="tag t-pagar">${esc(it.tag)}</span>` : ''}${it.card ? ` <span class="muted">· ${esc(it.card)}</span>` : ''}</span><span class="num">${brl(it.amount)}</span></li>`).join('')}</ul>
    </details>`;
  }).join('');

  // Evolução: total dos últimos 6 meses (uma série, toque para escolher o mês).
  // A janela de 6 meses fica parada; só anda quando o mês escolhido sai dela (setas do topo).
  if (ym > UI.gend) UI.gend = ym;
  if (ym < ymAdd(UI.gend, -5)) UI.gend = ymAdd(ym, 5);
  const months = []; for (let k = -5; k <= 0; k++) months.push(ymAdd(UI.gend, k));
  const totals = months.map(m => sum(breakdown(m, kind).map(g => g.total)));
  const tmax = Math.max(...totals, 1), W = 320, H = 150, base = 120, top = 26, bw = 30, step = W / 6;
  const bars = months.map((m, i) => {
    const h = Math.max(totals[i] ? 3 : 0, (totals[i] / tmax) * (base - top)), x = step * i + (step - bw) / 2, y = base - h, isSel = m === ym;
    const r = Math.min(4, h);
    const d = h ? `M${x} ${base} V${y + r} Q${x} ${y} ${x + r} ${y} H${x + bw - r} Q${x + bw} ${y} ${x + bw} ${y + r} V${base} Z` : '';
    return `<g class="mbar${isSel ? ' sel' : ''}" data-act="gmonth" data-ym="${m}"><rect x="${step * i}" y="0" width="${step}" height="${H}" fill="transparent"/>
      ${d ? `<path d="${d}"/>` : ''}<title>${cap(fmtMonth(m))}: ${brl(totals[i])}</title>
      ${isSel ? `<text x="${x + bw / 2}" y="${y - 8}" class="mv">${brlShort(totals[i])}</text>` : ''}
      <text x="${x + bw / 2}" y="${base + 20}" class="ml">${fmtMonthShort(m).split('/')[0]}</text></g>`;
  }).join('');

  return `<div class="month-nav">
      <button class="icon-btn" data-act="gmonth-step" data-d="-1" aria-label="Mês anterior">${ICON.left}</button>
      <div class="ttl">${cap(fmtMonth(ym))}</div>
      <button class="icon-btn" data-act="gmonth-step" data-d="1" aria-label="Próximo mês">${ICON.right}</button>
    </div>
    <div class="g-controls">
      <div class="seg" role="group" aria-label="Tipo"><button class="${kind === 'gasto' ? 'on' : ''}" data-act="gkind" data-v="gasto">Gastos</button><button class="${kind === 'receita' ? 'on' : ''}" data-act="gkind" data-v="receita">Receitas</button></div>
      <div class="seg" role="group" aria-label="Gráfico"><button class="${chart === 'pie' ? 'on' : ''}" data-act="gchart" data-v="pie">Setores</button><button class="${chart === 'bars' ? 'on' : ''}" data-act="gchart" data-v="bars">Barras</button></div>
    </div>
    <section class="hero g-hero">
      <div class="eyebrow">Total de ${word} no mês</div>
      <div class="big num">${brl(total)}</div>
      <div class="forecast">${diff === null ? 'Sem dados do mês anterior para comparar.' : `${diff >= 0 ? '▲' : '▼'} <b class="num">${fmtPct(Math.abs(diff))}</b> em relação a ${fmtMonth(ymAdd(ym, -1)).split(' ')[0]} (${brl(prevTotal)})`}</div>
      ${chartHtml}
      ${groups.length ? `<div class="cat-list">${rows}</div>` : ''}
    </section>
    <h2 class="h">Últimos 6 meses <small>toque para ver o mês</small></h2>
    <div class="cal"><svg viewBox="0 0 ${W} ${H}" class="mchart" role="img" aria-label="Total de ${word} nos últimos 6 meses"><line x1="0" x2="${W}" y1="${base}" y2="${base}" class="axis"/>${bars}</svg></div>
    ${ym !== ymOf(todayStr()) ? `<div style="text-align:center;margin-top:12px"><button class="btn sm" data-act="gtoday">Voltar para o mês atual</button></div>` : ''}
    <p class="sub" style="margin-top:12px">Compras no cartão contam no mês em que a fatura vence. Lançamentos sem categoria são classificados pelo nome. <button class="btn ghost sm" data-act="cats">Gerenciar categorias</button></p>`;
}

const VIEWS = { resumo: vResumo, agenda: vAgenda, contas: vContas, cartoes: vCartoes, dividas: vDividas, graficos: vGraficos };
// Menu "Adicionar": a opção da aba atual aparece em destaque.
const ADD_ITEMS = [
  { act: 'add-pagar', title: 'Conta a pagar', sub: 'Boleto, aluguel, assinatura', tone: 'pay', tabs: ['resumo', 'agenda'],
    icon: '<path d="M12 4v13M6 11l6 6 6-6"/><path d="M5 20h14"/>' },
  { act: 'add-receber', title: 'Recebimento', sub: 'Salário, freela, Pix a receber', tone: 'recv', tabs: [],
    icon: '<path d="M12 20V7M6 13l6-6 6 6"/><path d="M5 4h14"/>' },
  { act: 'add-lembrete', title: 'Lembrete', sub: 'Compromisso sem valor', tone: 'remind', tabs: [],
    icon: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5h4"/>' },
  { act: 'add-transfer', title: 'Transferência', sub: 'Entre suas contas: Pix, saque, poupança', tone: 'xfer', tabs: [],
    icon: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>' },
  { act: 'new-acc', title: 'Banco ou conta', sub: 'Nome e saldo atual', tone: 'accent', tabs: ['contas'],
    icon: '<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>' },
  { act: 'new-card', title: 'Cartão de crédito', sub: 'Limite, fechamento, vencimento', tone: 'accent', tabs: ['cartoes'],
    icon: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>' },
  { act: 'add-compra', title: 'Compra no cartão', sub: 'À vista ou parcelada', tone: 'accent', tabs: [],
    icon: '<path d="M4 5h2l2 10h10l2-7H7"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>' },
  { act: 'new-debt', title: 'Dívida ou empréstimo', sub: 'Parcelas entram na agenda', tone: 'accent', tabs: ['dividas'],
    icon: '<path d="M4 19h16M7 15l4-4 3 3 5-6"/>' },
];
function addMenu() {
  const items = [...ADD_ITEMS].sort((a, b) => b.tabs.includes(UI.tab) - a.tabs.includes(UI.tab));
  openSheet(`<h3>O que você quer adicionar?</h3>
    <div class="add-grid">${items.map((it, i) => `<button class="add-tile tone-${it.tone}${i === 0 ? ' first' : ''}" data-act="${it.act}">
      <span class="add-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${it.icon}</svg></span>
      <span class="add-txt"><b>${it.title}</b><small>${it.sub}</small></span></button>`).join('')}</div>
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button></div>`);
}

/* Transições: trocar de aba desliza o conteúdo na direção da aba nova e entra em cascata;
 * trocar de mês desliza para o lado. Re-renderizações comuns (marcar um pagamento, por exemplo) não animam. */
const TABS = ['resumo', 'agenda', 'contas', 'cartoes', 'dividas', 'graficos'];
let lastView = null;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function viewMotion() {
  const cur = { tab: UI.tab, m: UI.tab === 'graficos' ? UI.gym : UI.ym };
  let cls = '';
  if (lastView && !reduceMotion()) {
    if (cur.tab !== lastView.tab) cls = TABS.indexOf(cur.tab) > TABS.indexOf(lastView.tab) ? 'go-next' : 'go-prev';
    else if (cur.m !== lastView.m && (cur.tab === 'agenda' || cur.tab === 'graficos')) cls = cur.m > lastView.m ? 'mo-next' : 'mo-prev';
  }
  lastView = cur;
  return cls;
}
function render() {
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('on', b.dataset.go === UI.tab));
  const motion = viewMotion(), view = $('#view');
  view.className = '';
  view.innerHTML = VIEWS[UI.tab]();
  if (motion) { void view.offsetWidth; view.className = motion; clearTimeout(view._mt); view._mt = setTimeout(() => { view.className = ''; }, 700); }
  $('#fab').innerHTML = ICON.plus + 'Adicionar'; $('#fab').dataset.act = 'add-menu';
  $('#exbanner').hidden = !S.example;
  renderAvatar();
  applyTheme();
}

/* Perfil: foto no cabeçalho + tema */
const PERSON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/></svg>';
const initials = n => n.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
function avatarHtml(p = S.profile) {
  if (p.photo) return `<img src="${p.photo}" alt="">`;
  const ini = initials(p.name || '');
  return ini ? `<span class="ini">${esc(ini)}</span>` : PERSON;
}
function renderAvatar() { const b = $('#avatar'); b.innerHTML = avatarHtml(); b.setAttribute('aria-label', S.profile.name ? `Perfil de ${S.profile.name}` : 'Abrir perfil'); }
let themeSetByApp = false;
function applyTheme() {
  const t = S.profile.theme, root = document.documentElement;
  if (t === 'light' || t === 'dark') { root.dataset.theme = t; themeSetByApp = true; }
  else if (themeSetByApp) { delete root.dataset.theme; themeSetByApp = false; }
}
// Reduz a foto para 256px (JPEG) para caber bem no armazenamento do aparelho.
function shrinkPhoto(file) {
  return new Promise((ok, fail) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const size = 256, cv = document.createElement('canvas'); cv.width = cv.height = size;
      const s = Math.min(img.width, img.height), ctx = cv.getContext('2d');
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url); ok(cv.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(); };
    img.src = url;
  });
}

/* ───────────── 5. Formulários ───────────── */
function openSheet(html, onSubmit) {
  $('#sheet-panel').innerHTML = html;
  clearTimeout(sheetT); $('#sheet').classList.remove('closing'); $('#sheet').hidden = false;
  const f = $('#sheet-panel form');
  if (f && onSubmit) f.addEventListener('submit', ev => { ev.preventDefault(); onSubmit(Object.fromEntries(new FormData(f)), f); });
  const firstInput = $('#sheet-panel input:not([type=radio]), #sheet-panel select');
  if (firstInput && window.matchMedia('(pointer:fine)').matches) firstInput.focus();
}
// Fechar: o painel desce suavemente; se outro painel abrir logo em seguida, ele cancela o fechamento.
let sheetT;
function closeSheet() {
  const sh = $('#sheet'); if (sh.hidden) return;
  clearTimeout(sheetT);
  const finish = () => { sh.hidden = true; sh.classList.remove('closing'); $('#sheet-panel').innerHTML = ''; };
  if (reduceMotion()) { finish(); return; }
  sh.classList.add('closing'); sheetT = setTimeout(finish, 180);
}
function commit(msg) {
  save(); closeSheet(); render(); if (msg) toast(msg);
  // Marcou algo pelo aviso de atrasados: volta para a lista se ainda houver itens.
  if (UI.backToOverdue) { UI.backToOverdue = false; if (overdueList().length) overdueSheet(); }
}
let toastT;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, 1800); }

// Botão de excluir com confirmação em dois toques (o visualizador não aceita confirm()).
const delBtn = (label = 'Excluir') => `<button type="button" class="btn danger" data-act="arm-delete">${label}</button>`;
const actions = (editing, extra = '') => `<div class="actions">${editing ? delBtn() : ''}${extra}<span class="spacer"></span><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Salvar</button></div>`;
const accOptions = (sel, none = 'Nenhuma') => `<option value="">${none}</option>` + S.accounts.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
const colorPicker = sel => `<div class="colors" role="radiogroup" aria-label="Cor">${COLORS.map((c, i) => `<label><input type="radio" name="color" value="${c}"${(sel || COLORS[0]) === c ? ' checked' : ''} aria-label="Cor ${i + 1}"><span style="background:${c}"></span></label>`).join('')}</div>`;

function formEvent(e = null, date = todayStr()) {
  const v = e || { type: 'pagar', title: '', amount: 0, date, repeat: 'none', count: 2 };
  const editing = !!(e && e.id);
  const src = v.cardId ? `card:${v.cardId}` : v.accountId ? `acc:${v.accountId}` : '';
  const srcOpts = `<option value="">Não vincular</option>` +
    (S.accounts.length ? `<optgroup label="Contas">${S.accounts.map(a => `<option value="acc:${a.id}"${src === 'acc:' + a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup>` : '') +
    (S.cards.length ? `<optgroup label="Cartões (vai para a fatura)" data-cards>${S.cards.map(c => `<option value="card:${c.id}"${src === 'card:' + c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : '');
  openSheet(`<h3>${editing ? 'Editar lançamento' : 'Novo lançamento'}</h3>
  <form class="f" id="f-ev" autocomplete="off">
    <div class="seg" role="radiogroup" aria-label="Tipo">${['pagar', 'receber', 'lembrete'].map(t => `<label><input type="radio" name="type" value="${t}"${v.type === t ? ' checked' : ''}><span>${{ pagar: 'Pagar', receber: 'Receber', lembrete: 'Lembrete' }[t]}</span></label>`).join('')}</div>
    <label class="fl">Descrição<input id="ev-title" name="title" required maxlength="80" value="${esc(v.title)}" placeholder="Ex.: Aluguel, Salário, Dentista"></label>
    <div class="two">
      <label class="fl" data-money><span data-amount-label>Valor</span><input id="ev-amount" name="amount" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.amount)}"></label>
      <label class="fl">Data<input id="ev-date" type="date" name="date" required value="${v.date}"></label>
    </div>
    <div class="two">
      <label class="fl">Repetição<select id="ev-repeat" name="repeat"><option value="none">Não repete</option><option value="monthly"${v.repeat === 'monthly' ? ' selected' : ''}>Todo mês</option><option value="installments"${v.repeat === 'installments' ? ' selected' : ''}>Parcelado</option></select></label>
      <label class="fl" data-count>Nº de parcelas<input id="ev-count" type="number" name="count" min="2" max="120" value="${v.count || 2}"></label>
      <label class="fl" data-end>Termina em (opcional)<input id="ev-end" type="month" name="endYm" value="${v.endYm || ''}"></label>
    </div>
    <div class="two">
      <label class="fl" data-money><span data-src-label>Pagar com</span><select id="ev-src" name="src">${srcOpts}</select></label>
      <label class="fl" data-money>Categoria<select id="ev-cat" name="categoryId"></select></label>
    </div>
    <p class="hint" data-hint></p>
    <label class="fl">Observação<textarea id="ev-notes" name="notes" maxlength="300">${esc(v.notes || '')}</textarea></label>
    ${actions(editing)}
  </form>`, d => {
    const isRem = d.type === 'lembrete';
    const [kind, ref] = (d.src || '').split(':');
    const obj = {
      id: editing ? e.id : uid(), type: d.type, title: d.title.trim(), amount: isRem ? 0 : parseMoney(d.amount), date: d.date,
      repeat: d.repeat, count: d.repeat === 'installments' ? Math.max(2, +d.count || 2) : undefined,
      endYm: d.repeat === 'monthly' && d.endYm ? d.endYm : undefined,
      accountId: !isRem && kind === 'acc' ? ref : null, cardId: d.type === 'pagar' && kind === 'card' ? ref : null, notes: d.notes?.trim() || undefined,
      categoryId: isRem ? undefined : (d.categoryId || undefined),
    };
    if (!isRem && !obj.amount) { toast('Informe um valor'); return; }
    if (editing) S.events[S.events.findIndex(x => x.id === e.id)] = obj; else S.events.push(obj);
    commit(editing ? 'Lançamento atualizado' : 'Lançamento salvo');
  });
  const f = $('#f-ev');
  const sync = () => {
    const type = f.type.value, rep = f.repeat.value, src = f.src.value;
    f.querySelectorAll('[data-money]').forEach(el => el.hidden = type === 'lembrete');
    f.querySelector('[data-count]').hidden = rep !== 'installments';
    f.querySelector('[data-end]').hidden = rep !== 'monthly';
    f.querySelector('[data-amount-label]').textContent = rep === 'installments' ? 'Valor da parcela' : 'Valor';
    f.querySelector('[data-src-label]').textContent = type === 'receber' ? 'Receber em' : 'Pagar com';
    const cards = f.querySelector('[data-cards]'); if (cards) { cards.hidden = type !== 'pagar'; cards.disabled = type !== 'pagar'; if (type !== 'pagar' && src.startsWith('card:')) f.src.value = ''; }
    const hints = [];
    if (f.src.value.startsWith('card:')) hints.push('Compras no cartão não aparecem sozinhas na agenda: entram na fatura, de acordo com o dia de fechamento.');
    if (editing && e.repeat !== 'none') hints.push('Alterações valem para toda a série.');
    f.querySelector('[data-hint]').textContent = hints.join(' ');
    f.querySelector('[data-hint]').hidden = !hints.length;
  };
  // Categoria: lista conforme o tipo; sugere pelo nome até a pessoa escolher manualmente.
  const catSel = f.elements.categoryId;
  let catTouched = !!v.categoryId, catKind = '';
  const fillCats = () => {
    const k = kindOf(f.type.value); if (k === catKind) return; catKind = k;
    const keep = catSel.value || v.categoryId || '';
    catSel.innerHTML = S.categories.filter(c => c.kind === k).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    catSel.value = catById(keep)?.kind === k ? keep : (guessCat(f.elements.title.value, f.type.value) || fallbackCat(k));
  };
  const autoCat = () => { if (catTouched) return; const g = guessCat(f.elements.title.value, f.type.value); catSel.value = g || fallbackCat(catKind); };
  catSel.addEventListener('change', () => { catTouched = true; });
  f.elements.title.addEventListener('input', autoCat);
  f.addEventListener('change', fillCats); fillCats();
  f.addEventListener('change', sync); sync();
  f.dataset.kind = 'event'; f.dataset.id = editing ? e.id : '';
}

function formAccount(a = null) {
  const v = a || { name: '', type: 'Conta corrente', balance: 0, color: COLORS[S.accounts.length % COLORS.length] };
  openSheet(`<h3>${a ? 'Editar conta' : 'Nova conta'}</h3>
  <form class="f" autocomplete="off">
    <label class="fl">Nome do banco ou conta<input id="acc-name" name="name" required maxlength="40" value="${esc(v.name)}" placeholder="Ex.: Nubank, Caixa, Carteira"></label>
    <div class="two">
      <label class="fl">Tipo<select id="acc-type" name="type">${ACC_TYPES.map(t => `<option${t === v.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="fl">Saldo atual<input id="acc-balance" name="balance" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.balance)}"></label>
    </div>
    <p class="hint">Use “-” para saldo negativo (cheque especial). Nenhum dado bancário é pedido.</p>
    ${colorPicker(v.color)}
    ${actions(!!a)}
  </form>`, d => {
    const obj = { id: a?.id || uid(), name: d.name.trim(), type: d.type, balance: parseMoney(d.balance), color: d.color };
    const delta = a ? Math.round((obj.balance - a.balance) * 100) / 100 : 0;
    if (delta) (S.adjusts ||= []).push({ id: uid(), accountId: a.id, date: todayStr(), delta });
    if (a) Object.assign(a, obj); else S.accounts.push(obj);
    commit(a ? 'Conta atualizada' : 'Conta criada');
  });
  $('#sheet-panel form').dataset.kind = 'account'; $('#sheet-panel form').dataset.id = a?.id || '';
}

function formCard(c = null) {
  const v = c || { name: '', limit: 0, closingDay: 1, dueDay: 10, color: COLORS[(S.cards.length + 2) % COLORS.length], openingInvoice: 0, accountId: null };
  openSheet(`<h3>${c ? 'Editar cartão' : 'Novo cartão'}</h3>
  <form class="f" autocomplete="off">
    <label class="fl">Nome do cartão<input id="card-name" name="name" required maxlength="40" value="${esc(v.name)}" placeholder="Ex.: Cartão Inter"></label>
    <div class="two">
      <label class="fl">Limite<input id="card-limit" name="limit" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.limit)}"></label>
      <label class="fl">Fatura já lançada<input id="card-open" name="openingInvoice" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.openingInvoice)}"></label>
    </div>
    <div class="two">
      <label class="fl">Dia de fechamento<input id="card-close" type="number" name="closingDay" min="1" max="31" required value="${v.closingDay}"></label>
      <label class="fl">Dia de vencimento<input id="card-due" type="number" name="dueDay" min="1" max="31" required value="${v.dueDay}"></label>
    </div>
    <p class="hint">“Fatura já lançada” é o valor que já está na próxima fatura hoje. Daqui pra frente, lance compras escolhendo este cartão em “Pagar com”.</p>
    <label class="fl">Pagar a fatura com<select id="card-acc" name="accountId">${accOptions(v.accountId, 'Escolher na hora')}</select></label>
    ${colorPicker(v.color)}
    ${actions(!!c)}
  </form>`, d => {
    const obj = { id: c?.id || uid(), name: d.name.trim(), limit: parseMoney(d.limit), closingDay: +d.closingDay, dueDay: +d.dueDay, color: d.color, accountId: d.accountId || null, openingInvoice: parseMoney(d.openingInvoice) };
    const changedOpening = !c || obj.openingInvoice !== c.openingInvoice || obj.closingDay !== c.closingDay || obj.dueDay !== c.dueDay;
    obj.openingYm = changedOpening ? (obj.openingInvoice ? nextDueYm(obj, todayStr()) : null) : c.openingYm;
    if (c) Object.assign(c, obj); else S.cards.push(obj);
    commit(c ? 'Cartão atualizado' : 'Cartão criado');
  });
  $('#sheet-panel form').dataset.kind = 'card'; $('#sheet-panel form').dataset.id = c?.id || '';
}

function cardDetail(c) {
  const due = nextDueYm(c, todayStr()), used = cardUsed(c);
  const months = []; for (let k = -1; k <= 4; k++) months.push(ymAdd(due, k));
  openSheet(`<h3>${esc(c.name)}</h3>
    <div class="kv" style="margin-bottom:12px"><div>Limite<b class="num">${brl(c.limit)}</b></div><div>Usado<b class="num">${brl(used)}</b></div><div>Disponível<b class="num">${brl(c.limit - used)}</b></div></div>
    <div class="list">${months.map(ym => {
      const items = faturaItems(c, ym), tot = sum(items.map(i => i.amount)), paid = S.done[`card:${c.id}|${ym}`];
      return `<div class="fat"><div class="row"><b>${cap(fmtMonthShort(ym))} · vence dia ${Math.min(c.dueDay, daysIn(ym))}</b>
        <span>${tot ? `<span class="status ${paid ? 'paid' : 'open'}">${paid ? 'paga' : ym < due ? 'fechada' : ym === due ? 'atual' : 'futura'}</span> ` : ''}<b class="num">${brl(paid ? paid.amount : tot)}</b></span></div>
        ${items.length ? `<ul>${items.map(i => `<li><span>${esc(i.title)}${i.tag ? ` <span class="tag t-pagar">${esc(i.tag)}</span>` : ''}</span><span class="num">${brl(i.amount)}</span></li>`).join('')}</ul>` : '<span class="muted" style="font-size:.84rem">Sem compras</span>'}</div>`;
    }).join('')}</div>
    <div class="actions"><button type="button" class="btn" data-act="edit-card" data-id="${c.id}">Editar cartão</button><span class="spacer"></span><button type="button" class="btn primary" data-act="new-purchase" data-id="${c.id}">Nova compra</button></div>`);
}

function formDebt(d = null) {
  const cur = ymOf(todayStr());
  const v = d || { name: '', creditor: '', installmentValue: 0, installments: 1, paidBefore: 0, firstYm: cur, dueDay: 10, accountId: null };
  openSheet(`<h3>${d ? 'Editar dívida' : 'Nova dívida'}</h3>
  <form class="f" autocomplete="off">
    <label class="fl">Descrição<input id="debt-name" name="name" required maxlength="60" value="${esc(v.name)}" placeholder="Ex.: Empréstimo, Financiamento do carro"></label>
    <div class="two">
      <label class="fl">Credor (opcional)<input id="debt-cred" name="creditor" maxlength="60" value="${esc(v.creditor)}" placeholder="Banco, loja ou pessoa"></label>
      <label class="fl">Categoria<select id="debt-cat" name="categoryId">${S.categories.filter(c => c.kind === 'gasto').map(c => `<option value="${c.id}"${c.id === (v.categoryId || 'dividas') ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    </div>
    <div class="two">
      <label class="fl">Valor da parcela<input id="debt-val" name="installmentValue" inputmode="decimal" required placeholder="0,00" value="${moneyIn(v.installmentValue)}"></label>
      <label class="fl">Total de parcelas<input id="debt-n" type="number" name="installments" min="1" max="480" required value="${v.installments}"></label>
    </div>
    <div class="two">
      <label class="fl">Mês da 1ª parcela<input id="debt-first" type="month" name="firstYm" required value="${v.firstYm}"></label>
      <label class="fl">Dia de vencimento<input id="debt-day" type="number" name="dueDay" min="1" max="31" required value="${v.dueDay}"></label>
    </div>
    <div class="two">
      <label class="fl">Já pagas antes do app<input id="debt-paid" type="number" name="paidBefore" min="0" value="${v.paidBefore}"></label>
      <label class="fl">Pagar com<select id="debt-acc" name="accountId">${accOptions(v.accountId, 'Escolher na hora')}</select></label>
    </div>
    <p class="hint">Cada parcela restante aparece na agenda. Marque como paga e ela sai do saldo da conta escolhida.</p>
    ${actions(!!d)}
  </form>`, f => {
    const obj = { id: d?.id || uid(), name: f.name.trim(), creditor: f.creditor.trim(), installmentValue: parseMoney(f.installmentValue), installments: Math.max(1, +f.installments), paidBefore: Math.max(0, Math.min(+f.paidBefore || 0, +f.installments)), firstYm: f.firstYm, dueDay: +f.dueDay, accountId: f.accountId || null, categoryId: f.categoryId || undefined };
    if (!obj.installmentValue) { toast('Informe o valor da parcela'); return; }
    if (d) Object.assign(d, obj); else S.debts.push(obj);
    commit(d ? 'Dívida atualizada' : 'Dívida criada');
  });
  $('#sheet-panel form').dataset.kind = 'debt'; $('#sheet-panel form').dataset.id = d?.id || '';
}

/* Transferências entre contas: S.done[key] = { amount, fromId, toId } e o dinheiro troca de conta. */
function applyXfer(dn, dir = 1) { adjust(dn.fromId, -dir * dn.amount); adjust(dn.toId, dir * dn.amount); }

function formTransfer(e = null, date = todayStr(), fromId = '') {
  if (S.accounts.length < 2) { formAccount(); toast('Cadastre pelo menos duas contas para transferir'); return; }
  const editing = !!(e && e.id);
  const v = e || { title: 'Transferência', amount: 0, date, repeat: 'none', fromId: fromId || S.accounts[0].id, toId: S.accounts.find(a => a.id !== (fromId || S.accounts[0].id)).id };
  const opts = sel => S.accounts.map(a => `<option value="${a.id}"${a.id === sel ? ' selected' : ''}>${esc(a.name)} (${brl(a.balance)})</option>`).join('');
  openSheet(`<h3>${editing ? 'Editar transferência' : 'Transferência entre contas'}</h3>
  <form class="f" id="f-xfer" autocomplete="off">
    <label class="fl">De<select id="xf-from" name="fromId">${opts(v.fromId)}</select></label>
    <div class="xf-swap"><button type="button" class="btn sm" data-act="xf-swap" aria-label="Inverter origem e destino">⇅ Inverter</button></div>
    <label class="fl">Para<select id="xf-to" name="toId">${opts(v.toId)}</select></label>
    <div class="two">
      <label class="fl">Valor<input id="xf-amount" name="amount" inputmode="decimal" required placeholder="0,00" value="${moneyIn(v.amount)}"></label>
      <label class="fl">Data<input id="xf-date" type="date" name="date" required value="${v.date}"></label>
    </div>
    <div class="two">
      <label class="fl">Repetição<select id="xf-repeat" name="repeat"><option value="none">Não repete</option><option value="monthly"${v.repeat === 'monthly' ? ' selected' : ''}>Todo mês</option></select></label>
      <label class="fl" data-end>Termina em (opcional)<input id="xf-end" type="month" name="endYm" value="${v.endYm || ''}"></label>
    </div>
    <label class="fl">Descrição<input id="xf-title" name="title" maxlength="60" value="${esc(v.title)}" placeholder="Ex.: Guardar na poupança, Saque"></label>
    <p class="hint">Data de hoje ou passada: os saldos mudam na hora. Data futura: fica pendente na agenda até você confirmar. Transferências não contam como gasto nem receita.</p>
    ${actions(editing)}
  </form>`, d => {
    if (d.fromId === d.toId) { toast('Escolha contas diferentes'); return; }
    const amount = parseMoney(d.amount); if (!amount) { toast('Informe um valor'); return; }
    const obj = { id: editing ? e.id : uid(), type: 'transferir', title: d.title.trim() || 'Transferência', amount, date: d.date, repeat: d.repeat,
      endYm: d.repeat === 'monthly' && d.endYm ? d.endYm : undefined, fromId: d.fromId, toId: d.toId };
    const prefix = `ev:${obj.id}|`;
    // Ao editar: desfaz o que já tinha sido movimentado e refaz com os dados novos.
    const oldKeys = Object.keys(S.done).filter(k => k.startsWith(prefix));
    oldKeys.forEach(k => { applyXfer(S.done[k], -1); delete S.done[k]; });
    if (editing) S.events[S.events.findIndex(x => x.id === e.id)] = obj; else S.events.push(obj);
    const t = todayStr(), end = obj.repeat === 'monthly' ? ymOf(t) : ymOf(obj.date);
    const occs = ymOf(obj.date) <= end ? occRange(ymOf(obj.date), end).filter(o => o.refId === obj.id) : [];
    occs.forEach(o => {
      if (editing ? oldKeys.includes(o.key) || (obj.repeat === 'none' && o.date <= t) : o.date <= t) {
        S.done[o.key] = { amount, fromId: obj.fromId, toId: obj.toId }; applyXfer(S.done[o.key]);
      }
    });
    commit(editing ? 'Transferência atualizada' : (obj.date <= t ? 'Transferência feita ✓' : 'Transferência agendada'));
  });
  const f = $('#f-xfer');
  const sync = () => { f.querySelector('[data-end]').hidden = f.elements.repeat.value !== 'monthly'; };
  f.addEventListener('change', sync); sync();
  f.dataset.kind = 'event'; f.dataset.id = editing ? e.id : '';
}

function settleTransfer(o) {
  openSheet(`<h3>Confirmar transferência</h3>
  <p class="muted" style="margin:-6px 0 14px">${esc(accName(o.fromId))} → ${esc(accName(o.toId))} · ${fmtDate(o.date)}</p>
  <form class="f" autocomplete="off">
    <label class="fl">Valor transferido<input id="sx-amount" name="amount" inputmode="decimal" required value="${moneyIn(o.amount)}"></label>
    <div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Confirmar</button></div>
  </form>`, d => {
    const amount = parseMoney(d.amount); if (!amount) { toast('Informe um valor'); return; }
    S.done[o.key] = { amount, fromId: o.fromId, toId: o.toId }; applyXfer(S.done[o.key]);
    commit('Transferência feita ✓');
  });
}

/* Extrato da conta: tudo que foi marcado como pago/recebido nela, transferências e ajustes manuais. */
function movements(accId) {
  const cache = {}, find = key => { const ym = key.split('|')[1].slice(0, 7); return (cache[ym] ||= occurrencesFor(ym)).find(o => o.key === key); };
  const out = [];
  for (const [key, dn] of Object.entries(S.done)) {
    if (dn.fromId === accId || dn.toId === accId) {
      const o = find(key); if (!o) continue; const out_ = dn.fromId === accId;
      out.push({ date: o.date, title: o.title, sub: out_ ? `Para ${accName(dn.toId)}` : `De ${accName(dn.fromId)}`, amount: out_ ? -dn.amount : dn.amount, xfer: true });
    } else if (dn.accountId === accId) {
      const o = find(key); if (!o) continue;
      out.push({ date: o.date, title: o.title + (o.tag ? ` (${o.tag})` : ''), sub: o.kind === 'card' ? 'Fatura do cartão' : o.kind === 'debt' ? 'Parcela de dívida' : o.type === 'receber' ? 'Recebimento' : 'Pagamento', amount: o.type === 'receber' ? dn.amount : -dn.amount });
    }
  }
  for (const ad of (S.adjusts || []).filter(x => x.accountId === accId)) out.push({ date: ad.date, title: 'Ajuste de saldo', sub: 'Saldo editado manualmente', amount: ad.delta, adj: true });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function accountSheet(a) {
  const mv = movements(a.id).slice(0, 120);
  const byMonth = []; mv.forEach(m => { const ym = ymOf(m.date); let g = byMonth.find(x => x.ym === ym); if (!g) byMonth.push(g = { ym, items: [] }); g.items.push(m); });
  openSheet(`<div class="acc-head"><div class="ci-name"><i class="swatch" style="background:${a.color}"></i><span>${esc(a.name)}</span></div><span class="muted" style="font-size:.82rem">${esc(a.type)}</span></div>
    <div class="eyebrow" style="margin-top:12px">Saldo atual</div>
    <div class="big num acc-bal">${brl(a.balance)}</div>
    <div class="actions" style="justify-content:flex-start;margin:10px 0 6px">
      <button type="button" class="btn sm" data-act="edit-acc" data-id="${a.id}">Editar conta</button>
      ${S.accounts.length > 1 ? `<button type="button" class="btn sm primary" data-act="add-transfer" data-from="${a.id}">⇄ Transferir</button>` : ''}
    </div>
    <h2 class="h">Extrato</h2>
    ${byMonth.length ? byMonth.map(g => {
      const inn = sum(g.items.filter(x => x.amount > 0).map(x => x.amount)), outt = sum(g.items.filter(x => x.amount < 0).map(x => -x.amount));
      return `<div class="ext-month"><div class="ext-mh"><b>${cap(fmtMonth(g.ym))}</b><span class="num"><span class="${nz('in', inn)}">+${brl(inn)}</span> · <span class="${nz('out', outt)}">−${brl(outt)}</span></span></div>
        <ul class="ext">${g.items.map(m => `<li class="${m.xfer ? 'x' : ''}"><span class="ext-d num">${m.date.slice(8)}</span><span class="ext-t"><b>${esc(m.title)}</b><small>${esc(m.sub)}</small></span><span class="ext-v num ${m.amount >= 0 ? 'in' : 'out'}">${m.amount >= 0 ? '+' : '−'}${brl(Math.abs(m.amount))}</span></li>`).join('')}</ul></div>`;
    }).join('') : `<div class="empty">Nenhuma movimentação ainda.<br>Ao marcar um pagamento ou recebimento como feito escolhendo esta conta, ou ao fazer uma transferência, ele aparece aqui.</div>`}
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button></div>`);
}

// Confirmar pagamento/recebimento: valor real + conta que movimenta.
function settle(o) {
  const verb = o.type === 'receber' ? 'recebimento' : 'pagamento';
  openSheet(`<h3>Confirmar ${verb}</h3>
  <p class="muted" style="margin:-6px 0 14px">${esc(o.title)}${o.tag ? ` (${esc(o.tag)})` : ''} · ${fmtDate(o.date)}</p>
  <form class="f" autocomplete="off">
    <label class="fl">Valor ${o.type === 'receber' ? 'recebido' : 'pago'}<input id="st-amount" name="amount" inputmode="decimal" required value="${moneyIn(o.amount)}"></label>
    <label class="fl">${o.type === 'receber' ? 'Entrou em' : 'Saiu de'}<select id="st-acc" name="accountId">${accOptions(o.accountId, 'Não alterar saldo')}</select></label>
    <div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Confirmar</button></div>
  </form>`, d => {
    const amount = parseMoney(d.amount);
    S.done[o.key] = { amount, accountId: d.accountId || null };
    if (d.accountId) adjust(d.accountId, o.type === 'receber' ? amount : -amount);
    commit(o.type === 'receber' ? 'Recebido ✓' : 'Pago ✓');
  });
}

function toggle(key) {
  UI.backToOverdue = $('#sheet-panel h3')?.textContent === 'Atrasados';
  const o = findOcc(key); if (!o) return;
  const dn = S.done[key];
  if (dn && o.type === 'transferir') { applyXfer(dn, -1); delete S.done[key]; save(); render(); toast('Transferência desfeita e saldos revertidos'); return; }
  if (!dn && o.type === 'transferir') { settleTransfer(o); return; }
  if (dn) {
    if (dn.accountId && !dn.nobal) adjust(dn.accountId, o.type === 'receber' ? -dn.amount : dn.amount);
    delete S.done[key]; save(); render(); toast(dn.accountId ? 'Desmarcado e saldo revertido' : 'Desmarcado'); return;
  }
  if (o.type === 'lembrete') { S.done[key] = { amount: 0 }; save(); render(); toast('Feito ✓'); return; }
  settle(o);
}

function openOcc(key) {
  const o = findOcc(key); if (!o) return;
  if (o.kind === 'card') cardDetail(S.cards.find(c => c.id === o.refId));
  else if (o.kind === 'debt') formDebt(S.debts.find(d => d.id === o.refId));
  else { const ev = S.events.find(e => e.id === o.refId); if (ev.type === 'transferir') formTransfer(ev); else formEvent(ev); }
}

function doDelete(kind, id) {
  const clearDone = prefix => Object.keys(S.done).forEach(k => { if (k.startsWith(prefix)) delete S.done[k]; });
  if (kind === 'event') {
    if (S.events.find(e => e.id === id)?.type === 'transferir') Object.keys(S.done).forEach(k => { if (k.startsWith(`ev:${id}|`)) applyXfer(S.done[k], -1); });
    S.events = S.events.filter(e => e.id !== id); clearDone(`ev:${id}|`);
  }
  if (kind === 'account') { S.events = S.events.filter(e => e.fromId !== id && e.toId !== id); S.adjusts = (S.adjusts || []).filter(x => x.accountId !== id); S.accounts = S.accounts.filter(a => a.id !== id); [...S.events, ...S.cards, ...S.debts].forEach(x => { if (x.accountId === id) x.accountId = null; }); Object.values(S.done).forEach(dn => { if (dn.accountId === id) dn.accountId = null; }); }
  if (kind === 'card') { S.cards = S.cards.filter(c => c.id !== id); S.events = S.events.filter(e => e.cardId !== id); clearDone(`card:${id}|`); }
  if (kind === 'debt') { S.debts = S.debts.filter(d => d.id !== id); clearDone(`debt:${id}|`); }
  if (kind === 'category') { S.categories = S.categories.filter(c => c.id !== id); [...S.events, ...S.debts].forEach(x => { if (x.categoryId === id) delete x.categoryId; }); commit('Categoria excluída'); catsSheet(); return; }
  commit('Excluído');
}

function profileSheet() {
  const p = { ...S.profile };
  openSheet(`<div class="profile-head">
      <div class="avatar xl" id="pf-avatar">${avatarHtml(p)}</div>
      <div class="profile-photo-actions">
        <label class="btn sm" for="pf-file">Trocar foto</label>
        <input id="pf-file" type="file" accept="image/*" hidden>
        <button type="button" class="btn ghost sm" id="pf-remove"${p.photo ? '' : ' hidden'}>Remover foto</button>
      </div>
    </div>
    <form class="f" autocomplete="off">
      <label class="fl">Seu nome<input id="pf-name" name="name" maxlength="40" value="${esc(p.name)}" placeholder="Como quer ser chamado"></label>
      <div class="fl" style="display:flex;flex-direction:column;gap:5px;font-size:.8rem;font-weight:700;color:var(--muted)">Tema
        <div class="seg" role="radiogroup" aria-label="Tema">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([v, l]) => `<label><input type="radio" name="theme" value="${v}"${p.theme === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      </div>
      <button type="button" class="btn" data-act="security" style="text-align:left">Segurança e bloqueio <small class="muted">${S.security.enabled ? 'ativado' : 'desativado'}</small></button>
      <button type="button" class="btn" data-act="import" style="text-align:left">Importar extrato do banco <small class="muted">CSV, OFX, Excel</small></button>
      <button type="button" class="btn" data-act="cats" style="text-align:left">Categorias</button>
      <button type="button" class="btn" data-act="settings" style="text-align:left">Dados e backup</button>
      <div class="actions"><span class="spacer"></span><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Salvar</button></div>
    </form>`, d => {
    S.profile = { name: d.name.trim(), photo: p.photo, theme: d.theme || 'auto' };
    commit('Perfil salvo');
  });
  const refresh = () => { $('#pf-avatar').innerHTML = avatarHtml({ ...p, name: $('#pf-name').value }); $('#pf-remove').hidden = !p.photo; };
  $('#pf-name').addEventListener('input', refresh);
  $('#pf-file').addEventListener('change', async ev => {
    const file = ev.target.files[0]; if (!file) return;
    try { p.photo = await shrinkPhoto(file); refresh(); } catch (e) { toast('Não consegui abrir essa imagem'); }
  });
  $('#pf-remove').addEventListener('click', () => { p.photo = ''; refresh(); });
}

function catsSheet() {
  openSheet(`<h3>Categorias</h3>
    ${['gasto', 'receita'].map(k => `<h2 class="h" style="margin-top:8px">${k === 'gasto' ? 'Gastos' : 'Receitas'} <button class="btn sm add-inline" data-act="new-cat" data-kind="${k}">+ Nova</button></h2>
      <div class="list">${S.categories.filter(c => c.kind === k).map(c => `<button class="card-item cat-edit" data-act="edit-cat" data-id="${c.id}"><span class="ci-name"><i class="swatch" style="background:${catColor(c)}"></i><span>${esc(c.name)}</span></span><span class="muted" style="font-size:.82rem">Editar</span></button>`).join('') || '<div class="empty">Nenhuma categoria.</div>'}</div>`).join('')}
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button></div>`);
}
function formCat(c = null, kind = 'gasto') {
  const v = c || { name: '', kind, slot: 1 + (S.categories.filter(x => x.kind === kind).length % 8) };
  openSheet(`<h3>${c ? 'Editar categoria' : 'Nova categoria'}</h3>
  <form class="f" autocomplete="off">
    <label class="fl">Nome<input id="cat-name" name="name" required maxlength="30" value="${esc(v.name)}" placeholder="Ex.: Pets, Educação"></label>
    <div class="fl" style="display:flex;flex-direction:column;gap:6px;font-size:.8rem;font-weight:700;color:var(--muted)">Cor no gráfico
      <div class="colors" role="radiogroup" aria-label="Cor">${[1, 2, 3, 4, 5, 6, 7, 8, 0].map(n => `<label><input type="radio" name="slot" value="${n}"${v.slot === n ? ' checked' : ''} aria-label="${n ? 'Cor ' + n : 'Cinza'}"><span style="background:var(--s${n})"></span></label>`).join('')}</div>
    </div>
    <p class="hint">Use cores diferentes para as categorias que você mais usa: assim o gráfico fica fácil de ler.</p>
    ${actions(!!c)}
  </form>`, d => {
    const obj = { id: c?.id || uid(), name: d.name.trim(), kind: v.kind, slot: +d.slot || 0 };
    if (c) Object.assign(c, obj); else S.categories.push(obj);
    commit(c ? 'Categoria atualizada' : 'Categoria criada'); catsSheet();
  });
  $('#sheet-panel form').dataset.kind = 'category'; $('#sheet-panel form').dataset.id = c?.id || '';
}

/* ───────────── Importar extrato (CSV, OFX, Excel) ─────────────
 * O arquivo é lido no aparelho por parsers.js (OrgParsers). Cada movimentação vira um lançamento:
 *  - conta: pagar/receber já marcado como feito (aparece no extrato e nos gráficos);
 *  - cartão: compra na fatura escolhida (campo fatYm).
 * Duplicatas são evitadas pela chave `imp` gravada em cada lançamento importado. */
let IMP = null;
const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
function loadXLSX() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, fail) => { const sc = document.createElement('script'); sc.src = XLSX_URL; sc.onload = ok; sc.onerror = fail; document.head.appendChild(sc); });
}
// Tira prefixos genéricos dos bancos para o nome ficar legível ("Compra no débito - PADARIA X" → "Padaria X").
function cleanDesc(d) {
  let t = d.replace(/^(compra no d[ée]bito( via [\w-]+)?|compra no cr[ée]dito|transfer[êe]ncia (enviada|recebida)( pelo pix)?|pagamento de boleto efetuado|pagamento efetuado|pix (enviado|recebido)|d[ée]bito autom[áa]tico|d[ée]bito aut\.?|compra cart[ãa]o)\s*[-–:]?\s*/i, '').trim() || d;
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) t = t.toLowerCase().replace(/(^|[\s/(-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());
  return t.slice(0, 80);
}

function importStart() {
  if (!window.OrgParsers) { toast('Leitor de arquivos não carregou. Recarregue o app.'); return; }
  openSheet(`<h3>Importar extrato</h3>
    <p class="muted" style="margin:-6px 0 14px">Use o arquivo que o banco gera em <b>Exportar</b>, <b>Salvar extrato</b> ou <b>Baixar fatura</b>. O arquivo é lido só neste aparelho: nada é enviado para a internet.</p>
    <label class="dropzone" for="imp-file"><b>Escolher arquivo</b><small>.csv · .ofx · .xlsx · .txt</small></label>
    <input id="imp-file" type="file" accept=".csv,.ofx,.qfx,.txt,.xlsx,.xls,text/csv,application/x-ofx" hidden>
    <details class="tips"><summary>Qual formato escolher?</summary>
      <ul>
        <li><b>OFX</b> (às vezes chamado "Money" ou "Quicken"): o mais completo, traz as movimentações e o saldo. Costuma estar no internet banking pelo computador.</li>
        <li><b>CSV</b>: lista de movimentações. Alguns bancos incluem uma coluna de saldo.</li>
        <li><b>Excel (.xlsx)</b>: funciona também. Na primeira vez precisa de internet para abrir esse formato.</li>
        <li><b>Fatura do cartão</b>: importe em um cartão. Limite e datas você cadastra uma vez no cartão.</li>
      </ul></details>
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button></div>`);
  $('#imp-file').addEventListener('change', async ev => {
    const file = ev.target.files[0]; if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      let parsed;
      if (/\.xlsx?$/i.test(file.name)) {
        toast('Abrindo planilha…');
        try { await loadXLSX(); } catch (e) { toast('Para abrir Excel é preciso internet na primeira vez. Tente CSV ou OFX.'); return; }
        const wb = XLSX.read(buf, { type: 'array', cellDates: true });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
        parsed = OrgParsers.parseFile(file.name, null, rows);
      } else parsed = OrgParsers.parseFile(file.name, buf);
      importSetup(file.name, parsed);
    } catch (e) { console.error(e); toast('Não consegui ler esse arquivo'); }
  });
}

function importSetup(name, parsed) {
  IMP = { name, ...parsed, skipNeg: true, balMode: parsed.balance !== null ? 'file' : 'keep', newName: '', fatPaid: null, fatYm: null };
  // destino sugerido: cartão para faturas; conta com nome parecido com o banco do OFX; senão a primeira conta
  const bank = (parsed.bank || '').toLowerCase();
  if (parsed.isCard) IMP.dest = S.cards[0] ? `card:${S.cards[0].id}` : 'new-card';
  else {
    // OFX diz o banco: usa a conta com nome parecido, senão sugere criar uma nova (evita trocar o saldo da conta errada)
    const a = bank ? S.accounts.find(x => x.name.toLowerCase().includes(bank) || bank.includes(x.name.toLowerCase())) : S.accounts[0];
    IMP.dest = a ? `acc:${a.id}` : 'new-acc';
  }
  IMP.newName = parsed.bank ? parsed.bank.charAt(0) + parsed.bank.slice(1).toLowerCase() : name.replace(/\.[^.]+$/, '').slice(0, 30);
  importRefresh(); importRender();
}

// Recalcula movimentações (após trocar colunas ou destino), duplicatas e fatura sugerida.
function importRefresh() {
  if (IMP.kind === 'table' && IMP.map) IMP.txs = OrgParsers.mappingComplete(IMP.map) ? OrgParsers.extract(IMP.rows, IMP.map) : [];
  if (IMP.kind === 'table') IMP.balance = OrgParsers.lastBalance(IMP.txs);
  if (IMP.balance === null && IMP.balMode === 'file') IMP.balMode = 'keep';
  const keys = OrgParsers.txKeys(IMP.txs);
  const [dk, did] = IMP.dest.split(':');
  const existing = new Set(S.events.filter(e => e.imp && (dk === 'acc' ? e.accountId === did : e.cardId === did)).map(e => e.imp));
  const isCard = dk === 'card' || IMP.dest === 'new-card';
  const pos = IMP.txs.filter(t => t.amount > 0).length;
  IMP.purchasesPositive = pos >= IMP.txs.length - pos;
  IMP.items = IMP.txs.map((t, i) => {
    const title = cleanDesc(t.desc);
    const isPurchase = !isCard || (IMP.purchasesPositive ? t.amount > 0 : t.amount < 0);
    const type = isCard ? 'pagar' : t.amount < 0 ? 'pagar' : 'receber';
    const cat = guessCat(title, type) || guessCat(t.desc, type) || fallbackCat(kindOf(type));
    const dup = existing.has(keys[i]);
    return { ...t, i, key: keys[i], title, type, cat, dup, isPurchase, on: !dup && (isPurchase || !IMP.skipNeg) };
  });
  if (isCard && IMP.txs.length) {
    const maxDate = IMP.txs.reduce((a, t) => t.date > a ? t.date : a, IMP.txs[0].date);
    const card = dk === 'card' ? S.cards.find(c => c.id === did) : null;
    if (!IMP.fatYm) IMP.fatYm = card ? faturaYm(card, maxDate) : ymAdd(ymOf(maxDate), 1);
    if (IMP.fatPaid === null) IMP.fatPaid = IMP.fatYm < ymOf(todayStr());
  }
}

function importRender() {
  const it = IMP.items, sel = it.filter(x => x.on), [dk, did] = IMP.dest.split(':');
  const isCard = dk === 'card' || IMP.dest === 'new-card', isNew = IMP.dest.startsWith('new-');
  const acc = dk === 'acc' ? S.accounts.find(a => a.id === did) : null;
  const signed = sum(sel.map(x => x.amount)), inn = sum(sel.filter(x => x.amount > 0).map(x => x.amount)), out = sum(sel.filter(x => x.amount < 0).map(x => -x.amount));
  const dups = it.filter(x => x.dup).length, nonPurch = isCard ? it.filter(x => !x.isPurchase).length : 0;
  const colSel = (field, label) => `<label class="fl">${label}<select data-map="${field}"><option value="-1">—</option>${IMP.headers.map((h, i) => `<option value="${i}"${IMP.map[field] === i ? ' selected' : ''}>${esc(h)}${IMP.rows[0] ? ' · ' + esc(String(IMP.rows[0][i] ?? '').slice(0, 18)) : ''}</option>`).join('')}</select></label>`;
  const months = []; if (isCard && IMP.fatYm) for (let k = -3; k <= 3; k++) months.push(ymAdd(IMP.fatYm, k));
  const curBal = acc ? acc.balance : 0;
  const rows = it.slice(0, 250).map(x => `<label class="imp-row${x.on ? '' : ' off'}">
      <input type="checkbox" data-imp="${x.i}"${x.on ? ' checked' : ''}>
      <span class="imp-d num">${x.date.slice(8)}/${x.date.slice(5, 7)}</span>
      <span class="imp-t"><b>${esc(x.title)}</b><small>${x.dup ? '<em>já importada</em> · ' : ''}${isCard && !x.isPurchase ? '<em>pagamento ou estorno</em> · ' : ''}<i class="swatch" style="background:${catColor(catById(x.cat))}"></i> ${esc(catById(x.cat)?.name || 'Sem categoria')}</small></span>
      <span class="imp-v num ${x.amount > 0 && !isCard ? 'in' : 'out'}">${isCard ? '' : x.amount > 0 ? '+' : '−'}${brl(Math.abs(x.amount))}</span></label>`).join('');
  openSheet(`<h3>Importar extrato</h3>
    <div class="imp-file"><span>📄 <b>${esc(IMP.name)}</b> · ${IMP.txs.length} movimentações${IMP.kind === 'ofx' ? ' · OFX' : ''}</span><button type="button" class="btn ghost sm" data-act="import">Trocar</button></div>
    <div class="f">
      <label class="fl">Importar para<select id="imp-dest">
        ${S.accounts.length ? `<optgroup label="Contas">${S.accounts.map(a => `<option value="acc:${a.id}"${IMP.dest === 'acc:' + a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup>` : ''}
        ${S.cards.length ? `<optgroup label="Cartões">${S.cards.map(c => `<option value="card:${c.id}"${IMP.dest === 'card:' + c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Criar"><option value="new-acc"${IMP.dest === 'new-acc' ? ' selected' : ''}>+ Nova conta</option><option value="new-card"${IMP.dest === 'new-card' ? ' selected' : ''}>+ Novo cartão</option></optgroup>
      </select></label>
      ${isNew ? `<label class="fl">Nome da ${isCard ? 'cartão' : 'conta'}<input id="imp-newname" maxlength="40" value="${esc(IMP.newName)}"></label>`.replace('da cartão', 'do cartão') : ''}
      ${IMP.kind === 'table' ? `<details class="tips"${OrgParsers.mappingComplete(IMP.map) ? '' : ' open'}><summary>Colunas do arquivo ${OrgParsers.mappingComplete(IMP.map) ? '(reconhecidas)' : '<b class="out">(confira)</b>'}</summary>
        <div class="two">${colSel('date', 'Data')}${colSel('desc', 'Descrição')}</div>
        <div class="two">${colSel('amount', 'Valor')}${colSel('balance', 'Saldo (opcional)')}</div>
        <div class="two">${colSel('debit', 'Débito (se separado)')}${colSel('credit', 'Crédito (se separado)')}</div>
      </details>` : ''}
      ${isCard ? `
        <label class="fl">Essas compras são da fatura de<select id="imp-fat">${months.map(m => `<option value="${m}"${m === IMP.fatYm ? ' selected' : ''}>${cap(fmtMonth(m))}</option>`).join('')}</select></label>
        ${nonPurch ? `<label class="chk-line"><input type="checkbox" id="imp-skipneg"${IMP.skipNeg ? ' checked' : ''}> Ignorar pagamentos da fatura e estornos (${nonPurch})</label>` : ''}
        <label class="chk-line"><input type="checkbox" id="imp-fatpaid"${IMP.fatPaid ? ' checked' : ''}> Essa fatura já foi paga</label>`
      : `<div class="fl" style="font-size:.8rem;font-weight:700;color:var(--muted)">Saldo da conta
          <div class="radios">
            ${IMP.balance !== null ? `<label><input type="radio" name="imp-bal" value="file"${IMP.balMode === 'file' ? ' checked' : ''}> Usar o saldo do arquivo: <b class="num">${brl(IMP.balance)}</b></label>` : ''}
            <label><input type="radio" name="imp-bal" value="sum"${IMP.balMode === 'sum' ? ' checked' : ''}> Somar as movimentações ao saldo atual (<span class="num">${brl(curBal)} → ${brl(curBal + signed)}</span>)</label>
            <label><input type="radio" name="imp-bal" value="keep"${IMP.balMode === 'keep' ? ' checked' : ''}> Não alterar o saldo (<span class="num">${brl(curBal)}</span>)</label>
          </div></div>`}
    </div>
    <div class="imp-sum"><b>${sel.length}</b> de ${it.length} selecionadas${dups ? ` · ${dups} já importada${dups > 1 ? 's' : ''}` : ''}
      ${isCard ? ` · total <b class="num">${brl(Math.abs(signed))}</b>` : ` · <span class="num ${nz('in', inn)}">+${brl(inn)}</span> · <span class="num ${nz('out', out)}">−${brl(out)}</span>`}
      ${it.some(x => !x.dup) ? `<button type="button" class="btn ghost sm" data-act="imp-all">${sel.length === it.filter(x => !x.dup).length ? 'Desmarcar todas' : 'Marcar todas'}</button>` : ''}</div>
    ${it.length && it.every(x => x.dup) ? '<div class="empty" style="margin-bottom:8px">Tudo neste arquivo já foi importado para este destino.</div>' : ''}
    ${it.length ? `<div class="imp-list">${rows}</div>${it.length > 250 ? `<p class="sub">Mostrando 250 de ${it.length}; todas as marcadas serão importadas.</p>` : ''}` : `<div class="empty">Nenhuma movimentação encontrada. ${IMP.kind === 'table' ? 'Confira as colunas acima.' : ''}</div>`}
    <p class="hint" style="margin-top:8px">As categorias são sugeridas pelo nome. Depois você pode editar qualquer lançamento.</p>
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button type="button" class="btn primary" data-act="imp-go"${sel.length ? '' : ' disabled'}>Importar ${sel.length}</button></div>`);
  const panel = $('#sheet-panel');
  panel.querySelector('#imp-dest').addEventListener('change', e => { IMP.dest = e.target.value; IMP.fatYm = null; IMP.fatPaid = null; importRefresh(); importRender(); });
  panel.querySelector('#imp-newname')?.addEventListener('input', e => { IMP.newName = e.target.value; });
  panel.querySelectorAll('[data-map]').forEach(el => el.addEventListener('change', () => {
    IMP.map[el.dataset.map] = +el.value;
    if (el.dataset.map === 'amount' && +el.value >= 0) { IMP.map.debit = -1; IMP.map.credit = -1; }
    if ((el.dataset.map === 'debit' || el.dataset.map === 'credit') && +el.value >= 0) IMP.map.amount = -1;
    importRefresh(); importRender();
  }));
  panel.querySelector('#imp-fat')?.addEventListener('change', e => { IMP.fatYm = e.target.value; IMP.fatPaid = IMP.fatYm < ymOf(todayStr()); importRender(); });
  panel.querySelector('#imp-skipneg')?.addEventListener('change', e => { IMP.skipNeg = e.target.checked; IMP.items.forEach(x => { if (!x.isPurchase && !x.dup) x.on = !IMP.skipNeg; }); importRender(); });
  panel.querySelector('#imp-fatpaid')?.addEventListener('change', e => { IMP.fatPaid = e.target.checked; });
  panel.querySelectorAll('[name="imp-bal"]').forEach(el => el.addEventListener('change', () => { IMP.balMode = el.value; }));
  panel.querySelectorAll('[data-imp]').forEach(el => el.addEventListener('change', () => { IMP.items[+el.dataset.imp].on = el.checked; el.closest('.imp-row').classList.toggle('off', !el.checked); importSummaryOnly(); }));
}
// Atualiza só o resumo e o botão (sem redesenhar a lista, para não perder a rolagem).
function importSummaryOnly() {
  const n = IMP.items.filter(x => x.on).length, btn = $('#sheet-panel [data-act="imp-go"]');
  btn.textContent = `Importar ${n}`; btn.disabled = !n;
  const b = $('#sheet-panel .imp-sum b'); if (b) b.textContent = n;
}

function importApply() {
  const sel = IMP.items.filter(x => x.on); if (!sel.length) return;
  let [dk, did] = IMP.dest.split(':');
  const name = (IMP.newName || '').trim() || 'Importado';
  if (IMP.dest === 'new-acc') { did = uid(); dk = 'acc'; S.accounts.push({ id: did, name, type: 'Conta corrente', balance: 0, color: COLORS[S.accounts.length % COLORS.length] }); }
  if (IMP.dest === 'new-card') { did = uid(); dk = 'card'; S.cards.push({ id: did, name, limit: 0, closingDay: 1, dueDay: 10, color: COLORS[(S.cards.length + 2) % COLORS.length], openingInvoice: 0, openingYm: null, accountId: null }); }
  if (dk === 'acc') {
    const acc = S.accounts.find(a => a.id === did);
    for (const x of sel) {
      const id = uid(), amount = Math.abs(x.amount);
      S.events.push({ id, type: x.type, title: x.title, amount, date: x.date, repeat: 'none', accountId: did, categoryId: x.cat || undefined, imp: x.key, notes: x.title !== x.desc ? x.desc : undefined });
      S.done[`ev:${id}|${x.date}`] = { amount, accountId: did, imp: true, nobal: IMP.balMode !== 'sum' };
    }
    if (IMP.balMode === 'sum') adjust(did, sum(sel.map(x => x.amount)));
    if (IMP.balMode === 'file' && IMP.balance !== null) {
      const delta = Math.round((IMP.balance - acc.balance) * 100) / 100;
      if (delta) (S.adjusts ||= []).push({ id: uid(), accountId: did, date: todayStr(), delta });
      acc.balance = IMP.balance;
    }
    commit(`${sel.length} movimentações importadas`);
    accountSheet(acc);
  } else {
    const card = S.cards.find(c => c.id === did);
    for (const x of sel) {
      const amount = x.isPurchase ? Math.abs(x.amount) : -Math.abs(x.amount);
      S.events.push({ id: uid(), type: 'pagar', title: x.title, amount, date: x.date, repeat: 'none', cardId: did, fatYm: IMP.fatYm, categoryId: x.cat || undefined, imp: x.key, notes: x.title !== x.desc ? x.desc : undefined });
    }
    const fk = `card:${did}|${IMP.fatYm}`;
    if (IMP.fatPaid && !S.done[fk]) S.done[fk] = { amount: Math.round(sum(faturaItems(card, IMP.fatYm).map(i => i.amount)) * 100) / 100, accountId: null, imp: true, nobal: true };
    if (!IMP.fatPaid && S.done[fk]?.imp) delete S.done[fk];
    commit(`${sel.length} compras importadas`);
    if (IMP.dest === 'new-card') { formCard(card); toast('Complete o limite e as datas do cartão'); } else cardDetail(card);
  }
  IMP = null;
}

function settingsSheet() {
  openSheet(`<h3>Dados e backup</h3>
  <p class="muted" style="margin-top:-6px">Seus dados ficam só neste aparelho. Copie o backup de vez em quando e guarde em um lugar seguro (Notas, e-mail, Drive).</p>
  <div class="f">
    <label class="fl">Backup (JSON)<textarea id="bk-text" readonly style="min-height:110px;font-family:ui-monospace,monospace;font-size:12px">${esc(JSON.stringify(S))}</textarea></label>
    <div class="actions" style="justify-content:flex-start"><button type="button" class="btn primary" data-act="copy-backup">Copiar backup</button></div>
    <label class="fl">Restaurar backup<textarea id="bk-import" placeholder="Cole aqui o texto do backup" style="min-height:80px;font-family:ui-monospace,monospace;font-size:12px"></textarea></label>
    <div class="actions" style="justify-content:flex-start"><button type="button" class="btn" data-act="arm-import">Restaurar</button></div>
    <hr style="border:0;border-top:1px solid var(--line);width:100%">
    <div class="actions" style="justify-content:flex-start"><button type="button" class="btn danger" data-act="arm-wipe">Apagar tudo e começar do zero</button><button type="button" class="btn ghost" data-act="load-sample">Carregar exemplo</button></div>
  </div>`);
}

/* ───────────── 6. Eventos de UI ───────────── */
const armed = new WeakSet();
function twoStep(btn, label) { if (armed.has(btn)) return true; armed.add(btn); btn.classList.add('arm'); btn.textContent = label; setTimeout(() => { armed.delete(btn); btn.classList.remove('arm'); }, 4000); return false; }

document.addEventListener('click', ev => {
  const go = ev.target.closest('[data-go]');
  if (go) { UI.tab = go.dataset.go; render(); window.scrollTo(0, 0); return; }
  if (ev.target.id === 'sheet') { closeSheet(); return; }
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const { act, id, key, date } = b.dataset;
  switch (act) {
    case 'toggle': toggle(key); break;
    case 'open-occ': openOcc(key); break;
    case 'new-ev': formEvent(null, date || todayStr()); break;
    case 'add-menu': addMenu(); break;
    case 'add-pagar': case 'add-receber': case 'add-lembrete':
      formEvent({ type: act.slice(4), title: '', amount: 0, date: UI.tab === 'agenda' ? UI.sel : todayStr(), repeat: 'none', count: 2 }); break;
    case 'add-compra':
      if (!S.cards.length) { formCard(); toast('Cadastre um cartão primeiro'); break; }
      formEvent({ type: 'pagar', title: '', amount: 0, date: todayStr(), repeat: 'none', count: 2, cardId: S.cards[0].id }); $('#sheet-panel h3').textContent = 'Nova compra no cartão'; break;
    case 'new-acc': formAccount(); break;
    case 'new-card': formCard(); break;
    case 'new-debt': formDebt(); break;
    case 'edit-acc': formAccount(S.accounts.find(a => a.id === id)); break;
    case 'acc-detail': accountSheet(S.accounts.find(a => a.id === id)); break;
    case 'add-transfer': formTransfer(null, UI.tab === 'agenda' ? UI.sel : todayStr(), b.dataset.from || ''); break;
    case 'xf-swap': { const f = $('#f-xfer'), a = f.elements.fromId.value; f.elements.fromId.value = f.elements.toId.value; f.elements.toId.value = a; break; }
    case 'edit-card': formCard(S.cards.find(c => c.id === id)); break;
    case 'edit-debt': formDebt(S.debts.find(d => d.id === id)); break;
    case 'card-detail': cardDetail(S.cards.find(c => c.id === id)); break;
    case 'new-purchase': formEvent({ type: 'pagar', title: '', amount: 0, date: todayStr(), repeat: 'none', count: 2, cardId: id }); $('#sheet-panel h3').textContent = 'Nova compra'; break;
    case 'sel-day': UI.sel = date; render(); break;
    case 'month': UI.ym = ymAdd(UI.ym, +b.dataset.d); UI.sel = ymOf(todayStr()) === UI.ym ? todayStr() : UI.ym + '-01'; render(); break;
    case 'mode': UI.mode = b.dataset.m; render(); break;
    case 'overdue': overdueSheet(); break;
    case 'today': UI.ym = ymOf(todayStr()); UI.sel = todayStr(); render(); break;
    case 'close': closeSheet(); break;
    case 'settings': settingsSheet(); break;
    case 'profile': profileSheet(); break;
    case 'cats': catsSheet(); break;
    case 'import': importStart(); break;
    case 'imp-go': importApply(); break;
    case 'imp-all': { const all = IMP.items.filter(x => !x.dup); const on = all.every(x => x.on); all.forEach(x => { x.on = !on; }); importRender(); break; }
    case 'new-cat': formCat(null, b.dataset.kind); break;
    case 'edit-cat': formCat(catById(id)); break;
    case 'gkind': S.prefs.kind = b.dataset.v; UI.gsel = null; save(); render(); break;
    case 'gchart': S.prefs.chart = b.dataset.v; save(); render(); break;
    case 'gmonth': UI.gym = b.dataset.ym; UI.gsel = null; render(); break;
    case 'gtoday': UI.gym = UI.gend = ymOf(todayStr()); UI.gsel = null; render(); break;
    case 'gmonth-step': UI.gym = ymAdd(UI.gym, +b.dataset.d); UI.gsel = null; render(); break;
    case 'gsel': {
      ev.preventDefault(); // controla a abertura do detalhe pelo estado
      UI.gsel = UI.gsel === b.dataset.id ? null : b.dataset.id; render(); break;
    }
    case 'arm-delete': {
      const f = b.closest('form');
      if (twoStep(b, 'Toque de novo para excluir')) {
        if (!f.dataset.id) { closeSheet(); break; }
        doDelete(f.dataset.kind, f.dataset.id);
      }
      break;
    }
    case 'copy-backup': {
      const ta = $('#bk-text'); const txt = ta.value;
      const fallback = () => { ta.focus(); ta.select(); toast('Texto selecionado: copie manualmente'); };
      try { navigator.clipboard.writeText(txt).then(() => toast('Backup copiado'), fallback); } catch (e) { fallback(); }
      break;
    }
    case 'arm-import': {
      let data; try { data = JSON.parse($('#bk-import').value); } catch (e) { toast('Texto inválido: cole o backup completo'); break; }
      if (!data || !Array.isArray(data.accounts)) { toast('Esse texto não é um backup do Organizaê'); break; }
      if (twoStep(b, 'Toque de novo: substitui tudo')) { data.profile ||= S.profile; data.security = S.security; data.onboarded = true; S = data; commit('Backup restaurado'); }
      break;
    }
    case 'arm-wipe': if (twoStep(b, 'Toque de novo para apagar tudo')) { S = emptyData(); commit('Tudo apagado'); } break;
    case 'load-sample': S = sampleData(); commit('Exemplo carregado'); break;
    case 'clear-example': S = emptyData(); save(); render(); toast('Pronto! Comece cadastrando suas contas'); UI.tab = 'contas'; render(); break;
  }
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

/* ───────────── Tela de entrada, boas-vindas e bloqueio por biometria ─────────────
 * Biometria via WebAuthn (o padrão das "chaves de acesso"): no iPhone abre o Face ID/Touch ID,
 * no Android a digital ou o rosto; se falhar, o próprio sistema oferece a senha do celular.
 * Funciona só em HTTPS no endereço do app (ex.: GitHub Pages). Não criptografa os dados:
 * é uma trava de privacidade para quem pegar o celular desbloqueado. */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const BIO = isIOS ? 'Face ID' : 'biometria';
const BIO_O = isIOS ? 'o Face ID' : 'a biometria'; // com artigo, para as frases
const ICON_BIO = isIOS
  ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.4 1.2 3.6 1.2 5 0"/></svg>'
  : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 18.5A9 9 0 0 1 5 13a7 7 0 0 1 12.5-4.3M19 12.5c0 2.5-.4 4.6-1.2 6.5"/><path d="M8.6 20.5A11 11 0 0 1 8 13a4 4 0 0 1 8 0c0 1.2-.1 2.4-.3 3.5M12 13c0 3-.5 5.7-1.5 8M14.6 19.8c.3-.9.5-1.9.6-2.9"/></svg>';
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)), c => c.charCodeAt(0));

async function bioAvailable() {
  try { return !!(window.PublicKeyCredential && window.isSecureContext && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); }
  catch (e) { return false; }
}
async function bioEnroll() {
  const name = S.profile.name || 'Organizaê';
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Organizaê' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000, attestation: 'none' } });
  return b64u(cred.rawId);
}
async function bioVerify() {
  const a = await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64u(S.security.credId), transports: ['internal', 'hybrid'] }] } });
  // byte 32 do authenticatorData traz as flags; 0x04 = a pessoa foi verificada (biometria ou senha do celular)
  return !!(a && (new Uint8Array(a.response.authenticatorData)[32] & 0x04));
}
async function hashPin(pin, salt) { return b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin))); }

let booted = false, hiddenAt = 0, pinFails = 0, pinWaitUntil = 0;
const lockEl = () => $('#lock');
const brandSvg = () => $('.top .brand-mark')?.innerHTML || '';
function greeting() { const h = new Date().getHours(); return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }

function lockScreen(mode, extra = '') {
  const first = (S.profile.name || '').split(' ')[0];
  lockEl().innerHTML = `<div class="lock-in ${mode}">
    <div class="lock-brand"><span class="brand-mark">${brandSvg()}</span><span>Organiza<span class="brand-e">ê</span></span></div>
    <div class="lock-user">
      <div class="avatar xxl">${avatarHtml()}</div>
      <div class="lock-hello">${greeting()}${first ? `, <b>${esc(first)}</b>` : ''}</div>
      <div class="lock-sub">${mode === 'lock' ? 'Seu Organizaê está protegido' : 'Suas finanças, organizadas'}</div>
    </div>
    <div class="lock-actions">
      ${mode === 'lock' ? `
        <button class="btn primary lg" data-act="unlock">${ICON_BIO}<span>Desbloquear com ${BIO}</span></button>
        ${S.security.pinHash ? '<button class="btn ghost" data-act="unlock-pin">Usar o PIN do app</button>' : ''}
        <p class="lock-msg" id="lock-msg" role="status"></p>
        <button class="linkish" data-act="lock-help">Não consegue entrar?</button>`
      : '<button class="btn primary lg" data-act="enter"><span>Entrar</span></button>'}
      ${extra}
    </div></div>`;
  lockEl().hidden = false; lockEl().classList.remove('out');
  document.body.classList.add('locked');
}
function unlockDone() {
  const el = lockEl();
  el.classList.add('out');
  document.body.classList.remove('locked');
  setTimeout(() => { el.hidden = true; el.innerHTML = ''; el.classList.remove('out'); }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
  if (!booted) { booted = true; render(); }
}
const lockMsg = t => { const m = $('#lock-msg'); if (m) m.textContent = t; };

async function tryUnlock(auto) {
  if (!S.security.credId || !(await bioAvailable())) {
    if (S.security.pinHash) { pinScreen(); return; }
    // biometria cadastrada em outro aparelho (backup restaurado) ou indisponível: sem como verificar aqui
    if (!auto) lockMsg('A biometria não está disponível neste navegador. Use o app instalado pelo seu endereço (HTTPS).');
    return;
  }
  try { if (await bioVerify()) unlockDone(); else lockMsg('Não foi possível confirmar. Tente de novo.'); }
  catch (e) { if (!auto) lockMsg(e.name === 'NotAllowedError' ? 'Desbloqueio cancelado. Toque para tentar de novo.' : 'Não foi possível usar a biometria agora. Tente de novo' + (S.security.pinHash ? ' ou use o PIN.' : '.')); }
}

function pinScreen() {
  lockScreen('lock', `<form class="pin-form" id="pin-form" autocomplete="off">
      <label class="fl" for="pin-in">PIN do app</label>
      <input id="pin-in" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="••••" autocomplete="off">
      <button class="btn primary">Entrar com PIN</button></form>`);
  $('#lock .lock-actions [data-act="unlock-pin"]')?.remove();
  const f = $('#pin-form'); $('#pin-in').focus();
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (Date.now() < pinWaitUntil) { lockMsg(`Muitas tentativas. Aguarde ${Math.ceil((pinWaitUntil - Date.now()) / 1000)} s.`); return; }
    if (await hashPin($('#pin-in').value, S.security.pinSalt) === S.security.pinHash) { pinFails = 0; unlockDone(); return; }
    pinFails++; $('#pin-in').value = '';
    if (pinFails >= 5) { pinWaitUntil = Date.now() + 30000; pinFails = 0; lockMsg('PIN incorreto 5 vezes. Aguarde 30 segundos.'); }
    else lockMsg('PIN incorreto.');
  });
}

function lockHelp() {
  lockScreen('lock', `<div class="lock-help">
    <p>O desbloqueio usa ${BIO_O} ou a senha do celular${S.security.pinHash ? ', ou o PIN do app' : ''}.</p>
    <p>Se você trocou de celular ou restaurou um backup, a biometria antiga não vale aqui. Nesse caso, apague os dados deste aparelho e restaure o seu backup depois.</p>
    <button class="btn danger" data-act="lock-wipe">Apagar dados deste aparelho</button></div>`);
}

/* Boas-vindas (primeiro acesso): nome e foto → proteger com biometria → começar */
const OB = { photo: '' };
async function onboarding(step = 1) {
  const brand = `<div class="lock-brand"><span class="brand-mark">${brandSvg()}</span><span>Organiza<span class="brand-e">ê</span></span></div>`;
  const dots = `<div class="ob-dots" aria-label="Etapa ${step} de 3">${[1, 2, 3].map(n => `<i class="${n === step ? 'on' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (step === 1) body = `
    <h1 class="ob-title">Boas-vindas ao Organizaê</h1>
    <p class="ob-sub">Contas, cartões, dívidas e uma agenda de pagamentos, tudo guardado no seu celular.</p>
    <label class="ob-photo" for="ob-file"><span class="avatar xxl" id="ob-avatar">${avatarHtml({ ...S.profile, photo: OB.photo })}</span><span class="ob-photo-l">${OB.photo ? 'Trocar foto' : 'Adicionar foto'}</span></label>
    <input id="ob-file" type="file" accept="image/*" hidden>
    <form id="ob-form" class="f ob-form" autocomplete="off"><label class="fl">Como quer ser chamado?<input id="ob-name" name="name" maxlength="40" value="${esc(S.profile.name)}" placeholder="Seu nome"></label>
    <button class="btn primary lg">Continuar</button></form>`;
  if (step === 2) {
    const ok = await bioAvailable();
    body = `<div class="ob-icon">${ICON_BIO}</div>
      <h1 class="ob-title">Proteger com ${BIO}?</h1>
      <p class="ob-sub">${ok ? `Toda vez que abrir o app, ele pede ${BIO_O}. Se não reconhecer, o celular oferece a senha de desbloqueio.` : 'Este navegador não oferece biometria para apps da web. No app instalado pelo seu endereço (HTTPS) ela funciona, e você pode ativar depois em Perfil → Segurança.'}</p>
      ${ok ? `<button class="btn primary lg" data-act="ob-bio">${ICON_BIO}<span>Ativar ${BIO}</span></button>` : ''}
      <button class="btn ${ok ? 'ghost' : 'primary lg'}" data-act="ob-step" data-step="3">${ok ? 'Agora não' : 'Continuar'}</button>
      <p class="lock-msg" id="lock-msg" role="status"></p>`;
  }
  if (step === 3) body = `
    <h1 class="ob-title">Como quer começar?</h1>
    <p class="ob-sub">Você pode explorar com dados de exemplo e limpar quando quiser.</p>
    <button class="btn primary lg" data-act="ob-finish" data-mode="empty"><span>Começar do zero</span></button>
    <button class="btn" data-act="ob-finish" data-mode="sample">Ver com dados de exemplo</button>`;
  lockEl().innerHTML = `<div class="lock-in ob">${brand}<div class="ob-body">${body}</div>${dots}</div>`;
  lockEl().hidden = false; document.body.classList.add('locked');
  if (step === 1) {
    $('#ob-file').addEventListener('change', async ev => { const f = ev.target.files[0]; if (!f) return; try { OB.photo = await shrinkPhoto(f); $('#ob-avatar').innerHTML = avatarHtml({ ...S.profile, name: $('#ob-name').value, photo: OB.photo }); $('.ob-photo-l').textContent = 'Trocar foto'; } catch (e) { toast('Não consegui abrir essa imagem'); } });
    $('#ob-name').addEventListener('input', ev => { if (!OB.photo) $('#ob-avatar').innerHTML = avatarHtml({ name: ev.target.value, photo: '' }); });
    $('#ob-form').addEventListener('submit', ev => { ev.preventDefault(); S.profile.name = $('#ob-name').value.trim(); if (OB.photo) S.profile.photo = OB.photo; save(); onboarding(2); });
  }
}

async function enableBio(fromOnboarding) {
  try {
    S.security.credId = await bioEnroll(); S.security.enabled = true; save();
    toast(isIOS ? 'Face ID ativado' : 'Biometria ativada');
    if (fromOnboarding) onboarding(3); else securitySheet();
  } catch (e) {
    const msg = e.name === 'NotAllowedError' ? 'Ativação cancelada.' : `Não foi possível ativar aqui. Use o app instalado pelo seu endereço (HTTPS).`;
    if (fromOnboarding) lockMsg(msg); else toast(msg);
  }
}

async function securitySheet() {
  const ok = await bioAvailable(), sec = S.security;
  openSheet(`<h3>Segurança e bloqueio</h3>
    <div class="sec-row"><span class="sec-ic">${ICON_BIO}</span><span class="sec-t"><b>Bloquear com ${BIO}</b><small>${ok ? (sec.enabled ? 'Ativado neste aparelho' : 'Pede ' + BIO_O + ' (ou a senha do celular) ao abrir') : 'Indisponível neste navegador. Funciona no app instalado (HTTPS).'}</small></span>
      ${sec.enabled ? '<button class="btn sm" data-act="sec-off">Desativar</button>' : `<button class="btn sm primary" data-act="sec-on"${ok ? '' : ' disabled'}>Ativar</button>`}</div>
    <form class="f" autocomplete="off" style="margin-top:14px">
      <label class="fl">Bloquear de novo quando sair do app por<select id="sec-after">${[[0, 'Imediatamente'], [60, '1 minuto'], [300, '5 minutos'], [900, '15 minutos']].map(([v, l]) => `<option value="${v}"${sec.lockAfter === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="sec-row"><span class="sec-t"><b>PIN do app</b><small>${sec.pinHash ? 'Definido. Serve de alternativa se a biometria não estiver disponível.' : 'Opcional: alternativa para quando a biometria não estiver disponível.'}</small></span>
        <button type="button" class="btn sm" data-act="sec-pin">${sec.pinHash ? 'Alterar' : 'Definir'}</button>${sec.pinHash ? '<button type="button" class="btn sm ghost" data-act="sec-pin-off">Remover</button>' : ''}</div>
      <div id="sec-pin-box" hidden>
        <div class="two"><label class="fl">Novo PIN (4 a 6 números)<input id="sec-pin1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6"></label>
        <label class="fl">Repita o PIN<input id="sec-pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6"></label></div>
        <button type="button" class="btn primary sm" data-act="sec-pin-save">Salvar PIN</button>
      </div>
      <p class="hint">O bloqueio impede que outra pessoa abra o app no seu celular. Os dados continuam guardados só neste aparelho; mantenha um backup em dia.</p>
      <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button><button type="button" class="btn" data-act="sec-test"${sec.enabled ? '' : ' hidden'}>Testar bloqueio</button></div>
    </form>`);
  $('#sec-after').addEventListener('change', e => { S.security.lockAfter = +e.target.value; save(); toast('Preferência salva'); });
}

document.addEventListener('click', async ev => {
  if (ev.target.closest('.lock-in.splash') && !booted) { unlockDone(); return; } // toque pula a tela de entrada
  const b = ev.target.closest('[data-act]'); if (!b) return;
  switch (b.dataset.act) {
    case 'unlock': lockMsg(''); tryUnlock(false); break;
    case 'unlock-pin': pinScreen(); break;
    case 'lock-help': lockHelp(); break;
    case 'lock-wipe': if (twoStep(b, 'Toque de novo: apaga tudo deste aparelho')) { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); } break;
    case 'enter': unlockDone(); break;
    case 'ob-step': onboarding(+b.dataset.step); break;
    case 'ob-bio': enableBio(true); break;
    case 'ob-finish': {
      const prof = S.profile, sec = S.security;
      S = b.dataset.mode === 'sample' ? sampleData() : emptyData();
      S.profile = prof; S.security = sec; S.onboarded = true; S.categories ||= defaultCategories(); S.prefs ||= { chart: 'pie', kind: 'gasto' };
      save(); if (b.dataset.mode === 'empty') UI.tab = 'contas';
      unlockDone(); if (b.dataset.mode === 'empty') toast('Comece cadastrando seus bancos');
      break;
    }
    case 'security': securitySheet(); break;
    case 'sec-on': enableBio(false); break;
    case 'sec-off': S.security.enabled = false; S.security.credId = ''; save(); toast('Bloqueio desativado'); securitySheet(); break;
    case 'sec-test': closeSheet(); lockScreen('lock'); tryUnlock(false); break;
    case 'sec-pin': $('#sec-pin-box').hidden = false; $('#sec-pin1').focus(); break;
    case 'sec-pin-off': S.security.pinHash = ''; S.security.pinSalt = ''; save(); toast('PIN removido'); securitySheet(); break;
    case 'sec-pin-save': {
      const p1 = $('#sec-pin1').value, p2 = $('#sec-pin2').value;
      if (!/^\d{4,6}$/.test(p1)) { toast('Use de 4 a 6 números'); break; }
      if (p1 !== p2) { toast('Os PINs não são iguais'); break; }
      S.security.pinSalt = uid() + uid(); S.security.pinHash = await hashPin(p1, S.security.pinSalt); save(); toast('PIN salvo'); securitySheet(); break;
    }
  }
});

// Bloqueia de novo quando o app volta do segundo plano depois do tempo escolhido.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.security.enabled && booted && lockEl().hidden && Date.now() - hiddenAt >= S.security.lockAfter * 1000) { closeSheet(); lockScreen('lock'); tryUnlock(true); }
});

function boot() {
  applyTheme();
  if (!S.onboarded) { onboarding(1); return; }
  if (S.security.enabled) { lockScreen('lock'); tryUnlock(true); return; }
  // sem bloqueio: tela de entrada rápida (toque em qualquer lugar para pular)
  lockScreen('splash');
  setTimeout(() => { if (!booted) unlockDone(); }, 1400);
}
boot();

// PWA offline: registra o service worker só quando hospedado (GitHub Pages, Netlify...).
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude|anthropic/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
