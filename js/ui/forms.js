/* Formulários de lançamentos, contas, cartões, dívidas, metas, orçamento e categorias. */
import { ACC_TYPES, CASH, COLORS, S } from '../state.js';
import {
  accountById,
  averageSpending,
  cardById,
  cashAccount,
  cardUsed,
  catById,
  debtById,
  deleteItem,
  endSeries,
  eventById,
  fallbackCat,
  faturaItems,
  faturaPaid,
  goalStatus,
  guessCat,
  kindOf,
  movements,
  openFaturaYm,
  resolveAccount,
  settleEvent,
  splitSeries,
  updateEvent,
} from '../engine.js';
import {
  $,
  brl,
  cap,
  cents,
  dateIn,
  dayOf,
  esc,
  fmtDay,
  fmtMonth,
  ifValue,
  moneyIn,
  monthName,
  monthShort,
  parseMoney,
  percent,
  sum,
  todayStr,
  uid,
  ymAdd,
  ymOf,
} from '../util.js';
import { accrue, businessDaysAhead, earnings, estimate, yieldLabel } from '../yield.js';
import { icon } from './icons.js';
import { UI, catColor, commit, meter, openSheet, registerActions, segRadio, swatch, tag, toast, twoStep } from './shell.js';

/* ── Peças ── */
const option = (value, text, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(text)}</option>`;
export const accOptions = (sel, none) =>
  (none ? option('', none, !sel) : '') + S.accounts.map(a => option(a.id, a.name, a.id === sel)).join('');
/** Dinheiro vivo como opção, enquanto não houver uma conta do tipo Carteira (que já aparece na lista). */
export const cashOption = (sel, prefix = '') => (cashAccount() ? '' : option(prefix + CASH, 'Dinheiro em mãos', sel === CASH));
const catOptions = (kind, sel) =>
  S.categories
    .filter(c => c.kind === kind)
    .map(c => option(c.id, c.name, c.id === sel))
    .join('');
const colorPicker = (sel, name = 'color', options = COLORS.map(c => [c, c])) =>
  `<div class="colors" role="radiogroup" aria-label="Cor">${options
    .map(
      ([v, css], i) =>
        `<label><input type="radio" name="${name}" value="${v}"${String(sel) === String(v) ? ' checked' : ''} aria-label="Cor ${i + 1}"><span style="background:${css}"></span></label>`,
    )
    .join('')}</div>`;
const formActions = (kind, id, extra = '') =>
  `<div class="actions">${id ? `<button type="button" class="btn danger" data-act="delete" data-kind="${kind}" data-id="${id}">Excluir</button>` : ''}${extra}<span class="spacer"></span><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Salvar</button></div>`;
const newColor = list => COLORS[list.length % COLORS.length];

/** Série mensal aberta a partir de um mês depois do início: pergunta o alcance da edição. */
const laterInSeries = (e, occDate) => e?.id && e.repeat === 'monthly' && occDate && ymOf(occDate) > ymOf(e.date);
const scopeField = ym =>
  `<div class="fl">Aplicar em${segRadio(
    'Alcance da alteração',
    'scope',
    [
      ['next', `De ${monthName(ym)} em diante`],
      ['all', 'Toda a série'],
    ],
    'next',
  )}</div>`;
const endButton = ym =>
  `<button type="button" class="btn danger" data-act="end-series" data-ym="${ym}">Encerrar em ${monthName(ym)}</button>`;
function saveEvent(old, obj, d, occDate) {
  if (!old) {
    S.events.push(obj);
    return;
  }
  if (d.scope === 'next') splitSeries(old, obj, ymOf(occDate));
  else if (d.scope === 'all') updateEvent(old, { ...obj, date: dateIn(ymOf(old.date), dayOf(obj.date)) });
  else updateEvent(old, obj);
}

/* ── Lançamento ── */
/** `e` pode ser um lançamento existente (com id) ou um rascunho para preencher os campos. */
export function formEvent(e = null, { occDate = null, title = null, settled = null } = {}) {
  const v = { type: 'pagar', title: '', amount: 0, date: todayStr(), repeat: 'none', ...e };
  const old = v.id ? e : null,
    later = laterInSeries(old, occDate);
  const src = v.cardId ? `card:${v.cardId}` : v.accountId ? `acc:${v.accountId}` : '';
  const srcOptions =
    option('', 'Escolher depois', !src) +
    `<optgroup label="Contas">${S.accounts.map(a => option(`acc:${a.id}`, a.name, src === `acc:${a.id}`)).join('')}${cashOption(v.accountId, 'acc:')}</optgroup>` +
    (S.cards.length
      ? `<optgroup label="Cartões (vai para a fatura)" data-cards>${S.cards.map(c => option(`card:${c.id}`, c.name, src === `card:${c.id}`)).join('')}</optgroup>`
      : '');
  const panel = openSheet(
    `<h2>${title || (old ? 'Editar lançamento' : 'Novo lançamento')}</h2>
  <form class="f" autocomplete="off">
    ${segRadio(
      'Tipo',
      'type',
      [
        ['pagar', 'Pagar'],
        ['receber', 'Receber'],
        ['lembrete', 'Lembrete'],
      ],
      v.type,
    )}
    <label class="fl">Descrição<input id="ev-title" name="title" required maxlength="80" value="${esc(v.title)}" placeholder="Ex.: Aluguel, salário, dentista"></label>
    <div class="two">
      <label class="fl" data-money><span data-amount-label>Valor</span><input id="ev-amount" name="amount" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.amount)}"></label>
      <label class="fl">Data<input id="ev-date" type="date" name="date" required value="${later ? occDate : v.date}"></label>
    </div>
    <div class="two">
      <label class="fl" data-money><span data-src-label>Pagar com</span><select id="ev-src" name="src">${srcOptions}</select></label>
      <label class="fl" data-money>Categoria<select id="ev-cat" name="categoryId"></select></label>
    </div>
    <div class="two">
      <label class="fl">Repetição<select id="ev-repeat" name="repeat">${option('none', 'Não repete', v.repeat === 'none')}${option('monthly', 'Todo mês', v.repeat === 'monthly')}${option('installments', 'Parcelado', v.repeat === 'installments')}</select></label>
      <label class="fl" data-count>Nº de parcelas<input id="ev-count" type="number" name="count" min="2" max="120" value="${v.count || 2}"></label>
      <label class="fl" data-end>Termina em (opcional)<input id="ev-end" type="month" name="endYm" value="${v.endYm || ''}"></label>
    </div>
    <label class="check" data-settled><input type="checkbox" name="settled"><span data-settled-label></span></label>
    <p class="hint" data-hint></p>
    ${later ? scopeField(ymOf(occDate)) : ''}
    <label class="fl">Observação<textarea id="ev-notes" name="notes" maxlength="300">${esc(v.notes || '')}</textarea></label>
    ${formActions('event', old?.id, later ? endButton(ymOf(occDate)) : '')}
  </form>`,
    {
      onSubmit: d => {
        const reminder = d.type === 'lembrete',
          [place, placeId] = (d.src || '').split(':');
        const cardId = d.type === 'pagar' && place === 'card' ? placeId : null;
        const obj = {
          ...old,
          id: old?.id || uid(),
          type: d.type,
          title: d.title.trim(),
          amount: reminder ? 0 : parseMoney(d.amount),
          date: d.date,
          repeat: d.repeat,
          count: d.repeat === 'installments' ? Math.max(2, Number(d.count) || 2) : undefined,
          endYm: (d.repeat === 'monthly' && d.endYm) || undefined,
          accountId: !reminder && place === 'acc' ? placeId : null,
          cardId,
          // Compra importada continua na fatura de origem enquanto estiver no mesmo cartão.
          fatYm: old?.fatYm && cardId === old.cardId && d.repeat === 'none' ? old.fatYm : undefined,
          categoryId: (!reminder && d.categoryId) || undefined,
          notes: d.notes.trim() || undefined,
        };
        if (!reminder && !obj.amount) {
          toast('Informe um valor');
          return;
        }
        const settling = !old && d.settled && !f.querySelector('[data-settled]').hidden;
        if (settling && obj.type === 'receber' && !obj.accountId) {
          toast('Escolha onde o dinheiro entrou');
          el.src.focus();
          return;
        }
        obj.accountId = resolveAccount(obj.accountId);
        saveEvent(old, obj, d, occDate);
        if (settling) settleEvent(obj);
        commit(old ? 'Lançamento atualizado' : 'Lançamento salvo');
      },
    },
  );

  const f = panel.querySelector('form'),
    el = f.elements;
  if (old) panel.dataset.edit = old.id;
  let srcTouched = !!old || !!src,
    catTouched = !!v.categoryId,
    settledTouched = settled !== null,
    catKind = null;
  if (settledTouched) el.settled.checked = settled;
  const suggestCat = () => {
    el.categoryId.value = guessCat(el.title.value, el.type.value) || fallbackCat(catKind);
  };
  const sync = () => {
    const type = el.type.value,
      repeat = el.repeat.value,
      receiving = type === 'receber';
    f.querySelectorAll('[data-money]').forEach(x => {
      x.hidden = type === 'lembrete';
    });
    f.querySelector('[data-count]').hidden = repeat !== 'installments';
    f.querySelector('[data-end]').hidden = repeat !== 'monthly';
    f.querySelector('[data-amount-label]').textContent = repeat === 'installments' ? 'Valor da parcela' : 'Valor';
    f.querySelector('[data-src-label]').textContent = receiving ? 'Receber em' : 'Pagar com';
    const cards = f.querySelector('[data-cards]');
    if (cards) {
      cards.hidden = cards.disabled = type !== 'pagar';
      if (type !== 'pagar' && el.src.value.startsWith('card:')) el.src.value = '';
    }
    // Recebimento novo começa em "Dinheiro em mãos", para nenhum valor ficar sem lugar.
    if (!srcTouched) el.src.value = receiving ? `acc:${cashAccount()?.id || CASH}` : '';
    const onCard = el.src.value.startsWith('card:');
    const hint = onCard
      ? 'Compras no cartão entram na fatura, de acordo com o dia de fechamento.'
      : type !== 'lembrete' && !el.src.value
        ? receiving
          ? 'Entra na previsão. Ao receber, você escolhe a conta. Se for em espécie, use uma conta de dinheiro.'
          : 'Sem conta, o app pergunta de onde saiu quando você marcar como pago.'
        : '';
    f.querySelector('[data-hint]').textContent = hint;
    f.querySelector('[data-hint]').hidden = !hint;
    f.querySelector('[data-settled]').hidden = !!old || onCard || type === 'lembrete' || repeat !== 'none' || el.date.value > todayStr();
    f.querySelector('[data-settled-label]').textContent = receiving
      ? 'Já recebi (entra no saldo da conta)'
      : 'Já paguei (sai do saldo da conta)';
    if (!settledTouched) el.settled.checked = el.date.value < todayStr();
    // Categorias conforme o tipo, sugeridas pelo nome até a pessoa escolher.
    if (catKind !== kindOf(type)) {
      catKind = kindOf(type);
      el.categoryId.innerHTML = catOptions(catKind, v.categoryId);
      if (catById(v.categoryId)?.kind !== catKind) suggestCat();
    }
  };
  el.title.addEventListener('input', () => {
    if (!catTouched) suggestCat();
  });
  f.addEventListener('change', ev => {
    if (ev.target === el.src) srcTouched = true;
    if (ev.target === el.categoryId) catTouched = true;
    if (ev.target === el.settled) settledTouched = true;
    sync();
  });
  sync();
}

/* ── Transferência ── */
export function formTransfer(e = null, { occDate = null, date = todayStr(), fromId = null } = {}) {
  if (S.accounts.length < 2) {
    formAccount();
    toast('Cadastre pelo menos duas contas para transferir');
    return;
  }
  const old = e?.id ? e : null,
    later = laterInSeries(old, occDate);
  const from = fromId || S.accounts[0].id;
  const v = e || { title: '', amount: 0, date, repeat: 'none', fromId: from, toId: S.accounts.find(a => a.id !== from).id };
  const accounts = sel => S.accounts.map(a => option(a.id, `${a.name} (${brl(a.balance)})`, a.id === sel)).join('');
  const panel = openSheet(
    `<h2>${old ? 'Editar transferência' : 'Transferir entre contas'}</h2>
  <form class="f" autocomplete="off">
    <div class="xf"><label class="fl">De<select id="xf-from" name="fromId">${accounts(v.fromId)}</select></label>
    <button type="button" class="icon-btn" data-act="xf-swap" aria-label="Inverter origem e destino">${icon('swap')}</button>
    <label class="fl">Para<select id="xf-to" name="toId">${accounts(v.toId)}</select></label></div>
    <div class="two">
      <label class="fl">Valor<input id="xf-amount" name="amount" inputmode="decimal" required placeholder="0,00" value="${moneyIn(v.amount)}"></label>
      <label class="fl">Data<input id="xf-date" type="date" name="date" required value="${later ? occDate : v.date}"></label>
    </div>
    <div class="two">
      <label class="fl">Repetição<select id="xf-repeat" name="repeat">${option('none', 'Não repete', v.repeat !== 'monthly')}${option('monthly', 'Todo mês', v.repeat === 'monthly')}</select></label>
      <label class="fl" data-end>Termina em (opcional)<input id="xf-end" type="month" name="endYm" value="${v.endYm || ''}"></label>
    </div>
    <label class="fl">Descrição<input id="xf-title" name="title" maxlength="60" value="${esc(v.title)}" placeholder="Ex.: Guardar na poupança, saque"></label>
    ${later ? scopeField(ymOf(occDate)) : ''}
    <p class="hint">Com data de hoje ou passada, os saldos mudam na hora. Com data futura, fica na agenda até você confirmar. Transferências não contam como gasto nem receita.</p>
    ${formActions('event', old?.id, later ? endButton(ymOf(occDate)) : '')}
  </form>`,
    {
      onSubmit: d => {
        const amount = parseMoney(d.amount),
          t = todayStr();
        if (d.fromId === d.toId) {
          toast('Escolha contas diferentes');
          return;
        }
        if (!amount) {
          toast('Informe um valor');
          return;
        }
        const obj = {
          ...old,
          id: old?.id || uid(),
          type: 'transferir',
          title: d.title.trim() || 'Transferência',
          amount,
          date: d.date,
          repeat: d.repeat,
          endYm: (d.repeat === 'monthly' && d.endYm) || undefined,
          fromId: d.fromId,
          toId: d.toId,
        };
        saveEvent(old, obj, d, occDate);
        const settled = S.done[`ev:${obj.id}|${obj.date}`];
        if (!settled && obj.date <= t && (!old || obj.repeat === 'none')) settleEvent(obj);
        commit(old ? 'Transferência atualizada' : obj.date <= t ? 'Transferência feita' : 'Transferência agendada');
      },
    },
  );
  if (old) panel.dataset.edit = old.id;
  const f = panel.querySelector('form'),
    sync = () => {
      f.querySelector('[data-end]').hidden = f.elements.repeat.value !== 'monthly';
    };
  f.addEventListener('change', sync);
  sync();
}

/* ── Conta e extrato ── */
/** `preset` preenche uma conta nova (ex.: um cofrinho). */
export function formAccount(a = null, preset = {}) {
  const v = a || { name: '', type: ACC_TYPES[0], balance: 0, color: newColor(S.accounts), yield: null, ...preset };
  const y = v.yield,
    percentIn = n => String(n).replace('.', ',');
  const panel = openSheet(
    `<h2>${a ? 'Editar conta' : v.type === 'Cofrinho' ? 'Novo cofrinho' : 'Nova conta'}</h2>
  <form class="f" autocomplete="off">
    <label class="fl">Nome<input id="acc-name" name="name" required maxlength="40" value="${esc(v.name)}" placeholder="Ex.: Nubank, Caixa, cofrinho da viagem"></label>
    <div class="two">
      <label class="fl">Tipo<select id="acc-type" name="type">${ACC_TYPES.map(t => option(t, t, t === v.type)).join('')}</select></label>
      <label class="fl">Saldo atual<input id="acc-balance" name="balance" inputmode="text" placeholder="0,00" value="${moneyIn(v.balance)}"></label>
    </div>
    <div class="yield" data-yield>
      <div class="two">
        <label class="fl">Rendimento<select id="acc-mode" name="mode">${option('', 'Não rende', !y)}${option('cdi', '% do CDI', y?.mode === 'cdi')}${option('fixed', 'Taxa fixa ao ano', y?.mode === 'fixed')}</select></label>
        <label class="fl" data-rate><span data-rate-label></span><input id="acc-rate" name="rate" inputmode="decimal" value="${percentIn(y?.rate || 100)}"></label>
      </div>
      <label class="fl" data-cdi>CDI hoje (% ao ano)<input id="acc-cdi" name="cdi" inputmode="decimal" value="${percentIn(S.cdi.rate)}"></label>
      <p class="hint" data-cdi>Conferido em ${fmtDay(S.cdi.at)} de ${S.cdi.at.slice(0, 4)}. A taxa muda poucas vezes por ano; ao atualizar aqui, vale para todas as contas, de hoje em diante.</p>
      <p class="yield-preview" data-preview aria-live="polite"></p>
    </div>
    <p class="hint">Para saldo negativo, comece com “-”. Nenhum dado bancário é pedido.</p>
    ${colorPicker(v.color)}
    ${formActions('account', a?.id)}
  </form>`,
    {
      onSubmit: d => {
        const { mode, rate, cdi } = readYield();
        if (mode && (rate <= 0 || (mode === 'cdi' && cdi <= 0))) {
          toast('Informe a taxa de rendimento');
          return;
        }
        S.accounts.forEach(x => accrue(x)); // fecha o que já rendeu com as taxas antigas
        if (mode === 'cdi' && cdi !== S.cdi.rate) S.cdi = { rate: cdi, at: todayStr() };
        const data = { name: d.name.trim(), type: d.type, balance: parseMoney(d.balance), color: d.color };
        data.yield = mode ? { mode, rate, last: todayStr(), frac: (a && a.yield?.frac) || 0 } : null;
        if (a) {
          // Só é ajuste se a pessoa mexeu no campo de saldo.
          if (data.balance === cents(v0)) data.balance = a.balance;
          const delta = cents(data.balance - a.balance);
          if (delta) S.adjusts.push({ id: uid(), accountId: a.id, date: todayStr(), delta });
          Object.assign(a, data);
        } else S.accounts.push({ id: uid(), ...data });
        commit(a ? 'Conta atualizada' : 'Conta criada');
      },
    },
  );
  const v0 = v.balance,
    f = panel.querySelector('form'),
    el = f.elements;
  const readYield = () => ({
    mode: el.type.value === 'Carteira' ? '' : el.mode.value,
    rate: parseMoney(el.rate.value),
    cdi: parseMoney(el.cdi.value),
  });
  const sync = () => {
    const { mode, rate, cdi } = readYield(),
      preview = f.querySelector('[data-preview]');
    f.querySelector('[data-yield]').hidden = el.type.value === 'Carteira';
    f.querySelector('[data-rate]').hidden = !mode;
    f.querySelector('[data-rate-label]').textContent = mode === 'fixed' ? 'Taxa (% ao ano)' : '% do CDI';
    f.querySelectorAll('[data-cdi]').forEach(x => {
      x.hidden = mode !== 'cdi';
    });
    const balance = parseMoney(el.balance.value),
      y = { mode, rate };
    preview.hidden = !mode || balance <= 0 || rate <= 0 || (mode === 'cdi' && cdi <= 0);
    if (!preview.hidden)
      preview.innerHTML = `Rende cerca de <b class="num">${brl(estimate(balance, y, 1, cdi))}</b> por dia útil e <b class="num">${brl(estimate(balance, y, businessDaysAhead(), cdi))}</b> em um mês, antes do imposto.`;
  };
  el.type.addEventListener('change', () => {
    if (el.type.value === 'Cofrinho' && !el.mode.value) el.mode.value = 'cdi';
  });
  el.mode.addEventListener('change', () => {
    if (el.mode.value === 'fixed' && parseMoney(el.rate.value) >= 50) el.rate.value = '';
    if (el.mode.value === 'cdi' && !el.rate.value) el.rate.value = '100';
  });
  f.addEventListener('input', sync);
  f.addEventListener('change', sync);
  sync();
}
function yieldPanel(a) {
  if (!a.yield) return '';
  const { month, total } = earnings(a.id),
    { last } = a.yield;
  return `<dl class="totals"><div><dt>Rendeu no mês</dt><dd class="num ${ifValue('in', month)}">+${brl(month)}</dd></div><div><dt>Rendeu no total</dt><dd class="num ${ifValue('in', total)}">+${brl(total)}</dd></div><div><dt>Próximo mês</dt><dd class="num">≈ ${brl(estimate(a.balance, a.yield, businessDaysAhead(last)))}</dd></div></dl>
    <p class="hint">Valores antes do imposto. ${total ? `Num resgate, o Imposto de Renda pode levar até ${brl(total * 0.225)} do que rendeu. ` : 'Num resgate, o Imposto de Renda leva de 15% a 22,5% do que rendeu. '}Antes de 30 dias também há IOF. LCI e LCA são isentas. É uma estimativa: o valor do banco pode variar em centavos.</p>`;
}
export function accountSheet(a) {
  const byMonth = new Map();
  for (const m of movements(a.id).slice(0, 120)) byMonth.set(ymOf(m.date), [...(byMonth.get(ymOf(m.date)) || []), m]);
  openSheet(`<h2>${esc(a.name)}</h2><p class="lead">${esc(a.type)}${a.yield ? `, ${yieldLabel(a.yield)}` : ''}</p>
    <p class="figure num">${brl(a.balance)}</p>
    <div class="actions start"><button type="button" class="btn sm" data-act="edit-acc" data-id="${a.id}">Editar conta</button>
      ${S.accounts.length > 1 ? `<button type="button" class="btn sm" data-act="add-transfer" data-from="${a.id}">Transferir</button>` : ''}</div>
    ${yieldPanel(a)}
    ${
      [...byMonth]
        .map(([ym, items]) => {
          const inn = sum(
              items.filter(x => x.amount > 0),
              x => x.amount,
            ),
            out = -sum(
              items.filter(x => x.amount < 0),
              x => x.amount,
            );
          return `<h3 class="row"><span>${cap(fmtMonth(ym))}</span><small class="num"><span class="${ifValue('in', inn)}">+${brl(inn)}</span> <span class="${ifValue('out', out)}">−${brl(out)}</span></small></h3>
        <ul class="lines">${items.map(m => `<li><span class="ln-d num">${m.date.slice(8)}</span><span class="ln-t"><b>${esc(m.title)}</b><small>${esc(m.sub)}</small></span><span class="num ${m.xfer ? 'xfer' : m.amount >= 0 ? 'in' : 'out'}">${m.amount >= 0 ? '+' : '−'}${brl(Math.abs(m.amount))}</span></li>`).join('')}</ul>`;
        })
        .join('') || '<p class="empty">Nenhuma movimentação ainda. Pagamentos, recebimentos e transferências desta conta aparecem aqui.</p>'
    }
    <div class="actions"><button type="button" class="btn" data-act="close">Fechar</button></div>`);
}

/* ── Cartão ── */
export function formCard(c = null) {
  const v = c || { name: '', limit: 0, closingDay: 1, dueDay: 10, color: COLORS[(S.cards.length + 1) % COLORS.length], openingInvoice: 0 };
  openSheet(
    `<h2>${c ? 'Editar cartão' : 'Novo cartão'}</h2>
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
    <p class="hint">“Fatura já lançada” é o que já está na próxima fatura hoje. Daqui para a frente, lance as compras escolhendo este cartão.</p>
    <label class="fl">Pagar a fatura com<select id="card-acc" name="accountId">${accOptions(v.accountId, 'Escolher na hora')}</select></label>
    ${colorPicker(v.color)}
    ${formActions('card', c?.id)}
  </form>`,
    {
      onSubmit: d => {
        const obj = {
          id: c?.id || uid(),
          name: d.name.trim(),
          limit: parseMoney(d.limit),
          closingDay: Number(d.closingDay),
          dueDay: Number(d.dueDay),
          color: d.color,
          accountId: d.accountId || null,
          openingInvoice: parseMoney(d.openingInvoice),
        };
        const same = c && ['openingInvoice', 'closingDay', 'dueDay'].every(k => obj[k] === c[k]);
        obj.openingYm = same ? c.openingYm : obj.openingInvoice ? openFaturaYm(obj) : null;
        if (c) Object.assign(c, obj);
        else S.cards.push(obj);
        commit(c ? 'Cartão atualizado' : 'Cartão criado');
      },
    },
  );
}
export function cardDetail(c) {
  const open = openFaturaYm(c),
    used = cardUsed(c);
  const months = Array.from({ length: 6 }, (_, k) => ymAdd(open, k - 1));
  const status = (ym, paid) => (paid ? 'paga' : ym < open ? 'fechada' : ym === open ? 'aberta' : 'futura');
  openSheet(`<h2>${esc(c.name)}</h2>
    <p class="lead">Fecha dia ${c.closingDay}, vence dia ${c.dueDay}</p>
    ${meter(percent(used, c.limit), c.color, 'Limite usado')}
    <p class="row small"><span>Usado <b class="num">${brl(used)}</b></span><span>Disponível <b class="num">${brl(c.limit - used)}</b></span></p>
    ${months
      .map(ym => {
        const items = faturaItems(c, ym),
          paid = faturaPaid(c, ym),
          total = paid ? paid.amount : sum(items, i => i.amount);
        return `<details class="fat"${ym === open || (ym < open && !paid && items.length) ? ' open' : ''}><summary class="row"><span><b>${cap(monthShort(ym))}</b> <span class="status ${paid ? 'ok' : ''}">${status(ym, paid)}</span></span><b class="num">${brl(total)}</b></summary>
        ${items.length ? `<ul class="lines">${items.map(i => `<li class="slim"><button${i.ev ? ` data-act="edit-event" data-id="${i.ev.id}"` : ' disabled'}>${esc(i.title)}${tag(i.tag)}</button><span class="num">${brl(i.amount)}</span></li>`).join('')}</ul>` : '<p class="hint">Sem compras nesta fatura.</p>'}</details>`;
      })
      .join('')}
    <div class="actions"><button type="button" class="btn" data-act="edit-card" data-id="${c.id}">Editar cartão</button><span class="spacer"></span><button type="button" class="btn primary" data-act="add-compra" data-id="${c.id}">Nova compra</button></div>`);
}

/* ── Dívida ── */
export function formDebt(d = null) {
  const v = d || { name: '', creditor: '', installmentValue: 0, installments: 1, paidBefore: 0, firstYm: ymOf(todayStr()), dueDay: 10 };
  openSheet(
    `<h2>${d ? 'Editar dívida' : 'Nova dívida'}</h2>
  <form class="f" autocomplete="off">
    <label class="fl">Descrição<input id="debt-name" name="name" required maxlength="60" value="${esc(v.name)}" placeholder="Ex.: Empréstimo, financiamento do carro"></label>
    <div class="two">
      <label class="fl">Credor (opcional)<input id="debt-cred" name="creditor" maxlength="60" value="${esc(v.creditor)}" placeholder="Banco, loja ou pessoa"></label>
      <label class="fl">Categoria<select id="debt-cat" name="categoryId">${catOptions('gasto', v.categoryId || 'dividas')}</select></label>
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
    <p class="hint">Cada parcela que falta aparece na agenda, no dia do vencimento.</p>
    ${formActions('debt', d?.id)}
  </form>`,
    {
      onSubmit: f => {
        const installments = Math.max(1, Number(f.installments));
        const obj = {
          id: d?.id || uid(),
          name: f.name.trim(),
          creditor: f.creditor.trim(),
          installmentValue: parseMoney(f.installmentValue),
          installments,
          paidBefore: Math.min(installments, Math.max(0, Number(f.paidBefore) || 0)),
          firstYm: f.firstYm,
          dueDay: Number(f.dueDay),
          accountId: f.accountId || null,
          categoryId: f.categoryId || undefined,
        };
        if (!obj.installmentValue) {
          toast('Informe o valor da parcela');
          return;
        }
        if (d) Object.assign(d, obj);
        else S.debts.push(obj);
        commit(d ? 'Dívida atualizada' : 'Dívida criada');
      },
    },
  );
}

/* ── Meta ── */
const goalById = id => S.goals.find(g => g.id === id);
export function formGoal(g = null) {
  const v = g || { name: '', target: 0, saved: 0, byYm: '', accountId: null, color: COLORS[(S.goals.length + 3) % COLORS.length] };
  const panel = openSheet(
    `<h2>${g ? 'Editar meta' : 'Nova meta'}</h2>
  <form class="f" autocomplete="off">
    <label class="fl">Para quê?<input id="goal-name" name="name" required maxlength="40" value="${esc(v.name)}" placeholder="Ex.: Reserva de emergência, viagem"></label>
    <div class="two">
      <label class="fl">Quanto quer juntar<input id="goal-target" name="target" inputmode="decimal" required placeholder="0,00" value="${moneyIn(v.target)}"></label>
      <label class="fl">Até quando (opcional)<input id="goal-by" type="month" name="byYm" value="${v.byYm || ''}"></label>
    </div>
    <div class="two">
      <label class="fl">Onde está o dinheiro<select id="goal-acc" name="accountId">${accOptions(v.accountId, 'Anotar por aqui')}</select></label>
      <label class="fl" data-saved>Já guardado<input id="goal-saved" name="saved" inputmode="decimal" placeholder="0,00" value="${moneyIn(v.saved)}"></label>
    </div>
    <p class="hint">Se a conta guarda só o dinheiro desta meta, escolha a conta: o progresso acompanha o saldo sozinho.</p>
    ${colorPicker(v.color)}
    ${formActions('goal', g?.id)}
  </form>`,
    {
      onSubmit: d => {
        const obj = {
          id: g?.id || uid(),
          name: d.name.trim(),
          target: parseMoney(d.target),
          saved: Math.max(0, parseMoney(d.saved)),
          byYm: d.byYm || null,
          accountId: d.accountId || null,
          color: d.color,
        };
        if (obj.target <= 0) {
          toast('Informe quanto quer juntar');
          return;
        }
        if (g) Object.assign(g, obj);
        else S.goals.push(obj);
        commit(g ? 'Meta atualizada' : 'Meta criada');
      },
    },
  );
  const f = panel.querySelector('form'),
    sync = () => {
      f.querySelector('[data-saved]').hidden = !!f.elements.accountId.value;
    };
  f.addEventListener('change', sync);
  sync();
}
function goalDeposit(g) {
  const { left } = goalStatus(g);
  openSheet(
    `<h2>Guardar em ${esc(g.name)}</h2><p class="lead">${left ? `Faltam ${brl(left)}.` : 'Meta alcançada.'}</p>
    <form class="f" autocomplete="off"><label class="fl">Valor<input id="gd-amount" name="amount" inputmode="text" required placeholder="0,00"></label>
      <p class="hint">Para registrar uma retirada, comece com “-”. Isto só atualiza a meta; o saldo das contas não muda.</p>
      <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Guardar</button></div></form>`,
    {
      onSubmit: d => {
        const amount = parseMoney(d.amount);
        if (!amount) {
          toast('Informe um valor');
          return;
        }
        g.saved = Math.max(0, cents(g.saved + amount));
        commit(goalStatus(g).reached ? `Meta alcançada: ${g.name}!` : 'Meta atualizada');
      },
    },
  );
}

/* ── Orçamento ── */
export function formBudgets() {
  const avg = averageSpending(UI.gym);
  openSheet(
    `<h2>Limites por mês</h2>
  <p class="lead">Defina quanto pretende gastar em cada categoria. Deixe em branco o que não quiser acompanhar.</p>
  <form class="f" autocomplete="off">
    ${S.categories
      .filter(c => c.kind === 'gasto')
      .map(
        c =>
          `<label class="budget-row">${swatch(catColor(c))}<span>${esc(c.name)}<small>${avg[c.id] ? `Média de 3 meses: ${brl(avg[c.id])}` : 'Sem gastos recentes'}</small></span><input id="bd-${c.id}" name="${c.id}" inputmode="decimal" placeholder="0,00" value="${moneyIn(S.budgets[c.id])}"></label>`,
      )
      .join('')}
    ${formActions()}
  </form>`,
    {
      onSubmit: d => {
        S.budgets = Object.fromEntries(
          Object.entries(d)
            .map(([id, v]) => [id, parseMoney(v)])
            .filter(([, v]) => v > 0),
        );
        commit('Orçamento salvo');
      },
    },
  );
}

/* ── Categorias ── */
export function catsSheet() {
  openSheet(`<h2>Categorias</h2>
    ${[
      ['gasto', 'Gastos'],
      ['receita', 'Receitas'],
    ]
      .map(
        ([
          kind,
          label,
        ]) => `<h3 class="row"><span>${label}</span><button class="btn sm" data-act="new-cat" data-kind="${kind}">Nova</button></h3>
      <ul class="lines">${S.categories
        .filter(c => c.kind === kind)
        .map(
          c =>
            `<li class="slim"><button data-act="edit-cat" data-id="${c.id}">${swatch(catColor(c))} ${esc(c.name)}</button><small>Editar</small></li>`,
        )
        .join('')}</ul>`,
      )
      .join('')}
    <div class="actions"><button type="button" class="btn" data-act="close">Fechar</button></div>`);
}
function formCat(c = null, kind = 'gasto') {
  const v = c || { name: '', kind, slot: 1 + (S.categories.filter(x => x.kind === kind).length % 8) };
  openSheet(
    `<h2>${c ? 'Editar categoria' : 'Nova categoria'}</h2>
  <form class="f" autocomplete="off">
    <label class="fl">Nome<input id="cat-name" name="name" required maxlength="30" value="${esc(v.name)}" placeholder="Ex.: Pets, educação"></label>
    <div class="fl">Cor no gráfico${colorPicker(
      v.slot,
      'slot',
      [1, 2, 3, 4, 5, 6, 7, 8, 0].map(n => [n, `var(--s${n})`]),
    )}</div>
    <p class="hint">Cores diferentes nas categorias que você mais usa deixam o gráfico fácil de ler.</p>
    ${formActions('category', c?.id)}
  </form>`,
    {
      onSubmit: d => {
        const obj = { id: c?.id || uid(), name: d.name.trim(), kind: v.kind, slot: Number(d.slot) || 0 };
        if (c) Object.assign(c, obj);
        else S.categories.push(obj);
        commit(c ? 'Categoria atualizada' : 'Categoria criada', { reopen: catsSheet });
      },
    },
  );
}

/* ── Ações ── */
const defaultDate = () => (UI.tab === 'agenda' ? UI.sel : todayStr());
registerActions({
  'new-ev': ({ date }) => formEvent({ date: date || defaultDate() }),
  'add-pagar': () => formEvent({ type: 'pagar', date: defaultDate() }),
  'add-receber': () => formEvent({ type: 'receber', date: defaultDate() }),
  'add-lembrete': () => formEvent({ type: 'lembrete', date: defaultDate() }),
  'add-compra': ({ id }) => {
    if (S.cards.length) formEvent({ cardId: id || S.cards[0].id }, { title: 'Nova compra no cartão' });
    else {
      formCard();
      toast('Cadastre um cartão primeiro');
    }
  },
  'add-transfer': ({ from }) => formTransfer(null, { date: defaultDate(), fromId: from }),
  'edit-event': ({ id }) => {
    const e = eventById(id);
    (e.type === 'transferir' ? formTransfer : formEvent)(e);
  },
  'xf-swap': () => {
    const { fromId, toId } = $('#sheet-panel form').elements;
    [fromId.value, toId.value] = [toId.value, fromId.value];
  },
  'end-series': ({ ym }) => {
    endSeries(eventById($('#sheet-panel').dataset.edit), ym);
    commit(`Encerrado a partir de ${monthName(ym)}`);
  },
  'new-acc': () => formAccount(),
  'new-piggy': () => formAccount(null, { type: 'Cofrinho', yield: { mode: 'cdi', rate: 100 } }),
  'edit-acc': ({ id }) => formAccount(accountById(id)),
  'open-cash': () => {
    const account = accountById(resolveAccount(CASH));
    commit('', { reopen: () => formAccount(account) });
  },
  'acc-detail': ({ id }) => accountSheet(accountById(id)),
  'new-card': () => formCard(),
  'edit-card': ({ id }) => formCard(cardById(id)),
  'card-detail': ({ id }) => cardDetail(cardById(id)),
  'new-debt': () => formDebt(),
  'edit-debt': ({ id }) => formDebt(debtById(id)),
  'new-goal': () => formGoal(),
  'edit-goal': ({ id }) => formGoal(goalById(id)),
  'goal-add': ({ id }) => goalDeposit(goalById(id)),
  budgets: formBudgets,
  cats: catsSheet,
  'new-cat': ({ kind }) => formCat(null, kind),
  'edit-cat': ({ id }) => formCat(catById(id)),
  delete: ({ kind, id }, btn) => {
    if (!twoStep(btn, 'Toque de novo para excluir')) return;
    deleteItem(kind, id);
    commit('Excluído', kind === 'category' ? { reopen: catsSheet } : {});
  },
});
