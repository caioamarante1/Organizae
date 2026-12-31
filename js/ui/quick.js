/* Painel "Adicionar" (lançamento por texto + atalhos) e busca. */
import { CASH, S } from '../state.js';
import { accName, cardById, catById, search, resolveAccount, settleEvent } from '../engine.js';
import { parseQuick } from '../quickadd.js';
import { $, brl, esc, fmtDate, plural, uid } from '../util.js';
import { icon } from './icons.js';
import { UI, commit, openSheet, registerActions, tag, toast } from './shell.js';
import { formEvent } from './forms.js';

/* A opção da aba atual vem primeiro. */
const TILES = [
  { act: 'add-pagar', title: 'Conta a pagar', icon: 'down', tone: 'pay' },
  { act: 'add-receber', title: 'Recebimento', icon: 'up', tone: 'recv' },
  { act: 'add-compra', title: 'Compra no cartão', icon: 'cart' },
  { act: 'add-transfer', title: 'Transferência', icon: 'swap' },
  { act: 'add-lembrete', title: 'Lembrete', icon: 'bell' },
  { act: 'new-acc', title: 'Conta ou banco', icon: 'bank', home: 'contas' },
  { act: 'new-card', title: 'Cartão', icon: 'card', home: 'cartoes' },
  { act: 'new-debt', title: 'Dívida', icon: 'debt', home: 'dividas' },
  { act: 'new-goal', title: 'Meta', icon: 'goal', home: 'metas' },
];

function describe({ draft: d, settled, ready }) {
  if (!ready) return '<span class="muted">Falta o valor. Ex.: 45,90</span>';
  const sign = { pagar: '−', receber: '+', lembrete: '' }[d.type];
  const bits = [
    fmtDate(d.date),
    d.repeat === 'monthly' ? 'todo mês' : d.repeat === 'installments' ? `${d.count} parcelas` : '',
    d.cardId ? cardById(d.cardId).name : d.accountId ? (d.accountId === CASH ? 'Dinheiro em mãos' : accName(d.accountId)) : '',
    catById(d.categoryId)?.name || '',
    settled ? (d.type === 'receber' ? 'já recebido' : 'já pago') : '',
  ].filter(Boolean);
  return `<span class="qp-top"><b>${esc(d.title)}</b>${d.type === 'lembrete' ? '<b>Lembrete</b>' : `<b class="num ${d.type === 'receber' ? 'in' : 'out'}">${sign}${brl(d.amount)}</b>`}</span><span class="qp-bits">${bits.map(b => `<span>${esc(b)}</span>`).join('')}</span>${d.type === 'receber' && !d.accountId ? '<small>Falta dizer onde entra. Escreva o nome da conta ou “em dinheiro”.</small>' : ''}`;
}

export function addSheet(focus = false) {
  const tiles = [...TILES].sort((a, b) => (UI.tab === 'carteira') * ((b.home === UI.wallet) - (a.home === UI.wallet)));
  const panel = openSheet(
    `<h2>Adicionar</h2>
    <form class="quick" autocomplete="off">
      <label class="fl" for="quick-in">Escreva do seu jeito</label>
      <div class="quick-line"><input id="quick-in" name="text" maxlength="120" enterkeyhint="done" placeholder="mercado 45,90 ontem no cartão"><button class="btn primary">Salvar</button></div>
      <div id="quick-preview" class="quick-preview" aria-live="polite" hidden></div>
    </form>
    <h3>Ou escolha o tipo</h3>
    <div class="tiles">${tiles.map(t => `<button class="tile" data-act="${t.act}"><span class="tile-ic ${t.tone || ''}">${icon(t.icon)}</span>${t.title}</button>`).join('')}</div>`,
    {
      onSubmit: ({ text }) => {
        const parsed = parseQuick(text);
        if (!parsed?.ready) {
          toast('Escreva o que é e o valor. Ex.: padaria 12,50');
          return;
        }
        if (parsed.settled && parsed.draft.type === 'receber' && !parsed.draft.accountId) {
          formEvent(parsed.draft, { settled: true });
          toast('Escolha onde o dinheiro entrou');
          return;
        }
        const ev = { id: uid(), ...parsed.draft, accountId: resolveAccount(parsed.draft.accountId) };
        S.events.push(ev);
        if (parsed.settled) settleEvent(ev);
        commit(`${ev.title} salvo`);
      },
    },
  );
  const input = $('#quick-in'),
    preview = $('#quick-preview');
  input.addEventListener('input', () => {
    const parsed = parseQuick(input.value);
    preview.hidden = !parsed;
    if (parsed)
      preview.innerHTML = `${describe(parsed)}<button type="button" class="link" data-act="quick-adjust">Ajustar detalhes</button>`;
  });
  if (focus) input.focus();
  return panel;
}

function searchSheet() {
  openSheet(`<h2>Buscar</h2>
    <div class="f"><input id="search-in" type="search" aria-label="Buscar lançamentos" placeholder="Nome, valor, conta, categoria"></div>
    <div id="search-out" aria-live="polite"></div>
    <div class="actions"><button type="button" class="btn" data-act="close">Fechar</button></div>`);
  const input = $('#search-in'),
    out = $('#search-out');
  const repeat = x => (x.repeat === 'monthly' ? 'todo mês' : x.repeat === 'installments' ? `${x.count}x` : '');
  const draw = () => {
    const found = search(input.value),
      shown = found.slice(0, 60);
    if (!input.value.trim()) out.innerHTML = '<p class="hint">Procure em tudo que você já lançou. Ex.: “luz”, “cartão azul”, “45,90”.</p>';
    else if (!found.length) out.innerHTML = '<p class="empty">Nada encontrado. Tente uma palavra só, ou o valor com vírgula.</p>';
    else
      out.innerHTML = `<p class="hint">${plural(found.length, 'resultado', 'resultados')}${found.length > shown.length ? `, mostrando ${shown.length}` : ''}</p>
      <ul class="lines">${shown
        .map(
          x => `<li><button class="ln-t" data-act="${x.kind === 'debt' ? 'edit-debt' : 'edit-event'}" data-id="${x.id}"><b>${esc(x.title)}${tag(repeat(x))}</b><small>${fmtDate(x.date)} ${x.date.slice(0, 4)}${x.place ? `, ${esc(x.place)}` : ''}</small></button>
        <span class="num ${x.type === 'receber' ? 'in' : x.type === 'pagar' ? 'out' : 'xfer'}">${x.type === 'lembrete' ? '' : brl(x.amount)}</span></li>`,
        )
        .join('')}</ul>`;
  };
  input.addEventListener('input', draw);
  draw();
  input.focus();
}

registerActions({
  add: () => addSheet(),
  quick: () => addSheet(true),
  'quick-adjust': () => {
    const p = parseQuick($('#quick-in').value);
    formEvent(p.draft, { settled: p.settled });
  },
  search: searchSheet,
});
document.addEventListener('keydown', ev => {
  if (
    ev.ctrlKey ||
    ev.metaKey ||
    ev.altKey ||
    !$('#sheet').hidden ||
    document.body.classList.contains('locked') ||
    ev.target.closest?.('input, select, textarea')
  )
    return;
  if (ev.key === 'n') {
    ev.preventDefault();
    addSheet(true);
  }
  if (ev.key === '/') {
    ev.preventDefault();
    searchSheet();
  }
});
