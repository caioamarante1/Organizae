/* Rendimento automático de cofrinhos e investimentos.
 * Rende por dia útil (base de 252 dias no ano), como o CDI. O saldo é o bruto: imposto só é cobrado no resgate. */
import { S } from './state.js';
import { addDays, cents, dateIn, pad, sum, toDate, todayStr, uid, ymAdd, ymOf } from './util.js';

const FIXED_HOLIDAYS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
const holidayCache = {};
/** Feriados nacionais em que os bancos não rendem: os fixos e os que dependem da Páscoa. */
function holidays(year) {
  if (holidayCache[year]) return holidayCache[year];
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451),
    n = h + l - 7 * m + 114;
  const easter = `${year}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`;
  // Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi.
  const moving = [-48, -47, -2, 60].map(days => addDays(easter, days));
  return (holidayCache[year] = new Set([...FIXED_HOLIDAYS.map(d => `${year}-${d}`), ...moving]));
}
export const isBusinessDay = date => ![0, 6].includes(toDate(date).getDay()) && !holidays(Number(date.slice(0, 4))).has(date);

/** Taxa de um dia útil. `y` = { mode: 'cdi' | 'fixed', rate }: % do CDI ou % ao ano. */
export function dailyRate(y, cdi = S.cdi.rate) {
  const perDay = yearly => (1 + yearly / 100) ** (1 / 252) - 1;
  return y.mode === 'cdi' ? perDay(cdi) * (y.rate / 100) : perDay(y.rate);
}
/** Quanto `balance` rende em `days` dias úteis. */
export const estimate = (balance, y, days, cdi) => cents(Math.max(0, balance) * ((1 + dailyRate(y, cdi)) ** days - 1));

const fmtRate = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
export const yieldLabel = y => (y.mode === 'cdi' ? `${fmtRate(y.rate)}% do CDI` : `${fmtRate(y.rate)}% ao ano`);

/** Soma o rendimento dos dias úteis que passaram desde a última vez. Devolve true se algo mudou.
 *  O dia de hoje ainda não rendeu: entra amanhã. Frações de centavo ficam guardadas em `frac`. */
export function accrue(account, today = todayStr()) {
  const y = account.yield;
  if (!y || y.last >= today) return false;
  const rate = dailyRate(y);
  for (let date = y.last; date < today; date = addDays(date, 1)) {
    if (!isBusinessDay(date) || account.balance <= 0) continue;
    const earned = account.balance * rate + y.frac,
      whole = Math.floor(earned * 100 + 1e-9) / 100;
    y.frac = earned - whole;
    if (whole) {
      account.balance = cents(account.balance + whole);
      record(account.id, date, whole);
    }
  }
  y.last = today;
  return true;
}
/** Um registro por mês no extrato, para não encher a lista. */
function record(accountId, date, amount) {
  const ym = ymOf(date);
  const entry = S.adjusts.find(x => x.kind === 'yield' && x.accountId === accountId && ymOf(x.date) === ym);
  if (entry) Object.assign(entry, { date, delta: cents(entry.delta + amount) });
  else S.adjusts.push({ id: uid(), kind: 'yield', accountId, date, delta: amount });
}
export const accrueAll = today => S.accounts.map(a => accrue(a, today)).some(Boolean);

/** Rendimento bruto da conta: neste mês e no total. */
export function earnings(accountId) {
  const list = S.adjusts.filter(x => x.kind === 'yield' && x.accountId === accountId),
    cur = ymOf(todayStr());
  return {
    month: cents(
      sum(
        list.filter(x => ymOf(x.date) === cur),
        x => x.delta,
      ),
    ),
    total: cents(sum(list, x => x.delta)),
  };
}
/** Dias úteis dos próximos 30 dias corridos, para estimar o rendimento de um mês. */
export function businessDaysAhead(from = todayStr()) {
  const end = dateIn(ymAdd(ymOf(from), 1), Number(from.slice(8)));
  let n = 0;
  for (let date = from; date < end; date = addDays(date, 1)) if (isBusinessDay(date)) n++;
  return n;
}
