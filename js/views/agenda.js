/* Agenda: calendário do mês ou lista corrida. */
import { occurrencesFor, overdueList } from '../engine.js';
import { brl, cap, daysIn, fmtDate, fmtMonth, ifValue, pad, plural, sum, toDate, todayStr, ymAdd, ymOf } from '../util.js';
import { UI, monthNav, registerActions, registerView, render, seg } from '../ui/shell.js';
import { occList, overdueAlert } from '../ui/occ.js';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function calendar(ym, byDay) {
  const t = todayStr(),
    blanks = '<span></span>'.repeat(toDate(`${ym}-01`).getDay());
  const days = Array.from({ length: daysIn(ym) }, (_, i) => {
    const date = `${ym}-${pad(i + 1)}`,
      items = byDay[date] || [];
    const pending = [...new Set(items.filter(o => !o.done).map(o => o.type))];
    const dots = pending.length
      ? pending.map(type => `<i class="t-${type}"></i>`).join('')
      : items.length
        ? '<i class="all-done"></i>'
        : '';
    return `<button class="day${date === t ? ' today' : ''}" data-act="sel-day" data-date="${date}" aria-pressed="${date === UI.sel}" aria-label="${fmtDate(date)}, ${plural(items.length, 'lançamento', 'lançamentos')}"><span>${i + 1}</span><span class="dots">${dots}</span></button>`;
  });
  return `<div class="cal"><div class="cal-head">${WEEK.map(d => `<span>${d}</span>`).join('')}</div><div class="cal-grid">${blanks}${days.join('')}</div></div>`;
}
function html() {
  const { ym, sel, mode } = UI,
    occ = occurrencesFor(ym);
  const byDay = Object.groupBy
    ? Object.groupBy(occ, o => o.date)
    : occ.reduce((map, o) => {
        (map[o.date] ||= []).push(o);
        return map;
      }, {});
  const total = type =>
      sum(
        occ.filter(o => o.type === type),
        o => o.amount,
      ),
    inn = total('receber'),
    out = total('pagar');
  const totals = `<dl class="totals"><div><dt>Entradas</dt><dd class="num ${ifValue('in', inn)}">${brl(inn)}</dd></div><div><dt>Saídas</dt><dd class="num ${ifValue('out', out)}">${brl(out)}</dd></div><div><dt>Resultado</dt><dd class="num">${brl(inn - out)}</dd></div></dl>`;
  const day = `<section><h2 class="row"><span>${sel === todayStr() ? 'Hoje' : cap(fmtDate(sel))}</span><button class="btn sm" data-act="new-ev" data-date="${sel}">Adicionar</button></h2>${occList(byDay[sel] || [], 'Nada neste dia.', { dates: false })}</section>`;
  return `${monthNav(fmtMonth(ym), 'month')}
    <div class="controls">${seg(
      'Modo de exibição',
      [
        ['mes', 'Calendário'],
        ['lista', 'Lista'],
      ],
      mode,
      'mode',
    )}
      ${ym === ymOf(todayStr()) ? '' : '<button class="btn sm" data-act="today">Voltar para hoje</button>'}</div>
    ${overdueAlert(overdueList())}
    ${mode === 'mes' ? `<div class="cols"><div>${calendar(ym, byDay)}${totals}</div><div>${day}</div></div>` : `${totals}<section>${occList(occ, 'Nenhum lançamento neste mês.')}</section>`}`;
}
function goMonth(ym) {
  UI.ym = ym;
  UI.sel = ym === ymOf(todayStr()) ? todayStr() : `${ym}-01`;
  render();
}
registerActions({
  month: ({ d }) => goMonth(ymAdd(UI.ym, Number(d))),
  today: () => goMonth(ymOf(todayStr())),
  mode: ({ v }) => {
    UI.mode = v;
    render();
  },
  'sel-day': ({ date }) => {
    UI.sel = date;
    render();
    document.querySelector(`[data-date="${date}"]`)?.focus({ preventScroll: true });
  },
});
registerView('agenda', { html });
