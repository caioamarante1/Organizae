/* Estrutura da tela: abas, desenho, tema, painel de formulários, avisos e registro de ações. */
import { S, save, undo } from '../state.js';
import { cached } from '../engine.js';
import { accrueAll } from '../yield.js';
import { $, cap, esc, plural, setHidden, todayStr, ymOf } from '../util.js';
import { icon } from './icons.js';

const today = todayStr();
/** Estado de navegação (não é gravado). */
export const UI = {
  tab: 'inicio',
  wallet: 'contas',
  report: S.prefs.kind,
  ym: ymOf(today),
  sel: today,
  mode: 'mes', // agenda
  gym: ymOf(today),
  gend: ymOf(today),
  gsel: null, // análise
  sheet: null,
  returnTo: null,
};

/* ── Ações: cada módulo registra as suas; o clique chega por data-act ── */
const actions = {};
export const registerActions = map => Object.assign(actions, map);
export function listenActions() {
  document.addEventListener('click', ev => {
    if (ev.target.id === 'sheet') {
      closeSheet();
      return;
    }
    const el = ev.target.closest('[data-act]');
    if (el && !el.closest('#toast')) $('#toast').hidden = true;
    if (el && !el.disabled) actions[el.dataset.act]?.(el.dataset, el, ev);
  });
}

/* ── Desenho ── */
const TABS = ['inicio', 'agenda', 'carteira', 'analise'];
const views = {};
/** Cada tela é { html(), mount?(raiz) }; `mount` roda depois de o HTML entrar na página. */
export const registerView = (tab, view) => {
  views[tab] = view;
};
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let last = null,
  motionTimer;
function motionClass() {
  const now = { tab: UI.tab, ym: UI.tab === 'analise' ? UI.gym : UI.ym };
  let cls = '';
  if (last && !reduceMotion()) {
    if (now.tab !== last.tab) cls = TABS.indexOf(now.tab) > TABS.indexOf(last.tab) ? 'go-next' : 'go-prev';
    else if (now.ym !== last.ym) cls = now.ym > last.ym ? 'go-next' : 'go-prev';
  }
  last = now;
  return cls;
}
export function render() {
  if (accrueAll()) save(); // rendimentos dos dias que passaram
  const view = $('#view'),
    motion = motionClass();
  setHidden(S.prefs.hide);
  document.body.dataset.tab = UI.tab;
  document.querySelectorAll('.nav [data-tab]').forEach(b => {
    if (b.dataset.tab === UI.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  cached(() => {
    view.innerHTML = views[UI.tab].html();
    views[UI.tab].mount?.(view);
  });
  clearTimeout(motionTimer);
  view.className = motion;
  if (motion)
    motionTimer = setTimeout(() => {
      view.className = '';
    }, 400);
  $('#exbanner').hidden = !S.example;
  $('#hide').innerHTML = icon(S.prefs.hide ? 'eyeOff' : 'eye');
  $('#hide').setAttribute('aria-pressed', S.prefs.hide);
  $('#avatar').innerHTML = avatarHtml();
  $('#avatar').setAttribute('aria-label', S.profile.name ? `Perfil de ${S.profile.name}` : 'Abrir perfil');
  applyTheme();
}
export function goTo(tab, sub) {
  UI.tab = tab;
  if (sub && tab === 'carteira') UI.wallet = sub;
  if (sub && tab === 'analise') UI.report = sub;
  render();
  scrollTo(0, 0);
}

// Voltou ao app em outro dia: atualiza rendimentos, vencimentos e previsão.
let shownOn = today;
document.addEventListener('visibilitychange', () => {
  if (document.hidden || shownOn === todayStr() || document.body.classList.contains('locked')) return;
  shownOn = todayStr();
  render();
});

/* ── Tema ── */
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const { theme } = S.profile;
  const dark = theme === 'dark' || (theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const css = getComputedStyle(document.documentElement);
  const onHero =
    document.body.dataset.tab === 'inicio' && !matchMedia('(min-width: 900px)').matches && !document.body.classList.contains('locked');
  $('meta[name=theme-color]').content = css.getPropertyValue(onHero ? '--hero' : '--bg').trim();
}
darkQuery.addEventListener('change', applyTheme);

/* ── Painel ── */
let closeTimer,
  opener = null;
const background = () => document.querySelectorAll('.app, .nav');
export function openSheet(html, { onSubmit, name = null } = {}) {
  const sheet = $('#sheet'),
    panel = $('#sheet-panel');
  if (sheet.hidden) opener = document.activeElement;
  clearTimeout(closeTimer);
  panel.innerHTML = html;
  panel.scrollTop = 0;
  sheet.classList.remove('closing');
  sheet.hidden = false;
  UI.sheet = name;
  background().forEach(el => {
    el.inert = true;
  });
  const title = panel.querySelector('h2');
  if (title) title.id = 'sheet-title';
  const form = panel.querySelector('form');
  if (form && onSubmit)
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      onSubmit(Object.fromEntries(new FormData(form)), form);
    });
  const first = panel.querySelector('input:not([type=radio]):not([type=file]), select');
  if (first && matchMedia('(pointer: fine)').matches) first.focus();
  else panel.focus({ preventScroll: true });
  return panel;
}
export function closeSheet() {
  const sheet = $('#sheet');
  if (sheet.hidden) return;
  UI.sheet = UI.returnTo = null;
  background().forEach(el => {
    el.inert = false;
  });
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  const finish = () => {
    sheet.hidden = true;
    sheet.classList.remove('closing');
    $('#sheet-panel').innerHTML = '';
  };
  clearTimeout(closeTimer);
  if (reduceMotion()) finish();
  else {
    sheet.classList.add('closing');
    closeTimer = setTimeout(finish, 180);
  }
}
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') closeSheet();
});

/* ── Avisos ── */
let toastTimer;
export function toast(msg, { canUndo = false } = {}) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${canUndo ? '<button data-act="undo">Desfazer</button>' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => {
      el.hidden = true;
    },
    canUndo ? 6000 : 2600,
  );
}
/** Grava, redesenha e avisa. `reopen` abre outro painel em seguida; sem ele, o painel atual fecha. */
export function commit(msg, { canUndo = true, reopen } = {}) {
  const next = reopen || UI.returnTo;
  save();
  if (next) UI.returnTo = null;
  else closeSheet();
  render();
  next?.();
  if (msg) toast(msg, { canUndo });
}
registerActions({
  close: closeSheet,
  go: ({ tab, sub }) => {
    closeSheet();
    goTo(tab, sub);
  },
  undo: () => {
    if (!undo()) return;
    closeSheet();
    render();
    toast('Desfeito');
  },
  hide: () => {
    S.prefs.hide = !S.prefs.hide;
    save();
    render();
  },
});

/* ── Peças usadas por várias telas ── */
const initials = name =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');
export function avatarHtml({ photo, name } = S.profile) {
  if (photo) return `<img src="${esc(photo)}" alt="">`;
  return name?.trim() ? `<span class="ini">${esc(initials(name))}</span>` : icon('person');
}
export function greeting() {
  const h = new Date().getHours();
  if (h < 5 || h >= 18) return 'Boa noite';
  return h < 12 ? 'Bom dia' : 'Boa tarde';
}
export const swatch = color => `<i class="swatch" style="background:${color}"></i>`;
export const catColor = c => `var(--s${c?.slot || 0})`;
export const tag = text => (text ? ` <span class="tag">${esc(text)}</span>` : '');
export const seg = (label, options, value, act) =>
  `<div class="seg" role="group" aria-label="${label}">${options
    .map(([v, text]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${v === value}">${text}</button>`)
    .join('')}</div>`;
export const segRadio = (label, name, options, value) =>
  `<div class="seg" role="radiogroup" aria-label="${label}">${options
    .map(
      ([v, text]) => `<label><input type="radio" name="${name}" value="${v}"${v === value ? ' checked' : ''}><span>${text}</span></label>`,
    )
    .join('')}</div>`;
export const monthNav = (title, act) => `<div class="month-nav">
  <button class="icon-btn" data-act="${act}" data-d="-1" aria-label="Mês anterior">${icon('left')}</button>
  <h1>${cap(title)}</h1>
  <button class="icon-btn" data-act="${act}" data-d="1" aria-label="Próximo mês">${icon('right')}</button></div>`;
export const meter = (pct, color, label) =>
  `<div class="meter" role="img" aria-label="${label}"><i style="width:${Math.min(100, Math.max(0, pct)).toFixed(1)}%;background:${color}"></i></div>`;
export const daysAgo = n => (n === 0 ? 'hoje' : `há ${plural(n, 'dia', 'dias')}`);

/** Confirmação em dois toques, para ações que apagam algo. */
const armed = new WeakSet();
export function twoStep(btn, label) {
  if (armed.has(btn)) return true;
  const original = btn.innerHTML;
  armed.add(btn);
  btn.classList.add('arm');
  btn.textContent = label;
  setTimeout(() => {
    armed.delete(btn);
    btn.classList.remove('arm');
    btn.innerHTML = original;
  }, 4000);
  return false;
}
/** Preto ou branco, o que tiver mais contraste sobre `hex`. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (light + 0.05) >= 4 ? '#ffffff' : '#10182b';
}
