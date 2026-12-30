// Prática de acordes (violão e teclado): escala harmonizada e progressões. O microfone ouve o acorde inteiro
// (cromagrama) e confere se as notas dele estão soando. Guiado (espera cada acorde) ou no tempo do metrônomo.
import { COUNT_BEATS } from '../count.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { h, field, select, isFormTarget } from '../dom.js';
import { MAX_ACCIDENTALS } from '../music/theory.js';
import { SCALE_TYPES, DIRECTIONS, isFull } from '../music/scales.js';
import {
  buildChordExercise, GUITAR, PC_NAMES, alignSequence, chordScale, progressionsFor,
} from '../music/chords.js';
import {
  chromaFromSpectrum, matchChord, heardPcs, evaluateChordsTimed,
} from '../music/chroma.js';
import { CAPO_MAX, PICKS, capoOf, chordBar, heardTarget, isArpeggio, soundingKey } from '../music/guitar.js';
import { barBeats, chordLayout, MIN_CHORD_DRAW, perBar, renderChords } from '../render/chordStaff.js';
import { INSTRUMENT_PROFILES, TIMING_RIGOR } from '../music/instrument.js';
import { Mic } from '../music/mic.js';
import {
  getCtx, scheduleFreq, scheduleClick, stopAll, setInstrument, getInstrument,
} from '../music/audio.js';
import { load, save, recordSession } from '../storage.js';
import { hit } from '../ui/fx.js';
import { awakeSupported, awakeEnabled, setAwakeEnabled } from '../ui/wake.js';
import { instrumentField } from './singShared.js';
import {
  migrateTonic, pickKeyN, resolveTonic, tonicOptions,
} from '../music/tonic.js';
import { createVolumeControl } from '../ui/volume.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createTargetBadge, createDots } from '../ui/targetBadge.js';
import { createChordBoard } from '../ui/chordBoard.js';
import { createGuitarBoard } from '../ui/guitarBoard.js';
import { createGuitarView, GUITAR_VIEW_HINT, GUITAR_VIEW_LIST } from '../ui/guitarView.js';
import { clampRange, createLoopSummary, createRangeField, hasNext, loopField, loopTotal, passLabel } from '../ui/loopPractice.js';
import { createLoopReport, loopSession } from '../ui/loopReport.js';
import { fitStaff } from '../ui/staffZoom.js';
import { createMicMeter } from '../ui/micMeter.js';
import { openAudioPanel } from '../ui/audioPanel.js';
import { openCalibration } from '../ui/calibration.js';
import { openEchoCalibration } from '../ui/echoCalibration.js';
import { createPracticeStage, iconButton, narrow, staffOnlyButton } from '../ui/practiceStage.js';
import { labelled, setLabel, setMicLabel } from '../ui/stage.js';
import { activeProfile, saveProfile, extraTolerance } from '../music/audioProfile.js';

export const CHORD_DEFAULTS = {
  content: 'chords', chordProg: 'harm', chordExt: 'triad', chordShape: 'open', chordBeats: 4, pianoBass: false, voiceLead: true, pick: 'block', capo: 0, tab: true,
};
/** Violão e teclado praticam acordes (a menos que o aluno peça notas soltas); violino sempre notas. */
export const wantsChords = (cfg) => cfg.instr !== 'violin' && cfg.content !== 'notes';

const GRADE_CLS = { perfect: 'perfect', good: 'perfect', ok: 'ok', wrong: 'wrong', none: 'none', warn: 'ok' };
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const names = (pcs) => pcs.map((p) => PC_NAMES[p]).join(' · ');
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

function celebrate(el, pct) {
  if (reduceMotion()) { el.textContent = `${pct}%`; return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 700);
    el.textContent = `${Math.round(pct * (1 - (1 - k) ** 3))}%`;
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  el.classList.toggle('gold', pct === 100);
}

export function mountChords(root, { defaults, remount }) {
  const cfg = load('cfg.instrument', defaults);
  const persist = () => save('cfg.instrument', cfg);
  if (migrateTonic(cfg)) persist();
  const prof = () => INSTRUMENT_PROFILES[cfg.instr];
  const mode = () => (cfg.mode === 'timed' || cfg.mode === 'open' ? cfg.mode : 'free');
  const guitar = () => cfg.instr === 'guitar';
  const capo = () => capoOf(cfg);
  /** tempos por acorde: no violão valem sempre (a pauta mostra); no teclado, só com metrônomo */
  const beatsEach = () => (guitar() || mode() === 'timed' ? cfg.chordBeats : 4);
  const pick = () => (PICKS[cfg.pick] ? cfg.pick : 'block');

  let ex = null;
  let run = null;
  let finished = null; // { grades[], mode }
  let raf = 0;
  let timers = [];
  let settingsOpen = false;
  let lastFeedback = '';
  let sel = 0; // acorde mostrado no quadro quando nada está rodando
  let grades = []; // nota de cada acorde (cores do cartão)
  let live = null; // última leitura do microfone

  // ---- microfone (só espectro) ------------------------------------------------------------
  const mic = new Mic(() => {}, {});
  mic.noPitch = true;
  let sampler = 0;
  let profile = null;
  let audioPanel = null;
  let calib = null;
  const meter = createMicMeter(mic, { onClick: () => openAudio(), expectSound: () => !!run && run.mode !== 'listen' });
  async function syncProfile() {
    profile = await activeProfile(mic);
    const saved = profile.saved;
    if (saved && saved.offset !== cfg.offset) { cfg.offset = saved.offset; persist(); buildSettings(); } // cada aparelho com a sua latência
    meter.setNotice(saved ? '' : 'Sem calibração para este aparelho');
    if (mic.fellBack) statusMsg.textContent = 'A entrada escolhida não está disponível: usando a padrão do sistema.';
  }
  mic.onEnded = () => { clearInterval(sampler); sampler = 0; drawMicButton(); meter.setNotice(''); statusMsg.textContent = 'O microfone foi desconectado. Ligue de novo.'; };
  const onDevChange = () => { if (mic.active) syncProfile(); };
  navigator.mediaDevices?.addEventListener?.('devicechange', onDevChange);
  function openAudio() {
    audioPanel = openAudioPanel({
      mic, ensureMic, host: root, getProfile: () => profile,
      restartMic: async () => { clearInterval(sampler); sampler = 0; mic.stop(); await ensureMic(); },
      onCalibrate: () => openCal(),
      onEcho: () => openEcho(),
    });
  }
  let echo = null;
  function openEcho() {
    echo?.close();
    echo = openEchoCalibration({
      host: root, mic, ensureMic,
      onApply: (off, st) => { update({ offset: off }, false); if (profile) saveProfile(profile.key, { offset: off, ...st }); },
    });
  }
  function openCal() {
    calib?.close();
    calib = openCalibration({
      host: root, mic, ensureMic, instrumentLabel: prof().label.toLowerCase(),
      onApply: (off, st) => { update({ offset: off }, false); if (profile) saveProfile(profile.key, { offset: off, std: st.std, n: st.n, source: st.source }); },
    });
  }
  async function ensureMic() {
    if (!mic.active) {
      try {
        await mic.start();
        statusMsg.textContent = '';
        syncProfile();
      } catch (err) {
        statusMsg.textContent = err.name === 'NotSupportedError'
          ? 'Este navegador não permite microfone (use HTTPS ou localhost).'
          : 'Microfone bloqueado. Permita o acesso no ícone de cadeado da barra de endereço e tente de novo.';
        drawMicButton();
        return false;
      }
    }
    if (!sampler) sampler = setInterval(sample, 70);
    drawMicButton();
    return true;
  }
  function stopMic() {
    clearInterval(sampler);
    sampler = 0;
    mic.stop();
    live = null;
    board.setHeard([]);
    paintTones();
    drawMicButton();
  }
  const btnMic = h('button', { class: 'btn', onclick: async () => { if (mic.active) stopMic(); else await ensureMic(); } });
  function drawMicButton() {
    setMicLabel(btnMic, mic.active);
  }

  // ---- elementos --------------------------------------------------------------------------
  const chips = h('div', { class: 'info-row' });
  const strip = h('div', { class: 'chord-strip', role: 'list', 'aria-label': 'Acordes do exercício' });
  // violão: o braço em 3D e a pauta com cifra, notas e tablatura; teclado: os cartões e o teclado
  const neck = guitar() ? createGuitarBoard() : null;
  const board = neck ? {
    el: neck.el,
    set: (_, c, next) => neck.setChord(c, next),
    setScale: (_, scale) => neck.setAll(scale),
    setHeard: neck.setHeard,
  } : createChordBoard();
  const staff = h('div', { class: 'staff wide paper chord-staff' });
  const tones = h('div', { class: 'tone-row', 'aria-live': 'off' });
  const statusMsg = h('div', { class: 'chord-msg' });
  const view3d = neck ? createGuitarView({ board: neck, cfg, persist, side: tones, onChange: () => { view3d.paint(); fit(); buildSettings(); }, onLayout: () => fit() }) : null;
  const boardHost = neck
    ? h('div', { class: 'graph-host mic-off' }, view3d.panel, neck.el, view3d.cameraBox)
    : h('div', { class: 'graph-host chord-host' }, board.el, tones, statusMsg);
  const btnStaff = neck ? staffOnlyButton(() => cfg.showBoard === false, (v) => update({ showBoard: !v }, false)) : null;
  const status = h('div', { class: 'status big', 'aria-live': 'polite' });
  const badge = createTargetBadge();
  const dots = createDots();
  const holdFill = h('div', { class: 'hold-fill' });
  const hold = h('div', { class: 'hold-bar', role: 'progressbar', 'aria-label': 'Tempo no acorde' }, holdFill);
  const feedback = h('div', { class: 'feedback', 'aria-live': 'polite' });
  const resultBox = h('div', { class: 'result' });
  const btnStart = h('button', { class: 'btn primary', onclick: () => start() });
  const btnListen = labelled(h('button', { class: 'btn', onclick: () => listen() }), '🔊 Ouvir');
  const btnSkip = labelled(h('button', { class: 'btn', onclick: () => skip() }), '⏭ Pular');
  const btnStop = labelled(h('button', { class: 'btn act-stop', onclick: () => (run?.mode === 'open' ? finishOpen() : halt()), disabled: true }), '■ Parar (Enter)');
  const btnNew = labelled(h('button', { class: 'btn', onclick: () => newExercise() }), '↻ Novo');
  const btnCfg = iconButton('ajustes', 'Ajustes', () => toggleDrawer(true), { 'aria-haspopup': 'dialog' });
  useHeaderSettings(btnCfg);
  const drawerBody = h('div', { class: 'drawer-body' });
  const drawer = h('aside', { class: 'drawer card', 'aria-label': 'Ajustes da prática', inert: true },
    h('div', { class: 'drawer-head' }, h('b', { text: 'Ajustes da prática' }),
      h('button', { class: 'btn', 'aria-label': 'Fechar ajustes', onclick: () => toggleDrawer(false) }, '✕')),
    drawerBody);
  const scrim = h('div', { class: 'scrim', onclick: () => toggleDrawer(false) });
  const ps = createPracticeStage({
    instruments: INSTRUMENT_PROFILES,
    getCfg: () => cfg,
    onInstrument: (id) => update({ instr: id }),
    onArea: (id) => update({ content: id }),
    modes: [['free', 'Guiado'], ['open', 'Livre'], ['timed', 'Metrônomo']],
    getMode: mode,
    onMode: (id) => update({ mode: id }),
    live: [badge.el, dots.el, hold, feedback, status, neck ? statusMsg : null].filter(Boolean),
    actions: [btnStart, btnStop, btnListen, btnSkip, btnNew],
    mic: btnMic,
    meter: meter.el,
    volume: createVolumeControl().el,
    staffOnly: btnStaff,
    main: [chips, neck ? staff : strip, boardHost],
    resultBox,
    onRoom: () => fit(),
    cls: neck ? 'vs gt' : 'ch',
  });
  root.append(ps.stage.el, scrim, drawer, btnCfg, ps.focus.exit);

  function toggleDrawer(open) {
    settingsOpen = open;
    drawer.classList.toggle('open', open);
    scrim.classList.toggle('open', open);
    drawer.inert = !open;
    if (open) drawer.querySelector('select, input, button')?.focus();
    else btnCfg.focus({ preventScroll: true });
  }

  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  const bMs = () => 60000 / cfg.bpm;
  const slotMs = () => bMs() * beatsEach();
  const chordOf = (i) => ex.chords[i];

  function setFeedback([kind, text]) {
    const key = `${kind}|${text}`;
    if (key === lastFeedback) return;
    lastFeedback = key;
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
    if (kind === 'ok' || kind === 'err') replay(feedback, 'bump');
    if (kind === 'ok' || kind === 'warn' || kind === 'err') hit(board.el, kind, kind === 'ok' ? 'Certo' : kind === 'warn' ? 'Quase' : 'Errou', ps.card);
  }

  // ---- exercício --------------------------------------------------------------------------
  function newExercise() {
    stop(true);
    ex = buildChordExercise({
      keyN: pickKeyN(cfg), type: cfg.type, prog: cfg.chordProg, direction: cfg.direction, ext: cfg.chordExt, instr: cfg.instr,
      shape: cfg.chordShape, octave: cfg.reg[cfg.instr] ?? prof().defOct, bass: cfg.pianoBass, lead: cfg.voiceLead,
    });
    cutToRange();
    finished = null;
    grades = [];
    marks = null;
    sel = 0;
    shown = -1;
    if (neck) aimNeck();
    resultBox.replaceChildren();
    holdFill.style.width = '0%';
    setFeedback(['', '']);
    drawChips();
    drawStrip();
    showChord(0);
    status.textContent = '';
    ps.setIntro({
      free: 'Toque o primeiro acorde: o app espera cada acorde e confirma quando as notas dele estiverem soando.',
      open: 'Prática livre: as notas da escala estão no instrumento. Toque os acordes na ordem, do seu jeito e sem pressa; no fim você vê o que acertou.',
      timed: 'O app toca o primeiro acorde, dá a contagem (1, 2, 3) e você troca de acorde no ritmo.',
    }[mode()]);
    badge.set();
    dots.clear();
  }

  /** trecho escolhido, o que o microfone deve ouvir em cada acorde e os grupos de acordes iguais seguidos (blues) */
  function cutToRange() {
    const per = perBar(beatsEach());
    ex.bars = Math.ceil(ex.chords.length / per);
    const r = cfg.chordRange;
    ex.range = r && r.bars === ex.bars ? clampRange(r.from, r.to, ex.bars) : [1, ex.bars];
    ex.chords = ex.chords.slice((ex.range[0] - 1) * per, ex.range[1] * per);
    ex.chords.forEach((c) => {
      if (!guitar()) return;
      const { alt, full } = heardTarget(c, pick(), beatsEach());
      Object.assign(c, { alt, lagMs: full * bMs() });
    });
    ex.groups = [];
    ex.chords.forEach((c, i) => { const g = ex.groups.at(-1); if (g?.sym === c.symbol) g.to = i; else ex.groups.push({ sym: c.symbol, from: i, to: i }); });
    paintLoop();
  }
  /** casas à vista: as que os acordes deste exercício usam, para a câmera não pular a cada troca */
  function aimNeck() {
    const all = ex.chords.flatMap((c) => c.voicing.frets).filter((f) => f >= 0);
    const moved = [neck.setCapo(capo()), mode() === 'open' ? neck.look(0, 12) : neck.look(Math.min(...all), Math.max(...all, narrow() ? 4 : 5))].some(Boolean);
    view3d.paint(moved);
  }

  // ---- pauta do violão ----------------------------------------------------------------------
  let zoom = 1;
  let marks = null; // { grades, labels } do resumo ou de uma volta, no relatório
  let labels = [];
  const staffOpts = () => ({ chordBeats: beatsEach(), pick: pick() });
  function draw(active = -1) {
    if (!neck || !ex) return;
    const keep = staff.scrollTop;
    staff.style.minHeight = `${staff.offsetHeight}px`;
    renderChords(staff, {
      chords: ex.chords, keyN: ex.keyN, ...staffOpts(), tab: cfg.tab !== false, zoom, firstBar: ex.range[0] - 1, repeat: loopTotal(cfg) > 1,
      grades: marks?.grades ?? grades, labels: marks?.labels ?? labels, active, onPick: (i) => { if (!run) { sel = i; showChord(i); } },
    });
    staff.style.minHeight = '';
    staff.scrollTop = keep;
  }
  const hidePlayhead = () => staff.__playhead?.(-1);
  /** barra de posição no acorde i (fração 0–1 dele); pauta longa rola dentro do quadro */
  function follow(i, frac, wait = false) {
    if (!neck) return;
    staff.__playhead?.(i, frac, wait);
    const bar = staff.querySelector('.playhead .ph-bar');
    if (!bar || staff.scrollHeight <= staff.clientHeight + 2) return;
    const a = staff.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    if (b.top < a.top + 4 || b.bottom > a.bottom - 4) staff.scrollTop += (b.top - a.top) - (staff.clientHeight - b.height) / 2;
  }
  /** a pauta fica com toda a altura que o violão não usa */
  function fit() {
    const box = staff.querySelector('svg')?.viewBox.baseVal;
    if (!neck || !ex || !box?.width || !staff.clientWidth) return;
    const wide = Math.min(staff.clientWidth, 1400);
    const layout = (z) => chordLayout(ex.chords, { ...staffOpts(), width: Math.max(MIN_CHORD_DRAW, wide / z) });
    const line = staff.__marks.line * (staff.clientWidth / Math.max(MIN_CHORD_DRAW, wide));
    const { room, violinH, min } = view3d.room(ps, { on: !boardHost.hidden });
    const free = room - 14;
    const rows = layout(1).rows;
    const lines = Math.min(rows, Math.max(1, Math.floor((free - min) / line)));
    const fb = violinH(free - line * lines);
    const space = Math.max(120, free - fb, line + 10);
    const got = narrow() ? { zoom: 1, shown: lines } : fitStaff({ free: space, line, layout });
    const all = layout(got.zoom).rows <= got.shown;
    staff.style.maxHeight = all ? 'none' : `${Math.round(space)}px`;
    staff.classList.toggle('roomy', all);
    if (got.zoom !== zoom) { zoom = got.zoom; draw(run ? run.view : sel); }
  }

  function drawChips() {
    const n = ex.chords.length;
    fill(chips,
      h('span', { class: 'info-chip', text: ex.title }),
      h('span', { class: 'info-chip', text: `${n} acordes` }),
      h('span', { class: 'info-chip', text: cfg.chordExt === 'seventh' ? 'com sétima' : 'tríades' }),
      guitar() ? h('span', { class: 'info-chip', text: cfg.chordShape === 'barre' ? 'com pestana' : 'formas abertas' }) : null,
      mode() === 'open' ? h('span', { class: 'info-chip', text: 'prática livre' }) : null,
      mode() === 'timed' ? h('span', { class: 'info-chip', text: `${cfg.bpm} bpm · ${cfg.chordBeats} tempos` }) : null,
    );
  }

  function drawStrip() {
    if (neck) { labels = []; draw(0); fit(); return; }
    fill(strip, ex.chords.map((c, i) => h('button', {
      type: 'button', class: 'cc', role: 'listitem', 'data-i': i, title: `${c.name} (${c.tones.join(' · ')})`,
      onclick: () => { if (!run) { sel = i; showChord(i); } },
    }, h('span', { class: 'cc-r', text: c.roman }), h('b', { class: 'cc-s', text: c.symbol }), h('small', { class: 'cc-n', text: c.name }))));
    paintStrip();
  }

  function paintStrip(active = -1) {
    if (neck) { draw(active >= 0 ? active : sel); return; }
    [...strip.children].forEach((el, i) => {
      const g = grades[i];
      el.className = `cc${i === active ? ' cur' : ''}${!run && i === sel && active < 0 ? ' sel' : ''}${g ? ` ${GRADE_CLS[g]}` : ''}`;
    });
    const cur = strip.children[active >= 0 ? active : sel];
    if (cur) { // rola só a tira (não a página) para manter o cartão atual à vista
      const sr = strip.getBoundingClientRect();
      const er = cur.getBoundingClientRect();
      if (er.top < sr.top || er.bottom > sr.bottom) strip.scrollTop += (er.top - sr.top) - (strip.clientHeight - er.height) / 2;
      if (er.left < sr.left || er.right > sr.right) strip.scrollLeft += (er.left - sr.left) - (strip.clientWidth - er.width) / 2;
    }
  }

  let shown = -1;
  function showChord(i) {
    if (!ex) return;
    const c = chordOf(i);
    const key = mode() === 'open' ? 'scale' : i;
    if (shown !== key || !board.el.firstChild) {
      if (key === 'scale') board.setScale(cfg.instr, ex.scale, cfg.reg.piano ?? 4); else board.set(cfg.instr, c, run && run.mode !== 'listen' ? chordOf(i + 1) ?? (hasNext(cfg, run.pass ?? 1) ? chordOf(0) : null) : null);
      shown = key;
    }
    paintTones();
    paintStrip(run ? i : -1);
  }

  /** Notas do acorde atual como pastilhas: acendem quando o microfone as ouve; notas de fora aparecem em vermelho. */
  function paintTones() {
    const i = run ? run.view : sel;
    const c = ex && chordOf(i);
    if (!c) { tones.replaceChildren(); return; }
    if (mode() === 'open') { paintScaleTones(); return; }
    const m = match(c);
    const out = c.pcs.map((p, k) => h('span', { class: `tone${m.present.includes(p) ? ' on' : ''}`, title: k === 0 ? 'fundamental' : '', text: c.tones[k] ?? PC_NAMES[p] }));
    m.extras.slice(0, 3).forEach((p) => out.push(h('span', { class: 'tone bad', text: `+ ${PC_NAMES[p]}` })));
    const sig = out.map((e) => e.className + e.textContent).join('|');
    if (sig !== tones.dataset.sig) { tones.dataset.sig = sig; fill(tones, out); }
    board.setHeard(m.present);
  }

  /** o acorde inteiro ou, num dedilhado, as cordas que ele toca: vale o que o aluno fizer melhor */
  function match(c) {
    const m = matchChord(live?.chroma ?? null, c.pcs);
    if (m.ok || !c.alt || c.alt.length === c.pcs.length) return m;
    const part = matchChord(live?.chroma ?? null, c.alt);
    return part.ok ? part : m;
  }

  /** Prática livre: as 7 notas da escala como pastilhas; acendem quando o microfone as ouve. */
  function paintScaleTones() {
    const heard = live?.chroma ? heardPcs(live.chroma) : [];
    const set = new Set(ex.scale.pcs);
    const out = ex.scale.pcs.map((p) => h('span', { class: `tone${heard.includes(p) ? ' on' : ''}`, text: ex.scale.names[p] }));
    heard.filter((p) => !set.has(p)).slice(0, 3).forEach((p) => out.push(h('span', { class: 'tone bad', text: `+ ${PC_NAMES[p]}` })));
    const sig = out.map((e) => e.className + e.textContent).join('|');
    if (sig !== tones.dataset.sig) { tones.dataset.sig = sig; fill(tones, out); }
    board.setHeard(heard.filter((p) => set.has(p)));
  }

  function setRunning(on) {
    btnStart.disabled = on;
    ps.setRunning(on);
    
    btnNew.disabled = on;
    btnStop.disabled = !on;
    btnSkip.hidden = !(on && run?.mode === 'free');
    btnListen.disabled = on && run?.mode !== 'free';
  }

  // ---- som --------------------------------------------------------------------------------
  const ring = (m, at, dur) => scheduleFreq(440 * 2 ** ((m + capo() - 69) / 12), at, dur, { bank: getInstrument() });
  function playChord(c, at, dur) {
    const midis = guitar() ? c.voicing.midis : c.midis;
    midis.forEach((m, k) => ring(m, at + (guitar() ? k * 0.04 : 0), dur));
  }
  /** um acorde inteiro com a levada (violão): no dedilhado as notas ficam soando até o acorde acabar */
  function playBar(c, at, beat) {
    if (!guitar() || pick() === 'block') { playChord(c, at, beat * beatsEach() * 0.95); return; }
    const midi = (s) => GUITAR.midis[s] + c.voicing.frets[s];
    const all = beatsEach();
    chordBar(c.voicing, pick(), all).forEach((e) => {
      const order = e.stroke === 'up' ? [...e.strings].reverse() : e.strings;
      order.forEach((s, k) => ring(midi(s), at + e.at * beat + k * (e.stroke ? 0.014 : 0.004), (isArpeggio(pick()) ? all - e.at : e.dur) * beat * 0.98));
    });
  }
  /** as cordas acendem no braço quando são tocadas; t em tempos desde o começo do acorde */
  function pluckAt(r, i, t) {
    if (!neck) return;
    const bar = chordBar(chordOf(i).voicing, pick(), beatsEach());
    let k = bar.length - 1;
    while (k > 0 && bar[k].at > t) k--;
    const key = `${i}|${k}|${r.pass ?? 1}`;
    if (key !== r.plucked) { r.plucked = key; neck.pluck(bar[k].strings); }
  }

  function listen(pass = 1) {
    if (run?.mode === 'free') { stopAll(); if (pick() === 'block') playChord(chordOf(run.i), getCtx().currentTime + 0.03, 1.6); else playBar(chordOf(run.i), getCtx().currentTime + 0.03, bMs() / 1000); return; }
    if (run && !(run.mode === 'listen' && pass > 1)) return;
    if (pass === 1) stop(true);
    clearResult();
    const paced = mode() === 'timed' || (guitar() && pick() !== 'block');
    const step = paced ? slotMs() / 1000 : 1.6;
    const lead = pass === 1 ? 0.15 : 0.06;
    const t0 = getCtx().currentTime + lead;
    const p0 = performance.now() + lead * 1000;
    run = { mode: 'listen', view: 0, pass, at: -1 };
    setRunning(true);
    ex.chords.forEach((c, i) => playBar(c, t0 + i * step, step / beatsEach()));
    const n = ex.chords.length;
    const tick = () => {
      if (run?.mode !== 'listen') return;
      const t = (performance.now() - p0) / 1000 / step;
      if (t >= n) {
        if (hasNext(cfg, pass)) { listen(pass + 1); return; }
        run = null; setRunning(false); badge.set(); hidePlayhead(); showChord(sel); status.textContent = '';
        return;
      }
      const i = Math.max(0, Math.floor(t));
      if (i !== run.at) {
        run.at = i;
        run.view = i;
        showChord(i);
        const c = chordOf(i);
        badge.set({ name: c.name, sub: `${c.symbol} · ${c.roman}${passSub()}`, state: 'listen', label: '🔊 Ouvindo' });
      }
      follow(i, Math.max(0, t - i));
      if (t >= 0) pluckAt(run, i, (t - i) * beatsEach());
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  // ---- voltas (repetir) -------------------------------------------------------------------
  const passSub = () => { const t = run && passLabel(cfg, run.pass ?? 1); return t ? ` · ${t}` : ''; };
  function clearResult() { finished = null; grades = []; labels = []; marks = null; resultBox.replaceChildren(); }
  /** Parar no meio de uma repetição: as voltas completas valem; a que ficou pela metade é descartada. */
  function halt() {
    const r = run;
    if (r?.mode === 'timed') settle(r);
    if (!r?.passes?.length) { stop(); return; }
    stop(true);
    if (r.mode === 'free') presentFree(r.passes); else presentTimed(r.passes);
  }
  /** todas as voltas juntas. Cada volta traz score, grades e labels (um por acorde) */
  function presentLoop(passes, kind, words) {
    finished = { mode: kind };
    const per = perBar(beatsEach());
    const notes = ex.chords.map((c, i) => ({ idx: i, name: c.symbol, bar: ex.range[0] + Math.floor(i / per) }));
    const report = createLoopReport({
      passes: passes.map((p) => ({ score: p.score, grades: Object.fromEntries(p.grades.map((g, i) => [i, g])) })), notes, words, unit: 'acorde',
      hint: `No resumo, a cor de cada acorde diz se ele costuma sair certo. Toque numa coluna para ver aquela volta ${neck ? 'na pauta' : 'nos cartões'}.`,
      show(k, rates) {
        const sign = { perfect: '✓', ok: '~', wrong: '✗' };
        marks = k == null
          ? { grades: rates.map((r) => r.grade), labels: rates.map((r) => `${sign[r.grade]} ${r.hits}/${r.of}`) }
          : { grades: passes[k].grades, labels: passes[k].labels };
        grades = marks.grades;
        showChord(sel);
      },
    });
    fill(resultBox, ...report.el);
    report.open();
    status.textContent = `${ex.title}: ${report.pct}% em ${passes.length} voltas`;
    celebrate(report.scoreEl, report.pct);
    recordSession({ mode: 'instrument', kind, instr: cfg.instr, ...loopSession(passes, ex.chords.length), scale: ex.title, pattern: 'chords', ...(kind === 'timed' ? { bpm: cfg.bpm } : {}) });
  }

  // ---- leitura do microfone ---------------------------------------------------------------
  function sample() {
    const sp = mic.spectrum();
    if (!sp) return;
    const r = chromaFromSpectrum(sp.db, sp.sampleRate);
    const turn = capo(); // o que soa, contado a partir do capotraste: a mesma linguagem das formas
    live = { chroma: r.chroma && turn ? r.chroma.map((_, k) => r.chroma[(k + turn) % 12]) : r.chroma, level: r.level, t: performance.now() - sp.lagMs };
    if (run?.mode === 'timed') run.samples.push({ t: live.t, chroma: live.chroma, level: live.level });
    paintTones();
    if (run?.mode === 'free') freeStep();
    else if (run?.mode === 'open') openStep();
  }

  // ---- guiado: espera cada acorde ---------------------------------------------------------
  async function start() {
    if (run) return;
    if (!(await ensureMic())) return;
    if (mode() === 'free') startFree(); else if (mode() === 'open') startOpen(); else startTimed();
  }

  function stop(silent = false) {
    cancelAnimationFrame(raf);
    clearTimers();
    stopAll();
    run = null;
    holdFill.style.width = '0%';
    setRunning(false);
    badge.set();
    dots.clear();
    hidePlayhead();
    setFeedback(['', '']);
    if (!silent) { status.textContent = 'Parado.'; showChord(sel); }
  }

  function startFree() {
    clearResult();
    run = { mode: 'free', i: 0, view: 0, quiet: Infinity, struck: false, marks: [], items: [], hits: 0, mistakes: 0, ms: 0, pass: 1, passes: [] };
    setRunning(true);
    status.textContent = '';
    showTarget();
  }

  function showTarget() {
    const r = run;
    if (!r) return;
    const c = chordOf(r.i);
    r.view = r.i;
    r.shownAt = performance.now();
    r.listenFrom = r.shownAt + (r.i || r.pass > 1 ? 700 : 300);
    r.again = (r.i || r.pass > 1) && ex.chords.at(r.i - 1).symbol === c.symbol && !r.struck; // o mesmo acorde de novo: só vale com um toque novo (que pode já ter vindo)
    r.doneAt = null;
    r.okRun = 0;
    r.errors = 0;
    r.errRun = 0;
    r.inErr = false;
    holdFill.style.width = '0%';
    holdFill.classList.remove('in');
    setFeedback(['', 'Toque o acorde…']);
    dots.set(ex.chords.length, r.marks, r.i);
    badge.set({ name: c.name, sub: `${c.symbol} · ${c.roman} · acorde ${r.i + 1} de ${ex.chords.length}${passSub()}`, state: 'sing', label: `${prof().icon} Toque` });
    showChord(r.i);
    follow(r.i, 0, true);
  }

  function freeStep() {
    const r = run;
    const level = live.chroma ? live.level : -120;
    if (r.doneAt) { // entre um acorde e o outro já se escuta o próximo toque; no começo ainda é o mesmo crescendo
      if (performance.now() - r.doneAt < 120) return;
      if (level >= r.quiet + 5) r.struck = true;
      r.quiet = Math.min(r.quiet, level);
      return;
    }
    if (r.again) {
      if (level < r.quiet + 5) { r.quiet = Math.min(r.quiet, level); setFeedback(['', 'O mesmo acorde: toque de novo…']); return; }
      r.again = false;
    }
    if (performance.now() < r.listenFrom) return;
    const c = chordOf(r.i);
    const m = match(c);
    r.okRun = m.ok ? r.okRun + 1 : 0;
    holdFill.style.width = `${Math.round(Math.min(1, r.okRun / 4) * 100)}%`;
    holdFill.classList.toggle('in', m.ok);
    if (r.okRun >= 4) { freeSuccess(); return; }
    if (!live.chroma) { setFeedback(['', 'Toque o acorde…']); r.errRun = 0; return; }
    if (m.ok) { setFeedback(['ok', 'Acorde certo — segure…']); r.errRun = 0; return; }
    if (m.similarity >= 0.6 && m.missing.length) { setFeedback(['warn', `Quase: falta ${names(m.missing)}`]); r.errRun = 0; return; }
    const heard = heardPcs(live.chroma).slice(0, 3);
    if (heard.length) {
      r.errRun++;
      setFeedback(['err', `Ouvi ${names(heard)} — procure ${c.symbol} (${c.tones.join(' · ')})`]);
      if (r.errRun === 6 && !r.inErr) { r.errors++; r.inErr = true; } // um erro por "tentativa errada" sustentada
    }
  }

  function freeSuccess() {
    const r = run;
    r.doneAt = performance.now();
    r.quiet = Infinity;
    r.struck = false;
    const c = chordOf(r.i);
    const clean = r.errors === 0;
    r.marks.push(clean ? 'ok' : 'warn');
    r.items.push({ name: c.symbol, errors: r.errors, ms: r.doneAt - r.shownAt });
    r.ms += r.doneAt - r.shownAt;
    r.mistakes += r.errors;
    if (clean) r.hits++;
    grades[r.i] = clean ? 'perfect' : 'ok';
    labels[r.i] = `${clean ? '✓' : `~ ${r.errors}×`} ${((r.doneAt - r.shownAt) / 1000).toFixed(1).replace('.', ',')}s`;
    dots.set(ex.chords.length, r.marks, r.i + 1);
    holdFill.style.width = '100%';
    holdFill.classList.add('in');
    feedback.className = `feedback ${clean ? 'ok' : 'warn'}`;
    lastFeedback = 'done';
    replay(feedback, 'bump');
    replay(ps.live, clean ? 'flash-ok' : 'flash-warn');
    feedback.textContent = clean ? `✓ ${c.symbol}` : `✓ ${c.symbol} (depois de ${r.errors} tentativa${r.errors > 1 ? 's' : ''} errada${r.errors > 1 ? 's' : ''})`;
    hit(board.el, clean ? 'ok' : 'warn', c.symbol, ps.card);
    paintStrip(r.i);
    if (r.i + 1 >= ex.chords.length) { later(finishFree, 700); return; }
    r.i++;
    later(showTarget, 450);
  }

  function skip() {
    const r = run;
    if (!r || r.mode !== 'free' || r.doneAt) return;
    r.marks.push('skip');
    r.items.push({ name: chordOf(r.i).symbol, errors: r.errors, ms: 0, skipped: true });
    r.mistakes += r.errors;
    grades[r.i] = 'none';
    labels[r.i] = '✗ pulou';
    r.quiet = Infinity;
    r.struck = false;
    if (r.i + 1 >= ex.chords.length) { finishFree(); return; }
    r.i++;
    showTarget();
  }

  function finishFree() {
    const r = run;
    if (!r) return;
    r.passes.push({ score: r.hits / ex.chords.length, grades, labels, items: r.items, hits: r.hits, mistakes: r.mistakes, ms: r.ms });
    if (hasNext(cfg, r.pass)) {
      status.textContent = `Volta ${r.pass}: ${Math.round((r.hits / ex.chords.length) * 100)}%`;
      grades = [];
      labels = [];
      Object.assign(r, { i: 0, marks: [], items: [], ms: 0, hits: 0, mistakes: 0, pass: r.pass + 1 });
      showTarget();
      return;
    }
    stop(true);
    presentFree(r.passes);
  }
  function presentFree(passes) {
    if (passes.length > 1) { presentLoop(passes, 'free', { perfect: 'de primeira', ok: 'depois de errar', none: 'pulados' }); return; }
    const r = passes[0];
    ({ grades, labels } = r);
    finished = { mode: 'free' };
    sel = 0;
    showChord(0);
    const n = ex.chords.length;
    const done = r.items.filter((x) => !x.skipped);
    const avg = done.length ? (r.ms / done.length / 1000).toFixed(1) : '—';
    const pct = Math.round((r.hits / n) * 100);
    status.textContent = `${ex.title}: ${r.hits} de ${n} acordes de primeira`;
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl,
        h('p', { text: `de primeira · ${r.mistakes} tentativa${r.mistakes === 1 ? '' : 's'} errada${r.mistakes === 1 ? '' : 's'} no caminho · ${avg}s por acorde` })),
      h('p', { class: 'hint', text: 'Verde: acertou de primeira · âmbar: errou antes de acertar · vermelho: pulou.' }));
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'free', instr: cfg.instr, score: r.hits / n, total: n, hits: r.hits, scale: ex.title, pattern: 'chords',
    });
  }

  // ---- livre: toque os acordes do seu jeito; o app confere a sequência no fim ------------------
  function startOpen() {
    clearResult();
    run = {
      mode: 'open', view: 0, ptr: 0, seq: [], last: null, cand: null, candN: 0, silent: 0,
    };
    setRunning(true);
    status.textContent = '';
    badge.set({ name: 'Toque', sub: 'os acordes da escala, do seu jeito', state: 'sing', label: `${prof().icon} Livre` });
    setFeedback(['', 'Toque os acordes na ordem, sem pressa…']);
    showChord(0);
  }

  function openStep() {
    const r = run;
    if (!live.chroma) { r.silent++; if (r.silent >= 6) r.last = null; r.cand = null; r.candN = 0; return; }
    r.silent = 0;
    let best = null;
    for (const c of ex.chords) {
      const m = match(c);
      if (m.ok && (!best || m.similarity > best.sim)) best = { sym: c.symbol, sim: m.similarity };
    }
    if (!best) { r.cand = null; r.candN = 0; return; }
    if (r.cand === best.sym) r.candN++; else { r.cand = best.sym; r.candN = 1; }
    if (r.candN !== 3 || best.sym === r.last) return;
    r.seq.push(best.sym);
    r.last = best.sym;
    const exp = ex.groups.map((g) => g.sym); // acordes iguais seguidos contam como um só
    const k = exp[r.ptr] === best.sym ? r.ptr : exp.indexOf(best.sym, r.ptr + 1);
    if (k >= 0 && k <= r.ptr + 2) { // seguiu a ordem (ou pulou um ou dois): marca no cartão
      for (let i = ex.groups[k].from; i <= ex.groups[k].to; i++) grades[i] = 'perfect';
      r.ptr = k + 1;
      r.view = ex.groups[Math.min(r.ptr, exp.length - 1)].from;
      neck?.pluck([0, 1, 2, 3, 4, 5]);
      setFeedback(['ok', `✓ ${best.sym}`]);
      paintStrip(r.view);
      if (r.ptr >= exp.length) later(finishOpen, 900);
    } else setFeedback(['warn', `Ouvi ${best.sym} (fora da ordem)`]);
  }

  function finishOpen() {
    const r = run;
    if (!r || r.mode !== 'open') return;
    clearTimers();
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    if (!r.seq.length) { grades = []; paintStrip(); status.textContent = 'Não ouvi nenhum acorde. Confira o microfone e tente de novo.'; return; }
    const exp = ex.groups.map((g) => g.sym);
    const al = alignSequence(exp, r.seq.filter((x, i) => x !== r.seq[i - 1]));
    grades = ex.groups.flatMap((g, k) => Array.from({ length: g.to - g.from + 1 }, () => (al.results[k] ? 'perfect' : 'none')));
    finished = { mode: 'open' };
    paintStrip();
    const n = exp.length;
    const okN = al.results.filter(Boolean).length;
    const pct = Math.round((okN / n) * 100);
    const missed = exp.filter((_, i) => !al.results[i]);
    status.textContent = `${ex.title}: ${okN} de ${n} acordes`;
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl, h('p', { text: `${okN} de ${n} acordes na ordem${al.extras ? ` · ${al.extras} a mais ou fora de ordem` : ''}` })),
      missed.length ? h('p', { class: 'hint', text: `Faltaram: ${missed.join(', ')}.` }) : null,
      h('p', { class: 'hint', text: 'Verde: acorde tocado na ordem · vermelho tracejado: não ouvi. Acordes iguais seguidos contam como um só.' }));
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'open', instr: cfg.instr, score: okN / n, total: n, hits: okN, scale: ex.title, pattern: 'chords',
    });
  }

  // ---- no tempo do metrônomo --------------------------------------------------------------
  const evalNow = (upTo, start = run.startPerf) => evaluateChordsTimed({
    chords: ex.chords, samples: run.samples, startMs: start, slotMs: run.slot, offsetMs: cfg.offset,
    rigor: TIMING_RIGOR[cfg.rigor] || 1, upTo, extraMs: extraTolerance(profile?.saved?.std ?? 0),
  });
  const msLabel = (x) => (!x ? null : x.grade === 'none' ? '✗ —' : x.grade === 'wrong' ? '✗' : `${x.grade === 'ok' ? '~' : '✓'} ${x.deltaMs > 0 ? '+' : ''}${Math.round(x.deltaMs)}ms`);

  /** os cliques de uma volta, a partir de `at` (relógio do áudio) */
  function clicksFrom(at) {
    if (!cfg.click) return;
    const b = bMs() / 1000;
    const bar = barBeats(beatsEach());
    for (let k = 0; k < ex.chords.length * beatsEach(); k++) scheduleClick(at + k * b, k % bar === 0);
  }

  function startTimed() {
    stop(true);
    clearResult();
    ex.chords.forEach((c) => { if (guitar()) c.lagMs = heardTarget(c, pick(), beatsEach()).full * bMs(); }); // o andamento pode ter mudado
    const c = getCtx();
    const lead = 0.25;
    const b = bMs();
    const slot = slotMs();
    const t0 = c.currentTime + lead;
    const perf0 = performance.now() + lead * 1000;
    const n = ex.chords.length;
    const refDur = cfg.tonicRef ? 1.6 : 0;
    if (cfg.tonicRef) playChord(ex.chords[0], t0, 1.5);
    const countStart = t0 + refDur;
    for (let k = 0; k < COUNT_BEATS; k++) scheduleClick(countStart + (k * b) / 1000, k === 0);
    const noteStart = countStart + (COUNT_BEATS * b) / 1000;
    clicksFrom(noteStart);
    const startPerf = perf0 + refDur * 1000 + COUNT_BEATS * b;
    run = {
      mode: 'timed', n, slot, b, samples: [], view: 0, countStart: perf0 + refDur * 1000, startPerf, audio: noteStart, pass: 1, passes: [], closing: null, shownActive: -2, shownFinal: -2,
    };
    setRunning(true);
    status.textContent = '';
    loop();
  }

  /** guarda o resultado da volta que acabou, depois da folga para o último acorde */
  function settle(r) {
    if (!r.closing) return;
    const ev = evalNow(Infinity, r.closing);
    r.passes.push({ score: ev.score, grades: ev.results.map((x) => x.grade), labels: ev.results.map(msLabel), ev });
    r.samples = r.samples.filter((x) => x.t >= r.closing + r.n * r.slot * 0.5);
    r.closing = null;
    status.textContent = `Volta ${r.passes.length}: ${Math.round(ev.score * 100)}%`;
  }

  function loop() {
    if (!run) return;
    const now = performance.now();
    const r = run;
    const end = r.startPerf + r.n * r.slot;
    if (r.closing && now >= r.closing + r.n * r.slot + 350) settle(r);
    if (r.next == null && now >= end - 600 && hasNext(cfg, r.pass)) { r.next = r.audio + (r.n * r.slot) / 1000; clicksFrom(r.next); }
    if (now >= end) {
      if (r.next != null) { // a volta seguinte começa no pulso, sem parar
        settle(r);
        Object.assign(r, { closing: r.startPerf, startPerf: end, audio: r.next, next: null, pass: r.pass + 1, shownActive: -2, shownFinal: -2 });
        grades = [];
        labels = [];
      } else if (now >= end + 700) { finishTimed(); return; }
    }
    if (now < r.countStart) {
      const c0 = chordOf(0);
      badge.set({ name: c0.name, sub: 'acorde de partida', state: 'listen', label: '🔊 Ouça o acorde' });
      if (shown !== 0) showChord(0);
      follow(0, 0, true);
    } else if (now < r.startPerf) {
      badge.set({ name: String(Math.floor((now - r.countStart) / r.b) + 1), sub: 'contagem', state: 'count', label: 'Prepare-se' });
      follow(0, 0, true);
    } else {
      const pos = (now - r.startPerf) / r.slot;
      const i = Math.min(r.n - 1, Math.floor(pos));
      const lastFinal = Math.min(r.n - 1, Math.floor((now - r.startPerf - 260) / r.slot) - 1);
      const c = chordOf(i);
      badge.set({ name: c.name, sub: `${c.symbol} · ${c.roman} · acorde ${i + 1} de ${r.n}${passSub()}`, state: 'sing', label: `${prof().icon} Toque!` });
      if (pos < r.n) { follow(i, pos - i); pluckAt(r, i, (pos - i) * beatsEach()); }
      if (i !== r.shownActive || lastFinal !== r.shownFinal) {
        r.shownActive = i;
        r.shownFinal = lastFinal;
        r.view = i;
        showChord(i);
        if (lastFinal >= 0) {
          const ev = evalNow(lastFinal);
          ev.results.forEach((x, k) => { if (x) { grades[k] = x.grade; labels[k] = msLabel(x); } });
          paintStrip(i);
          const last = ev.results[lastFinal];
          if (last) setFeedback(chordFeedback(last, lastFinal));
        }
      }
    }
    raf = requestAnimationFrame(loop);
  }

  function chordFeedback(res, i) {
    const c = chordOf(i);
    const ms = res.deltaMs == null ? '' : ` ${res.deltaMs > 0 ? '+' : ''}${Math.round(res.deltaMs)} ms`;
    if (res.grade === 'none') return ['err', `${c.symbol}: não ouvi`];
    if (res.grade === 'wrong') return ['err', `${c.symbol}: você tocou ${names(res.heard.slice(0, 3)) || 'outra coisa'}`];
    if (res.grade === 'ok') return ['warn', `${c.symbol} certo, mas fora do tempo${ms}`];
    return ['ok', `${c.symbol} ✓${ms}`];
  }

  function finishTimed() {
    const r = run;
    settle(r);
    r.closing = r.startPerf;
    settle(r);
    stop(true);
    presentTimed(r.passes);
  }
  function presentTimed(passes) {
    if (passes.length > 1) { presentLoop(passes, 'timed', { perfect: 'no tempo', ok: 'fora do tempo', miss: 'outro acorde', none: 'sem som' }); return; }
    const { ev } = passes[0];
    ({ grades, labels } = passes[0]);
    const total = ex.chords.length;
    finished = { mode: 'timed', ev };
    sel = 0;
    showChord(0);
    const pct = Math.round(ev.score * 100);
    status.textContent = `${ex.title}: ${pct}%`;
    const cnt = (fn) => ev.results.filter(fn).length;
    const onTime = cnt((x) => x.grade === 'perfect' || x.grade === 'good');
    const late = cnt((x) => x.grade === 'ok');
    const wrong = cnt((x) => x.grade === 'wrong');
    const none = cnt((x) => x.grade === 'none');
    const cats = [
      { n: onTime, cls: 'perfect', icon: '✓', text: 'no tempo' },
      { n: late, cls: 'ok', icon: '~', text: 'fora do tempo' },
      { n: wrong, cls: 'miss', icon: '✗', text: wrong === 1 ? 'outro acorde' : 'outros acordes' },
      { n: none, cls: 'none', icon: '—', text: 'sem som' },
    ].filter((x) => x.n > 0);
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    const med = (() => {
      const d = ev.results.map((x) => x.deltaMs).filter((x) => x != null).sort((a, b) => a - b);
      return d.length ? d[d.length >> 1] : 0;
    })();
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl,
        h('p', { class: 'score-sub' }, h('b', { text: `${onTime + late} de ${total}` }), ` acorde${onTime + late === 1 ? '' : 's'} certo${onTime + late === 1 ? '' : 's'}`, h('br'), h('span', { text: `${onTime} no tempo` }))),
      h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado' }, cats.map((c) => h('span', { class: `seg ${c.cls}`, style: `flex:${c.n}`, title: `${c.n} ${c.text}` }))),
      h('div', { class: 'legend' }, cats.map((c) => h('span', { class: `lg ${c.cls}` }, h('i', { text: c.icon }), h('b', { text: c.n }), ` ${c.text}`))),
      h('div', { class: 'tiles' }, h('div', { class: `tile ${Math.abs(med) < 120 ? 'ok' : 'warn'}` }, h('span', { class: 't-ic', text: '⏱' }), h('small', { text: 'Troca de acorde' }),
        h('b', { text: Math.abs(med) < 120 ? 'no ponto' : `${med > 0 ? 'atrasa' : 'adianta'} ~${Math.round(Math.abs(med))} ms` }))),
      h('p', { class: 'hint', text: `Cada acorde vale quando todas as notas dele soam juntas. ${neck ? 'Na pauta' : 'Nos cartões'}: verde no tempo · âmbar fora do tempo · vermelho outro acorde ou nada.` }),
    );
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'timed', instr: cfg.instr, score: ev.score, total, scale: ex.title, pattern: 'chords', bpm: cfg.bpm,
    });
  }

  // ---- teclado ----------------------------------------------------------------------------
  function onKey(e) {
    if (e.key === 'Escape' && settingsOpen) { toggleDrawer(false); return; }
    if (isFormTarget(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'Enter' && run?.mode === 'open') finishOpen();
    else if (e.key === 'Enter' && !run) start();
    else if (e.key === 'Enter' && run) { e.preventDefault(); (run?.mode === 'open' ? finishOpen() : halt()); }
    else if (e.key === 'Escape' && run) { if (run.mode === 'open') stop(); else halt(); }
    else if (e.key === ' ' && run?.mode === 'free') { e.preventDefault(); listen(); }
    else if (e.key === 'ArrowRight' && run?.mode === 'free') skip();
  }
  document.addEventListener('keydown', onKey);

  // ---- opções rápidas e ajustes -----------------------------------------------------------
  const bpmSlider = createSlider({
    label: 'Andamento', min: 40, max: 140, step: 2, value: cfg.bpm, compact: true,
    format: (v) => `${v} bpm`, onChange: (v) => update({ bpm: v }, false),
  });
  const bpmField = field('Andamento', bpmSlider.el);
  const beatsField = field('Tempos por acorde', select([[1, '1 tempo'], [2, '2 tempos'], [3, '3 tempos (valsa)'], [4, '4 tempos (1 compasso)']], cfg.chordBeats, (v) => update({ chordBeats: Number(v) })));
  const dirField = field('Direção', select(Object.entries(DIRECTIONS), cfg.direction, (v) => update({ direction: v })));
  const shapeField = field('Formas', select([['open', 'Abertas'], ['barre', 'Com pestana']], cfg.chordShape, (v) => update({ chordShape: v })));
  const rangeField = createRangeField(([from, to]) => { cfg.chordRange = { from, to, bars: ex.bars }; update({}); });
  const summary = createLoopSummary(() => { cfg.loop = 1; cfg.chordRange = null; buildQuick(); update({}); });
  function paintLoop() { rangeField.set(ex.bars, ex.range); summary.set(cfg, ex.range, ex.bars); }
  /** repetir: vale na hora, mesmo tocando */
  function setLoop(v) { cfg.loop = v; persist(); paintLoop(); if (!run) paintStrip(); }
  const capoLabel = (n) => (n ? `${n}ª casa${cfg.tonic === 'auto' ? '' : ` · soa em ${soundingKey(Number(cfg.tonic), chordScale(cfg.type), n)}`}` : 'Sem capotraste');
  function buildQuick() {
    const progs = progressionsFor(chordScale(cfg.type));
    if (!progs.some(([id]) => id === cfg.chordProg)) { cfg.chordProg = 'harm'; persist(); } // as progressões mudam entre maior e menor
    ps.setFields(
      [
        field('Exercício', select(progs, cfg.chordProg, (v) => update({ chordProg: v }))),
        h('div', { class: 'fld-pair' }, field('Tonalidade', select([['auto', 'Sorteada'], ...tonicOptions(cfg.type)], cfg.tonic, (v) => update({ tonic: v }))),
          field('Escala', select(Object.entries(SCALE_TYPES).filter(([k]) => isFull(k)).map(([k, v]) => [k, v.label]), chordScale(cfg.type), (v) => update({ type: v })))),
        guitar() ? field('Capotraste', select(Array.from({ length: CAPO_MAX + 1 }, (_, n) => [n, capoLabel(n)]), capo(), (v) => update({ capo: Number(v) }))) : null,
        guitar() ? field('Levada', select(Object.entries(PICKS).map(([k, v]) => [k, v.label]), pick(), (v) => update({ pick: v }))) : null,
        bpmField,
      ],
      [
        field('Acordes', select([['triad', 'Tríades'], ['seventh', 'Com sétima']], cfg.chordExt, (v) => update({ chordExt: v }))),
        dirField, shapeField, beatsField, rangeField.el, loopField(cfg, setLoop),
      ],
      summary.el,
    );
  }

  const section = (icon, title, ...kids) => h('section', { class: 'set-sec' }, h('h3', {}, h('span', { class: 'set-ic', text: icon }), title), ...kids);
  const row = (label, hint, control) => h('div', { class: 'set-row' }, h('div', { class: 'set-txt' }, h('b', { text: label }), hint ? h('small', { text: hint }) : null), control);
  const toggle = (on, fn) => h('button', {
    class: 'switch', role: 'switch', 'aria-checked': String(on), onclick: (e) => { const v = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', v); fn(v); },
  }, h('span', { class: 'knob' }));
  const segmented = (options, current, fn) => h('div', { class: 'seg mini', role: 'group' }, options.map(([v, label]) => h('button', {
    class: `seg-btn${String(v) === String(current) ? ' active' : ''}`,
    onclick: (e) => { e.currentTarget.parentNode.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === e.currentTarget)); fn(v); },
  }, label)));

  function buildSettings() {
    drawerBody.replaceChildren(
      section('🎼', 'Exercício',
        row('O que praticar', guitar() ? 'Acordes (campo harmônico e progressões) ou escalas, uma nota por vez.' : 'Acordes (escala harmonizada e progressões) ou notas soltas, uma por vez.', segmented([['chords', 'Acordes'], ['notes', guitar() ? 'Escalas' : 'Notas soltas']], cfg.content, (v) => update({ content: v }))),
        guitar() ? row('Tablatura', 'As seis cordas com o número da casa, embaixo da pauta.', toggle(cfg.tab !== false, (v) => update({ tab: v }, false))) : null,
        guitar() ? row('Visão do violão', GUITAR_VIEW_HINT, segmented(GUITAR_VIEW_LIST, view3d.view(), view3d.setView)) : null,
        guitar() ? row('Mostrar o violão', 'Desligue para ver só a pauta, bem maior.', toggle(cfg.showBoard !== false, (v) => update({ showBoard: v }, false))) : null,
        cfg.instr === 'piano'
          ? row('Baixo na mão esquerda', 'Acrescenta a fundamental uma oitava abaixo do acorde.', toggle(cfg.pianoBass, (v) => update({ pianoBass: v })))
          : null,
        cfg.instr === 'piano'
          ? row('Inversões próximas', 'Escolhe a inversão de cada acorde mais perto do anterior (a mão quase não se mexe). Desligado: sempre em estado fundamental.', toggle(cfg.voiceLead, (v) => update({ voiceLead: v })))
          : null,
        cfg.instr === 'piano'
          ? row('Registro', 'Oitava do acorde da mão direita.', select([[3, 'Oitava 3 (grave)'], [4, 'Oitava 4 (central)'], [5, 'Oitava 5 (aguda)']], cfg.reg.piano ?? 4, (v) => update({ reg: { ...cfg.reg, piano: Number(v) } })))
          : null,
        row('Tonalidade sorteada', 'Quando a tonalidade está em “Sorteada”: máximo de sustenidos/bemóis.', select(
          Array.from({ length: MAX_ACCIDENTALS + 1 }, (_, n) => [n, n === 0 ? 'Só Dó maior / Lá menor' : `Até ${n} alterações`]), cfg.maxAcc, (v) => update({ maxAcc: Number(v) }))),
      ),
      section('⏱', 'Metrônomo',
        row('Rigor do tempo', 'Quão perto do pulso você precisa trocar de acorde.', segmented([['easy', 'Leve'], ['normal', 'Normal'], ['hard', 'Exigente']], cfg.rigor, (v) => update({ rigor: v }, false))),
        row('Clique do metrônomo', null, toggle(cfg.click, (v) => update({ click: v }, false))),
        row('Tocar o primeiro acorde antes da contagem', 'Referência do tom para você começar.', toggle(cfg.tonicRef, (v) => update({ tonicRef: v }, false))),
        row('Latência do equipamento', 'Atraso do microfone e do áudio. Se o app diz que você “atrasa ~100 ms”, coloque 100.', createSlider({
          label: 'Latência', compact: true, min: -100, max: 400, step: 5, value: cfg.offset, mark: 0,
          format: (v) => `${v > 0 ? '+' : ''}${v} ms`, onChange: (v) => update({ offset: v }, false),
        }).el),
      ),
      section('🎚', 'Áudio',
        row('Medir a latência', 'Assistente passo a passo: você toca junto com o clique e o app calcula. O valor fica salvo para este microfone e esta saída de som.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openCal(); } }, '🎯 Calibrar')),
        row('Calibrar por eco', 'Automático: o app toca sinais pela caixa de som e mede o atraso, sem você tocar. Não funciona com fones fechados.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openEcho(); } }, '🔊 Calibrar')),
        row('Áudio e microfone', 'Escolher a entrada, ver o nível do sinal, perfis por aparelho e relatório de diagnóstico.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openAudio(); } }, '🎚 Abrir'))),
      section('🔊', 'Som', h('div', { class: 'set-row stacked' }, instrumentField())),
      ...(awakeSupported()
        ? [section('📱', 'Tela', row('Manter a tela ligada', 'Evita que o celular apague a tela enquanto você pratica (vale para todas as abas de prática).', toggle(awakeEnabled(), (v) => setAwakeEnabled(v))))]
        : []),
      h('div', { class: 'set-tips' }, ...[
        h('p', { text: '🎧 Use fones: assim a referência e o clique não entram no microfone.' }),
        h('p', { text: '🎤 O microfone ouve o acorde inteiro: todas as notas dele precisam soar juntas e limpas (abafe as cordas que não fazem parte).' }),
        h('p', { text: '🎸 Nas formas do violão, × = não toque a corda, ○ = corda solta, números = dedos; o contorno tracejado é o próximo acorde.' }),
        guitar() ? h('p', { text: '🎸 Com capotraste, cifras, casas e notas são contadas a partir dele, como nos livros de cifra. O app confere o acorde de cada compasso; a levada é uma sugestão para a mão direita.' }) : null,
        h('p', { text: '⌨ Guiado: Enter começa · Espaço ouve o acorde · → pula · Esc para.' }),
      ].filter(Boolean)),
    );
  }

  function paintTabs() {
    ps.paint();
    setLabel(btnStart, { free: '▶ Começar (Enter)', open: '▶ Começar (Enter)', timed: '▶ Tocar no tempo (Enter)' }[mode()]);
    setLabel(btnStop, mode() === 'open' ? '✓ Terminar (Enter)' : '■ Parar (Enter)');
    btnSkip.hidden = true;
    bpmField.hidden = mode() !== 'timed';
    beatsField.hidden = !guitar() && mode() !== 'timed';
    if (neck) {
      const off = cfg.showBoard === false;
      boardHost.hidden = off;
      ps.stage.el.classList.toggle('no-board', off);
    }
    dirField.hidden = cfg.chordProg !== 'harm';
    shapeField.hidden = !guitar();
  }

  function update(patchIn, regenerate = true) {
    let patch = patchIn;
    if (patch.type && cfg.tonic !== 'auto') patch = { ...patch, tonic: String(resolveTonic(Number(cfg.tonic), patch.type)) }; // mantém a tônica ao trocar o tipo
    Object.assign(cfg, patch);
    if (patch.instr) setInstrument(patch.instr);
    persist();
    if (patch.offset !== undefined && profile) saveProfile(profile.key, { offset: patch.offset }); // vale para este aparelho
    if (patch.instr || patch.content) {
      if (!wantsChords(cfg)) { remount(); return; }
      if (patch.instr) { remount(); return; } // teclado ↔ violão: refaz a tela (quadro e ajustes mudam)
    }
    if (patch.type !== undefined || patch.tonic !== undefined) buildQuick(); // a lista de tônicas muda com o tipo de escala
    paintTabs();
    buildSettings();
    if (regenerate || patch.mode) newExercise();
    else if (ex && !run) { drawChips(); if (neck) { draw(sel); fit(); } }
  }

  let lastW = 0;
  const resizeObs = new ResizeObserver(() => {
    const w = Math.round(staff.clientWidth);
    if (!neck || !ex || run || !w || w === lastW) return;
    lastW = w;
    draw(sel);
    fit();
  });
  if (neck) { resizeObs.observe(staff); ps.stage.onOff(() => { draw(run ? run.view : sel); fit(); }); }

  drawMicButton();
  buildQuick();
  paintTabs();
  buildSettings();
  newExercise();

  return () => {
    resizeObs.disconnect();
    neck?.destroy();
    ps.destroy();
    stop(true);
    clearInterval(sampler);
    mic.stop();
    meter.destroy();
    audioPanel?.close();
    echo?.close();
    calib?.close();
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDevChange);
    document.removeEventListener('keydown', onKey);
  };
}
