/* Linha de um lançamento e as ações de marcar como feito. */
import { S, save } from '../state.js';
import { accName, cardById, debtById, eventById, findOcc, markDone, overdueList, resolveAccount, unmarkDone } from '../engine.js';
import { brl, daysBetween, esc, fmtDate, moneyIn, parseMoney, sum, plural, toDate, todayStr, monthShort, ymOf } from '../util.js';
import { icon } from './icons.js';
import { UI, closeSheet, commit, daysAgo, openSheet, registerActions, render, tag, toast } from './shell.js';
import { accOptions, cashOption, cardDetail, formDebt, formEvent, formTransfer } from './forms.js';

const TYPE_LABEL = { pagar: 'A pagar', receber: 'A receber', lembrete: 'Lembrete' };
function origin(o) {
  if (o.type === 'transferir') return `${accName(o.fromId)} para ${accName(o.toId)}`;
  if (o.kind === 'card') return 'Cartão de crédito';
  if (o.kind === 'debt') return 'Parcela de dívida';
  return o.accountId ? accName(o.accountId) : TYPE_LABEL[o.type];
}
function amountText(o) {
  if (o.type === 'lembrete') return '';
  return { receber: '+', pagar: '−', transferir: '' }[o.type] + brl(o.amount);
}
const weekday = date => toDate(date).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
const month = date => monthShort(ymOf(date));

/** `dates`: mostra a coluna de data (o dia só aparece na primeira linha de cada data). */
export function occList(list, empty, { dates = true } = {}) {
  if (!list.length) return `<p class="empty">${empty}</p>`;
  const t = todayStr();
  return `<ul class="occs${dates ? ' dated' : ''}">${list
    .map((o, i) => {
      const late = !o.done && o.date < t,
        repeated = i && list[i - 1].date === o.date;
      const date = !dates
        ? ''
        : `<span class="occ-date"${repeated ? ' aria-hidden="true"' : ''}>${repeated ? '' : `<b>${Number(o.date.slice(8))}</b><small>${o.date === t ? 'hoje' : late ? month(o.date) : weekday(o.date)}</small>`}</span>`;
      return `<li class="occ t-${o.type}${o.done ? ' is-done' : ''}">${date}
      <button class="occ-main" data-act="open-occ" data-key="${esc(o.key)}">
        <span class="occ-title">${esc(o.title)}${tag(o.tag)}</span>
        <span class="occ-sub">${esc(origin(o))}${late ? `, <b class="late">venceu ${daysAgo(daysBetween(o.date, t))}</b>` : ''}</span>
      </button>
      <span class="amt">${amountText(o)}</span>
      <button class="chk" data-act="toggle" data-key="${esc(o.key)}" aria-pressed="${o.done}" aria-label="${o.done ? 'Desmarcar' : 'Marcar como feito'}: ${esc(o.title)}">${icon('check')}</button>
    </li>`;
    })
    .join('')}</ul>`;
}

export function overdueAlert(list) {
  if (!list.length) return '';
  const pay = list.filter(o => o.type === 'pagar'),
    other = list.length - pay.length;
  const parts = [];
  if (pay.length) parts.push(`${plural(pay.length, 'conta atrasada', 'contas atrasadas')}, ${brl(sum(pay, o => o.amount))}`);
  if (other) parts.push(`${plural(other, 'outro item pendente', 'outros itens pendentes')}`);
  return `<button class="notice bad" data-act="overdue"><span><b>${parts[0]}</b>${parts[1] ? `<small>${parts[1]}</small>` : `<small>A mais antiga venceu ${daysAgo(daysBetween(list[0].date, todayStr()))}</small>`}</span><span class="notice-go">Ver</span></button>`;
}
export function overdueSheet() {
  openSheet(
    `<h2>Atrasados</h2>
    <p class="lead">Marque o que já foi pago ou recebido. Se algo não vale mais, toque nele para editar ou excluir.</p>
    ${occList(overdueList(), 'Nada atrasado. Tudo em dia!')}
    <div class="actions"><button type="button" class="btn" data-act="close">Fechar</button></div>`,
    { name: 'overdue' },
  );
}

const confirmActions =
  '<div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Confirmar</button></div>';
/** Confirma valor real e conta antes de mexer no saldo. */
function settle(o) {
  const receiving = o.type === 'receber',
    moving = o.type === 'transferir';
  const title = moving ? 'Confirmar transferência' : receiving ? 'Confirmar recebimento' : 'Confirmar pagamento';
  openSheet(
    `<h2>${title}</h2>
    <p class="lead">${moving ? `${esc(accName(o.fromId))} para ${esc(accName(o.toId))}` : esc(o.title) + (o.tag ? ` (${esc(o.tag)})` : '')}, ${fmtDate(o.date)}</p>
    <form class="f" autocomplete="off">
      <label class="fl">Valor ${moving ? 'transferido' : receiving ? 'recebido' : 'pago'}<input id="st-amount" name="amount" inputmode="decimal" required value="${moneyIn(o.amount)}"></label>
      ${moving ? '' : `<label class="fl">${receiving ? 'Entrou em' : 'Saiu de'}<select id="st-acc" name="accountId" required>${o.accountId ? '' : '<option value="" selected disabled>Escolha uma opção</option>'}${accOptions(o.accountId)}${cashOption()}<option value="none">Não mexer no saldo</option></select></label>`}
      ${confirmActions}
    </form>`,
    {
      onSubmit: d => {
        const amount = parseMoney(d.amount);
        if (!amount) {
          toast('Informe um valor');
          return;
        }
        markDone(
          o,
          moving
            ? { amount, fromId: o.fromId, toId: o.toId }
            : { amount, accountId: d.accountId === 'none' ? null : resolveAccount(d.accountId) },
        );
        commit(moving ? 'Transferência feita' : receiving ? 'Recebido' : 'Pago');
      },
    },
  );
}

registerActions({
  toggle: ({ key }) => {
    const o = findOcc(key);
    if (!o) return;
    const reopen = UI.sheet === 'overdue' ? () => (overdueList().length ? overdueSheet() : closeSheet()) : null;
    if (o.done || o.type === 'lembrete') {
      const undoing = o.done,
        moved = undoing && !S.done[key].nobal && (S.done[key].accountId || S.done[key].fromId);
      if (undoing) unmarkDone(o);
      else markDone(o, { amount: 0 });
      if (reopen) {
        commit('Feito', { reopen });
        return;
      }
      save();
      render();
      toast(!undoing ? 'Feito' : moved ? 'Desmarcado, saldo revertido' : 'Desmarcado', { canUndo: true });
      return;
    }
    settle(o);
    UI.returnTo = reopen;
  },
  'open-occ': ({ key }) => {
    const o = findOcc(key);
    if (!o) return;
    if (o.kind === 'card') cardDetail(cardById(o.refId));
    else if (o.kind === 'debt') formDebt(debtById(o.refId));
    else if (o.type === 'transferir') formTransfer(eventById(o.refId), { occDate: o.date });
    else formEvent(eventById(o.refId), { occDate: o.date });
  },
  overdue: overdueSheet,
});
