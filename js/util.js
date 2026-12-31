/* Utilidades sem estado: datas, dinheiro e texto.
 * Datas são textos "AAAA-MM-DD" e meses são "AAAA-MM", sempre no fuso do aparelho. */
import { norm, parseAmount } from './parsers.js';

export { norm };

/* ── Datas ── */
export const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => isoOf(new Date());
export const ymOf = date => date.slice(0, 7);
export const dayOf = date => Number(date.slice(8));
export const toDate = date => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (date, n) => {
  const d = toDate(date);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const ymDiff = (a, b) => {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
};
export const ymAdd = (ym, k) => {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + k;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
};
export const daysIn = ym => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
/** Dia do mês respeitando meses curtos: dateIn('2026-02', 31) → '2026-02-28'. */
export const dateIn = (ym, day) => `${ym}-${pad(Math.min(day, daysIn(ym)))}`;

/** Datas em português, com o nome do mês em maiúscula (escolha de estilo do app). */
const dateFmt = opts => {
  const f = new Intl.DateTimeFormat('pt-BR', opts);
  const text = part => (part.type === 'month' ? cap(part.value) : part.value);
  return date => f.formatToParts(toDate(date)).map(text).join('').replace(/\./g, '');
};
export const fmtDate = dateFmt({ weekday: 'short', day: '2-digit', month: 'short' });
export const fmtDay = dateFmt({ day: 'numeric', month: 'short' });
const monthFmt = dateFmt({ month: 'long', year: 'numeric' });
const monthNameFmt = dateFmt({ month: 'long' });
const monthShortFmt = dateFmt({ month: 'short' });
export const fmtMonth = ym => monthFmt(ym + '-01');
export const monthName = ym => monthNameFmt(ym + '-01');
export const monthShort = ym => monthShortFmt(ym + '-01');

/* ── Dinheiro ── */
export const cents = n => Math.round(n * 100) / 100;
export const sum = (list, pick = x => x) => list.reduce((acc, x) => acc + (Number(pick(x)) || 0), 0);

let hidden = false;
/** Modo privado: todos os valores formatados viram "R$ ••••". */
export const setHidden = v => {
  hidden = !!v;
};

const brlFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const MASK = 'R$ ••••';
export const brl = n => (hidden ? MASK : brlFmt.format(Number(n) || 0));
export const brlShort = v => {
  if (hidden) return MASK;
  if (Math.abs(v) < 1000) return `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
  return `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
};
/** Lê o que a pessoa digitou ("1.500", "1.234,56", "-20", "R$ 10"); vazio ou inválido vira 0. */
export const parseMoney = v => parseAmount(v) || 0;
/** Valor para preencher um campo de texto. */
export const moneyIn = n => (n ? n.toFixed(2).replace('.', ',') : '');
export const percent = (v, total) => (total ? (v / total) * 100 : 0);
export const fmtPct = p => `${p.toLocaleString('pt-BR', { maximumFractionDigits: Math.abs(p) < 10 ? 1 : 0 })}%`;
/** Classe de cor só quando há valor. */
export const ifValue = (cls, v) => (Math.abs(Number(v) || 0) >= 0.005 ? cls : '');

/* ── Texto e DOM ── */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
export const $ = sel => document.querySelector(sel);
