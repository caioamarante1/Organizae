/* Estado do app e gravação no aparelho (localStorage).
 * `S` é a única fonte de verdade. Outros módulos leem `S` e mudam suas listas; só este arquivo troca o objeto inteiro. */
import { dateIn, addDays, todayStr, uid, ymAdd, ymOf } from './util.js';

// A chave é a mesma desde a primeira versão, para ninguém perder dados ao atualizar.
export const KEY = 'meucaixa.v1';
export const VERSION = 2;

export const COLORS = ['#2a52c4', '#7b3fe4', '#e0712c', '#1c8551', '#c2332f', '#0f8a9a', '#c79a12', '#5b6a67'];
/** Valor de formulário para dinheiro vivo; vira uma conta "Dinheiro em mãos" ao salvar. */
export const CASH = 'cash';
export const ACC_TYPES = ['Conta corrente', 'Poupança', 'Carteira', 'Investimento', 'Conta digital', 'Cofrinho'];

/* `slot` é uma das 8 cores da paleta de gráficos (--s1…--s8, validada para daltonismo) ou 0 = cinza. */
const DEFAULT_CATS = [
  ['moradia', 'Moradia', 'gasto', 1],
  ['alimentacao', 'Alimentação', 'gasto', 2],
  ['transporte', 'Transporte', 'gasto', 3],
  ['contas', 'Contas da casa', 'gasto', 4],
  ['lazer', 'Lazer e assinaturas', 'gasto', 5],
  ['saude', 'Saúde', 'gasto', 6],
  ['compras', 'Compras', 'gasto', 7],
  ['dividas', 'Dívidas', 'gasto', 8],
  ['outros', 'Outros gastos', 'gasto', 0],
  ['salario', 'Salário', 'receita', 1],
  ['extra', 'Renda extra', 'receita', 3],
  ['outras-receitas', 'Outras receitas', 'receita', 0],
];
/** CDI em vigor quando esta versão saiu (Banco Central, 29/12/2026). A pessoa atualiza quando a taxa mudar. */
const DEFAULT_CDI = { rate: 13.65, at: '2026-12-29' };
const defaultCategories = () => DEFAULT_CATS.map(([id, name, kind, slot]) => ({ id, name, kind, slot }));

/* ── Normalização ──
 * Tudo que entra (dados antigos, backup colado) passa por aqui: completa o que falta e
 * descarta o que não tem o formato esperado, para nenhum texto virar código na tela. */
const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const safeId = v => (/^[\w-]{1,64}$/.test(v) ? v : null);
const color = v => (/^#[0-9a-f]{6}$/i.test(v) ? v : COLORS[0]);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isYm = v => /^\d{4}-\d{2}$/.test(v);
const ymOr = (v, other) => (isYm(v) ? v : other);
const day = v => Math.min(31, Math.max(1, Math.round(num(v)) || 1));
const oneOf = (v, options) => (options.includes(v) ? v : options[0]);
const yieldOf = y =>
  y && num(y.rate) > 0 && isDate(y.last)
    ? { mode: oneOf(y.mode, ['cdi', 'fixed']), rate: num(y.rate), last: y.last, frac: num(y.frac) }
    : null;
const withId = items => list(items).filter(x => safeId(x.id));

export function normalize(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const profile = d.profile || {};
  const cats = withId(d.categories);
  const done = {};
  for (const [key, dn] of Object.entries(d.done || {})) {
    if (!/^(ev|card|debt):[\w-]+\|\d{4}-\d{2}(-\d{2})?$/.test(key) || !dn || typeof dn !== 'object') continue;
    done[key] = { ...dn, amount: num(dn.amount) };
  }
  const budgets = {};
  for (const [id, v] of Object.entries(d.budgets || {})) if (safeId(id) && num(v) > 0) budgets[id] = num(v);
  return {
    version: VERSION,
    example: !!d.example,
    onboarded: !!d.onboarded,
    createdAt: isDate(d.createdAt) ? d.createdAt : todayStr(),
    backupAt: isDate(d.backupAt) ? d.backupAt : null,
    profile: {
      name: String(profile.name || ''),
      photo: /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(profile.photo || '') ? profile.photo : '',
      theme: oneOf(profile.theme, ['auto', 'light', 'dark']),
    },
    prefs: { chart: oneOf(d.prefs?.chart, ['pie', 'bars']), kind: oneOf(d.prefs?.kind, ['gasto', 'receita']), hide: !!d.prefs?.hide },
    security: { enabled: false, credId: '', pinHash: '', pinSalt: '', lockAfter: 60, ...d.security },
    categories: cats.length
      ? cats.map(c => ({
          id: c.id,
          name: String(c.name || 'Categoria'),
          kind: oneOf(c.kind, ['gasto', 'receita']),
          slot: Math.min(8, Math.max(0, Math.round(num(c.slot)))),
        }))
      : defaultCategories(),
    accounts: withId(d.accounts).map(a => ({
      ...a,
      name: String(a.name || 'Conta'),
      type: String(a.type || ACC_TYPES[0]),
      balance: num(a.balance),
      color: color(a.color),
      yield: yieldOf(a.yield),
    })),
    cdi: num(d.cdi?.rate) > 0 && isDate(d.cdi.at) ? { rate: num(d.cdi.rate), at: d.cdi.at } : { ...DEFAULT_CDI },
    cards: withId(d.cards).map(c => ({
      ...c,
      name: String(c.name || 'Cartão'),
      limit: num(c.limit),
      closingDay: day(c.closingDay),
      dueDay: day(c.dueDay),
      openingInvoice: num(c.openingInvoice),
      openingYm: ymOr(c.openingYm, null),
      accountId: safeId(c.accountId),
      color: color(c.color),
    })),
    debts: withId(d.debts)
      .filter(x => isYm(x.firstYm))
      .map(x => ({
        ...x,
        name: String(x.name || 'Dívida'),
        creditor: String(x.creditor || ''),
        installmentValue: num(x.installmentValue),
        installments: Math.max(1, Math.round(num(x.installments))),
        paidBefore: Math.max(0, Math.round(num(x.paidBefore))),
        dueDay: day(x.dueDay),
        accountId: safeId(x.accountId),
      })),
    events: withId(d.events)
      .filter(e => isDate(e.date))
      .map(e => ({
        ...e,
        type: oneOf(e.type, ['pagar', 'receber', 'lembrete', 'transferir']),
        title: String(e.title || 'Sem descrição'),
        amount: num(e.amount),
        repeat: oneOf(e.repeat, ['none', 'monthly', 'installments']),
        endYm: ymOr(e.endYm, undefined),
        fatYm: ymOr(e.fatYm, undefined),
      })),
    adjusts: list(d.adjusts)
      .filter(a => isDate(a.date))
      .map(a => ({ ...a, delta: num(a.delta) })),
    goals: withId(d.goals).map(g => ({
      id: g.id,
      name: String(g.name || 'Meta'),
      target: num(g.target),
      saved: num(g.saved),
      byYm: ymOr(g.byYm, null),
      accountId: safeId(g.accountId),
      color: color(g.color),
    })),
    budgets,
    done,
  };
}

/* ── Leitura e gravação ── */
/** Problema de armazenamento a avisar na tela: 'corrupt' | 'full' | null. */
export let storageIssue = null;
export let S = load();
let lastSaved = JSON.stringify(S);
let undoPoint = null;

function readStorage() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function load() {
  const text = readStorage();
  if (!text) return normalize({});
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data?.accounts)) throw new Error('formato inesperado');
    // Quem já usava o app antes da tela de boas-vindas não precisa passar por ela.
    if (data.onboarded === undefined) data.onboarded = !!(data.profile?.name || (!data.example && data.accounts.length));
    return normalize(data);
  } catch (e) {
    // Nunca descarta dados que não conseguiu ler: guarda uma cópia antes de começar de novo.
    console.error('Dados ilegíveis:', e);
    storageIssue = 'corrupt';
    try {
      localStorage.setItem(`${KEY}.recuperar`, text);
    } catch {
      /* sem espaço */
    }
    return normalize({});
  }
}

export function save() {
  const text = JSON.stringify(S);
  if (text === lastSaved) return;
  undoPoint = lastSaved;
  lastSaved = text;
  try {
    localStorage.setItem(KEY, text);
    if (storageIssue === 'full') storageIssue = null;
  } catch {
    storageIssue = 'full';
  }
}
/** Volta ao estado anterior à última gravação. */
export function undo() {
  if (!undoPoint) return false;
  S = normalize(JSON.parse(undoPoint));
  save();
  undoPoint = null;
  return true;
}
export function replaceState(data) {
  S = normalize(data);
}
export function reloadFromStorage() {
  S = load();
  lastSaved = JSON.stringify(S);
  undoPoint = null;
}
export function wipeStorage() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(`${KEY}.recuperar`);
  } catch {
    /* armazenamento bloqueado */
  }
}

/* ── Backup ── */
/** O bloqueio (biometria e PIN) pertence ao aparelho e não vai no arquivo. */
export function backupText() {
  const { security: _security, ...data } = S;
  return JSON.stringify(data);
}
/** Lê um backup; lança erro se o texto não for do Organizaê. */
export function readBackup(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.accounts)) throw new Error('não é um backup do Organizaê');
  return normalize({ ...data, profile: data.profile || S.profile, security: S.security, onboarded: true });
}

/* ── Pontos de partida ── */
/** Mantém perfil, categorias, preferências e bloqueio ao limpar os dados. */
const keep = () => ({
  onboarded: S.onboarded,
  profile: S.profile,
  categories: S.categories,
  prefs: S.prefs,
  cdi: S.cdi,
  security: S.security,
});
export const emptyData = () => normalize(keep());

export function sampleData() {
  const t = todayStr(),
    cur = ymOf(t);
  const azul = uid(),
    roxo = uid(),
    reserva = uid(),
    cardRoxo = uid(),
    cardAzul = uid();
  const ev = (type, title, amount, date, extra = {}) => ({ id: uid(), type, title, amount, date, repeat: 'none', ...extra });
  const ago = (months, dayNumber) => dateIn(ymAdd(cur, -months), dayNumber);
  return normalize({
    ...keep(),
    example: true,
    accounts: [
      { id: azul, name: 'Banco Azul', type: 'Conta corrente', balance: 2340.5, color: COLORS[0] },
      { id: roxo, name: 'Banco Roxo', type: 'Conta digital', balance: 860.15, color: COLORS[1] },
      { id: reserva, name: 'Reserva', type: 'Cofrinho', balance: 1850, color: COLORS[3], yield: { mode: 'cdi', rate: 100, last: t } },
    ],
    cards: [
      {
        id: cardRoxo,
        name: 'Cartão Roxo',
        limit: 6000,
        closingDay: 3,
        dueDay: 10,
        color: COLORS[1],
        openingInvoice: 312.6,
        openingYm: ymAdd(cur, 1),
        accountId: roxo,
      },
      { id: cardAzul, name: 'Cartão Azul', limit: 2500, closingDay: 25, dueDay: 5, color: COLORS[0], accountId: azul },
    ],
    debts: [
      {
        id: uid(),
        name: 'Empréstimo pessoal',
        creditor: 'Banco Azul',
        installmentValue: 512.4,
        installments: 24,
        paidBefore: 7,
        firstYm: ymAdd(cur, -7),
        dueDay: 20,
        accountId: azul,
      },
      { id: uid(), name: 'Devolver para a Ana', creditor: 'Ana', installmentValue: 150, installments: 2, firstYm: cur, dueDay: 28 },
    ],
    goals: [
      { id: uid(), name: 'Reserva de emergência', target: 6000, accountId: reserva, byYm: ymAdd(cur, 14), color: COLORS[3] },
      { id: uid(), name: 'Viagem para a praia', target: 2400, saved: 900, byYm: ymAdd(cur, 6), color: COLORS[2] },
    ],
    budgets: { alimentacao: 900, transporte: 300, lazer: 150, contas: 380 },
    events: [
      ev('receber', 'Salário', 4200, ago(5, 5), { repeat: 'monthly', accountId: azul }),
      ev('pagar', 'Aluguel', 1400, ago(5, 10), { repeat: 'monthly', accountId: azul }),
      ev('pagar', 'Internet', 119.9, ago(5, 15), { repeat: 'monthly', accountId: roxo }),
      ev('transferir', 'Guardar na reserva', 300, ago(5, 6), { repeat: 'monthly', fromId: azul, toId: reserva }),
      ev('pagar', 'Combustível', 250, ago(5, 6), { repeat: 'monthly', cardId: cardRoxo }),
      ev('pagar', 'Streaming', 39.9, ago(5, 8), { repeat: 'monthly', cardId: cardAzul }),
      ev('pagar', 'Notebook', 389.9, ago(2, 12), { repeat: 'installments', count: 10, cardId: cardRoxo }),
      ev('pagar', 'Conta de luz', 187.2, ago(2, 9), { accountId: azul }),
      ev('pagar', 'Conta de luz', 198.64, ago(1, 9), { accountId: azul }),
      ev('pagar', 'Conta de luz', 210.37, addDays(t, 4), { accountId: azul }),
      ev('pagar', 'Mercado', 612.35, ago(2, 13), { accountId: roxo }),
      ev('pagar', 'Mercado', 548.9, ago(1, 12), { accountId: roxo }),
      ev('pagar', 'Mercado', 486.2, addDays(t, -9), { cardId: cardAzul }),
      ev('pagar', 'Feira e açougue', 178.4, addDays(t, 1), { accountId: roxo }),
      ev('pagar', 'Restaurante', 132, ago(1, 14), { accountId: roxo }),
      ev('pagar', 'Farmácia', 86.5, ago(2, 18), { accountId: azul }),
      ev('pagar', 'Cinema', 64, ago(1, 20), { cardId: cardAzul }),
      ev('pagar', 'Dentista', 320, addDays(t, 17), { accountId: azul }),
      ev('receber', 'Freela site', 1200, addDays(t, 9), { accountId: roxo }),
      ev('lembrete', 'Renegociar plano do celular', 0, addDays(t, 2)),
    ],
  });
}
