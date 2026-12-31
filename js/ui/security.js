/* Tela de entrada, boas-vindas e bloqueio por biometria.
 * Biometria via WebAuthn (o padrão das "chaves de acesso"): no iPhone abre o Face ID/Touch ID,
 * no Android a digital ou o rosto; se falhar, o próprio sistema oferece a senha do celular.
 * Funciona só em HTTPS no endereço do app (ex.: GitHub Pages). Não criptografa os dados:
 * é uma trava de privacidade para quem pegar o celular desbloqueado. */
import { S, emptyData, replaceState, save, wipeStorage } from '../state.js';
import { loadSample } from '../engine.js';
import { $, esc, uid } from '../util.js';
import { LOGO, icon } from './icons.js';
import {
  UI,
  applyTheme,
  avatarHtml,
  closeSheet,
  greeting,
  openSheet,
  reduceMotion,
  registerActions,
  render,
  toast,
  twoStep,
} from './shell.js';
import { shrinkPhoto } from './profile.js';

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const BIO = isIOS ? 'Face ID' : 'biometria';
const BIO_O = isIOS ? 'o Face ID' : 'a biometria'; // com artigo, para as frases
const ICON_BIO = icon(isIOS ? 'face' : 'finger');
const b64u = buf =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unb64u = str =>
  Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)), c => c.charCodeAt(0));

async function bioAvailable() {
  try {
    return !!(
      window.PublicKeyCredential &&
      window.isSecureContext &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}
async function bioEnroll() {
  const name = S.profile.name || 'Organizaê';
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Organizaê' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  return b64u(cred.rawId);
}
async function bioVerify() {
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      userVerification: 'required',
      timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: unb64u(S.security.credId), transports: ['internal', 'hybrid'] }],
    },
  });
  // byte 32 do authenticatorData traz as flags; 0x04 = a pessoa foi verificada (biometria ou senha do celular)
  return !!(a && new Uint8Array(a.response.authenticatorData)[32] & 0x04);
}
async function hashPin(pin, salt) {
  return b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin)));
}

let onReady = null;
let booted = false,
  hiddenAt = 0,
  pinFails = 0,
  pinWaitUntil = 0;
const lockEl = () => $('#lock');
const setInert = on =>
  document.querySelectorAll('.app, .nav').forEach(el => {
    el.inert = on;
  });
function showLock() {
  lockEl().hidden = false;
  lockEl().classList.remove('out');
  document.body.classList.add('locked');
  setInert(true);
}
function lockScreen(extra = '') {
  const first = (S.profile.name || '').split(' ')[0];
  lockEl().innerHTML = `<div class="lock-in">
    <div class="lock-brand"><span class="brand-mark">${LOGO}</span><span>Organizaê</span></div>
    <div class="lock-user">
      <div class="avatar xxl">${avatarHtml()}</div>
      <div class="lock-hello">${greeting()}${first ? `, <b>${esc(first)}</b>` : ''}</div>
      <div class="lock-sub">Seu Organizaê está protegido</div>
    </div>
    <div class="lock-actions">
        <button class="btn primary lg" data-act="unlock">${ICON_BIO}<span>Desbloquear com ${BIO}</span></button>
        ${S.security.pinHash ? '<button class="btn ghost" data-act="unlock-pin">Usar o PIN do app</button>' : ''}
        <p class="lock-msg" id="lock-msg" role="status"></p>
        <button class="linkish" data-act="lock-help">Não consegue entrar?</button>
      ${extra}
    </div></div>`;
  showLock();
}
function unlockDone() {
  const el = lockEl();
  el.classList.add('out');
  document.body.classList.remove('locked');
  setInert(false);
  setTimeout(
    () => {
      el.hidden = true;
      el.innerHTML = '';
      el.classList.remove('out');
    },
    reduceMotion() ? 0 : 260,
  );
  if (!booted) {
    booted = true;
    render();
    onReady?.();
  } else applyTheme();
}
const lockMsg = t => {
  const m = $('#lock-msg');
  if (m) m.textContent = t;
};

async function tryUnlock(auto) {
  if (!S.security.credId || !(await bioAvailable())) {
    if (S.security.pinHash) {
      pinScreen();
      return;
    }
    // biometria cadastrada em outro aparelho (backup restaurado) ou indisponível: sem como verificar aqui
    if (!auto) lockMsg('A biometria não está disponível neste navegador. Use o app instalado pelo seu endereço (HTTPS).');
    return;
  }
  try {
    if (await bioVerify()) unlockDone();
    else lockMsg('Não foi possível confirmar. Tente de novo.');
  } catch (e) {
    if (!auto)
      lockMsg(
        e.name === 'NotAllowedError'
          ? 'Desbloqueio cancelado. Toque para tentar de novo.'
          : 'Não foi possível usar a biometria agora. Tente de novo' + (S.security.pinHash ? ' ou use o PIN.' : '.'),
      );
  }
}

function pinScreen() {
  lockScreen(`<form class="pin-form" id="pin-form" autocomplete="off">
      <label class="fl" for="pin-in">PIN do app</label>
      <input id="pin-in" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="••••" autocomplete="off">
      <button class="btn primary">Entrar com PIN</button></form>`);
  $('#lock .lock-actions [data-act="unlock-pin"]')?.remove();
  const f = $('#pin-form');
  $('#pin-in').focus();
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (Date.now() < pinWaitUntil) {
      lockMsg(`Muitas tentativas. Aguarde ${Math.ceil((pinWaitUntil - Date.now()) / 1000)} s.`);
      return;
    }
    if ((await hashPin($('#pin-in').value, S.security.pinSalt)) === S.security.pinHash) {
      pinFails = 0;
      unlockDone();
      return;
    }
    pinFails++;
    $('#pin-in').value = '';
    if (pinFails >= 5) {
      pinWaitUntil = Date.now() + 30000;
      pinFails = 0;
      lockMsg('PIN incorreto 5 vezes. Aguarde 30 segundos.');
    } else lockMsg('PIN incorreto.');
  });
}

function lockHelp() {
  lockScreen(`<div class="lock-help">
    <p>O desbloqueio usa ${BIO_O} ou a senha do celular${S.security.pinHash ? ', ou o PIN do app' : ''}.</p>
    <p>Se você trocou de celular ou restaurou um backup, a biometria antiga não vale aqui. Nesse caso, apague os dados deste aparelho e restaure o seu backup depois.</p>
    <button class="btn danger" data-act="lock-wipe">Apagar dados deste aparelho</button></div>`);
}

/* Boas-vindas (primeiro acesso): nome e foto → proteger com biometria → começar */
const OB = { photo: '' };
async function onboarding(step = 1) {
  const brand = `<div class="lock-brand"><span class="brand-mark">${LOGO}</span><span>Organizaê</span></div>`;
  const dots = `<div class="ob-dots" aria-label="Etapa ${step} de 3">${[1, 2, 3].map(n => `<i class="${n === step ? 'on' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (step === 1)
    body = `
    <h1 class="ob-title">Boas-vindas ao Organizaê</h1>
    <p class="ob-sub">Contas, cartões, dívidas e uma agenda de pagamentos, tudo guardado no seu celular.</p>
    <label class="ob-photo" for="ob-file"><span class="avatar xxl" id="ob-avatar">${avatarHtml({ ...S.profile, photo: OB.photo })}</span><span class="ob-photo-l">${OB.photo ? 'Trocar foto' : 'Adicionar foto'}</span></label>
    <input id="ob-file" type="file" accept="image/*" hidden>
    <form id="ob-form" class="f ob-form" autocomplete="off"><label class="fl">Como quer ser chamado?<input id="ob-name" name="name" maxlength="40" value="${esc(S.profile.name)}" placeholder="Seu nome"></label>
    <button class="btn primary lg">Continuar</button></form>`;
  if (step === 2) {
    const ok = await bioAvailable();
    body = `<div class="ob-icon">${ICON_BIO}</div>
      <h1 class="ob-title">Proteger com ${BIO}?</h1>
      <p class="ob-sub">${ok ? `Toda vez que abrir o app, ele pede ${BIO_O}. Se não reconhecer, o celular oferece a senha de desbloqueio.` : 'Este navegador não oferece biometria para apps da web. No app instalado pelo seu endereço (HTTPS) ela funciona, e você pode ativar depois em Perfil → Segurança.'}</p>
      ${ok ? `<button class="btn primary lg" data-act="ob-bio">${ICON_BIO}<span>Ativar ${BIO}</span></button>` : ''}
      <button class="btn ${ok ? 'ghost' : 'primary lg'}" data-act="ob-step" data-step="3">${ok ? 'Agora não' : 'Continuar'}</button>
      <p class="lock-msg" id="lock-msg" role="status"></p>`;
  }
  if (step === 3)
    body = `
    <h1 class="ob-title">Como quer começar?</h1>
    <p class="ob-sub">Você pode explorar com dados de exemplo e limpar quando quiser.</p>
    <button class="btn primary lg" data-act="ob-finish" data-mode="empty"><span>Começar do zero</span></button>
    <button class="btn" data-act="ob-finish" data-mode="sample">Ver com dados de exemplo</button>`;
  lockEl().innerHTML = `<div class="lock-in ob">${brand}<div class="ob-body">${body}</div>${dots}</div>`;
  showLock();
  if (step === 1) {
    $('#ob-file').addEventListener('change', async ev => {
      const f = ev.target.files[0];
      if (!f) return;
      try {
        OB.photo = await shrinkPhoto(f);
        $('#ob-avatar').innerHTML = avatarHtml({ ...S.profile, name: $('#ob-name').value, photo: OB.photo });
        $('.ob-photo-l').textContent = 'Trocar foto';
      } catch {
        toast('Não consegui abrir essa imagem');
      }
    });
    $('#ob-name').addEventListener('input', ev => {
      if (!OB.photo) $('#ob-avatar').innerHTML = avatarHtml({ name: ev.target.value, photo: '' });
    });
    $('#ob-form').addEventListener('submit', ev => {
      ev.preventDefault();
      S.profile.name = $('#ob-name').value.trim();
      if (OB.photo) S.profile.photo = OB.photo;
      save();
      onboarding(2);
    });
  }
}

async function enableBio(fromOnboarding) {
  try {
    S.security.credId = await bioEnroll();
    S.security.enabled = true;
    save();
    toast(isIOS ? 'Face ID ativado' : 'Biometria ativada');
    if (fromOnboarding) onboarding(3);
    else securitySheet();
  } catch (e) {
    const msg =
      e.name === 'NotAllowedError' ? 'Ativação cancelada.' : `Não foi possível ativar aqui. Use o app instalado pelo seu endereço (HTTPS).`;
    if (fromOnboarding) lockMsg(msg);
    else toast(msg);
  }
}

async function securitySheet() {
  const ok = await bioAvailable(),
    sec = S.security;
  openSheet(`<h2>Segurança e bloqueio</h2>
    <div class="sec-row"><span class="sec-ic">${ICON_BIO}</span><span class="sec-t"><b>Bloquear com ${BIO}</b><small>${ok ? (sec.enabled ? 'Ativado neste aparelho' : 'Pede ' + BIO_O + ' (ou a senha do celular) ao abrir') : 'Indisponível neste navegador. Funciona no app instalado (HTTPS).'}</small></span>
      ${sec.enabled ? '<button class="btn sm" data-act="sec-off">Desativar</button>' : `<button class="btn sm primary" data-act="sec-on"${ok ? '' : ' disabled'}>Ativar</button>`}</div>
    <form class="f" autocomplete="off">
      <label class="fl">Bloquear de novo quando sair do app por<select id="sec-after">${[
        [0, 'Imediatamente'],
        [60, '1 minuto'],
        [300, '5 minutos'],
        [900, '15 minutos'],
      ]
        .map(([v, l]) => `<option value="${v}"${sec.lockAfter === v ? ' selected' : ''}>${l}</option>`)
        .join('')}</select></label>
      <div class="sec-row"><span class="sec-t"><b>PIN do app</b><small>${sec.pinHash ? 'Definido. Serve de alternativa se a biometria não estiver disponível.' : 'Opcional: alternativa para quando a biometria não estiver disponível.'}</small></span>
        <button type="button" class="btn sm" data-act="sec-pin">${sec.pinHash ? 'Alterar' : 'Definir'}</button>${sec.pinHash ? '<button type="button" class="btn sm ghost" data-act="sec-pin-off">Remover</button>' : ''}</div>
      <div id="sec-pin-box" hidden>
        <div class="two"><label class="fl">Novo PIN (4 a 6 números)<input id="sec-pin1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6"></label>
        <label class="fl">Repita o PIN<input id="sec-pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6"></label></div>
        <button type="button" class="btn primary sm" data-act="sec-pin-save">Salvar PIN</button>
      </div>
      <p class="hint">O bloqueio impede que outra pessoa abra o app no seu celular. Os dados continuam guardados só neste aparelho; mantenha um backup em dia.</p>
      <div class="actions"><button type="button" class="btn ghost" data-act="close">Fechar</button><button type="button" class="btn" data-act="sec-test"${sec.enabled ? '' : ' hidden'}>Testar bloqueio</button></div>
    </form>`);
  $('#sec-after').addEventListener('change', e => {
    S.security.lockAfter = +e.target.value;
    save();
    toast('Preferência salva');
  });
}

async function savePin() {
  const pin = $('#sec-pin1').value;
  if (!/^\d{4,6}$/.test(pin)) {
    toast('Use de 4 a 6 números');
    return;
  }
  if (pin !== $('#sec-pin2').value) {
    toast('Os PINs não são iguais');
    return;
  }
  S.security.pinSalt = uid();
  S.security.pinHash = await hashPin(pin, S.security.pinSalt);
  save();
  toast('PIN salvo');
  securitySheet();
}
registerActions({
  unlock: () => {
    lockMsg('');
    tryUnlock(false);
  },
  'unlock-pin': pinScreen,
  'lock-help': lockHelp,
  'lock-wipe': (_, btn) => {
    if (twoStep(btn, 'Toque de novo: apaga tudo deste aparelho')) {
      wipeStorage();
      location.reload();
    }
  },
  'ob-step': ({ step }) => onboarding(Number(step)),
  'ob-bio': () => enableBio(true),
  'ob-finish': ({ mode }) => {
    if (mode === 'sample') loadSample();
    else {
      replaceState(emptyData());
      UI.tab = 'carteira';
    }
    S.onboarded = true;
    save();
    unlockDone();
    if (mode === 'empty') toast('Comece cadastrando suas contas');
  },
  security: securitySheet,
  'sec-on': () => enableBio(false),
  'sec-off': () => {
    Object.assign(S.security, { enabled: false, credId: '' });
    save();
    toast('Bloqueio desativado');
    securitySheet();
  },
  'sec-test': () => {
    closeSheet();
    lockScreen();
    tryUnlock(false);
  },
  'sec-pin': () => {
    $('#sec-pin-box').hidden = false;
    $('#sec-pin1').focus();
  },
  'sec-pin-off': () => {
    Object.assign(S.security, { pinHash: '', pinSalt: '' });
    save();
    toast('PIN removido');
    securitySheet();
  },
  'sec-pin-save': savePin,
});

// Bloqueia de novo quando o app volta do segundo plano depois do tempo escolhido.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  if (S.security.enabled && booted && lockEl().hidden && Date.now() - hiddenAt >= S.security.lockAfter * 1000) {
    closeSheet();
    lockScreen();
    tryUnlock(true);
  }
});

/** Abre o app: boas-vindas, bloqueio ou direto. `ready` roda uma vez, com a primeira tela pronta. */
export function boot(ready) {
  onReady = ready;
  applyTheme();
  if (!S.onboarded) onboarding(1);
  else if (S.security.enabled) {
    lockScreen();
    tryUnlock(true);
  } else unlockDone();
}
