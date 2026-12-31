/* Lançamento por texto: "mercado 45,90 ontem no cartão azul" → lançamento preenchido.
 * Tudo por regras simples, no aparelho. Cada regra reconhece um trecho e o retira; o que sobra é a descrição. */
import { CASH, S } from './state.js';
import { addDays, cents, dateIn, norm, toDate, todayStr, ymAdd, ymOf } from './util.js';
import { cashAccount, catOf } from './engine.js';
import { parseAmount } from './parsers.js';

const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const EDGE_WORDS =
  /^(?:(?:de|do|da|no|na|em|com|por|pra|para|pelo|pela|o|a|um|uma|e)\s+)+|(?:\s+(?:de|do|da|no|na|em|com|por|pra|para|pelo|pela|o|a|e))+$/gi;
const NUMBER = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';

/** Texto com acentos preservados + versão sem acentos, sempre com os mesmos índices. */
class Reader {
  constructor(text) {
    this.text = ` ${text.normalize('NFC').replace(/\s+/g, ' ').trim()} `;
    this.sync();
  }
  sync() {
    this.plain = Array.from(this.text, c => norm(c).slice(0, 1) || ' ').join('');
  }
  /** Procura `re` no texto sem acentos, retira o trecho e devolve o resultado. */
  take(re) {
    const m = this.plain.match(re);
    if (!m) return null;
    this.text = `${this.text.slice(0, m.index)} ${this.text.slice(m.index + m[0].length)}`;
    this.sync();
    return m;
  }
  has(re) {
    return re.test(this.plain);
  }
}

function readDate(r, today, past) {
  if (r.take(/\banteontem\b/)) return addDays(today, -2);
  if (r.take(/\bontem\b/)) return addDays(today, -1);
  if (r.take(/\bhoje\b/)) return today;
  if (r.take(/\bdepois de amanha\b/)) return addDays(today, 2);
  if (r.take(/\bamanha\b/)) return addDays(today, 1);
  let m = r.take(/\b(?:dia )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1) {
    const month = m[2].padStart(2, '0');
    if (m[3]) return dateIn(`${m[3].length === 2 ? `20${m[3]}` : m[3]}-${month}`, +m[1]);
    const near = dateIn(`${today.slice(0, 4)}-${month}`, +m[1]);
    // Sem ano: escolhe a data mais próxima do que a frase indica (já aconteceu ou vai acontecer).
    if (past && near > today) return dateIn(ymAdd(ymOf(near), -12), +m[1]);
    if (!past && near < addDays(today, -60)) return dateIn(ymAdd(ymOf(near), 12), +m[1]);
    return near;
  }
  m = r.take(/\bdia (\d{1,2})\b/);
  if (m && +m[1] >= 1 && +m[1] <= 31) {
    const cur = ymOf(today),
      here = dateIn(cur, +m[1]);
    if (past) return here > today ? dateIn(ymAdd(cur, -1), +m[1]) : here;
    return here < today ? dateIn(ymAdd(cur, 1), +m[1]) : here;
  }
  m = r.take(/\b(?:na |no |proxim[ao] )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira| feira)?\b/);
  if (m) {
    const diff = WEEKDAYS.indexOf(m[1]) - toDate(today).getDay();
    return addDays(today, past ? (diff > 0 ? diff - 7 : diff) : (diff + 7) % 7);
  }
  return null;
}

/** Conta ou cartão citado: primeiro pelo nome inteiro, depois por uma palavra que só ele tem. */
function readPlace(r, type) {
  const wantsCard = r.has(/\bcartao\b|\bcredito\b/),
    wantsAccount = r.has(/\bconta\b|\bdebito\b|\bpix\b/);
  const places = [...S.accounts.map(x => ({ x, card: false })), ...(type === 'pagar' ? S.cards.map(x => ({ x, card: true })) : [])];
  const quote = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const link = '(?:\\b(?:no|na|com|pelo|pela|em|do|da|conta|cartao|banco|debito|credito) )*';
  if (r.take(/\b(?:em|no|com) (?:dinheiro|especie)\b/)) return { x: cashAccount() || { id: CASH }, card: false };
  const byName = [...places]
    .sort((a, b) => b.x.name.length - a.x.name.length)
    .find(p => r.has(new RegExp(`\\b${quote(norm(p.x.name))}\\b`)));
  if (byName) {
    r.take(new RegExp(`${link}\\b${quote(norm(byName.x.name))}\\b`));
    return byName;
  }
  const generic = /^(banco|conta|cartao|do|da|de|credito|debito)$/;
  const hits = places
    .flatMap(p =>
      norm(p.x.name)
        .split(/\s+/)
        .filter(w => w.length > 2 && !generic.test(w))
        .map(w => ({ ...p, w })),
    )
    // Só vale depois de uma preposição ("no roxo"), para não confundir com a descrição.
    .filter(h => r.has(new RegExp(`\\b(?:no|na|com|pelo|pela|cartao|conta|banco|debito|credito) ${quote(h.w)}\\b`)));
  const hit = hits.find(h => (wantsCard ? h.card : wantsAccount ? !h.card : false)) || hits[0];
  if (hit) {
    r.take(new RegExp(`${link}\\b${quote(hit.w)}\\b`));
    return hit;
  }
  if (r.take(/\b(?:no |na |com )?(?:cartao(?: de credito)?|credito)\b/) && type === 'pagar' && S.cards.length === 1)
    return { x: S.cards[0], card: true };
  r.take(/\b(?:no |na |com |por |via )?(?:debito|pix)\b/);
  return null;
}

/** Devolve um rascunho de lançamento, ou null se não houver descrição nem valor. */
export function parseQuick(input, today = todayStr()) {
  if (!input.trim()) return null;
  const r = new Reader(input);
  let type = 'pagar',
    past = false;
  if (r.take(/^ (?:me )?(?:lembrar|lembrete|lembre)(?: de)?\b/)) type = 'lembrete';
  else if (r.take(/^ (?:recebi|ganhei)\b/)) {
    type = 'receber';
    past = true;
  } else if (r.take(/^ (?:receber|vou receber)\b/)) type = 'receber';
  else if (r.take(/^ (?:paguei|gastei|comprei)\b/)) past = true;
  else if (r.take(/^ (?:pagar|comprar)\b/)) past = false;
  else if (r.has(/\bsalario\b|\bfreela\b/)) type = 'receber';

  const monthly = !!r.take(/\b(?:todo mes|todos os meses|todo o mes|mensal(?:mente)?|por mes)\b/);
  const parcels = r.take(/\b(?:em )?(\d{1,3}) ?(?:x|vezes|parcelas)\b(?: de\b)?/);
  const perParcel = parcels && /de$/.test(parcels[0]);
  const count = parcels ? +parcels[1] : 0;
  const date = readDate(r, today, past);

  let amount = 0;
  if (type !== 'lembrete') {
    const m =
      r.take(new RegExp(`r\\$ ?(${NUMBER})`)) ||
      r.take(new RegExp(`(?<![\\w,.])(${NUMBER}) ?(?:reais|real|conto)\\b`)) ||
      r.take(new RegExp(`(?<![\\w,.])(\\d+,\\d{1,2})(?![\\w])`)) ||
      r.take(new RegExp(`(?<![\\w,.])(${NUMBER})(?![\\w])(?!.*(?<![\\w,.])\\d)`));
    if (m) amount = parseAmount(m[1]) || 0;
  }
  const place = type === 'lembrete' ? null : readPlace(r, type);
  const installments = count >= 2 && !monthly;
  if (installments && !perParcel) amount = cents(amount / count);

  const title = r.text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,.;:-]+|[,.;:-]+$/g, '')
    .trim()
    .replace(EDGE_WORDS, '')
    .trim();
  if (!title && !amount) return null;
  const draft = {
    type,
    amount,
    date: date || today,
    title: title ? title[0].toUpperCase() + title.slice(1) : type === 'receber' ? 'Recebimento' : 'Gasto',
    repeat: monthly ? 'monthly' : installments ? 'installments' : 'none',
    count: installments ? count : undefined,
    accountId: place && !place.card ? place.x.id : null,
    cardId: place?.card ? place.x.id : null,
  };
  // Recebimento sem banco citado é dinheiro que está com a pessoa: entra em "Dinheiro em mãos".
  if (type === 'receber' && !draft.accountId) draft.accountId = cashAccount()?.id || CASH;
  if (type !== 'lembrete') draft.categoryId = catOf(draft) || undefined;
  // Já aconteceu: a frase diz ("paguei"), ou a data passou. No cartão quem se paga é a fatura.
  const settled = type !== 'lembrete' && !draft.cardId && draft.repeat === 'none' && draft.date <= today && (past || draft.date < today);
  return { draft, settled, ready: !!draft.title && (type === 'lembrete' || amount > 0) };
}
