/* Ponto de entrada: junta os módulos, abre o app e registra o modo offline. */
import { KEY, S, reloadFromStorage } from './state.js';
import { $ } from './util.js';
import { LOGO, icon } from './ui/icons.js';
import { closeSheet, listenActions, render } from './ui/shell.js';
import { addSheet } from './ui/quick.js';
import './ui/importer.js';
import './views/inicio.js';
import './views/agenda.js';
import './views/carteira.js';
import './views/analise.js';
import { formEvent } from './ui/forms.js';
import { boot } from './ui/security.js';

document.querySelectorAll('[data-logo]').forEach(el => {
  el.innerHTML = LOGO;
});
document.querySelectorAll('[data-icon]').forEach(el => {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
});
listenActions();

boot(() => {
  // Atalhos do ícone do app (segurar o ícone na tela inicial).
  const action = new URLSearchParams(location.search).get('acao');
  if (action === 'rapido') addSheet(true);
  if (action === 'pagar' || action === 'receber') formEvent({ type: action });
  if (action) history.replaceState(null, '', location.pathname);
});

// Outra aba do navegador gravou: mostra os dados novos em vez de sobrescrevê-los depois.
addEventListener('storage', ev => {
  if (ev.key !== KEY || !ev.newValue || !$('#lock').hidden) return;
  reloadFromStorage();
  closeSheet();
  render();
});

if (S.accounts.length) navigator.storage?.persist?.().catch(() => {}); // pede ao navegador para não limpar os dados
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
