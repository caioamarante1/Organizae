/* Carteira: contas, cartões, dívidas e metas. */
import { S } from '../state.js';
import { accName, cashAccount, cardUsed, debtStatus, faturaPaid, faturaTotal, goalStatus, openFaturaYm, totalBalance } from '../engine.js';
import { earnings, yieldLabel } from '../yield.js';
import { brl, dateIn, daysBetween, esc, fmtDay, fmtMonth, percent, sum, todayStr, ymAdd } from '../util.js';
import { UI, inkOn, meter, registerActions, registerView, render, seg, swatch } from '../ui/shell.js';

const head = (title, value, btn, act) =>
  `<header class="wallet-head"><h1><span>${title}</span><b class="num">${value}</b></h1><button class="btn" data-act="${act}">${btn}</button></header>`;
const empty = (text, btn, act) => `<p class="empty">${text}<button class="btn primary" data-act="${act}">${btn}</button></p>`;

/** Conta que rende mostra a taxa e quanto já rendeu no mês. */
function accountNote(a) {
  if (!a.yield) return esc(a.type);
  const { month } = earnings(a.id);
  return `${yieldLabel(a.yield)}${month ? ` <b class="in num">+${brl(month)} no mês</b>` : ''}`;
}
/** Taxa antiga faz o rendimento desandar do banco: lembra de conferir depois de 60 dias. */
function cdiNotice() {
  const a = S.accounts.find(x => x.yield?.mode === 'cdi');
  if (!a || daysBetween(S.cdi.at, todayStr()) < 60) return '';
  return `<button class="notice" data-act="edit-acc" data-id="${a.id}"><span><b>Confira a taxa do CDI</b><small>O app usa ${S.cdi.rate.toLocaleString('pt-BR')}% ao ano, de ${fmtDay(S.cdi.at)}.</small></span><span class="notice-go">Atualizar</span></button>`;
}

function contas() {
  return `${head('Total nas contas', brl(totalBalance()), 'Nova conta', 'new-acc')}${cdiNotice()}
    ${
      S.accounts.length
        ? `<ul class="lines roomy">${S.accounts.map(a => `<li><button class="ln-t" data-act="acc-detail" data-id="${a.id}"><b>${swatch(a.color)} ${esc(a.name)}</b><small>${accountNote(a)}</small></button><b class="num ${a.balance < 0 ? 'out' : ''}">${brl(a.balance)}</b></li>`).join('')}${cashAccount() ? '' : `<li><button class="ln-t" data-act="open-cash"><b>${swatch('var(--sun)')} Dinheiro em mãos</b><small>O que está fora dos bancos</small></button><b class="num">${brl(0)}</b></li>`}</ul>
    <div class="actions start"><button class="btn" data-act="new-piggy">Novo cofrinho</button>${S.accounts.length > 1 ? '<button class="btn" data-act="add-transfer">Transferir</button>' : ''}<button class="btn" data-act="import">Importar extrato</button></div>`
        : empty('Só o nome e o saldo: nenhum dado bancário é pedido.', 'Cadastrar conta', 'new-acc')
    }`;
}

function cartoes() {
  const cards = S.cards.map(c => {
    const open = openFaturaYm(c),
      closed = ymAdd(open, -1),
      used = cardUsed(c);
    const closedTotal = faturaPaid(c, closed) ? 0 : faturaTotal(c, closed),
      closedDue = dateIn(closed, c.dueDay);
    return { c, open, used, openTotal: faturaTotal(c, open), closedTotal, closedDue };
  });
  return `${head('Faturas abertas', brl(sum(cards, x => x.openTotal)), 'Novo cartão', 'new-card')}
    ${
      cards.length
        ? `<div class="plastics">${cards
            .map(
              ({ c, open, used, openTotal, closedTotal, closedDue }) => `<article>
      <button class="plastic" data-act="card-detail" data-id="${c.id}" style="background:${c.color};color:${inkOn(c.color)}">
        <span class="row"><b>${esc(c.name)}</b><span class="chip"></span></span>
        <span class="plastic-inv"><small>Fatura aberta, vence ${fmtDay(dateIn(open, c.dueDay))}</small><b class="num">${brl(openTotal)}</b></span>
      </button>
      ${closedTotal > 0 ? `<p class="row small closed"><span>${closedDue < todayStr() ? 'Fatura vencida em' : 'Fatura fechada, vence'} ${fmtDay(closedDue)}</span><b class="num out">${brl(closedTotal)}</b></p>` : ''}
      ${
        c.limit
          ? `${meter(percent(used, c.limit), used > c.limit ? 'var(--pay)' : c.color, `${Math.round(percent(used, c.limit))}% do limite usado`)}
      <p class="row small"><span>Usado <b class="num">${brl(used)}</b> de ${brl(c.limit)}</span><span>Livre <b class="num">${brl(c.limit - used)}</b></span></p>`
          : ''
      }</article>`,
            )
            .join('')}</div>`
        : empty('Cadastre um cartão para acompanhar limite e faturas.', 'Cadastrar cartão', 'new-card')
    }`;
}

function dividas() {
  const list = S.debts.map(d => ({ d, st: debtStatus(d) }));
  return `${head('Falta pagar', brl(sum(list, x => x.st.leftValue)), 'Nova dívida', 'new-debt')}
    ${
      list.length
        ? `<ul class="progress">${list
            .map(
              ({ d, st }) => `<li><button data-act="edit-debt" data-id="${d.id}">
      <span class="row"><b>${esc(d.name)}</b><b class="num">${brl(st.leftValue)}</b></span>
      ${meter(percent(st.paid, d.installments), 'var(--recv)', `${st.paid} de ${d.installments} parcelas pagas`)}
      <span class="row small"><span>${st.paid} de ${d.installments} pagas, ${brl(d.installmentValue)} cada</span><span>${st.next ? `Próxima ${fmtDay(st.next.date)}` : 'Quitada'}</span></span></button></li>`,
            )
            .join('')}</ul>`
        : empty('Nenhuma dívida cadastrada. Empréstimos e parcelas entram na agenda sozinhos.', 'Cadastrar dívida', 'new-debt')
    }`;
}

function metas() {
  const list = S.goals.map(g => ({ g, st: goalStatus(g) }));
  const pace = ({ g, st }) => {
    if (st.reached) return 'Meta alcançada!';
    if (st.late) return `Prazo era ${fmtMonth(g.byYm)}. Faltam ${brl(st.left)}`;
    return st.perMonth ? `Guarde ${brl(st.perMonth)} por mês até ${fmtMonth(g.byYm)}` : `Faltam ${brl(st.left)}`;
  };
  return `${head('Guardado em metas', brl(sum(list, x => x.st.saved)), 'Nova meta', 'new-goal')}
    ${
      list.length
        ? `<ul class="progress">${list
            .map(
              x => `<li><button data-act="edit-goal" data-id="${x.g.id}">
      <span class="row"><b>${esc(x.g.name)}</b><b class="num">${Math.floor(Math.min(100, percent(x.st.saved, x.g.target)))}%</b></span>
      ${meter(percent(x.st.saved, x.g.target), x.g.color, `${brl(x.st.saved)} de ${brl(x.g.target)}`)}
      <span class="row small"><span>${brl(x.st.saved)} de ${brl(x.g.target)}</span></span>
      <span class="small">${pace(x)}</span></button>
      ${x.g.accountId ? `<p class="small">Acompanha o saldo de ${esc(accName(x.g.accountId))}</p>` : `<button class="btn sm" data-act="goal-add" data-id="${x.g.id}">Guardar</button>`}</li>`,
            )
            .join('')}</ul>`
        : empty('Escolha um objetivo e veja quanto guardar por mês.', 'Criar meta', 'new-goal')
    }`;
}

const SECTIONS = { contas, cartoes, dividas, metas };
const html = () =>
  `<div class="controls">${seg(
    'Seção da carteira',
    [
      ['contas', 'Contas'],
      ['cartoes', 'Cartões'],
      ['dividas', 'Dívidas'],
      ['metas', 'Metas'],
    ],
    UI.wallet,
    'wallet',
  )}</div>${SECTIONS[UI.wallet]()}`;
registerActions({
  wallet: ({ v }) => {
    UI.wallet = v;
    render();
  },
});
registerView('carteira', { html });
