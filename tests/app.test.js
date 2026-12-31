/* Testes das regras do app. Rode com: npm test */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as state from '../js/state.js';
import * as engine from '../js/engine.js';
import * as parsers from '../js/parsers.js';
import { accrue, dailyRate, earnings, estimate, isBusinessDay } from '../js/yield.js';
import { parseQuick } from '../js/quickadd.js';
import { addDays, dateIn, fmtDay, fmtMonth, monthName, monthShort, parseMoney, todayStr, ymAdd, ymOf } from '../js/util.js';

const t = todayStr(),
  cur = ymOf(t);
const bank = { id: 'a', name: 'Banco Azul', balance: 1000 },
  other = { id: 'b', name: 'Banco Roxo', balance: 500 };
const card = { id: 'c', name: 'Cartão Roxo', limit: 1000, closingDay: 3, dueDay: 10 };
const load = data => state.replaceState({ accounts: [bank, other], ...data });
const balance = id => engine.accountById(id).balance;
const bill = extra => ({
  id: 'e',
  type: 'pagar',
  title: 'Aluguel',
  amount: 100,
  date: dateIn(ymAdd(cur, -2), 10),
  repeat: 'monthly',
  accountId: 'a',
  ...extra,
});
const payAll = months =>
  months.forEach(ym =>
    engine
      .occurrencesFor(ym)
      .filter(o => !o.done)
      .forEach(o => engine.markDone(o, { amount: o.amount, accountId: o.accountId })),
  );

beforeEach(() => load({}));

test('valores digitados no formato brasileiro', () => {
  const cases = { '1.500': 1500, '1.234,56': 1234.56, '1500,5': 1500.5, '12.50': 12.5, '-20': -20, 'R$ 10,00': 10, '': 0, abc: 0 };
  for (const [text, value] of Object.entries(cases)) assert.equal(parseMoney(text), value, text);
});

test('meses aparecem com inicial maiúscula', () => {
  assert.deepEqual(
    [fmtMonth('2027-01'), monthName('2027-03'), fmtDay('2027-01-04'), monthShort('2026-12')],
    ['Janeiro de 2027', 'Março', '4 de Jan', 'Dez'],
  );
});

test('meses curtos e virada de ano', () => {
  assert.equal(dateIn('2027-02', 31), '2027-02-28');
  assert.equal(ymAdd('2026-12', 1), '2027-01');
  assert.equal(ymAdd('2026-01', -1), '2025-12');
});

test('compra no cartão cai na fatura certa', () => {
  assert.equal(engine.faturaYm({ closingDay: 3, dueDay: 10 }, '2026-12-02'), '2026-12');
  assert.equal(engine.faturaYm({ closingDay: 3, dueDay: 10 }, '2026-12-03'), '2027-01');
  assert.equal(engine.faturaYm({ closingDay: 25, dueDay: 5 }, '2026-12-24'), '2027-01');
  assert.equal(engine.faturaYm({ closingDay: 25, dueDay: 5 }, '2026-12-25', 2), '2027-04');
});

test('limite usado soma parcelas futuras e ignora faturas pagas', () => {
  load({
    cards: [card],
    events: [bill({ id: 'n', amount: 50, repeat: 'installments', count: 60, cardId: 'c', accountId: null, date: t })],
  });
  assert.equal(engine.cardUsed(engine.cardById('c')), 3000);
  engine.markDone(
    engine.occurrencesFor(engine.openFaturaYm(card)).find(o => o.kind === 'card'),
    { amount: 50, accountId: 'a' },
  );
  assert.equal(engine.cardUsed(engine.cardById('c')), 2950);
  assert.equal(balance('a'), 950);
});

test('mudar o dia de uma conta mensal mantém os meses pagos', () => {
  load({ events: [bill()] });
  payAll([ymAdd(cur, -2), ymAdd(cur, -1)]);
  assert.equal(balance('a'), 800);
  engine.updateEvent(engine.eventById('e'), bill({ date: dateIn(ymAdd(cur, -2), 12) }));
  assert.equal(engine.occRange(ymAdd(cur, -2), ymAdd(cur, -1)).filter(o => o.done).length, 2);
  assert.equal(balance('a'), 800);
});

test('corrigir valor e conta de um gasto pago acerta os saldos', () => {
  load({ events: [bill({ repeat: 'none', date: t })] });
  payAll([cur]);
  engine.updateEvent(engine.eventById('e'), bill({ repeat: 'none', date: t, amount: 150, accountId: 'b' }));
  assert.equal(balance('a'), 1000);
  assert.equal(balance('b'), 350);
});

test('reajuste vale só do mês escolhido em diante', () => {
  load({ events: [bill()] });
  payAll([ymAdd(cur, -2), ymAdd(cur, -1)]);
  engine.splitSeries(engine.eventById('e'), bill({ amount: 130 }), cur);
  assert.deepEqual(
    [-2, -1, 0, 1].map(k => engine.occurrencesFor(ymAdd(cur, k)).map(o => o.amount)),
    [[100], [100], [130], [130]],
  );
  assert.equal(engine.occurrencesFor(ymAdd(cur, -1))[0].done, true);
});

test('encerrar mantém o histórico; excluir avulso devolve o saldo; excluir série não mexe nele', () => {
  load({ events: [bill()] });
  payAll([ymAdd(cur, -2)]);
  engine.endSeries(engine.eventById('e'), cur);
  assert.equal(engine.occurrencesFor(cur).length, 0);
  assert.equal(engine.occurrencesFor(ymAdd(cur, -2))[0].done, true);
  engine.deleteItem('event', 'e');
  assert.equal(balance('a'), 900);
  load({ events: [bill({ repeat: 'none', date: t })] });
  payAll([cur]);
  engine.deleteItem('event', 'e');
  assert.equal(balance('a'), 1000);
});

test('transferência move o dinheiro e desfaz', () => {
  load({ events: [{ id: 'x', type: 'transferir', title: 'Pix', amount: 200, date: t, fromId: 'a', toId: 'b' }] });
  engine.settleEvent(engine.eventById('x'));
  assert.deepEqual([balance('a'), balance('b')], [800, 700]);
  engine.unmarkDone(engine.findOcc(`ev:x|${t}`));
  assert.deepEqual([balance('a'), balance('b')], [1000, 500]);
});

test('projeção soma o que está agendado e acha o menor saldo', () => {
  load({
    events: [
      bill({ id: '1', repeat: 'none', date: addDays(t, 2), amount: 1700 }),
      bill({ id: '2', repeat: 'none', date: addDays(t, 5), amount: 900, type: 'receber' }),
      bill({ id: '3', repeat: 'none', date: addDays(t, -3), amount: 100 }),
    ],
  });
  const p = engine.projectBalance(10);
  assert.equal(p.start, 1500);
  assert.equal(p.points[0].balance, 1400);
  assert.deepEqual([p.lowest.balance, p.lowest.date], [-300, addDays(t, 2)]);
  assert.equal(p.firstNegative.date, addDays(t, 2));
  assert.equal(p.points.at(-1).balance, 600);
});

test('a previsão reúne tudo e destaca recebimentos sem conta; receber não muda o total previsto', () => {
  load({
    events: [
      bill({ id: '1', repeat: 'none', date: addDays(t, 2), amount: 2000, type: 'receber', accountId: null }),
      bill({ id: '2', repeat: 'none', date: addDays(t, 3), amount: 300, type: 'receber' }),
      bill({ id: '3', repeat: 'none', date: addDays(t, 4), amount: 100, accountId: null }),
    ],
  });
  const read = () => {
    const f = engine.forecast(engine.projectBalance(10), addDays(t, 10));
    return [f.totalIn, f.totalOut, f.balance, f.loose.length];
  };
  assert.deepEqual(read(), [2300, 100, 3700, 1]);
  engine.eventById('1').accountId = engine.resolveAccount(state.CASH);
  assert.deepEqual(read(), [2300, 100, 3700, 0]);
  assert.equal(engine.cashAccount().name, 'Dinheiro em mãos');
  assert.equal(engine.resolveAccount(state.CASH), engine.cashAccount().id);
  engine.markDone(engine.findOcc(`ev:1|${addDays(t, 2)}`), { amount: 2000, accountId: engine.cashAccount().id });
  assert.deepEqual([engine.totalBalance(), ...read()], [3500, 300, 100, 3700, 0]);
});

test('orçamento e metas', () => {
  load({
    budgets: { moradia: 400 },
    events: [bill({ repeat: 'none', date: t })],
    goals: [{ id: 'g', name: 'Viagem', target: 1000, saved: 400, byYm: ymAdd(cur, 6) }],
  });
  assert.deepEqual(
    engine.budgetStatus(cur).map(b => [b.spent, b.left, b.pct]),
    [[100, 300, 25]],
  );
  assert.equal(engine.goalStatus(state.S.goals[0]).perMonth, 100);
});

test('lançamento por texto', () => {
  load({ cards: [card] });
  const today = '2026-12-31'; // quinta-feira
  const read = text => {
    const { draft: d, settled } = parseQuick(text, today);
    return [d.type, d.title, d.amount, d.date, d.repeat, d.count, d.accountId || d.cardId, settled];
  };
  const none = undefined;
  assert.deepEqual(read('mercado 45,90 ontem no cartão roxo'), ['pagar', 'Mercado', 45.9, '2026-12-30', 'none', none, 'c', false]);
  assert.deepEqual(read('paguei R$ 1.250 de aluguel no banco azul'), ['pagar', 'Aluguel', 1250, today, 'none', none, 'a', true]);
  assert.deepEqual(read('recebi 300 da Ana'), ['receber', 'Ana', 300, today, 'none', none, 'cash', true]);
  assert.deepEqual(read('salário 4200 todo mês dia 5'), ['receber', 'Salário', 4200, '2027-01-05', 'monthly', none, 'cash', false]);
  assert.deepEqual(read('geladeira 2400 em 12x no crédito'), ['pagar', 'Geladeira', 200, today, 'installments', 12, 'c', false]);
  assert.deepEqual(read('tênis 3x de 89,90'), ['pagar', 'Tênis', 89.9, today, 'installments', 3, null, false]);
  assert.deepEqual(read('lembrar de ligar para o banco sexta'), [
    'lembrete',
    'Ligar para o banco',
    0,
    '2027-01-01',
    'none',
    none,
    null,
    false,
  ]);
  assert.deepEqual(read('água 80 dia 10/01'), ['pagar', 'Água', 80, '2027-01-10', 'none', none, null, false]);
  assert.deepEqual(read('uber 99 18 reais'), ['pagar', 'Uber 99', 18, today, 'none', none, null, false]);
  assert.deepEqual(read('recebi 500 de bico em dinheiro'), ['receber', 'Bico', 500, today, 'none', none, 'cash', true]);
  assert.equal(parseQuick('   '), null);
  assert.equal(parseQuick('padaria').ready, false);
});

test('backup: vai e volta, sem os dados de bloqueio, e recusa o que não é do app', () => {
  load({ events: [bill()], security: { pinHash: 'segredo' } });
  const text = state.backupText();
  assert.ok(!text.includes('segredo'));
  assert.equal(state.readBackup(text).events.length, 1);
  assert.throws(() => state.readBackup('{"x":1}'));
  assert.throws(() => state.readBackup('texto'));
  assert.deepEqual(state.readBackup('{"accounts":[]}').events, []);
});

test('backup malicioso não injeta código na tela', () => {
  const s = state.normalize({
    accounts: [
      { id: '"><img>', name: 'x' },
      { id: 'ok', color: 'red;"><script>' },
    ],
    profile: { photo: '"><img onerror=1>' },
  });
  assert.deepEqual(
    s.accounts.map(a => [a.id, a.color]),
    [['ok', state.COLORS[0]]],
  );
  assert.equal(s.profile.photo, '');
});

test('desfazer volta ao estado anterior', () => {
  state.save();
  state.S.events.push(bill());
  state.save();
  assert.equal(state.undo(), true);
  assert.equal(state.S.events.length, 0);
  assert.equal(state.undo(), false);
});

test('extratos CSV e OFX', () => {
  const csv = 'Data;Descrição;Valor;Saldo\n01/12/2026;PADARIA;-12,50;987,50\n02/12/2026;PIX RECEBIDO;1.000,00;1.987,50\n';
  const file = parsers.parseFile('extrato.csv', new TextEncoder().encode(csv));
  assert.deepEqual(
    file.txs.map(x => [x.date, x.amount]),
    [
      ['2026-12-01', -12.5],
      ['2026-12-02', 1000],
    ],
  );
  assert.equal(file.balance, 1987.5);
  const ofx =
    '<OFX><STMTTRN><DTPOSTED>20261205<TRNAMT>-30.10<FITID>7<MEMO>Loja</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>100.00<DTASOF>20261206</LEDGERBAL></OFX>';
  const parsed = parsers.parseFile('x.ofx', new TextEncoder().encode(ofx));
  assert.deepEqual([parsed.txs[0].amount, parsed.txs[0].fitid, parsed.balance], [-30.1, '7', 100]);
});

test('o service worker guarda todos os arquivos do app', () => {
  const root = new URL('..', import.meta.url),
    sw = readFileSync(new URL('sw.js', root), 'utf8');
  const files = ['css', 'fonts', 'icons', 'js']
    .flatMap(dir => readdirSync(new URL(dir, root), { recursive: true }).map(f => `${dir}/${f}`.replaceAll('\\', '/')))
    .filter(f => /\.\w+$/.test(f));
  for (const f of files) assert.ok(sw.includes(`'${f}'`), `falta em sw.js: ${f}`);
});

test('dias úteis pulam fim de semana e feriados', () => {
  const off = ['2027-01-01', '2027-01-02', '2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27', '2026-12-25', '2026-04-03'];
  assert.deepEqual(off.filter(isBusinessDay), []);
  assert.ok(['2026-12-31', '2027-01-04', '2027-02-10'].every(isBusinessDay));
});

test('cofrinho a 100% do CDI rende a taxa do ano em 252 dias úteis', () => {
  assert.ok(Math.abs(dailyRate({ mode: 'cdi', rate: 100 }, 13.65) - 0.00050788) < 1e-8); // taxa diária divulgada pelo Banco Central
  assert.equal(estimate(10000, { mode: 'cdi', rate: 100 }, 252, 13.65), 1365);
  assert.equal(estimate(10000, { mode: 'fixed', rate: 12 }, 252), 1200);
});

test('o rendimento soma sozinho, sem repetir nem perder centavos', () => {
  const piggy = (id, balance) => ({ id, name: id, balance, yield: { mode: 'cdi', rate: 100, last: '2026-12-31' } });
  load({ accounts: [piggy('p', 1000), piggy('q', 1000), piggy('z', 5)], cdi: { rate: 13.65, at: '2026-12-29' } });
  const [p, q, z] = state.S.accounts;
  accrue(p, '2026-12-31');
  assert.equal(p.balance, 1000); // hoje ainda não rendeu
  accrue(p, '2027-01-04');
  assert.equal(p.balance, 1000.5); // só 31/12 é dia útil no intervalo
  accrue(p, '2027-01-04');
  assert.equal(p.balance, 1000.5);
  accrue(p, '2027-03-01');
  for (let d = '2027-01-01'; d <= '2027-03-01'; d = addDays(d, 1)) accrue(q, d); // abrir todo dia dá o mesmo que abrir uma vez
  assert.equal(q.balance, p.balance);
  accrue(z, '2027-12-31');
  assert.ok(Math.abs(z.balance - 5 * 1.1365) < 0.03);
  assert.equal(earnings('p').total, Math.round((p.balance - 1000) * 100) / 100);
  assert.equal(engine.movements('p')[0].title, 'Rendimento');
});
