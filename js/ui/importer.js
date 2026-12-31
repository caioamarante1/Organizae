/* Importar extrato (CSV, OFX, Excel). O arquivo é lido no aparelho por parsers.js.
 * Cada movimentação vira um lançamento:
 *  - conta: pagar/receber já marcado como feito (aparece no extrato e nos gráficos);
 *  - cartão: compra na fatura escolhida (campo fatYm).
 * Duplicatas são evitadas pela chave `imp` gravada em cada lançamento importado. */
import { COLORS, S } from '../state.js';
import { adjust, catById, fallbackCat, faturaTotal, faturaYm, guessCat, kindOf } from '../engine.js';
import { extract, lastBalance, mappingComplete, parseFile, txKeys } from '../parsers.js';
import { $, brl, cap, cents, esc, fmtMonth, ifValue, sum, todayStr, uid, ymAdd, ymOf } from '../util.js';
import { catColor, commit, openSheet, registerActions, swatch, toast } from './shell.js';
import { accountSheet, cardDetail, formCard } from './forms.js';

let IMP = null;
// Única peça de fora do app, baixada só ao abrir um Excel. `integrity` recusa o arquivo se ele tiver sido alterado.
const XLSX_LIB = {
  src: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  integrity: 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw',
  crossOrigin: 'anonymous',
};
function loadXLSX() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((onload, onerror) => {
    document.head.append(Object.assign(document.createElement('script'), XLSX_LIB, { onload, onerror }));
  });
}
// Tira prefixos genéricos dos bancos para o nome ficar legível ("Compra no débito - PADARIA X" → "Padaria X").
function cleanDesc(d) {
  let t =
    d
      .replace(
        /^(compra no d[ée]bito( via [\w-]+)?|compra no cr[ée]dito|transfer[êe]ncia (enviada|recebida)( pelo pix)?|pagamento de boleto efetuado|pagamento efetuado|pix (enviado|recebido)|d[ée]bito autom[áa]tico|d[ée]bito aut\.?|compra cart[ãa]o)\s*[-–:]?\s*/i,
        '',
      )
      .trim() || d;
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) t = t.toLowerCase().replace(/(^|[\s/(-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());
  return t.slice(0, 80);
}

function importStart() {
  openSheet(`<h2>Importar extrato</h2>
    <p class="lead">Use o arquivo que o banco gera em <b>Exportar</b>, <b>Salvar extrato</b> ou <b>Baixar fatura</b>. O arquivo é lido só neste aparelho: nada é enviado para a internet.</p>
    <label class="dropzone" for="imp-file"><b>Escolher arquivo</b><small>.csv · .ofx · .xlsx · .txt</small></label>
    <input id="imp-file" type="file" accept=".csv,.ofx,.qfx,.txt,.xlsx,.xls,text/csv,application/x-ofx" hidden>
    <details class="tips"><summary>Qual formato escolher?</summary>
      <ul>
        <li><b>OFX</b> (às vezes chamado “Money” ou “Quicken”): o mais completo, traz as movimentações e o saldo. Costuma estar no internet banking pelo computador.</li>
        <li><b>CSV</b>: lista de movimentações. Alguns bancos incluem uma coluna de saldo.</li>
        <li><b>Excel (.xlsx)</b>: funciona também. Na primeira vez precisa de internet para abrir esse formato.</li>
        <li><b>Fatura do cartão</b>: importe em um cartão. Limite e datas você cadastra uma vez no cartão.</li>
      </ul></details>
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button></div>`);
  $('#imp-file').addEventListener('change', async ev => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      let parsed;
      if (/\.xlsx?$/i.test(file.name)) {
        toast('Abrindo planilha…');
        try {
          await loadXLSX();
        } catch {
          toast('Para abrir Excel é preciso internet na primeira vez. Tente CSV ou OFX.');
          return;
        }
        const { XLSX } = window,
          wb = XLSX.read(buf, { type: 'array', cellDates: true });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
        parsed = parseFile(file.name, null, rows);
      } else parsed = parseFile(file.name, buf);
      importSetup(file.name, parsed);
    } catch (e) {
      console.error(e);
      toast('Não consegui ler esse arquivo');
    }
  });
}

function importSetup(name, parsed) {
  IMP = { name, ...parsed, skipNeg: true, balMode: parsed.balance !== null ? 'file' : 'keep', newName: '', fatPaid: null, fatYm: null };
  // destino sugerido: cartão para faturas; conta com nome parecido com o banco do OFX; senão a primeira conta
  const bank = (parsed.bank || '').toLowerCase();
  if (parsed.isCard) IMP.dest = S.cards[0] ? `card:${S.cards[0].id}` : 'new-card';
  else {
    // OFX diz o banco: usa a conta com nome parecido, senão sugere criar uma nova (evita trocar o saldo da conta errada)
    const a = bank ? S.accounts.find(x => x.name.toLowerCase().includes(bank) || bank.includes(x.name.toLowerCase())) : S.accounts[0];
    IMP.dest = a ? `acc:${a.id}` : 'new-acc';
  }
  IMP.newName = parsed.bank ? parsed.bank.charAt(0) + parsed.bank.slice(1).toLowerCase() : name.replace(/\.[^.]+$/, '').slice(0, 30);
  importRefresh();
  importRender();
}

// Recalcula movimentações (após trocar colunas ou destino), duplicatas e fatura sugerida.
function importRefresh() {
  if (IMP.kind === 'table' && IMP.map) IMP.txs = mappingComplete(IMP.map) ? extract(IMP.rows, IMP.map) : [];
  if (IMP.kind === 'table') IMP.balance = lastBalance(IMP.txs);
  if (IMP.balance === null && IMP.balMode === 'file') IMP.balMode = 'keep';
  const keys = txKeys(IMP.txs);
  const [dk, did] = IMP.dest.split(':');
  const existing = new Set(S.events.filter(e => e.imp && (dk === 'acc' ? e.accountId === did : e.cardId === did)).map(e => e.imp));
  const isCard = dk === 'card' || IMP.dest === 'new-card';
  const pos = IMP.txs.filter(t => t.amount > 0).length;
  IMP.purchasesPositive = pos >= IMP.txs.length - pos;
  IMP.items = IMP.txs.map((t, i) => {
    const title = cleanDesc(t.desc);
    const isPurchase = !isCard || (IMP.purchasesPositive ? t.amount > 0 : t.amount < 0);
    const type = isCard ? 'pagar' : t.amount < 0 ? 'pagar' : 'receber';
    const cat = guessCat(title, type) || guessCat(t.desc, type) || fallbackCat(kindOf(type));
    const dup = existing.has(keys[i]);
    return { ...t, i, key: keys[i], title, type, cat, dup, isPurchase, on: !dup && (isPurchase || !IMP.skipNeg) };
  });
  if (isCard && IMP.txs.length) {
    const maxDate = IMP.txs.reduce((a, t) => (t.date > a ? t.date : a), IMP.txs[0].date);
    const card = dk === 'card' ? S.cards.find(c => c.id === did) : null;
    if (!IMP.fatYm) IMP.fatYm = card ? faturaYm(card, maxDate) : ymAdd(ymOf(maxDate), 1);
    if (IMP.fatPaid === null) IMP.fatPaid = IMP.fatYm < ymOf(todayStr());
  }
}

function importRender() {
  const it = IMP.items,
    sel = it.filter(x => x.on),
    [dk, did] = IMP.dest.split(':');
  const isCard = dk === 'card' || IMP.dest === 'new-card',
    isNew = IMP.dest.startsWith('new-');
  const acc = dk === 'acc' ? S.accounts.find(a => a.id === did) : null;
  const signed = sum(sel, x => x.amount),
    inn = sum(
      sel.filter(x => x.amount > 0),
      x => x.amount,
    ),
    out = sum(
      sel.filter(x => x.amount < 0),
      x => -x.amount,
    );
  const dups = it.filter(x => x.dup).length,
    nonPurch = isCard ? it.filter(x => !x.isPurchase).length : 0;
  const mapped = IMP.kind === 'table' && mappingComplete(IMP.map);
  const colSel = (field, label) =>
    `<label class="fl">${label}<select data-map="${field}"><option value="-1">—</option>${IMP.headers.map((h, i) => `<option value="${i}"${IMP.map[field] === i ? ' selected' : ''}>${esc(h)}${IMP.rows[0] ? ' · ' + esc(String(IMP.rows[0][i] ?? '').slice(0, 18)) : ''}</option>`).join('')}</select></label>`;
  const months = [];
  if (isCard && IMP.fatYm) for (let k = -3; k <= 3; k++) months.push(ymAdd(IMP.fatYm, k));
  const curBal = acc ? acc.balance : 0;
  const rows = it
    .slice(0, 250)
    .map(
      x => `<label class="imp-row${x.on ? '' : ' off'}">
      <input type="checkbox" data-imp="${x.i}"${x.on ? ' checked' : ''}>
      <span class="imp-d num">${x.date.slice(8)}/${x.date.slice(5, 7)}</span>
      <span class="imp-t"><b>${esc(x.title)}</b><small>${x.dup ? '<em>já importada</em> ' : ''}${isCard && !x.isPurchase ? '<em>pagamento ou estorno</em> ' : ''}${swatch(catColor(catById(x.cat)))} ${esc(catById(x.cat)?.name || 'Sem categoria')}</small></span>
      <span class="imp-v num ${x.amount > 0 && !isCard ? 'in' : 'out'}">${isCard ? '' : x.amount > 0 ? '+' : '−'}${brl(Math.abs(x.amount))}</span></label>`,
    )
    .join('');
  openSheet(`<h2>Importar extrato</h2>
    <div class="imp-file"><span><b>${esc(IMP.name)}</b>, ${IMP.txs.length} movimentações</span><button type="button" class="btn ghost sm" data-act="import">Trocar</button></div>
    <div class="f">
      <label class="fl">Importar para<select id="imp-dest">
        ${S.accounts.length ? `<optgroup label="Contas">${S.accounts.map(a => `<option value="acc:${a.id}"${IMP.dest === 'acc:' + a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup>` : ''}
        ${S.cards.length ? `<optgroup label="Cartões">${S.cards.map(c => `<option value="card:${c.id}"${IMP.dest === 'card:' + c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Criar"><option value="new-acc"${IMP.dest === 'new-acc' ? ' selected' : ''}>+ Nova conta</option><option value="new-card"${IMP.dest === 'new-card' ? ' selected' : ''}>+ Novo cartão</option></optgroup>
      </select></label>
      ${isNew ? `<label class="fl">Nome ${isCard ? 'do cartão' : 'da conta'}<input id="imp-newname" maxlength="40" value="${esc(IMP.newName)}"></label>` : ''}
      ${
        IMP.kind === 'table'
          ? `<details class="tips"${mapped ? '' : ' open'}><summary>Colunas do arquivo ${mapped ? '(reconhecidas)' : '<b class="out">(confira)</b>'}</summary>
        <div class="two">${colSel('date', 'Data')}${colSel('desc', 'Descrição')}</div>
        <div class="two">${colSel('amount', 'Valor')}${colSel('balance', 'Saldo (opcional)')}</div>
        <div class="two">${colSel('debit', 'Débito (se separado)')}${colSel('credit', 'Crédito (se separado)')}</div>
      </details>`
          : ''
      }
      ${
        isCard
          ? `
        <label class="fl">Essas compras são da fatura de<select id="imp-fat">${months.map(m => `<option value="${m}"${m === IMP.fatYm ? ' selected' : ''}>${cap(fmtMonth(m))}</option>`).join('')}</select></label>
        ${nonPurch ? `<label class="check"><input type="checkbox" id="imp-skipneg"${IMP.skipNeg ? ' checked' : ''}> Ignorar pagamentos da fatura e estornos (${nonPurch})</label>` : ''}
        <label class="check"><input type="checkbox" id="imp-fatpaid"${IMP.fatPaid ? ' checked' : ''}> Essa fatura já foi paga</label>`
          : `<div class="fl">Saldo da conta
          <div class="radios">
            ${IMP.balance !== null ? `<label class="check"><input type="radio" name="imp-bal" value="file"${IMP.balMode === 'file' ? ' checked' : ''}><span>Usar o saldo do arquivo: <b class="num">${brl(IMP.balance)}</b></span></label>` : ''}
            <label class="check"><input type="radio" name="imp-bal" value="sum"${IMP.balMode === 'sum' ? ' checked' : ''}><span>Somar as movimentações ao saldo atual (<span class="num">${brl(curBal)} → ${brl(curBal + signed)}</span>)</span></label>
            <label class="check"><input type="radio" name="imp-bal" value="keep"${IMP.balMode === 'keep' ? ' checked' : ''}><span>Não alterar o saldo (<span class="num">${brl(curBal)}</span>)</span></label>
          </div></div>`
      }
    </div>
    <div class="imp-sum"><b>${sel.length}</b> de ${it.length} selecionadas${dups ? ` · ${dups} já importada${dups > 1 ? 's' : ''}` : ''}
      ${isCard ? ` · total <b class="num">${brl(Math.abs(signed))}</b>` : ` · <span class="num ${ifValue('in', inn)}">+${brl(inn)}</span> · <span class="num ${ifValue('out', out)}">−${brl(out)}</span>`}
      ${it.some(x => !x.dup) ? `<button type="button" class="btn ghost sm" data-act="imp-all">${sel.length === it.filter(x => !x.dup).length ? 'Desmarcar todas' : 'Marcar todas'}</button>` : ''}</div>
    ${it.length && it.every(x => x.dup) ? '<div class="empty">Tudo neste arquivo já foi importado para este destino.</div>' : ''}
    ${it.length ? `<div class="imp-list">${rows}</div>${it.length > 250 ? `<p class="hint">Mostrando 250 de ${it.length}; todas as marcadas serão importadas.</p>` : ''}` : `<div class="empty">Nenhuma movimentação encontrada. ${IMP.kind === 'table' ? 'Confira as colunas acima.' : ''}</div>`}
    <p class="hint">As categorias são sugeridas pelo nome. Depois você pode editar qualquer lançamento.</p>
    <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button type="button" class="btn primary" data-act="imp-go"${sel.length ? '' : ' disabled'}>Importar ${sel.length}</button></div>`);
  const panel = $('#sheet-panel');
  panel.querySelector('#imp-dest').addEventListener('change', e => {
    IMP.dest = e.target.value;
    IMP.fatYm = null;
    IMP.fatPaid = null;
    importRefresh();
    importRender();
  });
  panel.querySelector('#imp-newname')?.addEventListener('input', e => {
    IMP.newName = e.target.value;
  });
  panel.querySelectorAll('[data-map]').forEach(el =>
    el.addEventListener('change', () => {
      IMP.map[el.dataset.map] = +el.value;
      if (el.dataset.map === 'amount' && +el.value >= 0) {
        IMP.map.debit = -1;
        IMP.map.credit = -1;
      }
      if ((el.dataset.map === 'debit' || el.dataset.map === 'credit') && +el.value >= 0) IMP.map.amount = -1;
      importRefresh();
      importRender();
    }),
  );
  panel.querySelector('#imp-fat')?.addEventListener('change', e => {
    IMP.fatYm = e.target.value;
    IMP.fatPaid = IMP.fatYm < ymOf(todayStr());
    importRender();
  });
  panel.querySelector('#imp-skipneg')?.addEventListener('change', e => {
    IMP.skipNeg = e.target.checked;
    IMP.items.forEach(x => {
      if (!x.isPurchase && !x.dup) x.on = !IMP.skipNeg;
    });
    importRender();
  });
  panel.querySelector('#imp-fatpaid')?.addEventListener('change', e => {
    IMP.fatPaid = e.target.checked;
  });
  panel.querySelectorAll('[name="imp-bal"]').forEach(el =>
    el.addEventListener('change', () => {
      IMP.balMode = el.value;
    }),
  );
  panel.querySelectorAll('[data-imp]').forEach(el =>
    el.addEventListener('change', () => {
      IMP.items[+el.dataset.imp].on = el.checked;
      el.closest('.imp-row').classList.toggle('off', !el.checked);
      importSummaryOnly();
    }),
  );
}
// Atualiza só o resumo e o botão (sem redesenhar a lista, para não perder a rolagem).
function importSummaryOnly() {
  const n = IMP.items.filter(x => x.on).length,
    btn = $('#sheet-panel [data-act="imp-go"]');
  btn.textContent = `Importar ${n}`;
  btn.disabled = !n;
  const b = $('#sheet-panel .imp-sum b');
  if (b) b.textContent = n;
}

function importApply() {
  const sel = IMP.items.filter(x => x.on);
  if (!sel.length) return;
  let [dk, did] = IMP.dest.split(':');
  const name = (IMP.newName || '').trim() || 'Importado';
  if (IMP.dest === 'new-acc') {
    did = uid();
    dk = 'acc';
    S.accounts.push({ id: did, name, type: 'Conta corrente', balance: 0, color: COLORS[S.accounts.length % COLORS.length] });
  }
  if (IMP.dest === 'new-card') {
    did = uid();
    dk = 'card';
    S.cards.push({
      id: did,
      name,
      limit: 0,
      closingDay: 1,
      dueDay: 10,
      color: COLORS[(S.cards.length + 2) % COLORS.length],
      openingInvoice: 0,
      openingYm: null,
      accountId: null,
    });
  }
  if (dk === 'acc') {
    const acc = S.accounts.find(a => a.id === did);
    for (const x of sel) {
      const id = uid(),
        amount = Math.abs(x.amount);
      S.events.push({
        id,
        type: x.type,
        title: x.title,
        amount,
        date: x.date,
        repeat: 'none',
        accountId: did,
        categoryId: x.cat || undefined,
        imp: x.key,
        notes: x.title !== x.desc ? x.desc : undefined,
      });
      S.done[`ev:${id}|${x.date}`] = { amount, accountId: did, imp: true, nobal: IMP.balMode !== 'sum' };
    }
    if (IMP.balMode === 'sum')
      adjust(
        did,
        sum(sel, x => x.amount),
      );
    if (IMP.balMode === 'file' && IMP.balance !== null) {
      // O ajuste cobre só o que as movimentações importadas não explicam; assim o extrato fecha com o saldo.
      const delta = cents(IMP.balance - acc.balance - sum(sel, x => x.amount));
      if (delta) S.adjusts.push({ id: uid(), accountId: did, date: todayStr(), delta });
      acc.balance = IMP.balance;
    }
    commit(`${sel.length} movimentações importadas`, { reopen: () => accountSheet(acc) });
  } else {
    const card = S.cards.find(c => c.id === did);
    for (const x of sel) {
      const amount = x.isPurchase ? Math.abs(x.amount) : -Math.abs(x.amount);
      S.events.push({
        id: uid(),
        type: 'pagar',
        title: x.title,
        amount,
        date: x.date,
        repeat: 'none',
        cardId: did,
        fatYm: IMP.fatYm,
        categoryId: x.cat || undefined,
        imp: x.key,
        notes: x.title !== x.desc ? x.desc : undefined,
      });
    }
    const fk = `card:${did}|${IMP.fatYm}`;
    if (IMP.fatPaid && !S.done[fk]) S.done[fk] = { amount: faturaTotal(card, IMP.fatYm), accountId: null, imp: true, nobal: true };
    if (!IMP.fatPaid && S.done[fk]?.imp) delete S.done[fk];
    const isNew = IMP.dest === 'new-card';
    commit(`${sel.length} compras importadas${isNew ? '. Complete os dados do cartão' : ''}`, {
      reopen: () => (isNew ? formCard(card) : cardDetail(card)),
    });
  }
  IMP = null;
}

registerActions({
  import: importStart,
  'imp-go': importApply,
  'imp-all': () => {
    const all = IMP.items.filter(x => !x.dup),
      on = !all.every(x => x.on);
    all.forEach(x => {
      x.on = on;
    });
    importRender();
  },
});
