/* Perfil, tema, dados e backup. */
import { S, KEY, backupText, emptyData, readBackup, replaceState, save, storageIssue } from '../state.js';
import { loadSample } from '../engine.js';
import { $, daysBetween, esc, todayStr } from '../util.js';
import { avatarHtml, commit, daysAgo, goTo, openSheet, registerActions, segRadio, toast, twoStep } from './shell.js';

/** Recorta e reduz a foto para 256 px, para caber no armazenamento do aparelho. */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = 256,
      side = Math.min(img.width, img.height),
      canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function profileSheet() {
  const p = { ...S.profile };
  openSheet(
    `<h2>Perfil</h2>
    <div class="profile-head"><div class="avatar xl" id="pf-avatar">${avatarHtml(p)}</div>
      <div class="actions start"><label class="btn sm" for="pf-file">Trocar foto</label><input id="pf-file" type="file" accept="image/*" hidden>
        <button type="button" class="btn ghost sm" id="pf-remove"${p.photo ? '' : ' hidden'}>Remover</button></div></div>
    <form class="f" autocomplete="off">
      <label class="fl">Seu nome<input id="pf-name" name="name" maxlength="40" value="${esc(p.name)}" placeholder="Como quer ser chamado"></label>
      <div class="fl">Tema${segRadio(
        'Tema',
        'theme',
        [
          ['auto', 'Automático'],
          ['light', 'Claro'],
          ['dark', 'Escuro'],
        ],
        p.theme,
      )}</div>
      <div class="actions"><button type="button" class="btn ghost" data-act="close">Cancelar</button><button class="btn primary">Salvar perfil</button></div>
    </form>
    <ul class="menu">
      <li><button data-act="security">Segurança e bloqueio<small>${S.security.enabled ? 'Ativado' : 'Desativado'}</small></button></li>
      <li><button data-act="data">Dados e backup<small>${S.backupAt ? `Último backup ${daysAgo(daysBetween(S.backupAt, todayStr()))}` : 'Nenhum backup ainda'}</small></button></li>
      <li><button data-act="import">Importar extrato do banco<small>CSV, OFX ou Excel</small></button></li>
      <li><button data-act="cats">Categorias<small>Nomes e cores</small></button></li>
    </ul>`,
    {
      onSubmit: d => {
        S.profile = { name: d.name.trim(), photo: p.photo, theme: d.theme };
        commit('Perfil salvo');
      },
    },
  );
  const refresh = () => {
    $('#pf-avatar').innerHTML = avatarHtml({ ...p, name: $('#pf-name').value });
    $('#pf-remove').hidden = !p.photo;
  };
  $('#pf-name').addEventListener('input', refresh);
  $('#pf-file').addEventListener('change', async ev => {
    if (!ev.target.files[0]) return;
    try {
      p.photo = await shrinkPhoto(ev.target.files[0]);
      refresh();
    } catch {
      toast('Não consegui abrir essa imagem');
    }
  });
  $('#pf-remove').addEventListener('click', () => {
    p.photo = '';
    refresh();
  });
}

/* ── Backup ── */
function dataSheet() {
  openSheet(`<h2>Dados e backup</h2>
    <p class="lead">Seus dados ficam só neste aparelho. Se você trocar de celular ou limpar o navegador, só um backup traz tudo de volta.</p>
    <div class="actions start"><button class="btn primary" data-act="backup-file">Salvar backup em arquivo</button><button class="btn" data-act="backup-copy">Copiar como texto</button></div>
    <h3>Restaurar</h3>
    <div class="f">
      <div class="actions start"><label class="btn" for="bk-file">Escolher arquivo de backup</label><input id="bk-file" type="file" accept=".json,application/json,text/plain" hidden></div>
      <label class="fl">Ou cole o texto do backup<textarea id="bk-text" spellcheck="false"></textarea></label>
      <div class="actions start"><button class="btn" data-act="restore">Restaurar</button></div>
    </div>
    <h3>Recomeçar</h3>
    <div class="actions start"><button class="btn" data-act="load-sample">Carregar exemplo</button><button class="btn danger" data-act="wipe">Apagar tudo</button></div>`);
  $('#bk-file').addEventListener('change', async ev => {
    const file = ev.target.files[0];
    if (!file) return;
    $('#bk-text').value = await file.text();
    toast('Arquivo lido. Toque em Restaurar para confirmar.');
  });
}
function markBackup(msg) {
  S.backupAt = todayStr();
  save();
  toast(msg);
}
async function backupFile() {
  const file = new File([backupText()], `organizae-${todayStr()}.json`, { type: 'application/json' });
  // No celular, a folha de compartilhamento permite salvar em Arquivos, Drive ou e-mail.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      markBackup('Backup salvo');
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  markBackup('Backup baixado');
}
async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    return msg();
  } catch {
    return toast('Não foi possível copiar. Use “Salvar backup em arquivo”.');
  }
}

/** Avisos sobre os dados que aparecem no Início. */
export function dataNotices() {
  const out = [];
  if (storageIssue === 'full')
    out.push(
      '<button class="notice bad" data-act="data"><span><b>O armazenamento do aparelho está cheio</b><small>As últimas mudanças não foram gravadas. Salve um backup agora.</small></span><span class="notice-go">Salvar</span></button>',
    );
  if (storageIssue === 'corrupt')
    out.push(
      '<button class="notice bad" data-act="copy-broken"><span><b>Não consegui ler os dados salvos</b><small>Guardei uma cópia. Copie o texto ou restaure um backup.</small></span><span class="notice-go">Copiar</span></button>',
    );
  const since = daysBetween(S.backupAt || S.createdAt, todayStr());
  if (!S.example && S.accounts.length && since >= 30)
    out.push(
      `<button class="notice" data-act="data"><span><b>${S.backupAt ? `Último backup ${daysAgo(since)}` : 'Você ainda não salvou um backup'}</b><small>Leva poucos segundos e protege seu histórico.</small></span><span class="notice-go">Salvar</span></button>`,
    );
  return out.join('');
}

registerActions({
  profile: profileSheet,
  data: dataSheet,
  'backup-file': backupFile,
  'backup-copy': () => copyText(backupText(), () => markBackup('Backup copiado')),
  'copy-broken': () => copyText(localStorage.getItem(`${KEY}.recuperar`) || '', () => toast('Texto copiado')),
  restore: (_, btn) => {
    let data;
    try {
      data = readBackup($('#bk-text').value);
    } catch {
      toast('Esse texto não é um backup completo do Organizaê');
      return;
    }
    if (!twoStep(btn, 'Toque de novo: substitui tudo')) return;
    replaceState(data);
    commit('Backup restaurado');
  },
  wipe: (_, btn) => {
    if (twoStep(btn, 'Toque de novo para apagar')) {
      replaceState(emptyData());
      commit('Tudo apagado');
    }
  },
  'load-sample': (_, btn) => {
    if (S.example || !S.accounts.length || twoStep(btn, 'Toque de novo: substitui seus dados')) {
      loadSample();
      commit('Exemplo carregado');
    }
  },
  'clear-example': () => {
    replaceState(emptyData());
    save();
    goTo('carteira', 'contas');
    toast('Pronto! Comece cadastrando suas contas', { canUndo: true });
  },
});
