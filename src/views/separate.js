// Separar (Beta): escolha uma música e o app separa voz, bateria, baixo, piano, guitarra e "outros" (onde fica o violino) no próprio aparelho.
import { h, select } from '../dom.js';
import {
  MODELS, SAMPLE_RATE, loadSeparator, isModelCached, clearModels, stemLevels, visibleStems,
} from '../music/separate.js';
import { encodeWav } from '../music/wav.js';
import { chromaOf, detectKey, keyName } from '../music/keyDetect.js';
import { pitchShift } from '../music/pitchShift.js';
import { load, save } from '../storage.js';

const DEFAULTS = { model: '6', secs: '45' };
const LENGTHS = [['45', 'Primeiros 45 s (rápido)'], ['90', 'Primeiros 90 s'], ['240', 'Música inteira (até 4 min)']];
const LABEL = {
  vocals: ['Voz', 'voz cantada'], drums: ['Bateria', 'percussão'], bass: ['Baixo', 'graves'],
  piano: ['Piano', 'teclas'], guitar: ['Guitarra', 'violão e guitarra'], other: ['Outros', 'o violino fica aqui'],
};
const ORDER = ['vocals', 'drums', 'bass', 'piano', 'guitar', 'other'];
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function mountSeparate(root) {
  const cfg = { ...DEFAULTS, ...load('cfg.separate', DEFAULTS) };
  if (!MODELS[cfg.model]) cfg.model = '6';
  const persist = () => save('cfg.separate', cfg);

  let file = null;
  let busy = false;
  let mx = null; // mixer: { actx, stems, dur, playing, offset, startAt, raf }
  let alive = true;

  // ---- controles -----------------------------------------------------------------------------------
  const hasGpu = !!navigator.gpu;
  const fileLabel = h('span', { class: 'sp-drop-sub', text: 'mp3, wav, m4a ou ogg' });
  const fileIn = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.ogg,.flac', hidden: true, onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); } });
  const dropTitle = h('strong', { class: 'sp-drop-title', text: 'Escolher música ou arrastar o arquivo aqui' });
  const btnPick = h('button', { class: 'sp-drop', type: 'button', onclick: () => { if (!busy) fileIn.click(); } },
    h('span', { class: 'sp-drop-ic', 'aria-hidden': 'true', text: '🎵' }), h('span', { class: 'sp-drop-tx' }, dropTitle, fileLabel));
  ['dragenter', 'dragover'].forEach((ev) => btnPick.addEventListener(ev, (e) => { e.preventDefault(); btnPick.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => btnPick.addEventListener(ev, (e) => { e.preventDefault(); btnPick.classList.remove('over'); }));
  btnPick.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f && !busy) pick(f); });
  const modelSel = select(Object.entries(MODELS).map(([k, m]) => [k, `${m.short} (${m.mb} MB)`]), cfg.model, (v) => { cfg.model = v; persist(); paintModelNote(); });
  const lenSel = select(LENGTHS, cfg.secs, (v) => { cfg.secs = v; persist(); });
  const btnGo = h('button', { class: 'btn primary sp-go', type: 'button', onclick: () => run() }, 'Separar');
  const bar = h('progress', { class: 'sp-bar', max: 1, value: 0 });
  bar.hidden = true;
  const status = h('div', { class: 'sp-status', role: 'status' });
  const modelNote = h('div', { class: 'sp-note' });
  const gpuNote = h('div', { class: 'sp-warn', text: 'Este navegador não tem WebGPU: a separação vai funcionar, mas bem mais devagar. Prefira Chrome ou Edge no computador.' });
  gpuNote.hidden = hasGpu;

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
  const btnPlay = h('button', { class: 'btn primary sp-play', type: 'button', onclick: () => { if (!mx) return; if (mx.playing) stopMix(); else startMix(); } }, '▶ Tocar');
  const seek = h('input', { class: 'sp-seek', type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posição', oninput: (e) => onSeek(e.target.value / 1000) });
  const timeEl = h('span', { class: 'sp-time', text: '0:00 / 0:00' });
  const presets = h('div', { class: 'sp-presets' });
  const rows = h('div', { class: 'sp-rows' });
  const showAll = h('label', { class: 'sp-opt' }, h('input', { type: 'checkbox', onchange: () => applyVisibility() }), ' Mostrar também as trilhas sem som');
  const hiddenNote = h('div', { class: 'sp-note' });
  // ---- tom: detectado + mudança na hora ---------------------------------------------------------------------
  const keyOptions = [];
  for (let pc = 0; pc < 12; pc++) keyOptions.push([`${pc}:0`, keyName(pc, false)]);
  for (let pc = 0; pc < 12; pc++) keyOptions.push([`${pc}:1`, keyName(pc, true)]);
  const keySel = select(keyOptions, '0:0', (v) => { if (!mx) return; const [pc, mn] = v.split(':').map(Number); mx.key.pc = pc; mx.key.minor = !!mn; paintTone(); });
  const keyInfo = h('span', { class: 'sp-tone-info', text: 'Analisando o tom…' });
  const shiftName = h('strong', { class: 'sp-shift-name' });
  const bMinus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Um semitom abaixo', onclick: () => setShift(mx.shift - 1) }, '−');
  const bPlus = h('button', { class: 'btn sp-step', type: 'button', 'aria-label': 'Um semitom acima', onclick: () => setShift(mx.shift + 1) }, '+');
  const bOrig = h('button', { class: 'btn sp-preset', type: 'button', onclick: () => setShift(0) }, 'Tom original');
  const toneBar = h('div', { class: 'sp-tone' },
    h('div', { class: 'sp-tone-row' }, h('span', { class: 'sp-lbl', text: 'Tom da música' }), keySel, keyInfo),
    h('div', { class: 'sp-tone-row' }, h('span', { class: 'sp-lbl', text: 'Tocar em' }), bMinus, shiftName, bPlus, bOrig),
    h('div', { class: 'sp-tone-state', role: 'status' }));
  const toneState = toneBar.querySelector('.sp-tone-state');
  const mixCard = h('section', { class: 'card sp-card' },
    h('h2', { text: 'Resultado' }),
    h('div', { class: 'sp-transport' }, btnPlay, seek, timeEl),
    toneBar, presets, rows, hiddenNote, showAll);
  mixCard.hidden = true;

  root.append(head, mixCard);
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
      const buf = await actx.decodeAudioData(await file.arrayBuffer());
      const n = Math.min(buf.length, Math.floor(Number(cfg.secs) * SAMPLE_RATE));
      const L = buf.getChannelData(0).slice(0, n);
      const R = (buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0)).slice(0, n);
      bar.value = 0;
      status.textContent = 'Separando… 0%';
      const t0 = performance.now();
      const res = await sep.separate(L, R, (p) => { bar.value = p; status.textContent = `Separando… ${Math.round(p * 100)}%`; });
      if (!alive) { actx.close(); return; }
      const secs = (performance.now() - t0) / 1000;
      status.textContent = `Pronto: ${fmt(n / SAMPLE_RATE)} de música separados em ${secs.toFixed(0)} s.`;
      buildMixer(res, actx);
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
      return { name, buf: b, orig: b, vol: 1, mute: false, solo: false, quiet: !visible.has(name), res: r, cur: r, url: null };
    });
    mx = { actx, stems, dur: stems[0].buf.duration, playing: false, offset: 0, startAt: 0, raf: 0, key: { pc: 0, minor: false, confidence: 0, cents: 0 }, shift: 0, cache: new Map(), token: 0, timer: 0 };
    rows.replaceChildren();
    stems.forEach((st) => {
      const [nm, sub] = LABEL[st.name];
      const bM = h('button', { class: 'btn sp-ms', type: 'button', title: 'Silenciar', 'aria-label': `Silenciar ${nm}`, 'aria-pressed': 'false', onclick: () => { st.mute = !st.mute; bM.classList.toggle('on', st.mute); bM.setAttribute('aria-pressed', String(st.mute)); gains(); } }, 'M');
      const bS = h('button', { class: 'btn sp-ms', type: 'button', title: 'Ouvir só esta', 'aria-label': `Ouvir só ${nm}`, 'aria-pressed': 'false', onclick: () => { st.solo = !st.solo; bS.classList.toggle('on', st.solo); bS.setAttribute('aria-pressed', String(st.solo)); gains(); } }, 'S');
      const vol = h('input', { type: 'range', min: 0, max: 100, value: 100, class: 'sp-vol', 'aria-label': `Volume de ${nm}`, oninput: (e) => { st.vol = e.target.value / 100; gains(); } });
      const dl = h('button', { class: 'btn sp-dl', type: 'button', title: 'Baixar esta trilha (WAV)', onclick: () => download(st) }, '⬇');
      st.btns = { bM, bS };
      st.row = h('div', { class: 'sp-row' }, h('div', { class: 'sp-name' }, h('strong', { text: nm }), h('small', { text: sub })), bM, bS, vol, dl);
      rows.append(st.row);
    });
    mixCard.hidden = false;
    seek.value = 0; timeEl.textContent = `0:00 / ${fmt(mx.dur)}`;
    buildPresets();
    applyVisibility();
    paintTone();
    analyzeKey(mx);
  }
  function active(s) { return showAll.querySelector('input').checked || !s.quiet; }
  function applyVisibility() {
    if (!mx) return;
    mx.stems.forEach((s) => { s.row.hidden = !active(s); });
    const hid = mx.stems.filter((s) => !active(s)).map((s) => LABEL[s.name][0]);
    hiddenNote.textContent = hid.length ? `Ocultei ${hid.join(', ')}: não há som relevante nessas trilhas.` : '';
    hiddenNote.hidden = !hid.length;
    showAll.hidden = !mx.stems.some((s) => s.quiet);
    buildPresets();
    gains();
    if (mx.shift) scheduleShift(); // trilhas mostradas depois também precisam do tom novo
  }
  function buildPresets() {
    if (!mx) return;
    presets.replaceChildren();
    const list = mx.stems.filter(active);
    const add = (label, fn) => presets.append(h('button', { class: 'btn sp-preset', type: 'button', onclick: () => { mx.stems.forEach((s) => { s.solo = false; s.btns.bS.classList.remove('on'); s.btns.bS.setAttribute('aria-pressed', 'false'); s.mute = fn(s); s.btns.bM.classList.toggle('on', s.mute); s.btns.bM.setAttribute('aria-pressed', String(s.mute)); }); gains(); } }, label));
    add('Tudo', () => false);
    list.forEach((st) => { if (list.length > 1) add(`Sem ${LABEL[st.name][0].toLowerCase()}`, (s) => s.name === st.name); });
    list.forEach((st) => { if (list.length > 2) add(`Só ${LABEL[st.name][0].toLowerCase()}`, (s) => s.name !== st.name); });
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
  function startMix() {
    const { actx } = mx;
    actx.resume?.();
    mx.stems.forEach((s) => {
      const src = actx.createBufferSource(); src.buffer = s.buf;
      const g = actx.createGain(); g.gain.value = s.g;
      src.connect(g).connect(actx.destination);
      src.start(0, mx.offset);
      s.src = src; s.node = g;
    });
    mx.startAt = actx.currentTime - mx.offset;
    mx.playing = true; btnPlay.textContent = '❚❚ Pausar';
    const tick = () => {
      if (!mx?.playing) return;
      const t = mx.actx.currentTime - mx.startAt;
      if (t >= mx.dur) { stopMix(true); return; }
      seek.value = Math.round((t / mx.dur) * 1000); timeEl.textContent = `${fmt(t)} / ${fmt(mx.dur)}`;
      mx.raf = requestAnimationFrame(tick);
    };
    mx.raf = requestAnimationFrame(tick);
  }
  function stopMix(reset = false) {
    if (!mx) return;
    if (mx.playing) mx.offset = reset ? 0 : mx.actx.currentTime - mx.startAt;
    mx.stems.forEach((s) => { try { s.src?.stop(); } catch { /* já parou */ } s.src = null; s.node = null; });
    cancelAnimationFrame(mx.raf); mx.playing = false; btnPlay.textContent = '▶ Tocar';
    if (reset) { seek.value = 0; timeEl.textContent = `0:00 / ${fmt(mx.dur)}`; }
  }
  function onSeek(f) {
    if (!mx) return;
    const was = mx.playing;
    if (was) stopMix();
    mx.offset = f * mx.dur; timeEl.textContent = `${fmt(mx.offset)} / ${fmt(mx.dur)}`;
    if (was) startMix();
  }
  function download(st) {
    const url = URL.createObjectURL(encodeWav(st.cur.left, st.cur.right, SAMPLE_RATE));
    const tom = mx.shift ? ` (${keyName(mx.key.pc + mx.shift, mx.key.minor)})` : '';
    const a = h('a', { href: url, download: `${(file?.name || 'musica').replace(/\.[^.]+$/, '')} - ${LABEL[st.name][0]}${tom}.wav` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ---- tom: detectar e mudar ----------------------------------------------------------------------------------
  const tick = () => new Promise((r) => setTimeout(r));
  function paintTone() {
    if (!mx) return;
    keySel.value = `${mx.key.pc}:${mx.key.minor ? 1 : 0}`;
    const t = (mx.key.pc + mx.shift + 120) % 12;
    shiftName.textContent = mx.shift ? `${keyName(t, mx.key.minor)} (${mx.shift > 0 ? '+' : ''}${mx.shift} semitom${Math.abs(mx.shift) > 1 ? 's' : ''})` : `${keyName(mx.key.pc, mx.key.minor)} (original)`;
    bMinus.disabled = mx.shift <= -6; bPlus.disabled = mx.shift >= 6; bOrig.disabled = mx.shift === 0;
  }
  async function analyzeKey(m) {
    try {
      const use = m.stems.filter((st) => st.name !== 'drums' && !st.quiet);
      const src = use.length ? use : m.stems;
      const n = m.stems[0].res.left.length;
      const mono = new Float32Array(n);
      src.forEach((st) => { for (let i = 0; i < n; i++) mono[i] += (st.res.left[i] + st.res.right[i]) / 2; });
      const { chroma, cents } = await chromaOf(mono, SAMPLE_RATE, { onYield: tick });
      if (mx !== m) return;
      const k = detectKey(chroma);
      m.key = { pc: k.pc, minor: k.minor, confidence: k.confidence, cents };
      const conf = k.confidence > 0.55 ? 'confiança alta' : k.confidence > 0.25 ? 'confiança média' : 'confiança baixa: confira';
      keyInfo.textContent = `detectado · ${conf}${Math.abs(cents) >= 12 ? ` · afinação ${cents > 0 ? '+' : ''}${cents} cents` : ''}`;
      paintTone();
    } catch { keyInfo.textContent = 'Não consegui detectar o tom.'; }
  }
  function setShift(v) {
    if (!mx) return;
    mx.shift = Math.max(-6, Math.min(6, v));
    paintTone();
    scheduleShift();
  }
  /** espera o usuário parar de apertar e então renderiza (ou reaproveita) o tom pedido */
  function scheduleShift() {
    clearTimeout(mx.timer);
    toneState.textContent = mx.shift ? 'Preparando o novo tom…' : '';
    mx.timer = setTimeout(() => applyShift(), 450);
  }
  async function applyShift() {
    const m = mx;
    if (!m) return;
    const shift = m.shift;
    const my = ++m.token;
    if (shift !== 0) {
      let set = m.cache.get(shift);
      if (!set) { set = new Map(); m.cache.set(shift, set); }
      const need = m.stems.filter((st) => active(st) && !set.has(st.name));
      let done = 0;
      const total = need.length * 2;
      for (const st of need) {
        const ch = [];
        for (const c of ['left', 'right']) {
          ch.push(await pitchShift(st.res[c], shift, { yieldFn: tick, onProgress: (p) => { if (mx === m && m.token === my) toneState.textContent = `Mudando o tom… ${Math.round(((done + p) / total) * 100)}%`; } }));
          done++;
          if (mx !== m || m.token !== my) return; // pediu outro tom: abandona este
        }
        const b = m.actx.createBuffer(2, ch[0].length, SAMPLE_RATE);
        b.copyToChannel(ch[0], 0); b.copyToChannel(ch[1], 1);
        set.set(st.name, { left: ch[0], right: ch[1], buf: b });
      }
      // guarda só os últimos tons calculados (a memória é grande)
      while (m.cache.size > 3) { const first = [...m.cache.keys()].find((k) => k !== shift); m.cache.delete(first); }
    }
    if (mx !== m || m.token !== my) return;
    const was = m.playing;
    if (was) stopMix();
    m.stems.forEach((st) => {
      const e = shift ? m.cache.get(shift)?.get(st.name) : null;
      st.buf = e ? e.buf : (shift ? st.buf : st.orig);
      st.cur = e ? { left: e.left, right: e.right } : (shift ? st.cur : st.res);
    });
    toneState.textContent = '';
    if (was) startMix();
  }

  return () => {
    alive = false;
    if (mx) { clearTimeout(mx.timer); stopMix(); mx.actx.close?.(); mx = null; }
  };
}
