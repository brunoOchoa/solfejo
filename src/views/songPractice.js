// Praticar músicas no violino: a pauta da música inteira + o braço com as notas do trecho.
// Modos: Ouvir (o app toca), Guiado (espera cada nota) e Tocar junto (no tempo, com metrônomo e/ou piano de acompanhamento).
import { COUNT_BEATS } from '../count.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { withStaffTransition } from '../ui/staffTransition.js';
import { h, field, select, isFormTarget } from '../dom.js';
import {
  SONGS, getSong, songFamilies, songVariants, volumesOf, EXERCISES, getExercise, exerciseFamilies, variantsOf,
} from '../music/songs.js';
import { fitStaff } from '../ui/staffZoom.js';
import { drawWidth, renderSong, songRows } from '../render/songStaff.js';
import { evaluateSong, starsFor, mergeEvaluations } from '../music/songEval.js';
import { Mic } from '../music/mic.js';
import {
  NoteDetector, INSTRUMENT_PROFILES, TIMING_RIGOR, centsOff,
} from '../music/instrument.js';
import { HoldTracker } from '../music/smooth.js';
import {
  getCtx, scheduleClick, scheduleFreq, stopAll, loadBank, setInstrument, setVoiceOn, enqueue, retime,
} from '../music/audio.js';
import { createFingerboard } from '../ui/fingerboard.js';
import { createTargetBadge } from '../ui/targetBadge.js';
import { createVolumeControl } from '../ui/volume.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createViolinView, VIEWS, VIEW_HINT } from '../ui/violinView.js';
import { createMicMeter } from '../ui/micMeter.js';
import { openAudioPanel } from '../ui/audioPanel.js';
import { openCalibration } from '../ui/calibration.js';
import { openEchoCalibration } from '../ui/echoCalibration.js';
import { awakeSupported, awakeEnabled, setAwakeEnabled } from '../ui/wake.js';
import {
  activeProfile, practiceNotice, saveProfile, extraTolerance,
} from '../music/audioProfile.js';
import { planBowing, bowPose } from '../music/bowing.js';
import { spellMap } from '../music/fingering.js';
import { pitchClassName } from '../music/theory.js';
import { createLoopReport, loopSession } from '../ui/loopReport.js';
import { load, save, recordSession } from '../storage.js';
import { hit } from '../ui/fx.js';
import { instrumentField } from './singShared.js';
import { createPracticeStage, iconButton, narrow, staffOnlyButton } from '../ui/practiceStage.js';
import { labelled, setLabel, setMicLabel } from '../ui/stage.js';
import {
  createLoopSummary, createRangeField, hasNext, loopField, loopTotal, passLabel,
} from '../ui/loopPractice.js';

export const SONG_DEFAULTS = {
  area: 'scales', songId: SONGS[0].id, exId: EXERCISES[0].id, songMode: 'timed', songTempo: 0, songAccomp: 'both', songRange: 'all', loop: 1, songVolume: 'all', songNames: true, songFingers: true, showBoard: true,
};
const ACCOMP = [['both', 'Piano + metrônomo'], ['piano', 'Só piano'], ['click', 'Só metrônomo'], ['none', 'Sem acompanhamento']];
const ACCOMP_EX = [['click', 'Com metrônomo'], ['none', 'Sem metrônomo']]; // exercícios não têm parte de piano
const ACCOMP_NOPIANO = [['click', 'Só metrônomo'], ['none', 'Sem acompanhamento']]; // música sem parte de piano escrita: não toca nada de piano e a opção não existe
// violino guia em "Tocar junto": a melodia tocando junto com você (o volume dele fica no controle de volume, como o do acompanhamento)
const VOICE_LEVEL = 0.45; // volume de cada parte quando várias tocam juntas
const guideOn = (cfg) => !!cfg.songGuide && cfg.songGuide !== 'off'; // aceita o valor antigo 'soft'
const MODES = [['listen', 'Ouvir'], ['follow', 'Guiado'], ['timed', 'Tocar junto']];
const PROGRESS_KEY = 'songs.progress';
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
const GRADE_CLS = { perfect: 'perfect', good: 'perfect', ok: 'ok', wrong: 'wrong', none: 'none' };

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

export function mountSong(root, { defaults, remount }) {
  const cfg = load('cfg.instrument', defaults);
  if (cfg.songMode === 'ear') cfg.songMode = 'timed'; // o antigo modo "No ouvido" foi removido
  const persist = () => save('cfg.instrument', cfg);
  cfg.instr = 'violin';
  const prof = INSTRUMENT_PROFILES.violin;
  // a mesma tela serve às músicas e aos exercícios (área "Exercícios"): muda o catálogo e o campo que guarda a escolha
  const exMode = cfg.area === 'exercises';
  const volumes = exMode ? [] : volumesOf(SONGS); // com 2 ou mais volumes aparece o filtro "Volume"
  const volumeOf = (x) => x.volume ?? 1;
  const catalog = () => (exMode ? EXERCISES : SONGS.filter((x) => cfg.songVolume === 'all' || String(volumeOf(x)) === String(cfg.songVolume))); // função: o filtro de volume muda com a tela aberta
  const idKey = exMode ? 'exId' : 'songId';
  const hasPiano = () => !!song().piano;
  // partes tocadas juntas (ex.: Imagine, 4 violinos): você pratica uma e as outras podem tocar de acompanhamento
  const voiceNums = () => (song().voices ? Object.keys(song().voices).map(Number) : []);
  const meOn = () => cfg.songHearMe !== false; // em "Ouvir": a sua própria parte também toca (pode ser desligada)
  const voicesOn = () => (song().voices ? (Array.isArray(cfg.songVoices) ? cfg.songVoices : voiceNums()).filter((n) => n !== song().voice && song().voices[n]) : []); // padrão: todas as outras
  // sem parte de piano, as escolhas com piano viram o equivalente sem ele (piano + metrônomo → só metrônomo; só piano → nada)
  const accomp = () => (exMode ? (cfg.songAccomp === 'none' ? 'none' : 'click') : hasPiano() ? cfg.songAccomp : ({ both: 'click', piano: 'none' }[cfg.songAccomp] ?? cfg.songAccomp));
  const song = () => (exMode ? getExercise(cfg.exId) : getSong(cfg.songId));
  const tempo = () => cfg.songTempo || song().tempo;
  const beatMs = () => 60000 / tempo();
  const vbank = () => 'violinSsoN'; // som do violino: SSO com vibrato próprio (o único que ficou)
  loadBank(vbank());
  loadBank('piano');

  // ---- trecho (compassos) --------------------------------------------------------------------
  /** Trecho escolhido: [primeiro, último] compasso (1 a N). 'all' = música toda. */
  const rangeNums = () => {
    const n = song().bars;
    if (cfg.songRange === 'all') return [1, n];
    const [a, b] = String(cfg.songRange).split('-').map(Number);
    return [Math.min(n, Math.max(1, a || 1)), Math.min(n, Math.max(1, b || n))];
  };
  const rangeBars = () => rangeNums().map((n) => n - 1);
  /** Eventos do trecho, com o tempo contado a partir do começo dele. Uma nota ligada ao compasso seguinte termina junto com o trecho. */
  const rangeEvents = () => {
    const s = song();
    const [b0, b1] = rangeBars();
    const base = b0 * s.barBeats;
    return s.events.filter((e) => e.bar >= b0 && e.bar <= b1).map((e) => { const startBeat = e.startBeat - base; return { ...e, startBeat, beats: Math.min(e.beats, rangeBeats() - startBeat) }; });
  };
  const rangeBeats = () => { const [b0, b1] = rangeBars(); return (b1 - b0 + 1) * song().barBeats; };

  let run = null;
  let finished = null; // { ev, mode }
  let rescoreToken = null; // reavaliação da gravação em andamento (uma nova tomada cancela a anterior)
  let raf = 0;
  let timers = [];
  let settingsOpen = false;
  let lastFeedback = '';
  let ctrl = null; // controle da pauta
  let grades = {};
  let details = {}; // idx → { cents, ms } escritos sob as notas no "Tocar junto"
  let activeIdx = -1;

  // ---- microfone --------------------------------------------------------------------------------
  const board = createFingerboard({ position: '1' });
  // violino em 3D: visões, câmera e arco (o arco na corda e os sinais na pauta, cada um com o seu liga/desliga)
  const violin = createViolinView({ board, cfg, persist, marks: true, onChange: () => { paintBow(); buildSettings(); }, onLayout: () => fitRows() });
  let bowing = null; // arcadas da música aberta
  let bowSong = null;
  const bowPlan = () => { const s = song(); if (bowSong !== s) { bowSong = s; bowing = planBowing(s.events, s.barBeats); } return bowing; };
  const detector = new NoteDetector();
  /**
   * Notas que a partitura espera na hora t (ajuda da partitura no detector): no guiado, a da vez; tocando junto, a do momento
   * e a próxima — menos as que o piano estiver tocando (a mesma nota, ou 1–2 oitavas/uma 12ª acima, que soam "periódicas" nela).
   */
  function expectNow(t) {
    const r = run;
    if (!r) return null;
    if (r.mode === 'follow') return r.notes[r.i] ? [r.notes[r.i].midi] : null;
    if (r.mode !== 'timed' || r.guide) return null;
    const beat = (t - cfg.offset - r.startPerf) / beatMs();
    const notes = r.evs.filter((e) => !e.rest && !e.hidden);
    const i = notes.findIndex((e) => beat < e.startBeat + e.beats); // run.evs já contam os tempos desde o início do trecho
    if (i < 0) return null;
    const want = notes.slice(i, i + 2).map((e) => e.midi);
    const busy = (r.piano || []).filter((p) => beat >= p.from - 0.1 && beat < p.to + 0.6).map((p) => p.midi);
    const free = want.filter((m) => !busy.some((p) => [0, 12, 19, 24].includes(p - m)));
    return free.length ? free : null;
  }
  const mic = new Mic((frame) => {
    mic.setExpect(expectNow(frame.t));
    const out = detector.update(frame);
    const timed = run?.mode === 'timed';
    if (timed && run.frames && (run.fc = (run.fc ?? 0) + 1) % 4 === 0 && run.frames.length < 1800) { // amostra para o diagnóstico
      run.frames.push([Math.round(frame.t - run.startPerf), frame.freq && frame.clarity >= 0.85 ? Math.round((12 * Math.log2(frame.freq / 440) + 69) * 10) / 10 : null, Math.round((frame.rms ?? 0) * 1000) / 1000]);
    }
    board.push({ t: out.t - (timed ? cfg.offset : 0), midi: run && run.mode !== 'follow' ? out.shown : out.midi });
    onFrame(out);
  }, prof.mic, { fast: true });
  let profile = null;
  let audioPanel = null;
  let calib = null;
  let echo = null;
  const meter = createMicMeter(mic, { onClick: () => openAudio(), expectSound: () => run?.mode === 'timed' || run?.mode === 'follow' });
  async function syncProfile() {
    profile = await activeProfile(mic);
    const saved = profile.saved;
    if (saved && saved.offset !== cfg.offset) { cfg.offset = saved.offset; persist(); buildSettings(); }
    meter.setNotice(practiceNotice(profile));
  }
  mic.onEnded = () => { drawMic(); meter.setNotice(''); };
  async function ensureMic() {
    if (!mic.active) {
      try {
        mic.detect = prof.mic;
        await mic.start();
        syncProfile();
      } catch (err) {
        statusEl.textContent = err.name === 'NotSupportedError'
          ? 'Este navegador não permite microfone (use HTTPS ou localhost).'
          : 'Microfone bloqueado. Permita o acesso no ícone de cadeado da barra de endereço e tente de novo.';
        drawMic();
        return false;
      }
    }
    drawMic();
    return true;
  }
  const btnMic = h('button', { class: 'btn', onclick: async () => { if (mic.active) { mic.stop(); detector.reset(); board.reset(); drawMic(); } else await ensureMic(); } });
  function drawMic() {
    setMicLabel(btnMic, mic.active);
    boardHost.classList.toggle('mic-off', !mic.active); // sem microfone não há leitura de afinação para mostrar
  }
  function openAudio() {
    audioPanel = openAudioPanel({
      mic, ensureMic, host: root, getProfile: () => profile,
      restartMic: async () => { mic.stop(); detector.reset(); board.reset(); await ensureMic(); },
      onCalibrate: () => openCal(),
      onEcho: () => openEcho(),
    });
  }
  function openCal() {
    calib?.close();
    calib = openCalibration({
      host: root, mic, ensureMic, instrumentLabel: 'violino',
      onApply: (off, st) => { update({ offset: off }); if (profile) saveProfile(profile.key, { offset: off, std: st.std, n: st.n, source: st.source }); },
    });
  }
  function openEcho() {
    echo?.close();
    echo = openEchoCalibration({
      host: root, mic, ensureMic,
      onApply: (off, st) => { update({ offset: off }); if (profile) saveProfile(profile.key, { offset: off, ...st }); },
    });
  }
  const onDevChange = () => { if (mic.active) syncProfile(); };
  navigator.mediaDevices?.addEventListener?.('devicechange', onDevChange);

  // ---- elementos --------------------------------------------------------------------------------
  const staff = h('div', { class: 'staff wide paper song-staff' });
  const status = h('div', { class: 'status big', 'aria-live': 'polite' });
  const statusEl = h('div', { class: 'chord-msg' });
  const badge = createTargetBadge();
  const holdFill = h('div', { class: 'hold-fill' });
  const hold = h('div', { class: 'hold-bar', role: 'progressbar', 'aria-label': 'Tempo na nota' }, holdFill);
  const feedback = h('div', { class: 'feedback', 'aria-live': 'polite' });
  const resultBox = h('div', { class: 'result' });
  const btnStart = h('button', { class: 'btn primary', onclick: () => start() });
  const btnStop = labelled(h('button', { class: 'btn act-stop', onclick: () => halt(), disabled: true }), '■ Parar (Enter)');
  const btnHear = labelled(h('button', { class: 'btn', onclick: () => hearNote() }), '🔊 Ouvir');
  const btnSkip = labelled(h('button', { class: 'btn', onclick: () => skip() }), '⏭ Pular');
  const staffOnly = () => cfg.showBoard === false && !cfg.songNames;
  const btnStaff = staffOnlyButton(staffOnly, (v) => {
    const go = () => update(v ? { showBoard: false, songNames: false } : { showBoard: true, songNames: true });
    withStaffTransition(go);
  });
  const btnCfg = iconButton('ajustes', 'Ajustes', () => toggleDrawer(true), { 'aria-haspopup': 'dialog' });
  useHeaderSettings(btnCfg);
  const boardHost = h('div', { class: 'graph-host' }, violin.panel, board.el, violin.cameraBox);
  const legend = h('p', { class: 'bow-legend' },
    h('span', {}, h('b', { class: 'bow-down', text: '⊓' }), ' arco para baixo'), h('span', {}, h('b', { class: 'bow-up', text: 'V' }), ' arco para cima'),
    h('span', { text: 'mais apagado = sugestão' }));
  const drawerBody = h('div', { class: 'drawer-body' });
  const drawer = h('aside', { class: 'drawer card', 'aria-label': 'Ajustes da prática', inert: true },
    h('div', { class: 'drawer-head' }, h('b', { text: 'Ajustes da prática' }), h('button', { class: 'btn', 'aria-label': 'Fechar ajustes', onclick: () => toggleDrawer(false) }, '✕')),
    drawerBody);
  const scrim = h('div', { class: 'scrim', onclick: () => toggleDrawer(false) });
  const ps = createPracticeStage({
    instruments: INSTRUMENT_PROFILES,
    getCfg: () => cfg,
    onInstrument: (id) => { cfg.instr = id; persist(); remount(); }, // outro instrumento: a tela dele abre
    onArea: (id) => { cfg.area = id; persist(); remount(); },
    modes: MODES,
    getMode: () => cfg.songMode,
    onMode: (id) => update({ songMode: id }),
    live: [badge.el, hold, feedback, statusEl, status],
    actions: [btnStart, btnStop, btnHear, btnSkip],
    mic: btnMic,
    meter: meter.el,
    volume: createVolumeControl({ song: true }).el,
    staffOnly: btnStaff,
    main: [staff, legend, boardHost, violin.strip],
    resultBox,
    onRoom: () => fitRows(),
    cls: 'vs',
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

  function setFeedback([kind, text]) {
    const key = `${kind}|${text}`;
    if (key === lastFeedback) return;
    lastFeedback = key;
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
    if (kind === 'ok' || kind === 'err') replay(feedback, 'bump');
    if (kind === 'ok' || kind === 'warn' || kind === 'err') hit(staff, kind, kind === 'ok' ? 'Certo' : kind === 'warn' ? 'Quase' : 'Errou', ps.card);
  }

  // ---- arco ----------------------------------------------------------------------------------------
  function paintBow() {
    staff.classList.toggle('no-marks', !violin.isOn('bowMarks'));
    legend.hidden = !violin.isOn('bowMarks');
    violin.paint();
    fitRows();
  }
  /** Arco na nota idx, com a fração (0–1) já tocada dela. Numa pausa, o braço vai até o começo do golpe seguinte. */
  function moveBow(idx, frac = null) {
    const plan = bowPlan();
    const evs = song().events;
    let i = plan.strokeOf.get(idx);
    const still = frac == null; // parado na nota: guiado, ou antes de começar
    const beat = evs[idx].startBeat + Math.max(0, Math.min(1, frac ?? 0)) * evs[idx].beats;
    const resting = i == null;
    if (resting) i = plan.strokes.findIndex((s) => s.start >= evs[idx].startBeat);
    const pose = bowPose(plan, evs, beat, { still });
    board.setBow(pose && { ...pose, beat, still });
    ctrl?.setStroke(resting ? -1 : i);
  }

  // ---- pauta e braço ------------------------------------------------------------------------------
  function drawStaff(settled = false) {
    ctrl = renderSong(staff, song(), { names: cfg.songNames || !!finished, fingers: cfg.songFingers, big: cfg.showBoard === false, details: cfg.songMode === 'timed' || Object.keys(details).length > 0, bowing: bowPlan(), zoom, bars: rangeBars(), repeat: loopTotal(cfg) > 1 });
    ctrl.setGrades(grades);
    ctrl.setDetails(details);
    ctrl.setActive(activeIdx);
    fitRows(settled);
  }
  /** a janela da pauta mostra linhas inteiras (nunca corta uma no meio): duas, ou mais quando a tela tem altura para elas e o painel de baixo */
  const rowPx = () => {
    const svg = staff.querySelector('svg');
    const vb = svg?.viewBox?.baseVal;
    return svg && vb?.width ? (ctrl.rowH * svg.clientWidth) / vb.width : 0;
  };
  let rowsShown = 2;
  let zoom = 1; // notas maiores com os controles ocultos (fitStaff)
  function fitRows(settled = false) {
    const px1 = ctrl && staff.clientWidth ? (ctrl.rowH * staff.clientWidth) / drawWidth(staff.clientWidth) : 0; // uma linha sem zoom
    if (!px1) { staff.style.removeProperty('max-height'); return; }
    const names = cfg.songNames || !!finished;
    const width = (z, w = staff.clientWidth) => drawWidth(w, z);
    const layout = (z) => songRows(song(), width(z), names, rangeBars());
    const { room, violinH, min } = violin.room(ps, { on: cfg.showBoard !== false, legend });
    const free = room - 10; // 10: a moldura da pauta
    // o violino fica com o que sobra das linhas inteiras; a conta usa sempre a largura com os controles à vista, para ele não mudar de tamanho quando eles somem
    const full = songRows(song(), width(1, staff.clientWidth - ps.railGain()), names, rangeBars()).rows;
    const fit = Math.max(1, Math.min(6, Math.floor((free - min) / px1)));
    const fb = violinH(free - px1 * Math.min(fit, full));
    const least = narrow() && full > 1 && 2 * px1 <= free - fb + ps.scrollRoom() ? 2 : 1; // no celular a página pode subir: duas linhas da pauta valem mais que o cabeçalho
    const got = fitStaff({ free: free - fb, line: px1, layout, least });
    rowsShown = got.shown;
    const want = narrow() ? 1 : got.zoom; // no celular a pauta já ocupa a largura toda
    if (!settled && Math.abs(want - zoom) > 0.001) { zoom = want; drawStaff(true); return; } // drawStaff volta aqui, já no zoom certo
    const px = px1 * zoom;
    const all = ctrl.rows <= rowsShown;
    staff.classList.toggle('roomy', all);
    staff.style.maxHeight = all ? 'none' : `${Math.round(px * rowsShown) + 6}px`;
  }
  /** barra de posição em tempo real: acha o evento (pausas inclusive) do tempo `beat` e a fração percorrida */
  function movePlayhead(evs, beat) {
    if (!ctrl) return;
    let cur = evs[0];
    for (const e of evs) { if (e.startBeat <= Math.max(0, beat) + 1e-6) cur = e; else break; }
    if (!cur) return;
    const frac = (Math.max(0, beat) - cur.startBeat) / cur.beats;
    ctrl.setPlayhead(cur.idx, frac);
    moveBow(cur.idx, frac);
  }
  function followStaff(idx) {
    const px = rowPx();
    if (px && ctrl.rows > rowsShown) {
      // a linha da nota vai para o topo e a seguinte aparece logo abaixo
      const want = Math.round(ctrl.rowOf(idx) * px);
      if (Math.abs(staff.scrollTop - want) > 4) staff.scrollTo({ top: want, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    const el = ctrl?.noteEl(idx);
    if (!el || staff.scrollHeight <= staff.clientHeight + 2) return;
    const sr = staff.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.top >= sr.top + 8 && er.bottom <= sr.bottom - 8) return;
    staff.scrollTop += (er.top - sr.top) - (staff.clientHeight - er.height) / 2;
  }
  function setActive(idx) {
    if (idx === activeIdx) return;
    activeIdx = idx;
    ctrl?.setActive(idx);
    if (idx >= 0) { followStaff(idx); showBoardFor(idx); if (run?.mode !== 'listen' && run?.mode !== 'timed') moveBow(idx); } else ctrl?.setStroke(-1);
  }
  /** O braço mostra as notas do compasso atual e do próximo (a da vez pulsa). */
  function showBoardFor(idx) {
    const s = song();
    const e = s.events[idx];
    const bar = e ? e.bar : rangeBars()[0];
    const [, b1] = rangeBars();
    const notes = s.events.filter((x) => !x.rest && x.bar >= bar && x.bar <= Math.min(bar + 1, b1));
    board.setNames(spellMap(notes.map((n) => ({ step: n.pitch.step, acc: n.pitch.acc }))));
    board.setScale([...new Set(notes.map((n) => n.midi))]);
  }
  function resetBoard() {
    board.setTargets([]);
    board.reset();
    board.resetView();
    board.setConfig({
      fold: false, back: 4000, ahead: 0, tolCents: cfg.tol ?? 40, nearest: false, maxSamples: 400, position: '1',
    });
    const first = rangeEvents().find((e) => !e.rest);
    showBoardFor(first ? first.idx : 0);
    if (first) { moveBow(first.idx); ctrl?.setStroke(-1); }
    if (first) board.setTargets([{ t0: -Infinity, t1: Infinity, midi: first.midi }]);
  }

  function newView() {
    stop(true);
    finished = null;
    grades = {};
    activeIdx = -1;
    resultBox.replaceChildren();
    holdFill.style.width = '0%';
    setFeedback(['', '']);
    drawStaff();
    resetBoard();
    badge.set();
    status.textContent = '';
    ps.setIntro({
      listen: `Ouça ${exMode ? 'o exercício' : 'a música'} com acompanhamento. Os dedos e as notas aparecem na pauta e no braço.`,
      follow: 'Guiado: o app espera cada nota e confirma quando estiver afinada. Notas repetidas pedem um novo golpe de arco.',
      timed: 'Tocar junto: o app dá a contagem, toca o acompanhamento e você toca no tempo.',
    }[cfg.songMode]);
  }

  // ---- som: acompanhamento e melodia ------------------------------------------------------------------
  /**
   * Agenda cliques e piano do trecho a partir de t0 (segundos do relógio de áudio). Devolve as notas do piano
   * ([{ from, to (tempos desde o início do trecho), midi }]): a ajuda da partitura não vale para a nota que o próprio piano toca.
   */
  function scheduleAccomp(t0, { withClick = true, withPiano = true } = {}) {
    const s = song();
    const [b0, b1] = rangeBars();
    const b = beatMs() / 1000;
    const heard = [];
    const queue = [];
    const cut = (from, beats) => Math.min(beats, rangeBeats() - from); // nada passa do fim do trecho (atropelaria a volta seguinte)
    for (let bar = b0; bar <= b1; bar++) {
      for (let k = 0; k < s.barBeats; k++) {
        const at = t0 + ((bar - b0) * s.barBeats + k) * b;
        if (withClick) queue.push({ at, dur: 0, run: (t) => scheduleClick(t, k === 0) });
      }
    }
    if (withPiano && s.piano) {
      // partitura de piano da edição. Em "Tocar junto" a nota solta da mão direita (que dobra a melodia) fica de fora,
      // para não confundir o microfone com a nota que o aluno toca.
      for (const e of s.piano) {
        if (e.bar < b0 || e.bar > b1 || (e.double && cfg.songMode === 'timed')) continue;
        const at = t0 + (e.startBeat - b0 * s.barBeats) * b;
        const gain = (e.hand === 'lh' ? 0.34 : 0.24) / Math.sqrt(e.midis.length);
        const from = e.startBeat - b0 * s.barBeats;
        const beats = cut(from, e.beats);
        e.midis.forEach((m) => queue.push({ at, dur: beats * b * (e.hand === 'lh' ? 1 : 0.95), run: (t, d) => scheduleFreq(midiHz(m), t, d, { bank: 'piano', gain, kind: 'accomp' }) }));
        e.midis.forEach((m) => heard.push({ from, to: from + beats, midi: m }));
      }
    }
    // as outras partes de violino escolhidas tocam de acompanhamento (a ajuda da partitura não vale para a nota que elas mesmas tocam)
    // todas as outras partes são agendadas; as desligadas ficam mudas e podem ser ligadas ao vivo, sem parar a música (setVoiceOn)
    const on = new Set(voicesOn());
    for (const n of voiceNums().filter((x) => x !== s.voice)) {
      setVoiceOn(`v${n}`, on.has(n), VOICE_LEVEL);
      for (const e of song().voices[n]) {
        if (e.rest || e.bar < b0 || e.bar > b1) continue;
        const at = t0 + (e.startBeat - b0 * s.barBeats) * b;
        const from = e.startBeat - b0 * s.barBeats;
        const beats = cut(from, e.beats);
        queue.push({ at, dur: beats * b, voice: `v${n}`, run: (t, d) => scheduleFreq(midiHz(e.midi), t, d, { bank: vbank(), gain: 0.3, kind: 'accomp', legato: !!e.legato, voice: `v${n}` }) });
        if (!on.has(n)) continue;
        heard.push({ from, to: from + beats, midi: e.midi });
      }
    }
    enqueue(queue);
    return heard;
  }
  const accompFlags = () => ({
    withClick: accomp() === 'click' || accomp() === 'both',
    withPiano: accomp() === 'piano' || accomp() === 'both',
  });
  function scheduleMelody(t0, gain = 0.4) {
    const b = beatMs() / 1000;
    // em "Ouvir" de uma peça a várias partes, a sua parte também é uma voz que se liga e desliga ao vivo
    const voice = song().voices && cfg.songMode === 'listen' ? `v${song().voice}` : 'main';
    if (voice !== 'main') setVoiceOn(voice, meOn(), VOICE_LEVEL);
    // ligadura: a nota continua a mesma arcada; fora dela, arco novo que se funde com o fim da nota anterior
    enqueue(rangeEvents().filter((e) => !e.rest).map((e) => {
      const run = (t, d) => scheduleFreq(midiHz(e.midi), t, d, { bank: vbank(), gain, kind: 'melody', legato: !!e.legato, voice });
      return { at: t0 + e.startBeat * b, dur: e.beats * b, voice, run };
    }));
  }

  // ---- voltas (repetir o trecho) -----------------------------------------------------------------------------
  // A volta seguinte começa no pulso, sem contagem: o som dela entra na fila um pouco antes de esta acabar (queueNext) e, na
  // hora, o relógio da tomada anda uma volta para a frente (turnPass). Assim a barra, o braço e a avaliação valem sem mudança.
  const QUEUE_AHEAD = 1200; // ms
  const passMs = (r) => r.beats * beatMs();
  const passSub = () => { const t = run && passLabel(cfg, run.pass); return t ? ` · ${t}` : ''; };
  function queueNext(r) {
    const at = r.startSec + passMs(r) / 1000;
    if (r.mode === 'listen' || r.guide) scheduleMelody(at);
    scheduleAccomp(at, accompFlags());
    r.queued = true;
  }
  /** cuida da troca de volta a cada quadro; true quando uma volta nova acabou de começar */
  function tickPass(r, now) {
    const end = r.startPerf + passMs(r);
    if (r.closing && now >= r.closing.at) closePass(r);
    if (!r.queued && hasNext(cfg, r.pass) && now > end - QUEUE_AHEAD && now < end - 60) { queueNext(r); if (r.mode === 'timed') setTimedTargets(); }
    if (!r.queued || now - vlat() < end) return false;
    turnPass(r);
    return true;
  }
  function turnPass(r) {
    const ms = passMs(r);
    if (r.mode === 'timed') {
      if (r.closing) closePass(r);
      if (r.recording) { mic.stopRecording(); r.recording = false; } // a conferência da gravação supõe uma volta só
      // a 1ª nota da volta nova pode vir um pouco adiantada: daí para trás é da volta que acabou
      const bound = r.startPerf + ms + cfg.offset - Math.min(110, beatMs() * 0.25);
      r.closing = { bound, at: performance.now() + 250 + Math.max(0, cfg.offset), startPerf: r.startPerf, onsets: r.onsets.filter((o) => o.t < bound), frames: r.frames };
      r.onsets = r.onsets.filter((o) => o.t >= bound);
      r.frames = [];
    }
    r.startPerf += ms;
    r.startSec += ms / 1000;
    r.end += ms;
    r.pass++;
    r.queued = false;
    r.shown = -2;
    r.shownFinal = -2;
    clearMarks();
    if (r.mode === 'timed') setTimedTargets();
  }
  /** avalia a volta que acabou, depois da folga para o microfone entregar as últimas notas */
  function closePass(r) {
    const snap = { ...r, ...r.closing };
    r.closing = null;
    const ev = evaluateSong({ ...evalOpts(snap), onsets: snap.onsets, upTo: Infinity });
    const before = r.passes.at(-1);
    if (before) before.run = null; // só a última serve ao diagnóstico; sem parar, guardar todas encheria a memória
    r.passes.push({ score: ev.score, ...marksOf(ev), ev, run: snap });
    status.textContent = `Volta ${r.passes.length}: ${Math.round(ev.score * 100)}%`;
  }
  /** cores e desvios de cada nota, para a pauta */
  function marksOf(ev) {
    const out = { grades: {}, details: {} };
    ev.results.forEach((x, i) => { if (x) { out.grades[i] = x.grade; out.details[i] = { cents: x.cents, ms: x.deltaMs }; } });
    return out;
  }
  /** resultado de uma repetição: todas as voltas juntas */
  function presentLoop(passes, kind, extra = []) {
    finished = { mode: kind === 'free' ? 'follow' : 'timed' };
    const notes = rangeEvents().filter((e) => !e.rest).map((e) => ({ idx: e.idx, name: spellMap([e.pitch]).get(e.midi), bar: e.bar + 1 }));
    const report = createLoopReport({
      passes, notes, extra: extra.filter(Boolean), words: { perfect: kind === 'free' ? 'de primeira' : 'no tempo', ok: kind === 'free' ? 'depois de errar' : 'fora do tempo', miss: 'outra nota', none: kind === 'free' ? 'puladas' : 'sem som' },
      show(k, rates) {
        const p = passes[k];
        grades = p ? p.grades : Object.fromEntries(rates.map((r) => [r.idx, r.grade]));
        details = p ? p.details ?? {} : Object.fromEntries(rates.map((r) => [r.idx, { text: `${r.hits}/${r.of}`, grade: r.grade }]));
        drawStaff();
      },
    });
    fill(resultBox, ...report.el);
    report.open();
    status.textContent = `${song().title}: ${report.pct}% em ${passes.length} voltas`;
    celebrate(report.scoreEl, report.pct);
    saveProgress(loopSession(passes, notes.length), kind);
  }
  /** pauta limpa para a volta nova */
  function clearMarks() {
    grades = {};
    details = {};
    ctrl?.clear();
    activeIdx = -1;
  }
  /** Parar no meio de uma repetição: as voltas completas valem; a que ficou pela metade é descartada. */
  function halt() {
    const r = run;
    if (r?.closing) closePass(r);
    if (!r?.passes?.length) { stop(); return; }
    stop(true);
    setActive(-1);
    const last = r.passes.at(-1);
    if (r.mode === 'follow') presentFollow(r.passes); else presentTimed(last.run, last.ev, { save: true, passes: r.passes });
  }

  // ---- iniciar e parar ------------------------------------------------------------------------------------
  function setRunning(on) {
    btnStart.disabled = on;
    ps.setRunning(on);
    
    btnStop.disabled = !on;
    btnSkip.hidden = !(on && run?.mode === 'follow');
    btnHear.hidden = !(on && run?.mode === 'follow');
  }
  function stop(silent = false) {
    cancelAnimationFrame(raf);
    clearTimers();
    stopAll();
    if (run?.timer) clearInterval(run.timer);
    if (run?.recording) mic.stopRecording(); // tomada interrompida: a gravação é descartada
    run = null;
    holdFill.style.width = '0%';
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    if (!silent) { status.textContent = 'Parado.'; setActive(-1); resetBoard(); }
  }
  async function start() {
    if (run) return;
    rescoreToken = null; // uma reavaliação ainda em curso só guarda o resultado ao vivo, sem mexer na tela
    finished = null;
    grades = {};
    details = {};
    resultBox.replaceChildren();
    ctrl?.clear();
    activeIdx = -1;
    if (cfg.songMode === 'listen') startListen();
    else {
      if (!(await ensureMic())) return;
      if (cfg.songMode === 'follow') startFollow(); else startTimed();
    }
  }

  // ---- ouvir ---------------------------------------------------------------------------------------------------
  // o som sai do fone/caixa um pouco depois de agendado: a tela espera esse atraso para o número bater com o clique
  const vlat = () => ((getCtx().outputLatency || 0) + (getCtx().baseLatency || 0)) * 1000;
  const countShow = (since) => { const k = Math.floor((performance.now() - vlat() - since) / beatMs()) + 1; return k < 1 ? '·' : countLabel(k); };
  const countBeats = () => COUNT_BEATS; // sempre "1, 2, 3" e começa, para exercícios e músicas
  const countLabel = (k) => String(k);
  const scheduleCount = (t0, n, b) => enqueue(Array.from({ length: n }, (_, k) => ({ at: t0 + (k * b) / 1000, dur: 0, run: (t) => scheduleClick(t, k === 0) })));
  function startListen() {
    const c = getCtx();
    const lead = 0.6;
    const b = beatMs();
    const t0 = c.currentTime + lead;
    const cb = countBeats();
    const perf0 = performance.now() + lead * 1000;
    const startPerf = perf0 + cb * b;
    scheduleCount(t0, cb, b); // contagem antes de ouvir
    const t1 = t0 + (cb * b) / 1000;
    scheduleMelody(t1);
    scheduleAccomp(t1, accompFlags());
    const evs = rangeEvents();
    run = { mode: 'listen', pass: 1, beats: rangeBeats(), countStart: perf0, startPerf, startSec: t1, end: startPerf + (rangeBeats() + 0.6) * beatMs(), evs, shown: -1 };
    setRunning(true);
    status.textContent = '';
    board.setConfig({ ahead: 0 });
    const loop = () => {
      if (!run) return;
      const now = performance.now();
      tickPass(run, now);
      if (now >= run.end && !run.queued) { stop(true); status.textContent = 'Pronto. Agora tente tocar junto!'; setActive(-1); resetBoard(); return; }
      const beat = (now - vlat() - run.startPerf) / beatMs();
      if (beat < 0) {
        badge.set({ name: countShow(run.countStart), sub: 'contagem', state: 'count', label: 'Prepare-se' });
        if (!run.shownCount) { run.shownCount = true; const f = run.evs.find((e) => !e.rest) || run.evs[0]; if (f) { setActive(f.idx); ctrl?.setActive(f.idx); } }
        ctrl?.fadePlayhead((performance.now() - run.countStart) / (run.startPerf - run.countStart));
        raf = requestAnimationFrame(loop);
        return;
      }
      ctrl?.fadePlayhead(1);
      movePlayhead(run.evs, beat);
      let cur = null;
      for (const e of run.evs) { if (!e.rest && e.startBeat <= beat + 1e-6 && beat < e.startBeat + e.beats) { cur = e; break; } }
      if (cur && cur.idx !== run.shown) {
        run.shown = cur.idx;
        setActive(cur.idx);
        board.setTargets([{ t0: -Infinity, t1: Infinity, midi: cur.midi }], run.evs.find((e) => !e.rest && e.startBeat > cur.startBeat)?.midi ?? (hasNext(cfg, run.pass) ? run.evs.find((e) => !e.rest)?.midi : null));
        badge.set({ name: pitchClassName(cur.midi) && spellMap([cur.pitch]).get(cur.midi), sub: `compasso ${cur.bar + 1}${passSub()}`, state: 'listen', label: '🔊 Ouvindo' });
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  // ---- guiado: espera cada nota ------------------------------------------------------------------------------
  function startFollow() {
    const notes = rangeEvents().filter((e) => !e.rest);
    run = {
      mode: 'follow', notes, i: 0, results: [], hits: 0, mistakes: 0, pass: 1, passes: [],
    };
    detector.reset();
    setRunning(true);
    status.textContent = '';
    showTarget();
  }
  function showTarget() {
    const r = run;
    if (!r) return;
    const e = r.notes[r.i];
    r.tracker = new HoldTracker({ tolCents: cfg.tol ?? 40, holdMs: 180, graceMs: 200 });
    r.shownAt = performance.now();
    r.listenFrom = r.shownAt + (r.i || r.pass > 1 ? 150 : 0);
    r.doneAt = null;
    r.errors = 0;
    r.sawOnset = false;
    const prev = prevMidi(r);
    r.needOnset = prev != null && Math.abs(prev - e.midi) < 0.6; // nota repetida: só vale com um novo golpe de arco
    holdFill.style.width = '0%';
    holdFill.classList.remove('in');
    setFeedback(['', r.needOnset ? 'Toque a nota de novo…' : 'Toque a nota…']);
    setActive(e.idx);
    board.setTargets([{ t0: -Infinity, t1: Infinity, midi: e.midi }], (r.notes[r.i + 1] ?? (hasNext(cfg, r.pass) ? r.notes[0] : null))?.midi);
    badge.set({ name: spellMap([e.pitch]).get(e.midi), sub: `nota ${r.i + 1} de ${r.notes.length} · compasso ${e.bar + 1} · dedo ${e.finger}${passSub()}`, state: 'sing', label: '🎻 Toque' });
  }
  /** nota tocada antes desta (na 1ª nota de uma volta nova, a última da anterior), que ainda pode estar soando */
  const prevMidi = (r) => (r.i ? r.notes[r.i - 1].midi : r.pass > 1 ? r.notes.at(-1).midi : null);
  function followFrame(out) {
    const r = run;
    if (r.doneAt || out.t < r.listenFrom) return;
    const e = r.notes[r.i];
    const prev = prevMidi(r);
    const tol = cfg.tol ?? 40;
    if (out.onset && out.onset.t >= r.shownAt + 60 && Math.abs(centsOff(out.onset.midi, e.midi)) <= tol * 1.5) r.sawOnset = true;
    const cents = out.midi == null ? null : centsOff(out.midi, e.midi);
    const tr = r.tracker.update(out.t, cents);
    holdFill.style.width = `${Math.round(tr.progress * 100)}%`;
    holdFill.classList.toggle('in', tr.inTol);
    if (tr.done && (!r.needOnset || r.sawOnset)) { followSuccess(); return; }
    if (out.midi == null) { setFeedback(['', r.needOnset ? 'Toque a nota de novo…' : 'Toque a nota…']); return; }
    const ringing = prev != null && Math.abs(centsOff(out.midi, prev)) <= 60 && performance.now() - r.shownAt < 1200;
    if (ringing && !r.needOnset) { setFeedback(['', 'Toque a próxima nota…']); return; }
    const c = centsOff(out.midi, e.midi);
    if (Math.abs(c) <= tol) setFeedback(['ok', 'Afinado — segure…']);
    else if (Math.abs(c) > 100) {
      if (out.onset && out.onset.t >= r.shownAt + 250 && !ringing) r.errors++;
      setFeedback(['err', `Você tocou ${pitchClassName(out.midi)} — procure ${spellMap([e.pitch]).get(e.midi)}`]);
    } else setFeedback(['warn', c > 0 ? `Um pouco alto (+${Math.round(c)} cents) ↓` : `Um pouco baixo (${Math.round(c)} cents) ↑`]);
  }
  function followSuccess() {
    const r = run;
    r.doneAt = performance.now();
    const e = r.notes[r.i];
    const clean = r.errors === 0;
    grades[e.idx] = clean ? 'perfect' : 'ok';
    ctrl.setGrades(grades);
    r.results.push(clean ? 'perfect' : 'ok');
    if (clean) r.hits++;
    r.mistakes += r.errors;
    holdFill.style.width = '100%';
    holdFill.classList.add('in');
    feedback.className = `feedback ${clean ? 'ok' : 'warn'}`;
    lastFeedback = 'done';
    replay(feedback, 'bump');
    feedback.textContent = clean ? `✓ ${spellMap([e.pitch]).get(e.midi)}` : `✓ ${spellMap([e.pitch]).get(e.midi)} (depois de ${r.errors} tentativa${r.errors > 1 ? 's' : ''} errada${r.errors > 1 ? 's' : ''})`;
    hit(staff, clean ? 'ok' : 'warn', '', ps.card);
    if (r.i + 1 >= r.notes.length) { later(finishFollow, 600); return; }
    r.i++;
    later(showTarget, 280);
  }
  function skip() {
    const r = run;
    if (!r || r.mode !== 'follow' || r.doneAt) return;
    const e = r.notes[r.i];
    grades[e.idx] = 'none';
    ctrl.setGrades(grades);
    r.results.push('none');
    r.mistakes += r.errors;
    if (r.i + 1 >= r.notes.length) { finishFollow(); return; }
    r.i++;
    showTarget();
  }
  function hearNote() {
    const r = run;
    if (!r || r.mode !== 'follow') return;
    const e = r.notes[r.i];
    stopAll();
    scheduleFreq(midiHz(e.midi), getCtx().currentTime + 0.03, 1.1, { bank: vbank(), gain: 0.45, kind: 'melody' });
  }
  function finishFollow() {
    const r = run;
    if (!r) return;
    const n = r.notes.length;
    r.passes.push({
      score: r.hits / n, grades, res: { score: r.hits / n, total: n, hits: r.hits, lines: [`${r.mistakes} tentativa${r.mistakes === 1 ? '' : 's'} errada${r.mistakes === 1 ? '' : 's'} no caminho`] },
    });
    if (hasNext(cfg, r.pass)) {
      status.textContent = `Volta ${r.pass}: ${Math.round((r.hits / n) * 100)}%`;
      Object.assign(r, { i: 0, results: [], hits: 0, mistakes: 0, pass: r.pass + 1 });
      clearMarks();
      showTarget();
      return;
    }
    clearTimers();
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    holdFill.style.width = '0%';
    setActive(-1);
    presentFollow(r.passes);
  }
  function presentFollow(passes) {
    if (passes.length > 1) { presentLoop(passes, 'free'); return; }
    const last = passes[0];
    finished = { mode: 'follow' };
    grades = last.grades;
    drawStaff();
    status.textContent = `${song().title}: ${last.res.hits} de ${last.res.total} notas de primeira`;
    showResult(last.res, 'free');
  }

  // ---- tocar junto: no tempo ---------------------------------------------------------------------------------
  function startTimed() {
    const c = getCtx();
    const lead = 0.6;
    const b = beatMs();
    const s = song();
    const t0 = c.currentTime + lead;
    const perf0 = performance.now() + lead * 1000;
    // contagem (sempre, mesmo sem metrônomo): 1, 2, 3; depois o trecho com o acompanhamento escolhido
    const cb = countBeats();
    scheduleCount(t0, cb, b);
    const musicSec = t0 + (cb * b) / 1000;
    const piano = scheduleAccomp(musicSec, accompFlags());
    const guide = guideOn(cfg);
    if (guide) scheduleMelody(musicSec);
    const startPerf = perf0 + cb * b;
    const evs = rangeEvents();
    run = {
      // com o violino guia, a gravação e a ajuda da partitura ficam de fora: elas dariam crédito ao guia que sai do alto-falante
      mode: 'timed', pass: 1, passes: [], beats: rangeBeats(), frames: [], evs, onsets: [], piano, guide, recording: !guide && loopTotal(cfg) === 1 && mic.active && mic.startRecording(), countStart: perf0, startPerf, startSec: musicSec, end: startPerf + (rangeBeats() + 0.9) * b, shown: -2, shownFinal: -2,
    };
    detector.reset();
    board.reset();
    board.setConfig({ back: 1800, ahead: 3500, nearest: false });
    setTimedTargets();
    setRunning(true);
    status.textContent = '';
    loop();
  }
  function setTimedTargets() {
    const b = beatMs();
    const at = (e, from = 0) => ({ t0: run.startPerf + (from + e.startBeat) * b, t1: run.startPerf + (from + e.startBeat + e.beats) * b, midi: e.midi });
    const notes = run.evs.filter((e) => !e.rest);
    board.setTargets([...notes.map((e) => at(e)), ...(run.queued && notes.length ? [at(notes[0], run.beats)] : [])]); // com repetição, a próxima da última nota é a primeira
  }
  /**
   * Andamento novo. Com a música tocando ela não para: segue do ponto em que está, já no novo tempo. O relógio da tomada é refeito
   * em volta do instante da troca, então os tempos já tocados (e as notas que o microfone ouviu neles) ficam no mesmo lugar da pauta.
   */
  function setTempo(v) {
    if (!run) { update({ songTempo: v }); return; }
    const ratio = tempo() / v;
    if (run.closing) closePass(run); // avaliada ainda no andamento em que foi tocada
    cfg.songTempo = v;
    persist();
    const r = run;
    if (r.mode === 'follow' || ratio === 1) return; // guiado: não há relógio correndo
    const at = getCtx().currentTime + 0.1;
    const pivot = r.startPerf + (at - r.startSec) * 1000;
    const warp = (t, p = pivot) => p + (t - p) * ratio;
    retime(at, ratio);
    if (r.recording && pivot > r.startPerf) { mic.stopRecording(); r.recording = false; } // a conferência da gravação supõe um só andamento: vale a avaliação ao vivo
    r.startSec = at + (r.startSec - at) * ratio;
    for (const k of ['countStart', 'startPerf', 'end']) r[k] = warp(r[k]);
    if (r.mode === 'timed') {
      r.onsets = r.onsets.map((o) => ({ ...o, t: warp(o.t, pivot + cfg.offset) })); // hora do microfone = hora da música + latência
      setTimedTargets();
    }
  }
  const evalOpts = (r) => ({
    events: r.evs, startMs: r.startPerf, beatMs: beatMs(), tolCents: cfg.tol ?? 40, rigor: cfg.rigor, offsetMs: cfg.offset,
    extraMs: extraTolerance(profile?.saved?.std ?? 0),
  });
  const evalNow = (upTo) => evaluateSong({ ...evalOpts(run), onsets: run.onsets, upTo });
  /** O piano do app tocava a mesma nota durante esta nota? Então a gravação a teria mesmo sem o aluno: vale a avaliação ao vivo. */
  const pianoBusy = (r, idx) => {
    const e = r.evs.find((x) => x.idx === idx);
    return !!e && (r.piano || []).some((p) => p.midi === e.midi && p.from < e.startBeat + e.beats && p.to > e.startBeat);
  };
  function loop() {
    if (run?.mode !== 'timed') return;
    const now = performance.now();
    const r = run;
    tickPass(r, now);
    if (now >= r.end && !r.queued) { finishTimed(); return; }
    const b = beatMs();
    if (now < r.startPerf) {
      if (!r.shownCount) { r.shownCount = true; const f = r.evs.find((e) => !e.rest) || r.evs[0]; if (f) { setActive(f.idx); ctrl?.setActive(f.idx); } }
      badge.set({ name: countShow(r.countStart), sub: 'contagem', state: 'count', label: 'Prepare-se' });
      ctrl?.fadePlayhead((now - r.countStart) / (r.startPerf - r.countStart));
    } else {
      ctrl?.fadePlayhead(1);
      const beat = (now - vlat() - r.startPerf) / b; // o que se ouve agora, não o que foi agendado
      movePlayhead(r.evs, beat);
      let cur = null;
      for (const e of r.evs) { if (!e.rest && e.startBeat <= beat + 1e-6 && beat < e.startBeat + e.beats) { cur = e; break; } }
      // última nota já fechada (passou da hora dela + folga): ganha a cor do resultado
      let lastFinal = -1;
      for (const e of r.evs) { if (!e.rest && now - r.startPerf > (e.startBeat + e.beats) * b + 160 + Math.max(0, cfg.offset)) lastFinal = e.idx; }
      if (cur) badge.set({ name: spellMap([cur.pitch]).get(cur.midi), sub: `compasso ${cur.bar + 1} · dedo ${cur.finger}${passSub()}`, state: 'sing', label: '🎻 Toque!' });
      if ((cur?.idx ?? -1) !== r.shown || lastFinal !== r.shownFinal) {
        r.shown = cur?.idx ?? -1;
        r.shownFinal = lastFinal;
        if (cur) setActive(cur.idx);
        if (lastFinal >= 0) {
          const ev = evalNow(lastFinal);
          ev.results.forEach((x, i) => { if (x) { grades[i] = x.grade; details[i] = { cents: x.cents, ms: x.deltaMs }; } });
          ctrl.setGrades(grades);
          ctrl.setDetails(details);
          const last = ev.results[lastFinal];
          if (last) setFeedback(feedbackFor(last, r.evs.find((e) => e.idx === lastFinal)));
        }
      }
    }
    raf = requestAnimationFrame(loop);
  }
  function feedbackFor(res, e) {
    const name = spellMap([e.pitch]).get(e.midi);
    const ms = res.deltaMs == null ? '' : ` ${res.deltaMs > 0 ? '+' : ''}${Math.round(res.deltaMs)} ms`;
    if (res.grade === 'none') return ['err', `${name}: não ouvi`];
    if (res.grade === 'wrong') return ['err', `${name}: você tocou ${pitchClassName(res.played)}`];
    if (res.grade === 'ok') return ['warn', `${name} certa, mas fora do tempo${ms}`];
    return ['ok', `${name} ✓${ms}`];
  }
  function finishTimed() {
    const r = run;
    cancelAnimationFrame(raf);
    if (r.closing) closePass(r);
    const ev = evalNow(Infinity);
    r.passes.push({ score: ev.score, ...marksOf(ev) });
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    setActive(-1);
    if (!r.recording) { presentTimed(r, ev, { save: true, passes: r.passes }); return; }
    // Fase 3: mostra já o resultado ao vivo e, em seguida, confere a gravação com a rede Basic Pitch (só melhora notas perdidas)
    const token = {};
    rescoreToken = token;
    const takeP = mic.stopRecording();
    presentTimed(r, ev, { save: false, note: '⏳ Conferindo a gravação com mais precisão…' });
    (async () => {
      let final = ev;
      let note = null;
      try {
        const take = await takeP;
        if (take && token === rescoreToken) {
          const { rescoreTake } = await import('../music/rescore.js');
          const re = await Promise.race([rescoreTake(take, evalOpts(r), r.onsets), new Promise((_, no) => setTimeout(() => no(new Error('demorou')), 25000))]);
          final = mergeEvaluations(ev, re, (i) => pianoBusy(r, i));
          note = final.recovered
            ? `✓ Conferido na gravação: ${final.recovered} nota${final.recovered === 1 ? '' : 's'} que o microfone perdeu ao vivo ${final.recovered === 1 ? 'foi recuperada' : 'foram recuperadas'}.`
            : '✓ Conferido na gravação.';
        }
      } catch { /* sem rede/modelo: vale o resultado ao vivo */ }
      if (token !== rescoreToken) { saveProgress(resultOf(r, ev), 'timed'); return; } // outra tomada começou: guarda a ao vivo, sem mexer na tela
      rescoreToken = null;
      presentTimed(r, final, { save: true, note });
    })();
  }
  /** Resumo de uma avaliação "no tempo" para a tela de resultado. */
  function resultOf(r, ev) {
    const done = ev.results.filter(Boolean);
    const cnt = (fn) => done.filter(fn).length;
    const onTime = cnt((x) => x.grade === 'perfect' || x.grade === 'good');
    const late = cnt((x) => x.grade === 'ok');
    const wrong = cnt((x) => x.grade === 'wrong');
    const none = cnt((x) => x.grade === 'none');
    // compassos para revisar: onde mais notas falharam
    const bad = new Map();
    r.evs.forEach((e) => { const x = ev.results[e.idx]; if (x && (x.grade === 'wrong' || x.grade === 'none')) bad.set(e.bar + 1, (bad.get(e.bar + 1) ?? 0) + 1); });
    const worst = [...bad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([bar]) => bar).sort((a, b) => a - b);
    return {
      score: ev.score, total: done.length, hits: onTime + late, cats: [[onTime, 'perfect', '✓', 'no tempo'], [late, 'ok', '~', 'fora do tempo'], [wrong, 'miss', '✗', 'outra nota'], [none, 'none', '—', 'sem som']],
      lines: [worst.length ? `Compassos para revisar: ${worst.join(', ')}` : 'Nenhum compasso com erro grave', ev.extra ? `+${ev.extra} toque${ev.extra === 1 ? '' : 's'} extra${ev.extra === 1 ? '' : 's'}` : null],
      med: ev.medianDelta,
    };
  }
  const guideHint = '🎻 Com o violino guia tocando, use fones: pelo alto-falante o microfone ouve o guia como se fosse você.';
  function presentTimed(r, ev, { save, note = null, passes = [] }) {
    if (passes.length > 1) {
      presentLoop(passes, 'timed', [latencyHint(ev.medianDelta), r.guide ? h('p', { class: 'hint', text: guideHint }) : null]);
      return;
    }
    finished = { mode: 'timed', ev };
    ({ grades, details } = marksOf(ev));
    drawStaff();
    status.textContent = `${song().title}: ${Math.round(ev.score * 100)}%`;
    const res = resultOf(r, ev);
    if (note) res.lines.unshift(note);
    if (r.guide) res.lines.push(guideHint);
    showResult(res, 'timed', { save });
    resultBox.append(h('button', { class: 'btn', type: 'button', onclick: (e) => copyDiag(e.currentTarget, r, ev) }, '📋 Copiar diagnóstico'));
  }
  // relatório para entender o que o microfone ouviu em relação ao que era esperado (nota a nota)
  function copyDiag(btn, r, ev) {
    const nm = (m) => (m == null ? null : pitchClassName(Math.round(m)) + (Math.floor(Math.round(m) / 12) - 1));
    const b = beatMs();
    const data = {
      song: song().id, meter: song().meter, bpm: tempo(), offsetMs: cfg.offset, tolCents: cfg.tol ?? 40, rigor: cfg.rigor, accomp: accomp(), countBeats: countBeats(),
      outputLatencyMs: Math.round(vlat()), score: Math.round(ev.score * 100), extra: ev.extra, medianDeltaMs: Math.round(ev.medianDelta),
      notes: r.evs.filter((e) => !e.rest).map((e) => { const x = ev.results[e.idx]; return [e.idx, e.bar + 1, spellMap([e.pitch]).get(e.midi), Math.round(e.startBeat * b), x?.grade, nm(x?.played), x?.deltaMs == null ? null : Math.round(x.deltaMs)]; }),
      notesHeader: 'idx, compasso, esperada, tempoEsperadoMs, nota, tocada, atrasoMs',
      onsets: r.onsets.map((o) => [Math.round(o.t - r.startPerf), nm(o.midi)]),
      framesHeader: 'tempoMs, midiCru(null=sem altura), rms (1 a cada 4 leituras)',
      frames: r.frames,
    };
    const text = JSON.stringify(data);
    const done = () => { btn.textContent = '✓ Copiado — cole no chat'; };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => { prompt('Copie o diagnóstico:', text); });
    else prompt('Copie o diagnóstico:', text);
  }

  // ---- resultado e progresso --------------------------------------------------------------------------------------
  const latencyHint = (med) => (med != null && Math.abs(med) >= 120 ? h('p', { class: 'hint', text: `Você ${med > 0 ? 'atrasa' : 'adianta'} cerca de ${Math.round(Math.abs(med))} ms: se for sempre assim, calibre a latência em Ajustes.` }) : null);
  function showResult(res, kind, { save = true } = {}) {
    const pct = Math.round(res.score * 100);
    const stars = starsFor(res.score);
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl, h('p', { class: 'score-sub' }, h('b', { text: `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` }), h('br'), h('span', { text: `${res.hits} de ${res.total} notas certas` }))),
      res.cats ? h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado' }, res.cats.filter((c) => c[0] > 0).map((c) => h('span', { class: `seg ${c[1]}`, style: `flex:${c[0]}`, title: `${c[0]} ${c[3]}` }))) : null,
      res.cats ? h('div', { class: 'legend' }, res.cats.filter((c) => c[0] > 0).map((c) => h('span', { class: `lg ${c[1]}` }, h('i', { text: c[2] }), h('b', { text: c[0] }), ` ${c[3]}`))) : null,
      ...(res.lines ?? []).filter(Boolean).map((t) => h('p', { class: 'hint', text: t })),
      latencyHint(res.med),
      h('p', { class: 'hint', text: 'Cores na pauta: verde certa · âmbar fora do tempo · vermelho errada ou sem som. Sob cada nota: ¢ = cents (− baixo, + alto) e ms = tempo (− adiantado, + atrasado).' }),
    );
    celebrate(scoreEl, pct);
    if (save) saveProgress(res, kind);
  }
  /** Guarda o resultado (melhor nota e estrelas da música, sessão para o Progresso). */
  function saveProgress(res, kind) {
    const best = res.best ?? res.score;
    const stars = starsFor(best);
    const pr = load(PROGRESS_KEY, {});
    const old = pr[song().id] ?? { best: 0, stars: 0, plays: 0 };
    pr[song().id] = { best: Math.max(old.best, best), stars: Math.max(old.stars, stars), plays: old.plays + 1, last: Date.now() };
    save(PROGRESS_KEY, pr);
    recordSession({
      mode: 'instrument', kind: kind === 'timed' ? 'timed' : 'free', instr: 'violin', score: res.score, total: res.total, ...(res.passes ? { best: res.best, passes: res.passes } : { hits: res.hits }), scale: song().title, pattern: exMode ? 'exercise' : 'song', bpm: tempo(),
    });
  }

  // ---- microfone → tela ----------------------------------------------------------------------------------------------
  function onFrame(out) {
    if (!run) return;
    if (run.mode === 'follow') followFrame(out);
    else if (run.mode === 'timed' && out.onset) (run.closing && out.onset.t < run.closing.bound ? run.closing : run).onsets.push(out.onset);
  }

  // ---- teclado -----------------------------------------------------------------------------------------------------------
  function onKey(e) {
    if (e.key === 'Escape' && settingsOpen) { toggleDrawer(false); return; }
    if (isFormTarget(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'Enter' && !run) start();
    else if (e.key === 'Enter' && run) { e.preventDefault(); halt(); }
    else if (e.key === 'Escape' && run) halt();
    else if (e.key === ' ' && run?.mode === 'follow') { e.preventDefault(); hearNote(); }
    else if (e.key === 'ArrowRight' && run?.mode === 'follow') skip();
  }
  document.addEventListener('keydown', onKey);

  // ---- opções e ajustes --------------------------------------------------------------------------------------------------
  const tempoSlider = createSlider({
    label: 'Andamento', min: 40, max: 140, step: 2, value: tempo(), compact: true,
    format: (v) => `${v} bpm`, onChange: setTempo,
  });
  const tempoField = field('Andamento', tempoSlider.el);
  // trecho e repetição: só os compassos escolhidos aparecem na pauta e tocam
  const rangeField = createRangeField(([a, b]) => update({ songRange: a === 1 && b === song().bars ? 'all' : `${a}-${b}` }));
  const summary = createLoopSummary(() => { cfg.loop = 1; update({ songRange: 'all' }); });
  const paintLoop = () => { rangeField.set(song().bars, rangeNums()); summary.set(cfg, rangeNums(), song().bars); };
  const wide = (f) => { f.classList.add('wide'); return f; }; // o seletor de música/exercício ocupa o espaço que sobra na linha
  /** Quais partes de violino se ouvem (só para músicas com várias partes): liga e desliga ao vivo, com a música tocando. */
  function voicesField() {
    if (exMode || !song().voices) return null;
    const me = song().voice;
    const listen = cfg.songMode === 'listen';
    const stateOf = (n) => (n === me ? listen && meOn() : voicesOn().includes(n));
    const pills = new Map();
    const paint = () => pills.forEach((bt, n) => { const on = stateOf(n); bt.classList.toggle('active', on); bt.setAttribute('aria-pressed', String(on)); });
    const live = (n) => setVoiceOn(`v${n}`, stateOf(n), VOICE_LEVEL); // vale na hora para o que já está tocando
    const btn = (n) => {
      const mine = n === me;
      const bt = h('button', {
        type: 'button', class: 'btn onoff', disabled: mine && !listen,
        title: mine ? (listen ? 'A sua parte: ligue ou desligue enquanto ouve' : 'É a parte que você está praticando') : `Violino ${n}: liga e desliga, mesmo com a música tocando`,
        onclick: () => {
          if (mine) cfg.songHearMe = !meOn();
          else { const next = new Set(voicesOn()); if (next.has(n)) next.delete(n); else next.add(n); cfg.songVoices = [...next].sort(); }
          persist(); live(n); paint();
        },
      }, mine ? `V${n} (você)` : `V${n}`);
      pills.set(n, bt);
      return bt;
    };
    const all = h('button', {
      type: 'button', class: 'btn', title: 'Liga todos os violinos: ouvir tudo junto',
      onclick: () => { cfg.songVoices = voiceNums().filter((n) => n !== me); cfg.songHearMe = true; persist(); voiceNums().forEach(live); paint(); },
    }, 'Todos');
    const f = field('Violinos que se ouvem', h('div', { class: 'voices-row' }, ...voiceNums().map(btn), all));
    f.classList.add('voices-field');
    paint();
    return f;
  }
  function buildQuick() {
    paintLoop();
    ps.setFields(
      [
      !exMode
        ? field('Volume', select([['all', 'Todos os volumes'], ...volumes.map((v) => [String(v), typeof v === 'number' ? `Volume ${v}` : v === 'celtic' ? 'Celtic' : 'Outras músicas'])], String(cfg.songVolume ?? 'all'), (v) => {
          const first = SONGS.find((x) => v === 'all' || String(volumeOf(x)) === String(v));
          update({ songVolume: v, ...(first && !(v === 'all' || String(volumeOf(getSong(cfg.songId))) === String(v)) ? { songId: first.id } : {}), songTempo: 0, songRange: 'all' });
        }))
        : null,
      wide(field(exMode ? 'Exercício' : 'Música', exMode
        ? select(exerciseFamilies().map((s) => [s.id, `${s.title} · ${s.pt}`]), variantsOf(song())[0].id, (v) => update({ exId: v, songTempo: 0, songRange: 'all' }))
        : select(songFamilies(catalog()).map((s) => [s.id, `${s.title} · ${s.pt}`]), songVariants(song())[0].id, (v) => update({ [idKey]: v, songTempo: 0, songRange: 'all' })))),
      !exMode && songVariants(song()).length > 1 ? field(song().variantLabel ?? 'Versão', select(songVariants(song()).map((s) => [s.id, s.variant]), cfg.songId, (v) => update({ songId: v, songTempo: 0, songRange: 'all' }))) : null,
      exMode && variantsOf(song()).length > 1 ? field(song().variantLabel ?? 'Figura do tempo', select(variantsOf(song()).map((s) => [s.id, s.variant]), cfg.exId, (v) => update({ exId: v, songTempo: 0, songRange: 'all' }))) : null,
      voicesField(),
      field('Acompanhamento', exMode ? select(ACCOMP_EX, accomp(), (v) => update({ songAccomp: v })) : select(hasPiano() ? ACCOMP : ACCOMP_NOPIANO, accomp(), (v) => update({ songAccomp: v }))),
      tempoField,
      ],
      [rangeField.el,
        loopField(cfg, setLoop),
        field('Violino guia', h('button', {
          type: 'button', class: `btn onoff${guideOn(cfg) ? ' active' : ''}`, 'aria-pressed': String(guideOn(cfg)), text: guideOn(cfg) ? 'Ligado' : 'Desligado',
          onclick: (e) => {
            const on = !guideOn(cfg);
            const b = e.currentTarget;
            b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Ligado' : 'Desligado';
            update({ songGuide: on ? 'on' : 'off' });
          },
        }))],
      summary.el,
    );
  }
  const paintQuick = () => { buildQuick(); paintBow(); };
  /** repetir: vale na hora, mesmo com a música tocando */
  function setLoop(v) {
    cfg.loop = v;
    persist();
    paintLoop();
    if (!run) drawStaff();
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
      section('🎼', 'Pauta',
        row('Mostrar o braço do violino', 'Desligue para ver só a pauta, bem maior, como numa partitura de verdade.', toggle(cfg.showBoard !== false, (v) => update({ showBoard: v }))),
        row('Mostrar o dedo sobre a nota', 'O número do dedo (0 = corda solta), como nos livros de iniciante.', toggle(cfg.songFingers, (v) => update({ songFingers: v }))),
        row('Mostrar o nome das notas', 'Esconda para treinar a leitura sem “colar”.', toggle(cfg.songNames, (v) => update({ songNames: v })))),
      section('🎻', 'Violino e arco', row('Visão do violino', VIEW_HINT, segmented(VIEWS, violin.view(), violin.setView)), ...[['bowString', 'Arco na corda', 'O arco cruzando a corda que está sendo tocada, perto do cavalete.'], ['bowStrip', 'Arco inteiro', 'Uma faixa embaixo do violino com o arco todo, do talão à ponta, como quem toca vê.'], ['bowMarks', 'Sinais coloridos', 'Um sinal ⊓ ou V em cada golpe, com a cor do sentido; o golpe de agora acende. Desligado, ficam só os sinais escritos na partitura.']].map(([key, label, hint]) => row(label, hint, toggle(violin.isOn(key), () => violin.toggleBow(key)))), h('p', { class: 'hint', text: 'Sem arcada escrita na partitura, a direção é uma sugestão calculada. A quantidade de arco é sempre sugestão: siga o seu professor.' })),
      section('🎯', 'Validação',
        row('Tolerância de afinação', 'Quantos cents de erro ainda contam como certo.', segmented([[25, '±25'], [40, '±40'], [50, '±50']], cfg.tol ?? 40, (v) => update({ tol: Number(v) }))),
        row('Rigor do tempo', 'Quão perto do pulso você precisa tocar.', segmented([['easy', 'Leve'], ['normal', 'Normal'], ['hard', 'Exigente']], cfg.rigor, (v) => update({ rigor: v })))),
      section('⏱', 'Latência',
        row('Latência do equipamento', 'Atraso do microfone e do áudio. Fica salvo para este microfone e esta saída de som.', createSlider({
          label: 'Latência', compact: true, min: -100, max: 400, step: 5, value: cfg.offset, mark: 0, format: (v) => `${v > 0 ? '+' : ''}${v} ms`, onChange: (v) => update({ offset: v }),
        }).el),
        row('Calibrar por eco', 'Automático: o app toca sinais pela caixa de som e mede o atraso.', h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openEcho(); } }, '🔊 Calibrar')),
        row('Calibrar tocando', 'Você toca junto com o clique e o app calcula.', h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openCal(); } }, '🎯 Calibrar')),
        row('Áudio e microfone', 'Entrada, nível do sinal, perfis por aparelho e diagnóstico.', h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openAudio(); } }, '🎚 Abrir'))),
      section('🔊', 'Som', h('div', { class: 'set-row stacked' }, instrumentField())),
      ...(awakeSupported() ? [section('📱', 'Tela', row('Manter a tela ligada', 'Evita que o celular apague a tela enquanto você pratica.', toggle(awakeEnabled(), (v) => setAwakeEnabled(v))))] : []),
      h('div', { class: 'set-tips' },
        h('p', { text: '🎧 Use fones: assim o piano e o metrônomo não entram no microfone.' }),
        h('p', { text: '🎻 Música de teste: “Song of the Wind”, canção folclórica (domínio público), escrita para este app.' }),
        h('p', { text: '⌨ Enter começa · Espaço ouve a nota (guiado) · → pula · Esc para.' })),
    );
  }
  function paintTabs() {
    boardHost.hidden = cfg.showBoard === false;
    ps.stage.el.classList.toggle('no-board', cfg.showBoard === false);
    ps.paint();
    setLabel(btnStart, { listen: '▶ Ouvir (Enter)', follow: '▶ Começar (Enter)', timed: '▶ Tocar junto (Enter)' }[cfg.songMode]);
    btnSkip.hidden = true;
    btnHear.hidden = true;
  }
  function update(patch) {
    Object.assign(cfg, patch);
    persist();
    if (patch.offset !== undefined && profile) saveProfile(profile.key, { offset: patch.offset });
    if (idKey in patch || 'songRange' in patch || 'songVolume' in patch || 'songVoices' in patch || 'songMode' in patch) paintQuick();
    paintTabs();
    buildSettings();
    if ('songTempo' in patch && patch.songTempo === 0) tempoSlider.set?.(tempo());
    newView();
  }

  window.addEventListener('resize', paintBow);
  const resizeObs = new ResizeObserver(() => {
    const w = Math.round(staff.clientWidth);
    if (run || !w || w === lastW) return;
    lastW = w;
    drawStaff();
  });
  let lastW = 0;
  resizeObs.observe(staff);
  ps.stage.onOff(() => { drawStaff(); if (activeIdx >= 0) followStaff(activeIdx); });

  setInstrument(vbank());
  drawMic();
  paintQuick();
  paintTabs();
  buildSettings();
  newView();

  return () => {
    ps.destroy();
    stop(true);
    meter.destroy();
    audioPanel?.close();
    calib?.close();
    echo?.close();
    mic.stop();
    board.destroy();
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDevChange);
    document.removeEventListener('keydown', onKey);
    resizeObs.disconnect();
    window.removeEventListener('resize', paintBow);
  };
}
