/* Início: saldo de hoje, para onde ele vai nos próximos 45 dias e o que está vencendo. */
import { S } from '../state.js';
import { budgetStatus, cashAccount, eventById, forecast, occRange, overdueList, projectBalance, resolveAccount } from '../engine.js';
import {
  addDays,
  brl,
  dateIn,
  daysBetween,
  esc,
  fmtDay,
  ifValue,
  monthName,
  percent,
  plural,
  sum,
  todayStr,
  ymAdd,
  ymOf,
} from '../util.js';
import { icon } from '../ui/icons.js';
import { catColor, commit, greeting, meter, openSheet, registerActions, registerView, swatch, toast } from '../ui/shell.js';
import { accOptions, cashOption } from '../ui/forms.js';
import { occList } from '../ui/occ.js';
import { dataNotices } from '../ui/profile.js';

const DAYS = 45;
const NS = 'http://www.w3.org/2000/svg';

/** Fim deste mês; nos últimos dias, o do mês que vem, que já é o que interessa. */
function forecastDate(t) {
  const end = dateIn(ymOf(t), 31);
  return daysBetween(t, end) >= 5 ? end : dateIn(ymAdd(ymOf(t), 1), 31);
}
/** Só fala do menor saldo quando ele é um alerta; a previsão em si fica no quadro grande. */
function outlook(p, end) {
  if (p.firstNegative) return `<b>Fica negativo em ${fmtDay(p.firstNegative.date)}</b>: ${brl(p.firstNegative.balance)}`;
  return p.lowest.balance < Math.min(p.start, end.balance)
    ? `Menor saldo: <b>${brl(p.lowest.balance)}</b>, em ${fmtDay(p.lowest.date)}`
    : 'Arraste no gráfico para ver cada dia';
}
const currentForecast = () => {
  const p = projectBalance(DAYS);
  return { p, end: forecast(p, forecastDate(todayStr())) };
};

/** As contas que formam o saldo total. */
const accountStrip = () =>
  S.accounts.length
    ? `<ul class="strip" aria-label="Contas que formam o saldo">${S.accounts.map(a => `<li><button data-act="acc-detail" data-id="${a.id}"><span>${swatch(a.color)} ${esc(a.name)}</span><b class="num">${brl(a.balance)}</b></button></li>`).join('')}${cashAccount() ? '' : `<li><button data-act="open-cash"><span>${swatch('var(--sun)')} Dinheiro em mãos</span><b class="num">${brl(0)}</b></button></li>`}<li><button class="strip-add" data-act="new-acc">${icon('plus')}Conta</button></li></ul>`
    : '<p class="empty start">Reúna aqui todas as suas contas, até o dinheiro da carteira.<button class="btn primary" data-act="new-acc">Cadastrar conta</button></p>';

/* ── Dinheiro a receber sem conta ── */
function looseNotice(loose) {
  if (!loose.length) return '';
  return `<button class="notice loose" data-act="loose"><span><b>${brl(sum(loose, o => o.amount))} a receber sem conta definida</b><small>Já está somado na previsão. Falta dizer em qual conta entra.</small></span><span class="notice-go">Definir</span></button>`;
}
function looseSheet() {
  // Uma série mensal aparece uma vez só: a escolha vale para todos os meses.
  const events = [...new Set(currentForecast().end.loose.map(o => o.refId))].map(eventById);
  openSheet(
    `<h2>Onde este dinheiro entra?</h2>
    <p class="lead">O valor já conta na previsão. Ao marcar como recebido, ele entra no saldo da conta escolhida.</p>
    <form class="f" autocomplete="off">
      ${events.map(e => `<label class="fl"><span class="row"><span>${esc(e.title)}, ${e.repeat === 'monthly' ? 'todo mês' : fmtDay(e.date)}</span><b class="num in">+${brl(e.amount)}</b></span><select name="${e.id}">${accOptions(null, 'Escolher depois')}${cashOption()}</select></label>`).join('')}
      <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Salvar</button></div>
    </form>`,
    {
      onSubmit: d => {
        const chosen = events.filter(e => d[e.id]);
        if (!chosen.length) {
          toast('Escolha pelo menos uma conta');
          return;
        }
        for (const e of chosen) e.accountId = resolveAccount(d[e.id]);
        commit('Conta definida');
      },
    },
  );
}

/* ── A conta da previsão, item por item ── */
function forecastSheet() {
  const { p, end } = currentForecast();
  const group = (title, sign, total, list) =>
    list.length ? `<h3 class="row"><span>${title}</span><span class="num">${sign}${brl(total)}</span></h3>${occList(list, '')}` : '';
  openSheet(`<h2>Previsão para ${fmtDay(end.date)}</h2>
    <dl class="ledger">
      ${S.accounts.length > 1 ? S.accounts.map(a => `<div class="part"><dt>${esc(a.name)}</dt><dd class="num">${brl(a.balance)}</dd></div>`).join('') : ''}
      <div><dt>Saldo total hoje</dt><dd class="num">${brl(p.start)}</dd></div>
      <div><dt>A receber</dt><dd class="num ${ifValue('in', end.totalIn)}">+${brl(end.totalIn)}</dd></div>
      <div><dt>A pagar</dt><dd class="num ${ifValue('out', end.totalOut)}">−${brl(end.totalOut)}</dd></div>
      <div class="ledger-end"><dt>Previsão</dt><dd class="num">${brl(end.balance)}</dd></div>
    </dl>
    ${end.loose.length ? `${looseNotice(end.loose)}` : ''}
    ${group('A receber', '+', end.totalIn, end.income)}
    ${group('A pagar', '−', end.totalOut, end.expenses)}
    ${end.income.length || end.expenses.length ? '' : '<p class="empty">Nada agendado até lá, então a previsão é igual ao saldo de hoje.</p>'}
    ${S.accounts.some(a => a.yield) ? '<p class="hint">O que o dinheiro guardado ainda vai render não entra na previsão.</p>' : ''}
    <div class="actions"><button type="button" class="btn" data-act="close">Fechar</button></div>`);
}
registerActions({ forecast: forecastSheet, loose: looseSheet });

function html() {
  const t = todayStr(),
    cur = ymOf(t),
    until = addDays(t, 15);
  const { p, end } = currentForecast(),
    overdue = overdueList();
  const next = occRange(cur, ymAdd(cur, 1)).filter(o => !o.done && o.date >= t && o.date <= until);
  const tight = budgetStatus(cur).slice(0, 3),
    name = S.profile.name.split(' ')[0];
  const longest = Math.max(...[p.start, ...p.points.map(x => x.balance)].map(v => brl(v).length)); // valores grandes encolhem a letra
  const moves = p.points.some(x => x.delta);
  return `<section class="hero">
      <p class="hero-hi">${greeting()}${name ? `, ${esc(name)}` : ''}</p>
      <div class="figures" style="--chars:${longest}">
        <h1><span class="hero-label" id="hero-label">Saldo total hoje</span><span class="hero-num num" id="hero-num">${brl(p.start)}</span></h1>
        ${S.accounts.length ? `<p><span class="hero-label">Previsão para o fim de ${monthName(ymOf(end.date))}</span><span class="hero-num num" id="hero-end">${brl(end.balance)}</span></p>` : ''}
      </div>
      ${
        S.accounts.length
          ? `<button class="sum" data-act="forecast"><span>A receber<b class="num">+${brl(end.totalIn)}</b></span><span>A pagar<b class="num">−${brl(end.totalOut)}</b></span><span class="sum-go">Ver detalhes</span></button>
      <p class="hero-out" id="hero-out">${outlook(p, end)}</p>`
          : '<p class="hero-out">Cadastre uma conta para ver seu saldo e a previsão.</p>'
      }
      ${S.accounts.length && moves ? '<div class="proj" id="proj" tabindex="0" role="slider" aria-label="Previsão do saldo por dia"></div>' : ''}
    </section>
    ${accountStrip()}
    ${looseNotice(end.loose)}
    <button class="quick-open" data-act="quick">${icon('plus')}<span>Escreva: <q>mercado 45,90 ontem</q></span></button>
    ${dataNotices()}
    <div class="${tight.length ? 'cols' : 'cols single'}"><div>
      ${overdue.length ? `<section><h2 class="row"><span>Atrasados</span><small>${plural(overdue.length, 'item', 'itens')}</small></h2>${occList(overdue, '')}</section>` : ''}
      <section><h2 class="row"><span>Próximos 15 dias</span><small>até ${fmtDay(until)}</small></h2>
        ${occList(next, S.accounts.length ? 'Nada vencendo até lá.' : 'Suas contas a pagar e a receber aparecem aqui.')}</section>
    </div><div>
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
    label.textContent = 'Saldo total hoje';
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
