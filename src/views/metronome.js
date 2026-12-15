// Metrônomo livre: para estudar qualquer coisa ou só ouvir o clique à vontade. Relógio do áudio com agendamento adiantado
// (o tempo não oscila com a tela), acento no primeiro tempo, subdivisões e "tap" para marcar o andamento batendo.
import { h, field, select, isFormTarget } from '../dom.js';
import { getCtx, scheduleClick, stopAll, CLICK_SOUNDS, getClickSound, setClickSound } from '../music/audio.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createVolumeControl } from '../ui/volume.js';
import { keepAwake } from '../ui/wake.js';
import { toggle } from '../ui/drawer.js';
import { load, save } from '../storage.js';

const DEFAULTS = { bpm: 80, beats: 4, sub: 1, accent: true };
const SUBS = [[1, 'Só os tempos'], [2, 'Colcheias (2 por tempo)'], [3, 'Tercinas (3 por tempo)'], [4, 'Semicolcheias (4 por tempo)']];
const BEATS = Array.from({ length: 12 }, (_, i) => [i + 1, i === 0 ? '1 tempo' : `${i + 1} tempos`]);
const LOOKAHEAD = 0.14; // segundos agendados à frente
const MIN = 30;
const MAX = 240;

export function mountMetronome(root) {
  const cfg = { ...DEFAULTS, ...load('cfg.metronome', DEFAULTS) };
  const persist = () => save('cfg.metronome', cfg);
  const clampBpm = (v) => Math.max(MIN, Math.min(MAX, Math.round(v)));
  cfg.bpm = clampBpm(cfg.bpm);

  let running = false;
  let timer = 0;
  let raf = 0;
  let nextT = 0; // instante (relógio do áudio) do próximo clique
  let beat = 0;
  let sub = 0;
  let queue = []; // cliques agendados para o visual: { t, beat }
  let shown = -1;

  // ---- tela --------------------------------------------------------------------------------------
  const bpmNum = h('div', { class: 'mt-bpm', 'aria-live': 'off' });
  const bpmName = h('div', { class: 'mt-name' });
  const dots = h('div', { class: 'mt-dots', role: 'img' });
  const btn = h('button', { class: 'btn primary mt-go', type: 'button', onclick: () => (running ? stop() : start()) });
  const slider = createSlider({
    label: 'Andamento', min: MIN, max: MAX, step: 1, value: cfg.bpm, compact: true, format: () => '',
    onInput: (v) => setBpm(v, false), onChange: (v) => setBpm(v, true),
  });
  slider.el.classList.add('mt-slider');
  slider.el.querySelector('.sl-val')?.remove();
  const beatsSel = select(BEATS, cfg.beats, (v) => { cfg.beats = Number(v); beat = 0; sub = 0; persist(); drawDots(); });
  const subSel = select(SUBS, cfg.sub, (v) => { cfg.sub = Number(v); sub = 0; persist(); });
  const soundSel = select(CLICK_SOUNDS.map((x) => [x.id, x.label]), getClickSound(), (v) => {
    setClickSound(v); paintSoundHint(v);
    if (!running) { const t = getCtx().currentTime + 0.05; scheduleClick(t, true); scheduleClick(t + 0.45); }
  });
  const soundHint = h('small', { class: 'mt-sound-hint' });
  function paintSoundHint(id) { const x = CLICK_SOUNDS.find((y) => y.id === id); soundHint.textContent = x ? `${x.hint}${x.pitched ? ' · pode ser lido como nota pelo microfone: use fones' : ''}` : ''; }
  paintSoundHint(getClickSound());
  const accentTog = toggle(cfg.accent, (v) => { cfg.accent = v; persist(); drawDots(); });
  const vol = createVolumeControl({ inst: false, iconOnly: true });

  // − e + grandes ao lado do número; segurar repete
  const stepBtn = (sym, d, aria) => {
    let hold = 0;
    let rep = 0;
    const go = (e) => { const n = d * (e?.shiftKey ? 5 : 1); slider.set(cfg.bpm + n); setBpm(cfg.bpm + n, true); };
    const stopRep = () => { clearTimeout(hold); clearInterval(rep); };
    const b = h('button', { class: 'mt-step', type: 'button', 'aria-label': aria }, sym);
    b.addEventListener('pointerdown', (e) => { if (e.button) return; go(e); hold = setTimeout(() => { rep = setInterval(() => go(), 70); }, 400); });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((ev) => b.addEventListener(ev, stopRep));
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
    return b;
  };
  let taps = [];
  const tapBtn = h('button', {
    class: 'btn mt-tap', type: 'button', title: 'Bata no ritmo desejado (3 toques ou mais)',
    onclick: () => {
      const now = performance.now();
      if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
      taps = [...taps, now].slice(-6);
      if (taps.length >= 3) { const v = 60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)); slider.set(v); setBpm(v, true); }
    },
  }, '👆 Tap');

  const card = h('section', { class: 'card mt-card' },
    h('div', { class: 'mt-top' }, bpmName, vol.el),
    h('div', { class: 'mt-main' }, stepBtn('−', -1, 'Diminuir andamento'), h('div', { class: 'mt-num' }, bpmNum, h('span', { class: 'mt-unit', text: 'bpm' })), stepBtn('+', 1, 'Aumentar andamento')),
    h('div', { class: 'mt-sl' }, slider.el, tapBtn),
    dots,
    btn,
    h('div', { class: 'mt-sound' }, field('Som', soundSel), soundHint),
    h('div', { class: 'mt-opts' },
      field('Compasso', beatsSel),
      field('Subdivisão', subSel),
      h('div', { class: 'field mt-acc' }, h('span', { text: 'Acento no 1º' }), accentTog)),
    h('p', { class: 'hint mt-hint', text: 'Espaço liga e desliga · use fones para o clique não entrar no microfone' }));

  root.append(card);

  function paintBpm() {
    bpmNum.textContent = String(cfg.bpm);
    bpmName.textContent = tempoName(cfg.bpm);
  }
  function drawDots() {
    dots.replaceChildren(...Array.from({ length: cfg.beats }, (_, i) => h('span', { class: `mt-dot${i === 0 && cfg.accent ? ' acc' : ''}` })));
    dots.setAttribute('aria-label', `${cfg.beats} tempos por compasso`);
    shown = -1;
  }
  function paintBtn() {
    btn.textContent = running ? '■ Parar' : '▶ Iniciar';
    btn.classList.toggle('on', running);
    btn.setAttribute('aria-pressed', String(running));
  }
  function setBpm(v, save_) {
    cfg.bpm = clampBpm(v);
    paintBpm();
    if (save_) persist();
  }

  // ---- relógio -----------------------------------------------------------------------------------
  function pump() {
    const c = getCtx();
    while (nextT < c.currentTime + LOOKAHEAD) {
      if (sub === 0) {
        scheduleClick(nextT, cfg.accent && beat === 0);
        queue.push({ t: nextT, beat });
      } else scheduleClick(nextT, false, true);
      nextT += 60 / cfg.bpm / cfg.sub;
      sub += 1;
      if (sub >= cfg.sub) { sub = 0; beat = (beat + 1) % cfg.beats; }
    }
  }
  function frame() {
    if (!running) return;
    const now = getCtx().currentTime - (getCtx().outputLatency || 0); // o que se ouve agora, não o que foi agendado
    let cur = shown;
    while (queue.length && queue[0].t <= now) cur = queue.shift().beat;
    if (cur !== shown) {
      shown = cur;
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i === cur));
    }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    const c = getCtx();
    running = true;
    beat = 0; sub = 0; queue = []; shown = -1;
    nextT = c.currentTime + 0.08;
    pump();
    timer = setInterval(pump, 25);
    raf = requestAnimationFrame(frame);
    keepAwake(true);
    paintBtn();
  }
  function stop() {
    running = false;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    stopAll();
    queue = [];
    [...dots.children].forEach((d) => d.classList.remove('on'));
    keepAwake(false);
    paintBtn();
  }
  const onKey = (e) => {
    if (e.code !== 'Space' || isFormTarget(e) || e.target?.closest?.('button')) return;
    e.preventDefault();
    if (running) stop(); else start();
  };
  document.addEventListener('keydown', onKey);

  paintBpm();
  drawDots();
  paintBtn();
  return () => {
    if (running) stop();
    vol.close();
    document.removeEventListener('keydown', onKey);
  };
}
