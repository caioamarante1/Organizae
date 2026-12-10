/* Organizaê — leitura de extratos bancários (CSV, TXT, OFX e planilhas já convertidas em linhas).
 * Funções puras, sem acesso à tela: dá para testar no Node (`node -e "require('./parsers.js')"`).
 * Tudo roda no aparelho; nenhum arquivo é enviado para a internet.
 */
(function (root) {
  'use strict';

  // Lê bytes como UTF-8; se aparecerem caracteres inválidos, tenta Windows-1252 (comum em bancos brasileiros).
  function decode(buf) {
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('\uFFFD')) { try { t = new TextDecoder('windows-1252').decode(buf); } catch (e) { /* mantém utf-8 */ } }
    return t.replace(/^﻿/, '');
  }

  // Valores no formato brasileiro ou americano: "1.234,56", "-1234.56", "R$ 10,00", "(10,00)", "10,00 D".
  function parseAmount(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    let s = String(v ?? '').trim();
    if (!s) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/\s*[Dd]$/.test(s) && !/[a-ce-z]/i.test(s.slice(0, -1))) { neg = true; s = s.replace(/\s*[Dd]$/, ''); }
    else if (/\s*[Cc]$/.test(s) && !/[a-bd-z]/i.test(s.slice(0, -1))) { s = s.replace(/\s*[Cc]$/, ''); }
    s = s.replace(/R\$|BRL|\s| /gi, '');
    if (/^-/.test(s) || /-$/.test(s)) { neg = !neg; s = s.replace(/^-|-$/g, ''); }
    if (/^\+/.test(s)) s = s.slice(1);
    if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return NaN;
    const lastC = s.lastIndexOf(','), lastD = s.lastIndexOf('.');
    if (lastC > -1 && lastD > -1) s = lastC > lastD ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lastC > -1) s = /^\d{1,3}(,\d{3})+$/.test(s) && s.split(',').pop().length === 3 && s.indexOf(',') !== lastC ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
    else if (lastD > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    if (!isFinite(n)) return NaN;
    return Math.round((neg ? -n : n) * 100) / 100;
  }

  const MONTHS = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
  const pad = n => String(n).padStart(2, '0');
  function validDate(y, m, d) {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
    const dt = new Date(y, m - 1, d);
    return dt.getMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  // Datas: 31/12/2026, 31/12/26, 2026-12-31, 31-12-2026, 20261231 (OFX), 31 dez 2026, número de série do Excel.
  function parseDate(v) {
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    if (typeof v === 'number' && v > 30000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
    const s = String(v ?? '').trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return validDate(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s|T|$)/))) return validDate(+m[3], +m[2], +m[1]);
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})/))) return validDate(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})\s*(?:de\s+)?([a-zç]{3})[a-zç.]*\s*(?:de\s+)?(\d{2,4})?$/i)) && MONTHS[m[2].toLowerCase()]) {
      return validDate(m[3] ? +m[3] : new Date().getFullYear(), MONTHS[m[2].toLowerCase()], +m[1]);
    }
    return null;
  }

  function detectDelimiter(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 30);
    let best = ',', bestScore = -1;
    for (const d of [';', ',', '\t', '|']) {
      const counts = lines.map(l => splitLine(l, d).length).filter(n => n > 1);
      if (!counts.length) continue;
      const freq = {}; counts.forEach(n => freq[n] = (freq[n] || 0) + 1);
      const mode = Math.max(...Object.values(freq)), cols = +Object.keys(freq).find(k => freq[k] === mode);
      const score = mode * 10 + cols;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  }
  function splitLine(line, d) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === d) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(c => c.trim());
  }
  function parseCSV(text) {
    const d = detectDelimiter(text);
    // junta linhas quebradas dentro de aspas
    const rows = []; let buf = '';
    for (const line of text.split(/\r?\n/)) {
      buf = buf ? buf + '\n' + line : line;
      if ((buf.match(/"/g) || []).length % 2 === 0) { rows.push(splitLine(buf, d)); buf = ''; }
    }
    if (buf) rows.push(splitLine(buf, d));
    return rows.filter(r => r.some(c => c !== ''));
  }

  // Encontra a linha de cabeçalho: a última linha sem data logo antes das linhas com data.
  function tableFromRows(rows) {
    const hasDate = r => r.some(c => parseDate(c));
    const filled = r => r.filter(c => c !== '').length;
    // primeira linha com data seguida de outra linha com data (ignora cabeçalhos como "Período: 01/12 a 09/12")
    let first = rows.findIndex((r, i) => hasDate(r) && filled(r) >= 2 && rows[i + 1] && hasDate(rows[i + 1]) && filled(rows[i + 1]) >= 2);
    if (first < 0) first = rows.findIndex(r => hasDate(r) && filled(r) >= 3);
    if (first < 0) return { headers: [], rows: [] };
    let headers = null;
    if (first > 0 && !hasDate(rows[first - 1]) && rows[first - 1].filter(c => c !== '').length >= 2) headers = rows[first - 1];
    const width = Math.max(...rows.slice(first).map(r => r.length));
    const body = rows.slice(first).filter(r => r.filter(c => c !== '').length >= 2).map(r => { const x = r.slice(); while (x.length < width) x.push(''); return x; });
    if (!headers) headers = Array.from({ length: width }, (_, i) => `Coluna ${i + 1}`);
    headers = headers.map((h, i) => String(h || `Coluna ${i + 1}`).trim());
    while (headers.length < width) headers.push(`Coluna ${headers.length + 1}`);
    return { headers, rows: body };
  }

  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  // Adivinha quais colunas são data, descrição, valor (ou débito/crédito) e saldo.
  function guessMapping(headers, rows) {
    const H = headers.map(norm), n = headers.length, sample = rows.slice(0, 60);
    const ratio = (i, f) => sample.length ? sample.filter(r => f(r[i])).length / sample.length : 0;
    const by = re => H.findIndex(h => re.test(h));
    const map = { date: -1, desc: -1, amount: -1, debit: -1, credit: -1, balance: -1 };
    map.date = by(/^(data|date|dt)\b|data (do )?lanc|data mov|data da compra|^dia$/);
    map.balance = by(/saldo|balance/);
    map.debit = by(/debito|saida|^debit/);
    map.credit = by(/credito|entrada|^credit/);
    map.amount = H.findIndex((h, i) => i !== map.balance && /valor|amount|quantia|montante|^r\$|total/.test(h));
    for (const re of [/descri/, /estabelecimento|title|titulo|favorecido|^nome/, /histor|memo|detalhe|lancamento/]) {
      map.desc = H.findIndex(h => re.test(h) && !/data|valor|identificador/.test(h));
      if (map.desc >= 0) break;
    }
    if (map.date < 0) { let best = -1, br = 0; for (let i = 0; i < n; i++) { const r = ratio(i, c => parseDate(c)); if (r > br) { br = r; best = i; } } map.date = br > .6 ? best : -1; }
    if (map.amount < 0 && !(map.debit >= 0 && map.credit >= 0)) {
      const cands = []; for (let i = 0; i < n; i++) if (i !== map.date && i !== map.balance) { const r = ratio(i, c => !isNaN(parseAmount(c)) && !parseDate(c)); if (r > .7) cands.push(i); }
      if (cands.length) map.amount = cands[0];
    }
    if (map.amount >= 0) { map.debit = -1; map.credit = -1; }
    if (map.desc < 0) {
      let best = -1, bl = 0;
      for (let i = 0; i < n; i++) { if (Object.values(map).includes(i)) continue; const l = sample.reduce((a, r) => a + (isNaN(parseAmount(r[i])) && !parseDate(r[i]) ? String(r[i]).length : 0), 0) / (sample.length || 1); if (l > bl) { bl = l; best = i; } }
      map.desc = best;
    }
    return map;
  }
  const mappingComplete = m => m.date >= 0 && m.desc >= 0 && (m.amount >= 0 || (m.debit >= 0 || m.credit >= 0));

  // Converte as linhas em movimentações { date, desc, amount (+ entrada / − saída), balance, fitid }.
  function extract(rows, map) {
    const out = [];
    for (const r of rows) {
      const date = parseDate(r[map.date]); if (!date) continue;
      let amount;
      if (map.amount >= 0) amount = parseAmount(r[map.amount]);
      else {
        const deb = map.debit >= 0 ? parseAmount(r[map.debit]) : NaN, cred = map.credit >= 0 ? parseAmount(r[map.credit]) : NaN;
        amount = (isNaN(cred) ? 0 : Math.abs(cred)) - (isNaN(deb) ? 0 : Math.abs(deb));
        if (isNaN(deb) && isNaN(cred)) amount = NaN;
      }
      if (isNaN(amount) || amount === 0) continue;
      const desc = String(r[map.desc] ?? '').replace(/\s+/g, ' ').trim() || 'Sem descrição';
      if (/^saldo\b|saldo (anterior|do dia|final|inicial)|^s\s?a\s?l\s?d\s?o$/i.test(desc)) continue; // linhas de saldo, não movimentação
      const balance = map.balance >= 0 ? parseAmount(r[map.balance]) : NaN;
      out.push({ date, desc, amount, balance: isNaN(balance) ? null : balance });
    }
    return out;
  }

  // OFX (padrão dos bancos): movimentações, saldo e se é conta ou cartão.
  function parseOFX(text) {
    const tag = (blk, t) => { const m = blk.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const txs = [];
    const re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi;
    let m;
    while ((m = re.exec(text))) {
      const b = m[1];
      const date = parseDate(tag(b, 'DTPOSTED')), amount = parseAmount(tag(b, 'TRNAMT').replace(',', '.'));
      if (!date || isNaN(amount) || amount === 0) continue;
      const desc = (tag(b, 'MEMO') || tag(b, 'NAME') || 'Sem descrição').replace(/\s+/g, ' ');
      txs.push({ date, desc, amount, balance: null, fitid: tag(b, 'FITID') || null });
    }
    const balBlk = (text.match(/<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>)/i) || [])[1] || '';
    const bal = balBlk ? parseAmount(tag(balBlk, 'BALAMT').replace(',', '.')) : NaN;
    return {
      txs, balance: isNaN(bal) ? null : bal, balanceDate: parseDate(tag(balBlk, 'DTASOF')),
      isCard: /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text), bank: tag(text, 'ORG') || tag(text, 'BANKID') || '',
    };
  }

  // Formato de cartão do Nubank: cabeçalho date,title,amount com compras positivas.
  function looksLikeCard(headers) {
    const H = headers.map(norm).join('|');
    if (/^date\|title\|amount$/.test(H)) return true;
    if (/fatura|cartao|estabelecimento/.test(H)) return true;
    return false;
  }

  // Chave para não importar a mesma movimentação duas vezes.
  function txKeys(txs) {
    const seen = {};
    return txs.map(t => {
      const base = t.fitid ? 'f:' + t.fitid : `${t.date}|${t.amount.toFixed(2)}|${norm(t.desc).replace(/\s+/g, ' ')}`;
      seen[base] = (seen[base] || 0) + 1;
      return base + '#' + seen[base];
    });
  }

  // Arquivo → { kind, headers, rows, map, txs, balance, isCard }.
  function parseFile(name, buf, sheetRows) {
    if (sheetRows) { const tb = tableFromRows(sheetRows); const map = guessMapping(tb.headers, tb.rows); const txs = mappingComplete(map) ? extract(tb.rows, map) : []; return { kind: 'table', ...tb, map, txs, balance: lastBalance(txs), isCard: looksLikeCard(tb.headers, txs) }; }
    const text = decode(buf);
    if (/\.ofx$|\.qfx$/i.test(name) || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000))) { const o = parseOFX(text); return { kind: 'ofx', headers: [], rows: [], map: null, ...o }; }
    const tb = tableFromRows(parseCSV(text));
    const map = guessMapping(tb.headers, tb.rows);
    const txs = mappingComplete(map) ? extract(tb.rows, map) : [];
    return { kind: 'table', ...tb, map, txs, balance: lastBalance(txs), isCard: looksLikeCard(tb.headers, txs) };
  }
  // Saldo da coluna "Saldo": o da movimentação mais recente.
  function lastBalance(txs) {
    const withBal = txs.filter(t => t.balance !== null); if (!withBal.length) return null;
    const maxDate = withBal.reduce((a, t) => t.date > a ? t.date : a, withBal[0].date);
    const last = withBal.filter(t => t.date === maxDate);
    // em extratos em ordem crescente o último da lista é o mais recente; em ordem decrescente, o primeiro
    const ascending = withBal[0].date <= withBal[withBal.length - 1].date;
    return (ascending ? last[last.length - 1] : last[0]).balance;
  }

  const api = { decode, parseAmount, parseDate, parseCSV, detectDelimiter, tableFromRows, guessMapping, mappingComplete, extract, parseOFX, txKeys, parseFile, lastBalance, looksLikeCard };
  root.OrgParsers = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
