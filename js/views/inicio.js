/* Início: saldo de hoje, para onde ele vai nos próximos 45 dias e o que está vencendo. */
import { S } from '../state.js';
import { budgetStatus, occRange, overdueList, projectBalance } from '../engine.js';
import { addDays, brl, dateIn, daysBetween, esc, fmtDay, monthName, percent, plural, todayStr, ymAdd, ymOf } from '../util.js';
import { icon } from '../ui/icons.js';
import { catColor, greeting, meter, registerView, swatch } from '../ui/shell.js';
import { occList } from '../ui/occ.js';
import { dataNotices } from '../ui/profile.js';

const DAYS = 45;
const NS = 'http://www.w3.org/2000/svg';

/** Fim deste mês; nos últimos dias, o do mês que vem, que já é o que interessa. */
function forecastDate(t) {
  const end = dateIn(ymOf(t), 31);
  return daysBetween(t, end) >= 5 ? end : dateIn(ymAdd(ymOf(t), 1), 31);
}
function outlook(p) {
  if (p.firstNegative) return `<b>Fica negativo em ${fmtDay(p.firstNegative.date)}</b>: ${brl(p.firstNegative.balance)}`;
  const target = forecastDate(todayStr()),
    at = p.points.find(x => x.date === target);
  const low =
    p.lowest.balance < Math.min(p.start, at.balance) ? `. O menor saldo é ${brl(p.lowest.balance)}, em ${fmtDay(p.lowest.date)}` : '';
  return `Fim de ${monthName(ymOf(target))}: <b>${brl(at.balance)}</b>${low}`;
}

function html() {
  const t = todayStr(),
    cur = ymOf(t),
    until = addDays(t, 15);
  const p = projectBalance(DAYS),
    overdue = overdueList();
  const next = occRange(cur, ymAdd(cur, 1)).filter(o => !o.done && o.date >= t && o.date <= until);
  const tight = budgetStatus(cur).slice(0, 3),
    name = S.profile.name.split(' ')[0];
  const longest = Math.max(...[p.start, ...p.points.map(x => x.balance)].map(v => brl(v).length)); // valores grandes encolhem a letra
  const moves = p.points.some(x => x.delta);
  return `<section class="hero">
      <p class="hero-hi">${greeting()}${name ? `, ${esc(name)}` : ''}</p>
      <h1><span class="hero-label" id="hero-label">Saldo nas contas</span><span class="hero-num num" id="hero-num" style="--chars:${longest}">${brl(p.start)}</span></h1>
      <p class="hero-out" id="hero-out">${S.accounts.length ? outlook(p) : 'Cadastre uma conta para ver seu saldo e a previsão.'}</p>
      ${S.accounts.length && moves ? '<div class="proj" id="proj" tabindex="0" role="slider" aria-label="Previsão do saldo por dia"></div>' : ''}
    </section>
    <button class="quick-open" data-act="quick">${icon('plus')}<span>Escreva: <q>mercado 45,90 ontem</q></span></button>
    ${dataNotices()}
    <div class="cols"><div>
      ${overdue.length ? `<section><h2 class="row"><span>Atrasados</span><small>${plural(overdue.length, 'item', 'itens')}</small></h2>${occList(overdue, '')}</section>` : ''}
      <section><h2 class="row"><span>Próximos 15 dias</span><small>até ${fmtDay(until)}</small></h2>
        ${occList(next, S.accounts.length ? 'Nada vencendo até lá.' : 'Suas contas a pagar e a receber aparecem aqui.')}</section>
    </div><div>
      <section><h2 class="row"><span>Contas</span><button class="link" data-act="go" data-tab="carteira" data-sub="contas">Ver todas</button></h2>
        ${S.accounts.length ? `<ul class="lines">${S.accounts.map(a => `<li><button class="ln-t" data-act="acc-detail" data-id="${a.id}"><b>${swatch(a.color)} ${esc(a.name)}</b></button><b class="num">${brl(a.balance)}</b></li>`).join('')}</ul>` : '<p class="empty">Nenhuma conta ainda.<button class="btn primary" data-act="new-acc">Cadastrar conta</button></p>'}</section>
      ${
        tight.length
          ? `<section><h2 class="row"><span>Orçamento de ${monthName(cur)}</span><button class="link" data-act="go" data-tab="analise" data-sub="orcamento">Ver todo</button></h2>
        <ul class="budgets">${tight.map(b => `<li><p class="row"><span>${esc(b.cat.name)}</span><span class="num ${b.left < 0 ? 'out' : ''}">${b.left < 0 ? `passou ${brl(-b.left)}` : `restam ${brl(b.left)}`}</span></p>${meter(percent(b.spent, b.limit), b.left < 0 ? 'var(--pay)' : catColor(b.cat), `${b.cat.name}: ${Math.round(b.pct)}% do limite`)}</li>`).join('')}</ul></section>`
          : ''
      }
    </div></div>`;
}

/* ── Gráfico da projeção ──
 * Em degraus, porque o saldo só muda nos dias com lançamento. Arrastar mostra o saldo e os itens de cada dia. */
let observer = null;
function mount(root) {
  observer?.disconnect();
  const box = root.querySelector('#proj');
  if (!box) return;
  const p = projectBalance(DAYS),
    n = p.points.length - 1;
  const out = root.querySelector('#hero-out'),
    num = root.querySelector('#hero-num'),
    label = root.querySelector('#hero-label');
  const resting = out.innerHTML;
  let geo = null,
    day = null;

  const draw = () => {
    const W = box.clientWidth,
      H = box.clientHeight,
      top = 10,
      base = H - 22;
    if (!W) return;
    const values = [p.start, ...p.points.map(x => x.balance)],
      hi = Math.max(...values),
      lo = Math.min(...values, 0);
    const x = i => (i / n) * W,
      y = v => base - ((v - lo) / (hi - lo || 1)) * (base - top);
    geo = { W, base, x, y };
    let line = `M0 ${y(p.start).toFixed(1)}`;
    p.points.forEach((pt, i) => {
      line += `V${y(pt.balance).toFixed(1)}H${x(Math.min(n, i + 1)).toFixed(1)}`;
    });
    const ticks = [0, 15, 30, 45]
      .map(
        i =>
          `<text x="${x(i)}" y="${H - 4}" text-anchor="${i === 0 ? 'start' : i === n ? 'end' : 'middle'}">${i ? fmtDay(p.points[i].date) : 'hoje'}</text>`,
      )
      .join('');
    const low = p.points.indexOf(p.lowest);
    box.innerHTML = `<svg xmlns="${NS}" width="${W}" height="${H}" aria-hidden="true">
      <path class="pj-area" d="${line}V${y(Math.max(lo, 0)).toFixed(1)}H0Z"/>
      ${lo < 0 ? `<line class="pj-zero" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>` : ''}
      <path class="pj-line" d="${line}"/>
      <circle class="pj-low" cx="${x(low + 0.5)}" cy="${y(p.lowest.balance)}" r="5"/>
      <g id="pj-cursor" hidden><line y1="0" y2="${base}"/><circle r="6"/></g>${ticks}</svg>`;
    if (day !== null) show(day);
  };
  const show = i => {
    day = Math.min(n, Math.max(0, i));
    const pt = p.points[day],
      cursor = box.querySelector('#pj-cursor'),
      cx = Math.min(geo.W, geo.x(day + 0.5));
    cursor.removeAttribute('hidden');
    cursor.firstElementChild.setAttribute('x1', cx);
    cursor.firstElementChild.setAttribute('x2', cx);
    cursor.lastElementChild.setAttribute('cx', cx);
    cursor.lastElementChild.setAttribute('cy', geo.y(pt.balance));
    label.textContent = day ? `Previsão para ${fmtDay(pt.date)}` : 'Previsão para hoje';
    num.textContent = brl(pt.balance);
    const names = pt.items.map(o => `${o.type === 'receber' ? '+' : '−'} ${o.title}`);
    out.textContent = names.length
      ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` e mais ${names.length - 3}` : '')
      : 'Nada agendado neste dia';
    box.setAttribute('aria-valuenow', day);
    box.setAttribute('aria-valuetext', `${fmtDay(pt.date)}: ${num.textContent}. ${out.textContent}`);
  };
  const rest = () => {
    if (day === null) return;
    day = null;
    box.querySelector('#pj-cursor')?.setAttribute('hidden', '');
    label.textContent = 'Saldo nas contas';
    num.textContent = brl(p.start);
    out.innerHTML = resting;
  };
  box.setAttribute('aria-valuemin', 0);
  box.setAttribute('aria-valuemax', n);
  box.setAttribute('aria-valuenow', 0);
  const at = ev => show(Math.floor(((ev.clientX - box.getBoundingClientRect().left) / geo.W) * n));
  box.addEventListener('pointerdown', at);
  box.addEventListener('pointermove', ev => {
    if (ev.pointerType === 'mouse' || ev.buttons) at(ev);
  });
  for (const type of ['pointerleave', 'pointerup', 'pointercancel', 'blur'])
    box.addEventListener(type, ev => {
      if (type !== 'pointerup' || ev.pointerType !== 'mouse') rest();
    });
  box.addEventListener('keydown', ev => {
    const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 7, PageUp: -7 }[ev.key];
    if (step) {
      ev.preventDefault();
      show((day ?? (step > 0 ? -1 : 0)) + step);
    }
  });
  observer = new ResizeObserver(draw);
  observer.observe(box);
}

registerView('inicio', { html, mount });
