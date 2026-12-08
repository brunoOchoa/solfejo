// Separar (Beta): escolha uma música e o app separa voz, bateria, baixo, piano, guitarra e "outros" (onde fica o violino) no próprio aparelho.
import { h, select } from '../dom.js';
import {
  MODELS, SAMPLE_RATE, loadSeparator, isModelCached, clearModels, stemLevels, visibleStems,
} from '../music/separate.js';
import { encodeWav } from '../music/wav.js';
import { chromaOf, detectKey, keyName, keyFifths } from '../music/keyDetect.js';
import { estimateBpm } from '../music/tempo.js';
import { runPitchJobs } from '../music/pitchPool.js';
import { load, save } from '../storage.js';
import { createDrawer, section, row, toggle } from '../ui/drawer.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { sendToWrite } from '../ui/handoff.js';
import { saveSeparation, listSeparations, getSeparation, deleteSeparation, clearSeparations, sepKey } from '../music/sepStore.js';

const DEFAULTS = { model: '6', secs: '45', keep: true };
/** Limite de duração conforme a memória do aparelho: celular 3 min; 8 GB ou mais, 10 min; 4 GB, 6 min; senão 4 min. */
export function maxSeconds(mem = navigator.deviceMemory, mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '')) {
  if (mobile) return 180;
  if (mem >= 8) return 600;
  if (mem >= 4) return 360;
  return 240;
}
const MAXS = maxSeconds();
const LENGTHS = [['45', 'Primeiros 45 s (rápido)'], ['90', 'Primeiros 90 s'], ...(MAXS > 180 ? [['180', 'Primeiros 3 min']] : []),
  [String(MAXS), `Música inteira (até ${MAXS / 60} min)`]];
const LABEL = {
  vocals: ['Voz', 'voz cantada'], drums: ['Bateria', 'percussão'], bass: ['Baixo', 'graves'],
  piano: ['Piano', 'teclas'], guitar: ['Guitarra', 'violão e guitarra'], other: ['Outros', 'o violino fica aqui'],
};
const ORDER = ['vocals', 'drums', 'bass', 'piano', 'guitar', 'other'];
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function mountSeparate(root) {
  const cfg = { ...DEFAULTS, ...load('cfg.separate', DEFAULTS) };
  if (!MODELS[cfg.model]) cfg.model = '6';
  if (!LENGTHS.some(([v]) => v === cfg.secs)) cfg.secs = LENGTHS[LENGTHS.length - 1][0] < cfg.secs ? LENGTHS[LENGTHS.length - 1][0] : '45';
  const persist = () => save('cfg.separate', cfg);

  let file = null;
  let srcName = ''; // nome da música (para os arquivos baixados)
  let busy = false;
  let mx = null; // mixer: { actx, stems, dur, playing, offset, startAt, raf }
  let alive = true;

  // ---- controles -----------------------------------------------------------------------------------
  const hasGpu = !!navigator.gpu;
  const fileLabel = h('span', { class: 'sp-drop-sub', text: 'mp3, wav, m4a ou ogg' });
  const fileIn = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.ogg,.flac', hidden: true, onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); } });
  const dropTitle = h('strong', { class: 'sp-drop-title', text: matchMedia('(hover: none)').matches ? 'Escolher a música' : 'Escolher música ou arrastar o arquivo aqui' });
  const btnPick = h('button', { class: 'sp-drop', type: 'button', onclick: () => { if (!busy) fileIn.click(); } },
    h('span', { class: 'sp-drop-ic', 'aria-hidden': 'true', text: '🎵' }), h('span', { class: 'sp-drop-tx' }, dropTitle, fileLabel));
  ['dragenter', 'dragover'].forEach((ev) => btnPick.addEventListener(ev, (e) => { e.preventDefault(); btnPick.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => btnPick.addEventListener(ev, (e) => { e.preventDefault(); btnPick.classList.remove('over'); }));
  btnPick.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f && !busy) pick(f); });
  const modelSel = select(Object.entries(MODELS).map(([k, m]) => [k, `${m.short.split(' · ')[0]} · ${m.mb} MB`]), cfg.model, (v) => { cfg.model = v; persist(); paintModelNote(); });
  const lenSel = select(LENGTHS, cfg.secs, (v) => { cfg.secs = v; persist(); });
  const btnGo = h('button', { class: 'btn primary sp-go', type: 'button', onclick: () => run() }, 'Separar');
  const bar = h('progress', { class: 'sp-bar', max: 1, value: 0 });
  bar.hidden = true;
  const status = h('div', { class: 'sp-status', role: 'status' });
  const modelNote = h('div', { class: 'sp-note' });
  const gpuNote = h('div', { class: 'sp-warn', text: 'Este navegador não tem WebGPU: a separação vai funcionar, mas bem mais devagar. Prefira Chrome ou Edge no computador.' });
  gpuNote.hidden = hasGpu;

  const btnCfg = h('button', { type: 'button', hidden: true, onclick: () => dr.set(true) });
  const dr = createDrawer('Ajustes de Separar', btnCfg);
  const btnClearAll = h('button', { class: 'btn', type: 'button', onclick: async () => { if (confirm('Apagar todas as separações guardadas?')) { await clearSeparations().catch(() => {}); paintSaved(); } } }, 'Apagar');
  dr.body.append(section('💾', 'Guardar no aparelho',
    row('Guardar a separação', 'Abre depois sem separar de novo.', toggle(cfg.keep !== false, (v) => { cfg.keep = v; persist(); })),
    row('Separações guardadas', 'Libera o espaço usado no aparelho.', btnClearAll)));
  useHeaderSettings(btnCfg);
  const head = h('section', { class: 'card sp-card' },
    h('div', { class: 'sp-title' }, h('h2', { text: 'Separar instrumentos' }), h('span', { class: 'sp-beta', text: 'Beta' })),
    h('p', { class: 'sp-sub', text: 'Escolha uma música e o app separa cada instrumento. Tudo acontece no seu aparelho: o áudio não é enviado a ninguém.' }),
    btnPick, fileIn,
    h('div', { class: 'sp-grid' },
      h('div', { class: 'sp-field' }, h('span', { class: 'sp-lbl', text: 'Modelo' }), modelSel),
      h('div', { class: 'sp-field' }, h('span', { class: 'sp-lbl', text: 'Trecho' }), lenSel),
      btnGo),
    modelNote, gpuNote, bar, status);

  // ---- mixer ---------------------------------------------------------------------------------------
  const btnPlay = h('button', { class: 'btn primary sp-play', type: 'button', 'aria-label': 'Tocar', onclick: () => { if (!mx) return; if (mx.playing) stopMix(); else startMix(); } }, '▶');
  const seek = h('input', { class: 'sp-seek', type: 'range', min: 0, max: 1, step: 'any', value: 0, 'aria-label': 'Posição', oninput: (e) => onSeek(Number(e.target.value)) }); // fração 0–1 sem passos: a ponta desliza em vez de pular
  const timeEl = h('span', { class: 'sp-time', text: '0:00 / 0:00' });
  const loopBand = h('div', { class: 'sp-loop-band' });
  loopBand.hidden = true;
  // marcas de início e fim: bandeirinhas bem visíveis, que dá para segurar e arrastar (também quando só uma delas foi marcada)
  const mkMark = (which, glyph, title) => h('div', { class: `sp-mark ${which}`, title }, h('span', { class: 'sp-bracket' })); // colchete "[" ou "]" (glyph só documenta)
  const markA = mkMark('a', '[', 'Início do trecho: arraste para ajustar');
  const markB = mkMark('b', ']', 'Fim do trecho: arraste para ajustar');
  markA.hidden = true; markB.hidden = true;
  for (const [el, which] of [[markA, 'a'], [markB, 'b']]) {
    el.addEventListener('pointerdown', (e) => {
      if (!mx || mx.loop[which] == null) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const move = (ev) => {
        const r = timeline.getBoundingClientRect();
        const t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * mx.dur;
        const L = mx.loop;
        if (which === 'a') L.a = Math.max(0, L.b != null ? Math.min(t, L.b - MIN_LOOP) : Math.min(t, mx.dur - MIN_LOOP));
        else L.b = Math.min(mx.dur, L.a != null ? Math.max(t, L.a + MIN_LOOP) : Math.max(t, MIN_LOOP));
        paintLoop();
      };
      const up = () => {
        el.classList.remove('drag');
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        const { a, b } = mx.loop;
        if (mx.playing && a != null && b != null) { const pos = curPosSafe(); stopMix(); mx.offset = pos >= a && pos < b ? pos : a; if (mx.loop.on) startMix(); else { mx.offset = pos; startMix(); } }
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  }
  const timeline = h('div', { class: 'sp-timeline' }, loopBand, seek, markA, markB);
  const bA = h('button', { class: 'btn sp-loop-b', type: 'button', title: 'Marcar o início do trecho na posição atual', onclick: () => markLoop('a') }, '[ Início');
  const bB = h('button', { class: 'btn sp-loop-b', type: 'button', title: 'Marcar o fim do trecho na posição atual', onclick: () => markLoop('b') }, 'Fim ]');
  const bLoop = h('button', { class: 'btn sp-loop-b', type: 'button', 'aria-pressed': 'false', title: 'Repetir o trecho marcado', onclick: () => toggleLoop() }, '🔁 Repetir');
  const bClear = h('button', { class: 'btn sp-loop-b', type: 'button', title: 'Tirar a marcação do trecho', onclick: () => clearLoop() }, 'Limpar');
  const loopInfo = h('span', { class: 'sp-loop-info', text: 'Marque um trecho para repetir e praticar.' });
  const loopBar = h('div', { class: 'sp-loop' }, bA, bB, bLoop, bClear, loopInfo);
  const rows = h('div', { class: 'sp-rows' });
  const showAll = h('label', { class: 'sp-opt' }, h('input', { type: 'checkbox', onchange: () => applyVisibility() }), ' Mostrar também as trilhas sem som');
  const hiddenNote = h('div', { class: 'sp-note' });
  // ---- tom: detectado + mudança na hora ---------------------------------------------------------------------
  const keyInfo = h('span', { class: 'sp-tone-info', text: 'Analisando o tom…' });
  const shiftName = h('div', { class: 'sp-shift-badge', 'aria-live': 'polite' });
  const bMinus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Um semitom abaixo', onclick: () => setShift(mx.shift - 1) }, '−');
  const bPlus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Um semitom acima', onclick: () => setShift(mx.shift + 1) }, '+');
  const bOrig = h('button', { class: 'btn sp-step sp-reset', type: 'button', title: 'Voltar ao tom original', 'aria-label': 'Voltar ao tom original', onclick: () => setShift(0) }, '↺');
  const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
  const speedName = h('div', { class: 'sp-shift-badge sp-speed-badge', 'aria-live': 'polite' });
  // com o andamento detectado, a velocidade anda de 5 em 5 bpm (como num metrônomo); sem ele, em passos de 10%
  const stepSpeed = (dir) => {
    const t = mx.tempo;
    if (!t) return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(mx.speed) + dir))];
    const cur = Math.round(t * mx.speed);
    const target = (dir < 0 ? Math.ceil(cur / 5) - 1 : Math.floor(cur / 5) + 1) * 5;
    return Math.round(Math.max(0.5, Math.min(1, target / t)) * 10000) / 10000;
  };
  const sMinus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Mais devagar', onclick: () => setSpeed(stepSpeed(-1)) }, '−');
  const sPlus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Mais rápido', onclick: () => setSpeed(stepSpeed(1)) }, '+');
  const bTempoFix = h('button', { class: 'btn sp-step sp-reset', type: 'button', title: 'Dobrar ou dividir por dois o andamento detectado (se ele veio pela metade ou o dobro)', 'aria-label': 'Dobrar ou dividir o andamento detectado', onclick: () => {
    if (!mx?.tempo) return;
    mx.tempo = mx.tempo <= 100 ? mx.tempo * 2 : mx.tempo / 2;
    paintTone();
  } }, '×2');
  bTempoFix.hidden = true;
  // corrigir o tom detectado: escolhe o tom certo e os rótulos (e o "tom original") passam a usá-lo
  const fixSel = h('select', { class: 'sp-fix-sel', 'aria-label': 'Tom correto da música', onchange: () => {
    if (!mx) return;
    const [pc, minor] = fixSel.value.split(':').map(Number);
    mx.key = { ...mx.key, pc, minor: !!minor, manual: true };
    keyInfo.textContent = 'Tom informado por você';
    fixPanel.hidden = true;
    paintTone();
  } });
  for (const minor of [0, 1]) for (let pc = 0; pc < 12; pc++) fixSel.append(h('option', { value: `${pc}:${minor}`, text: keyName(pc, !!minor) }));
  const bRel = h('button', { class: 'btn sp-orig', type: 'button', title: 'Troca para o tom relativo (ex.: Dó maior ↔ Lá menor)', onclick: () => {
    if (!mx) return;
    mx.key = { ...mx.key, pc: (mx.key.pc + (mx.key.minor ? 3 : 9)) % 12, minor: !mx.key.minor, manual: true };
    keyInfo.textContent = 'Tom informado por você';
    paintTone();
    fixSel.value = `${mx.key.pc}:${mx.key.minor ? 1 : 0}`;
  } }, 'Relativo');
  const fixPanel = h('div', { class: 'sp-fix' }, h('span', { class: 'sp-lbl', text: 'Tom certo' }), fixSel, bRel);
  fixPanel.hidden = true;
  const bFix = h('button', { class: 'btn sp-fix-btn', type: 'button', 'aria-expanded': 'false', onclick: () => {
    if (!mx) return;
    fixPanel.hidden = !fixPanel.hidden;
    bFix.setAttribute('aria-expanded', String(!fixPanel.hidden));
    fixSel.value = `${mx.key.pc}:${mx.key.minor ? 1 : 0}`;
  } }, 'Corrigir tom');
  const toneBar = h('div', { class: 'sp-tone' },
    h('div', { class: 'sp-tone-pair' },
      h('div', { class: 'sp-tg' }, h('span', { class: 'sp-lbl', text: 'Tom' }), h('div', { class: 'sp-tone-ctl' }, bMinus, shiftName, bPlus, bOrig)),
      h('div', { class: 'sp-tg' }, h('span', { class: 'sp-lbl', text: 'Velocidade' }), h('div', { class: 'sp-tone-ctl' }, sMinus, speedName, sPlus, bTempoFix))),
    h('div', { class: 'sp-tone-foot' }, keyInfo, bFix, h('span', { class: 'sp-tone-state', role: 'status' })),
    fixPanel);
  const toneState = toneBar.querySelector('.sp-tone-state');
  const mixCard = h('section', { class: 'card sp-card' },
    h('h2', { text: 'Resultado' }),
    h('div', { class: 'sp-transport' }, btnPlay, timeline, timeEl),
    loopBar,
    toneBar, rows, hiddenNote, showAll);
  mixCard.hidden = true;

  // ---- separações guardadas neste aparelho ---------------------------------------------------------------------
  const savedList = h('div', { class: 'sp-saved-list' });
  const savedCard = h('section', { class: 'card sp-card sp-saved' }, h('h2', { text: 'Separações guardadas' }), savedList);
  savedCard.hidden = true;
  const mb = (b) => `${(b / 1048576).toFixed(0)} MB`;
  async function paintSaved() {
    let items = [];
    try { items = await listSeparations(); } catch { /* sem IndexedDB */ }
    if (!alive) return;
    savedCard.hidden = !items.length;
    const clearAll = h('button', { class: 'btn sp-saved-clear', type: 'button', onclick: async () => { if (confirm('Apagar todas as separações guardadas?')) { await clearSeparations().catch(() => {}); paintSaved(); } } }, 'Apagar tudo');
    savedList.replaceChildren(...items.map((it) => h('div', { class: 'sp-saved-row' },
      h('div', { class: 'sp-saved-name' }, h('strong', { text: it.name }), h('small', { text: `${it.secs >= 600 ? '' : `até ${fmt(Number(it.secs))} · `}${mb(it.bytes / 2)} · ${new Date(it.savedAt).toLocaleDateString('pt-BR')}` })),
      h('button', { class: 'btn', type: 'button', onclick: () => openSaved(it.key) }, 'Abrir'),
      h('button', { class: 'btn', type: 'button', 'aria-label': `Apagar ${it.name}`, onclick: async () => { await deleteSeparation(it.key).catch(() => {}); paintSaved(); } }, '🗑'))), clearAll);
  }
  async function openSaved(key) {
    if (busy) return;
    busy = true;
    try {
      stopMix();
      if (mx) { clearTimeout(mx.timer); mx.pool?.cancel(); mx.actx.close?.(); mx = null; rows.replaceChildren(); }
      status.textContent = 'Abrindo a separação guardada…';
      const r = await getSeparation(key);
      if (!r || !alive) { status.textContent = 'Não encontrei essa separação.'; return; }
      srcName = r.name;
      dropTitle.textContent = r.name;
      buildMixer(r.stems, new AudioContext({ sampleRate: r.sr }));
      status.textContent = `Separação guardada aberta: ${r.name}.`;
    } catch (err) { status.textContent = `Não consegui abrir: ${err?.message || err}`; } finally { busy = false; }
  }
  root.append(head, mixCard, savedCard, dr.scrim, dr.drawer, btnCfg);
  paintSaved();
  paintModelNote();

  async function paintModelNote() {
    const m = MODELS[cfg.model];
    const cached = await isModelCached(cfg.model);
    modelNote.textContent = `${m.desc} ${cached ? 'Modelo já baixado neste aparelho.' : `Na primeira vez o app baixa o modelo (${m.mb} MB); depois ele fica guardado no navegador. Use Wi-Fi.`}`;
  }
  function pick(f) { file = f; dropTitle.textContent = f.name; fileLabel.textContent = `${(f.size / 1048576).toFixed(1)} MB · toque para trocar`; btnPick.classList.add('has'); status.textContent = ''; }

  // ---- separar -------------------------------------------------------------------------------------
  async function run() {
    if (busy) return;
    if (!file) { status.textContent = 'Escolha uma música primeiro.'; return; }
    busy = true; btnGo.disabled = true; btnPick.disabled = true;
    stopMix();
    if (mx) { clearTimeout(mx.timer); mx.pool?.cancel(); mx.actx.close?.(); mx = null; rows.replaceChildren(); } // libera a memória da separação anterior
    mixCard.hidden = true;
    bar.hidden = false; bar.value = 0;
    try {
      const sep = await loadSeparator(Number(cfg.model), {
        onStatus: (t) => { status.textContent = t; },
        onDownload: (p, cached) => { bar.value = p; status.textContent = cached ? 'Lendo o modelo guardado…' : `Baixando o modelo… ${Math.round(p * 100)}%`; },
      });
      if (!alive) return;
      status.textContent = 'Lendo a música…';
      const actx = new AudioContext({ sampleRate: SAMPLE_RATE });
      let buf = await actx.decodeAudioData(await file.arrayBuffer());
      const n = Math.min(buf.length, Math.floor(Number(cfg.secs) * SAMPLE_RATE));
      const L = buf.getChannelData(0).slice(0, n);
      const R = (buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0)).slice(0, n);
      buf = null; // o áudio inteiro decodificado não é mais necessário
      bar.value = 0;
      status.textContent = 'Separando… 0%';
      const t0 = performance.now();
      const res = await sep.separate(L, R, (p) => { bar.value = p; status.textContent = `Separando… ${Math.round(p * 100)}%`; });
      if (!alive) { actx.close(); return; }
      const secs = (performance.now() - t0) / 1000;
      status.textContent = `Pronto: ${fmt(n / SAMPLE_RATE)} de música separados em ${secs.toFixed(0)} s.`;
      srcName = file.name;
      const fileNow = file;
      buildMixer(res, actx);
      if (cfg.keep !== false) {
        const vis = {};
        mx.stems.forEach((st) => { if (!st.quiet) vis[st.name] = st.res; });
        saveSeparation({ key: sepKey(fileNow, cfg.model, cfg.secs), name: fileNow.name, model: cfg.model, secs: cfg.secs, sr: SAMPLE_RATE, stems: vis })
          .then(paintSaved).catch(() => { status.textContent += ' (não consegui guardar: sem espaço no aparelho?)'; });
      }
    } catch (err) {
      status.textContent = `Não consegui separar: ${err?.message || err}`;
    } finally {
      busy = false; btnGo.disabled = false; btnPick.disabled = false; bar.hidden = true;
      paintModelNote();
    }
  }

  // ---- mixer: as trilhas tocam juntas, com mudo, solo e volume por trilha ------------------------------------------
  function buildMixer(res, actx) {
    const levels = stemLevels(res);
    const visible = new Set(visibleStems(levels));
    const stems = ORDER.filter((k) => res[k]).map((name) => {
      const r = res[name];
      const b = actx.createBuffer(2, r.left.length, SAMPLE_RATE);
      b.copyToChannel(r.left, 0); b.copyToChannel(r.right, 1);
      // a trilha usa os próprios dados do AudioBuffer: a cópia solta do resultado é liberada (metade da memória)
      const own = { left: b.getChannelData(0), right: b.getChannelData(1) };
      res[name] = own;
      return { name, buf: b, orig: b, vol: 1, mute: false, solo: false, quiet: !visible.has(name), res: own, cur: own, url: null };
    });
    mx = { actx, stems, dur: stems[0].buf.duration, playing: false, offset: 0, startAt: 0, raf: 0, key: { pc: 0, minor: false, confidence: 0, cents: 0 }, loop: { a: null, b: null, on: false }, shift: 0, speed: 1, tempo: null, k: 1, cache: new Map(), token: 0, timer: 0 };
    rows.replaceChildren();
    stems.forEach((st) => {
      const [nm, sub] = LABEL[st.name];
      const bM = h('button', { class: 'btn sp-ms', type: 'button', title: 'Silenciar', 'aria-label': `Silenciar ${nm}`, 'aria-pressed': 'false', onclick: () => { st.mute = !st.mute; bM.classList.toggle('on', st.mute); bM.setAttribute('aria-pressed', String(st.mute)); gains(); } }, 'M');
      const bS = h('button', { class: 'btn sp-ms', type: 'button', title: 'Ouvir só esta', 'aria-label': `Ouvir só ${nm}`, 'aria-pressed': 'false', onclick: () => { st.solo = !st.solo; bS.classList.toggle('on', st.solo); bS.setAttribute('aria-pressed', String(st.solo)); gains(); } }, 'S');
      const vol = h('input', { type: 'range', min: 0, max: 100, value: 100, class: 'sp-vol', 'aria-label': `Volume de ${nm}`, oninput: (e) => { st.vol = e.target.value / 100; gains(); } });
      const dl = h('button', { class: 'btn sp-dl', type: 'button', title: 'Baixar esta trilha (WAV)', onclick: () => download(st) }, '⬇');
      const bW = h('button', { class: 'btn sp-dl', type: 'button', title: 'Escrever a partitura desta trilha', 'aria-label': `Escrever a partitura de ${nm}`, onclick: () => toWrite(st) }, '✍');
      st.btns = { bM, bS };
      st.row = h('div', { class: 'sp-row' }, h('div', { class: 'sp-name' }, h('strong', { text: nm }), h('small', { text: sub })), bM, bS, vol, h('div', { class: 'sp-acts' }, bW, dl));
      rows.append(st.row);
    });
    mixCard.hidden = false;
    seek.value = 0; timeEl.textContent = `0:00 / ${fmt(mx.dur)}`;
    paintLoop();
    applyVisibility();
    paintTone();
    analyzeKey(mx);
    analyzeTempo(mx);
  }
  function active(s) { return showAll.querySelector('input').checked || !s.quiet; }
  function applyVisibility() {
    if (!mx) return;
    mx.stems.forEach((s) => { s.row.hidden = !active(s); });
    const hid = mx.stems.filter((s) => !active(s)).map((s) => LABEL[s.name][0]);
    hiddenNote.textContent = hid.length ? `Ocultei ${hid.join(', ')}: não há som relevante nessas trilhas.` : '';
    hiddenNote.hidden = !hid.length;
    showAll.hidden = !mx.stems.some((s) => s.quiet);
    gains();
    if (mx.shift || mx.speed !== 1) scheduleShift(); // trilhas mostradas depois também precisam do tom novo
  }
  function gains() {
    if (!mx) return;
    const anySolo = mx.stems.some((s) => s.solo && active(s));
    mx.stems.forEach((s) => {
      const on = active(s) && !s.mute && (!anySolo || s.solo);
      s.g = on ? s.vol : 0;
      s.row?.classList.toggle('dim', !on);
      if (s.node) s.node.gain.setTargetAtTime(s.g, mx.actx.currentTime, 0.015);
    });
  }
  /** posição atual (s), contando a volta do trecho repetido */
  function curPos() {
    let t = (mx.actx.currentTime - mx.startAt) / mx.k; // tempo da música (k = duração do áudio esticado / original)
    const { a, b, on } = mx.loop;
    if (on && t >= b) t = a + ((t - a) % (b - a));
    return t;
  }
  function startMix() {
    const { actx } = mx;
    const { a, b, on } = mx.loop;
    if (on && (mx.offset < a || mx.offset >= b)) mx.offset = a;
    actx.resume?.();
    mx.stems.forEach((s) => {
      const src = actx.createBufferSource(); src.buffer = s.buf;
      if (on) { src.loop = true; src.loopStart = a * mx.k; src.loopEnd = b * mx.k; } // repetição sem corte
      const g = actx.createGain(); g.gain.value = s.g;
      src.connect(g).connect(actx.destination);
      src.start(0, mx.offset * mx.k);
      s.src = src; s.node = g;
    });
    mx.startAt = actx.currentTime - mx.offset * mx.k;
    mx.playing = true; btnPlay.textContent = '❚❚'; btnPlay.setAttribute('aria-label', 'Pausar');
    const tick = () => {
      if (!mx?.playing) return;
      const t = curPos();
      if (t >= mx.dur) { stopMix(true); return; }
      seek.value = t / mx.dur; timeEl.textContent = `${fmt(t)} / ${fmt(mx.dur)}`;
      mx.raf = requestAnimationFrame(tick);
    };
    mx.raf = requestAnimationFrame(tick);
  }
  function stopMix(reset = false) {
    if (!mx) return;
    if (mx.playing) mx.offset = reset ? 0 : curPos();
    mx.stems.forEach((s) => { try { s.src?.stop(); } catch { /* já parou */ } s.src = null; s.node = null; });
    cancelAnimationFrame(mx.raf); mx.playing = false; btnPlay.textContent = '▶'; btnPlay.setAttribute('aria-label', 'Tocar');
    if (reset) { seek.value = 0; timeEl.textContent = `0:00 / ${fmt(mx.dur)}`; }
  }
  // ---- trecho para repetir ---------------------------------------------------------------------------------
  const MIN_LOOP = 0.5;
  function paintLoop() {
    if (!mx) return;
    const { a, b, on } = mx.loop;
    const both = a != null && b != null;
    loopBand.hidden = !both; // a faixa só aparece com início e fim; cada marca aparece sozinha
    markA.hidden = a == null; markB.hidden = b == null;
    if (a != null) { markA.style.left = `${(a / mx.dur) * 100}%`; markA.dataset.t = fmt(a); }
    if (b != null) { markB.style.left = `${(b / mx.dur) * 100}%`; markB.dataset.t = fmt(b); }
    const x0 = (a ?? b ?? 0) / mx.dur;
    const x1 = (both ? b : a ?? b) / mx.dur;
    loopBand.style.left = `${x0 * 100}%`;
    loopBand.style.width = `${(x1 - x0) * 100}%`;
    loopBand.classList.toggle('on', on);
    loopBand.classList.toggle('both', both);
    bLoop.disabled = !both;
    bLoop.classList.toggle('on', on);
    bLoop.setAttribute('aria-pressed', String(on));
    bClear.disabled = a == null && b == null;
    loopInfo.textContent = both ? `Trecho: ${fmt(a)} – ${fmt(b)} (${(b - a).toFixed(1)} s)${on ? ' · repetindo' : ''}` : a != null ? `Início em ${fmt(a)}. Agora marque o fim.` : b != null ? `Fim em ${fmt(b)}. Agora marque o início.` : 'Marque um trecho para repetir e praticar.';
  }
  /** aplica a mudança no trecho sem parar a música: recomeça no ponto em que estava (pos, calculado antes da mudança) */
  function reloop(pos) {
    paintLoop();
    if (mx.playing) { stopMix(); mx.offset = pos; startMix(); }
  }
  const curPosSafe = () => Math.min(mx.dur - 0.01, curPos());
  function markLoop(which) {
    if (!mx) return;
    const pos = mx.playing ? curPosSafe() : mx.offset;
    const L = mx.loop;
    if (which === 'a') { L.a = Math.min(pos, mx.dur - MIN_LOOP); if (L.b != null && L.b - L.a < MIN_LOOP) L.b = null; } else { L.b = Math.max(pos, MIN_LOOP); if (L.a != null && L.b - L.a < MIN_LOOP) L.a = null; }
    L.on = L.a != null && L.b != null; // com o início e o fim marcados, já repete
    reloop(pos);
  }
  function toggleLoop() {
    if (!mx || mx.loop.a == null || mx.loop.b == null) return;
    const pos = mx.playing ? curPosSafe() : mx.offset;
    mx.loop.on = !mx.loop.on;
    if (mx.playing) { stopMix(); mx.offset = pos; startMix(); }
    paintLoop();
  }
  function clearLoop() {
    if (!mx) return;
    const pos = mx.playing ? curPosSafe() : mx.offset;
    mx.loop = { a: null, b: null, on: false };
    if (mx.playing) { stopMix(); mx.offset = pos; startMix(); }
    paintLoop();
  }
  function onSeek(f) {
    if (!mx) return;
    const was = mx.playing;
    if (was) stopMix();
    mx.offset = f * mx.dur; timeEl.textContent = `${fmt(mx.offset)} / ${fmt(mx.dur)}`;
    if (was) startMix();
  }
  /**
   * Manda a trilha para o Escrever: só o trecho marcado, no tom que você está ouvindo (transposto), na armadura e no andamento
   * originais da música. A velocidade reduzida não entra: a partitura sai no andamento real.
   */
  let sending = false;
  async function toWrite(st) {
    if (sending || !mx) return;
    sending = true;
    const m = mx;
    try {
      const { a, b } = m.loop;
      const region = a != null && b != null;
      const i0 = region ? Math.floor(a * SAMPLE_RATE) : 0;
      const i1 = region ? Math.min(st.res.left.length, Math.ceil(b * SAMPLE_RATE)) : st.res.left.length;
      let L = st.res.left.subarray(i0, i1);
      let R = st.res.right.subarray(i0, i1);
      const shift = m.shift;
      if (shift) {
        toneState.textContent = 'Preparando a trilha no tom escolhido…';
        const outs = await runPitchJobs([{ data: L, shift, speed: 1 }, { data: R, shift, speed: 1 }], { workers: 2 }).promise;
        if (!outs || mx !== m) return;
        [L, R] = outs;
        toneState.textContent = '';
      }
      const mono = new Float32Array(L.length);
      for (let i = 0; i < mono.length; i++) mono[i] = (L[i] + R[i]) / 2;
      const tpc = (m.key.pc + shift + 120) % 12;
      const keyN = keyFifths(tpc, m.key.minor);
      const bpm = m.tempo ? Math.round(m.tempo) : null;
      const parts = [region ? `trecho ${fmt(a)}–${fmt(b)}` : 'música toda', `tom ${keyName(tpc, m.key.minor)}${shift ? ` (${shift > 0 ? '+' : ''}${shift})` : ''}`];
      if (bpm) parts.push(`${bpm} bpm`);
      sendToWrite({ mono, sr: SAMPLE_RATE, label: LABEL[st.name][0], name: srcName || file?.name || 'música', seconds: mono.length / SAMPLE_RATE, region, bpm, keyN, info: parts.join(' · ') });
      location.hash = '#/escrever';
    } catch (err) { toneState.textContent = `Não consegui preparar a trilha: ${err?.message || err}`; } finally { sending = false; }
  }
  function download(st) {
    const url = URL.createObjectURL(encodeWav(st.cur.left, st.cur.right, SAMPLE_RATE));
    const tom = `${mx.shift ? ` (${keyName(mx.key.pc + mx.shift, mx.key.minor)})` : ''}${mx.speed !== 1 ? ` ${Math.round(mx.speed * 100)}%` : ''}`;
    const a = h('a', { href: url, download: `${(srcName || file?.name || 'musica').replace(/\.[^.]+$/, '')} - ${LABEL[st.name][0]}${tom}.wav` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ---- tom: detectar e mudar ----------------------------------------------------------------------------------
  const tick = () => new Promise((r) => setTimeout(r));
  function paintTone() {
    if (!mx) return;
    const t = (mx.key.pc + mx.shift + 120) % 12;
    shiftName.replaceChildren(h('strong', { text: keyName(t, mx.key.minor) }), h('small', { text: mx.shift ? `${mx.shift > 0 ? '+' : ''}${mx.shift} semitom${Math.abs(mx.shift) > 1 ? 's' : ''} · original: ${keyName(mx.key.pc, mx.key.minor)}` : 'tom original' }));
    const tp = mx.tempo;
    bTempoFix.hidden = !tp;
    if (tp) { // o rótulo mostra o que o clique faz
      const dbl = tp <= 100;
      bTempoFix.textContent = dbl ? '×2' : '÷2';
      bTempoFix.title = dbl ? `O andamento está certo? Se a música é mais rápida, use ×2 (${Math.round(tp * 2)} bpm)` : `O andamento está certo? Se a música é mais lenta, use ÷2 (${Math.round(tp / 2)} bpm)`;
      bTempoFix.setAttribute('aria-label', bTempoFix.title);
    }
    if (tp) speedName.replaceChildren(h('strong', { text: `${Math.round(tp * mx.speed)} bpm` }), h('small', { text: mx.speed === 1 ? 'original' : `original ${Math.round(tp)} · ${Math.round(mx.speed * 100)}%` }));
    else speedName.replaceChildren(h('strong', { text: `${Math.round(mx.speed * 100)}%` }), h('small', { text: mx.speed === 1 ? 'normal' : 'mais lento' }));
    sMinus.disabled = mx.speed <= 0.5; sPlus.disabled = mx.speed >= 1;
    bMinus.disabled = mx.shift <= -6; bPlus.disabled = mx.shift >= 6; bOrig.disabled = mx.shift === 0;
  }
  async function analyzeTempo(m) {
    try {
      const use = m.stems.filter((st) => !st.quiet);
      const n = m.stems[0].res.left.length;
      const mono = new Float32Array(n);
      (use.length ? use : m.stems).forEach((st) => { for (let i = 0; i < n; i++) mono[i] += (st.res.left[i] + st.res.right[i]) / 2; });
      const r = await estimateBpm(mono, SAMPLE_RATE, { onYield: tick });
      if (mx !== m || !r) return;
      // a detecção costuma achar o dobro em músicas lentas: começa sempre pelo valor menor (÷2); o botão ×2 volta ao detectado
      m.tempo = r.bpm >= 90 ? r.bpm / 2 : r.bpm;
      paintTone();
    } catch { /* sem andamento: a velocidade fica em porcentagem */ }
  }
  async function analyzeKey(m) {
    try {
      const use = m.stems.filter((st) => st.name !== 'drums' && !st.quiet);
      const src = use.length ? use : m.stems;
      const n = m.stems[0].res.left.length;
      const mono = new Float32Array(n);
      src.forEach((st) => { for (let i = 0; i < n; i++) mono[i] += (st.res.left[i] + st.res.right[i]) / 2; });
      const { chroma, cents } = await chromaOf(mono, SAMPLE_RATE, { onYield: tick });
      if (mx !== m || m.key.manual) return;
      const k = detectKey(chroma);
      m.key = { pc: k.pc, minor: k.minor, confidence: k.confidence, cents };
      const conf = k.confidence > 0.55 ? 'confiança alta' : k.confidence > 0.25 ? 'confiança média' : 'confiança baixa: confira';
      keyInfo.textContent = `Tom detectado automaticamente · ${conf}${Math.abs(cents) >= 12 ? ` · afinação ${cents > 0 ? '+' : ''}${cents} cents` : ''}`;
      paintTone();
    } catch { keyInfo.textContent = 'Não consegui detectar o tom.'; }
  }
  function setShift(v) {
    if (!mx) return;
    mx.shift = Math.max(-6, Math.min(6, v));
    paintTone();
    scheduleShift();
  }
  function setSpeed(v) {
    if (!mx || v == null) return;
    mx.speed = v;
    paintTone();
    scheduleShift();
  }
  /** espera o usuário parar de apertar e então renderiza (ou reaproveita) o tom pedido */
  function scheduleShift() {
    clearTimeout(mx.timer);
    mx.pool?.cancel();
    toneState.textContent = mx.shift || mx.speed !== 1 ? 'Preparando…' : '';
    mx.timer = setTimeout(() => applyShift(), 450);
  }
  async function applyShift() {
    const m = mx;
    if (!m) return;
    const shift = m.shift;
    const speed = m.speed;
    const ck = `${shift}|${speed}`;
    const changed = shift !== 0 || speed !== 1;
    const my = ++m.token;
    if (changed) {
      let set = m.cache.get(ck);
      if (!set) { set = new Map(); m.cache.set(ck, set); }
      const need = m.stems.filter((st) => active(st) && !set.has(st.name));
      if (need.length) {
        m.pool?.cancel();
        const jobs = need.flatMap((st) => ['left', 'right'].map((c) => ({ data: st.res[c], shift, speed })));
        const t0 = performance.now();
        m.pool = runPitchJobs(jobs, { onProgress: (p) => { if (mx === m && m.token === my) toneState.textContent = `Processando… ${Math.round(p * 100)}%`; } });
        const outs = await m.pool.promise;
        if (!outs || mx !== m || m.token !== my) return; // pediu outro tom/velocidade: abandona este
        need.forEach((st, i) => {
          const L = outs[2 * i]; const R = outs[2 * i + 1];
          const b = m.actx.createBuffer(2, L.length, SAMPLE_RATE);
          b.copyToChannel(L, 0); b.copyToChannel(R, 1);
          set.set(st.name, { left: L, right: R, buf: b });
        });
        m.lastMs = performance.now() - t0;
      }
      // guarda só os últimos tons calculados (a memória é grande)
      while (m.cache.size > 3) { const first = [...m.cache.keys()].find((k) => k !== ck); m.cache.delete(first); }
    }
    if (mx !== m || m.token !== my) return;
    const was = m.playing;
    if (was) stopMix();
    m.stems.forEach((st) => {
      const e = changed ? m.cache.get(ck)?.get(st.name) : null;
      st.buf = e ? e.buf : (changed ? st.buf : st.orig);
      st.cur = e ? { left: e.left, right: e.right } : (changed ? st.cur : st.res);
    });
    m.k = changed ? (m.stems.find((st) => active(st) && m.cache.get(ck)?.has(st.name))?.buf.duration ?? m.dur) / m.dur : 1;
    toneState.textContent = '';
    if (was) startMix();
  }

  return () => {
    alive = false;
    if (mx) { clearTimeout(mx.timer); mx.pool?.cancel(); stopMix(); mx.actx.close?.(); mx = null; }
  };
}
