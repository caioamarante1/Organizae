/* Análise: gastos e receitas por categoria, evolução de 6 meses e orçamento. */
import { S, save } from '../state.js';
import { breakdown, budgetStatus, monthTotal } from '../engine.js';
import { brl, brlShort, cap, cents, esc, fmtMonth, fmtPct, monthName, monthShort, percent, sum, todayStr, ymAdd, ymOf } from '../util.js';
import { UI, catColor, meter, monthNav, registerActions, registerView, render, seg, swatch, tag } from '../ui/shell.js';

const MAX_GROUPS = 8;
/** Mais de 8 categorias: as menores viram "Outras", para as cores continuarem distinguíveis. */
function foldGroups(all) {
  if (all.length <= MAX_GROUPS) return all;
  const rest = all.slice(MAX_GROUPS - 1);
  return [
    ...all.slice(0, MAX_GROUPS - 1),
    {
      cat: { id: '_rest', name: `Outras (${rest.length})`, slot: 0 },
      total: cents(sum(rest, g => g.total)),
      items: rest.flatMap(g => g.items),
    },
  ];
}

/* ── Rosca ── */
function slicePath(from, to) {
  const c = 110,
    outer = 104,
    inner = 70,
    end = Math.min(to, from + Math.PI * 2 - 1e-4),
    large = end - from > Math.PI ? 1 : 0;
  const at = (r, a) => `${(c + r * Math.sin(a)).toFixed(2)} ${(c - r * Math.cos(a)).toFixed(2)}`;
  return `M${at(outer, from)}A${outer} ${outer} 0 ${large} 1 ${at(outer, end)}L${at(inner, end)}A${inner} ${inner} 0 ${large} 0 ${at(inner, from)}Z`;
}
function donut(groups, selected, word) {
  const parts = groups.filter(g => g.total > 0),
    total = sum(parts, g => g.total); // estornos podem deixar uma categoria negativa
  let angle = 0;
  const slices = parts
    .map(g => {
      const from = angle;
      angle += (g.total / total) * Math.PI * 2;
      return `<path class="slice${selected && selected !== g ? ' dim' : ''}" d="${slicePath(from, angle)}" fill="${catColor(g.cat)}" data-act="gsel" data-id="${esc(g.cat.id)}"><title>${esc(g.cat.name)}: ${brl(g.total)}</title></path>`;
    })
    .join('');
  const name = selected?.cat.name || '',
    short = name.length > 18 ? `${name.slice(0, 17)}…` : name;
  const center = selected ? [short, fmtPct(percent(selected.total, total))] : ['Total', brlShort(total)];
  return `<svg viewBox="0 0 220 220" class="donut" role="img" aria-label="${cap(word)} por categoria">${slices}<text x="110" y="101">${esc(center[0])}</text><text x="110" y="129" class="big">${center[1]}</text></svg>`;
}

/* ── Últimos 6 meses ── */
function history(kind, ym) {
  // A janela fica parada enquanto o mês escolhido estiver dentro dela.
  if (ym > UI.gend) UI.gend = ym;
  if (ym < ymAdd(UI.gend, -5)) UI.gend = ymAdd(ym, 5);
  const months = Array.from({ length: 6 }, (_, k) => ymAdd(UI.gend, k - 5)).map(m => ({ m, total: monthTotal(m, kind) }));
  const max = Math.max(1, ...months.map(x => x.total));
  return `<div class="hist">${months.map(({ m, total }) => `<button data-act="gmonth" data-ym="${m}" aria-pressed="${m === ym}" aria-label="${cap(fmtMonth(m))}: ${brl(total)}"><span class="hist-v num">${brlShort(total)}</span><span class="hist-t"><i style="height:${Math.max(total > 0 ? 2 : 0, (total / max) * 100).toFixed(1)}%"></i></span><span>${monthShort(m)}</span></button>`).join('')}</div>`;
}

function categories(kind) {
  const ym = UI.gym,
    chart = S.prefs.chart,
    word = kind === 'gasto' ? 'gastos' : 'receitas';
  const groups = foldGroups(breakdown(ym, kind)),
    total = cents(sum(groups, g => g.total)),
    before = monthTotal(ymAdd(ym, -1), kind);
  const selected = groups.find(g => g.cat.id === UI.gsel) || null,
    max = Math.max(1, ...groups.map(g => g.total));
  const diff = before > 0 ? ((total - before) / before) * 100 : null,
    prevName = monthName(ymAdd(ym, -1));
  const compare =
    diff === null
      ? 'Sem dados do mês anterior para comparar.'
      : Math.abs(diff) < 0.5
        ? `Igual a ${prevName}.`
        : `${fmtPct(Math.abs(diff))} ${diff > 0 ? 'a mais' : 'a menos'} que em ${prevName} (${brl(before)}).`;
  const rows = groups
    .map(
      g => `<details class="cat"${selected === g ? ' open' : ''}><summary data-act="gsel" data-id="${esc(g.cat.id)}">
      <span class="cat-top">${swatch(catColor(g.cat))}<b>${esc(g.cat.name)}</b><span class="num muted">${fmtPct(percent(g.total, total))}</span><b class="num">${brl(g.total)}</b></span>
      ${chart === 'bars' ? meter(percent(g.total, max), catColor(g.cat), g.cat.name) : ''}</summary>
      <ul class="lines">${g.items.map(i => `<li class="slim"><span>${esc(i.title)}${tag(i.tag)}${i.card ? ` <small>${esc(i.card)}</small>` : ''}</span><span class="num">${brl(i.amount)}</span></li>`).join('')}</ul></details>`,
    )
    .join('');
  return `<header class="wallet-head"><h1><span>${cap(word)} em ${monthName(ym)}</span><b class="num">${brl(total)}</b></h1></header>
    <p class="lead">${compare}</p>
    ${
      groups.length
        ? `<div class="cols even"><div>${chart === 'pie' && total > 0 ? donut(groups, selected, word) : ''}<div class="cats">${rows}</div>
        <div class="controls">${seg(
          'Gráfico',
          [
            ['pie', 'Rosca'],
            ['bars', 'Barras'],
          ],
          chart,
          'gchart',
        )}<button class="link" data-act="cats">Editar categorias</button></div></div>
      <div><h2>Últimos 6 meses</h2>${history(kind, ym)}</div></div>`
        : `<p class="empty">Nenhum lançamento de ${word} em ${fmtMonth(ym)}.</p><h2>Últimos 6 meses</h2>${history(kind, ym)}`
    }
    <p class="hint">Compras no cartão contam no mês em que a fatura vence.</p>`;
}

function budget() {
  const list = budgetStatus(UI.gym),
    spent = sum(list, b => b.spent),
    limit = sum(list, b => b.limit);
  if (!list.length)
    return '<p class="empty">Defina quanto quer gastar em cada categoria e acompanhe durante o mês.<button class="btn primary" data-act="budgets">Definir limites</button></p>';
  const note = b =>
    b.left < 0
      ? `<b class="out">Passou ${brl(-b.left)}</b>`
      : b.pct >= 85
        ? `<b>Quase no limite</b>, restam ${brl(b.left)}`
        : `Restam ${brl(b.left)}`;
  return `<header class="wallet-head"><h1><span>${spent > limit ? 'Passou do planejado' : 'Ainda pode gastar'}</span><b class="num ${spent > limit ? 'out' : ''}">${brl(Math.abs(limit - spent))}</b></h1><button class="btn" data-act="budgets">Editar limites</button></header>
    <p class="lead">${brl(spent)} gastos de ${brl(limit)} planejados em ${monthName(UI.gym)}.</p>
    <ul class="budgets large">${list
      .map(
        b => `<li><p class="row"><b>${esc(b.cat.name)}</b><span class="num">${brl(b.spent)} de ${brl(b.limit)}</span></p>
      ${meter(b.pct, b.left < 0 ? 'var(--pay)' : catColor(b.cat), `${Math.round(b.pct)}% do limite`)}<p class="small">${note(b)}</p></li>`,
      )
      .join('')}</ul>
    <p class="hint">Inclui o que já está agendado para o mês. Compras no cartão contam no mês em que a fatura vence.</p>`;
}

const html = () => `${monthNav(fmtMonth(UI.gym), 'gstep')}
  <div class="controls">${seg(
    'Relatório',
    [
      ['gasto', 'Gastos'],
      ['receita', 'Receitas'],
      ['orcamento', 'Orçamento'],
    ],
    UI.report,
    'report',
  )}
    ${UI.gym === ymOf(todayStr()) ? '' : '<button class="btn sm" data-act="gtoday">Mês atual</button>'}</div>
  ${UI.report === 'orcamento' ? budget() : categories(UI.report)}`;

function goMonth(ym) {
  UI.gym = ym;
  UI.gsel = null;
  render();
}
registerActions({
  report: ({ v }) => {
    UI.report = v;
    UI.gsel = null;
    if (v !== 'orcamento') {
      S.prefs.kind = v;
      save();
    }
    render();
  },
  gchart: ({ v }) => {
    S.prefs.chart = v;
    save();
    render();
  },
  gmonth: ({ ym }) => goMonth(ym),
  gstep: ({ d }) => goMonth(ymAdd(UI.gym, Number(d))),
  gtoday: () => {
    UI.gend = ymOf(todayStr());
    goMonth(UI.gend);
  },
  gsel: ({ id }, _, ev) => {
    ev.preventDefault(); // quem abre e fecha é o estado, para acompanhar o gráfico
    UI.gsel = UI.gsel === id ? null : id;
    render();
  },
});
registerView('analise', { html });
