// Praticar músicas no violino: a pauta da música inteira + o braço com as notas do trecho.
// Modos: Ouvir (o app toca), Guiado (espera cada nota) e Tocar junto (no tempo, com metrônomo e/ou piano de acompanhamento).
import { COUNT_BEATS } from '../count.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { withStaffTransition } from '../ui/staffTransition.js';
import { h, field, select, isFormTarget } from '../dom.js';
import {
  SONGS, getSong, songFamilies, songVariants, volumesOf, EXERCISES, getExercise, exerciseFamilies, variantsOf,
} from '../music/songs.js';
import { renderSong } from '../render/songStaff.js';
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
import { createFocusMode } from '../ui/focusMode.js';
import { createSlider, tempoName } from '../ui/slider.js';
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
import { load, save, recordSession } from '../storage.js';
import { hit } from '../ui/fx.js';
import { instrumentField } from './singShared.js';
import { createPracticeNav } from '../ui/practiceNav.js';
import { isLite } from '../perf.js';
import {
  createPracticeBar, createExerciseRows, iconButton, micGroup, staffOnlyButton, kbd, narrow } from '../ui/practiceBar.js';

export const SONG_DEFAULTS = {
  area: 'scales', songId: SONGS[0].id, exId: EXERCISES[0].id, songMode: 'timed', songTempo: 0, songAccomp: 'both', songRange: 'all', songVolume: 'all', songNames: true, songFingers: true, showBoard: true,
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
  const rangeLabel = () => { const [a, b] = rangeNums(); return a === b ? `Compasso ${a}` : `Compassos ${a} a ${b}`; };
  const rangeBars = () => {
    const s = song();
    if (cfg.songRange === 'all') return [0, s.bars - 1];
    const [a, b] = cfg.songRange.split('-').map(Number);
    return [Math.max(0, a - 1), Math.min(s.bars - 1, b - 1)];
  };
  /** Eventos do trecho, com o tempo contado a partir do começo dele. */
  const rangeEvents = () => {
    const s = song();
    const [b0, b1] = rangeBars();
    const base = b0 * s.barBeats;
    return s.events.filter((e) => e.bar >= b0 && e.bar <= b1).map((e) => ({ ...e, startBeat: e.startBeat - base }));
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
  // arco: dois jeitos de mostrar, cada um com o seu liga/desliga
  const bowShown = { string: () => cfg.bowString ?? true, marks: () => cfg.bowMarks ?? true };
  const BOW_OPTS = [
    ['bowString', 'Arco na corda', bowShown.string, 'O arco cruzando a corda que está sendo tocada'],
    ['bowMarks', 'Sinais coloridos', bowShown.marks, 'Um sinal ⊓ ou V em cada golpe de arco; o golpe de agora acende'],
  ];
  // visão do braço: duas câmeras do mesmo violino, trocadas na hora, sem parar a música
  const VIEWS = [['above', 'De cima', 'O violino inteiro, visto de cima'], ['eye', 'Do violinista', 'O que você vê com o violino no queixo, olhando para a esquerda']];
  const boardView = () => (cfg.boardView === 'eye' ? 'eye' : 'above');
  // zoom do violino, guardado para cada visão (100 = normal)
  const ZOOM_MIN = window.innerWidth <= 760 ? 20 : 40; // no mínimo cabe o curso inteiro do arco (no celular o normal já é mais perto)
  const zoomKey = () => (boardView() === 'eye' ? 'boardZoomEye' : 'boardZoom');
  const boardZoom = () => Math.max(ZOOM_MIN, Math.min(180, Number(cfg[zoomKey()]) || 100));
  const zoomSlider = createSlider({
    label: 'Zoom do violino', compact: true, min: ZOOM_MIN, max: 180, step: 10, value: boardZoom(),
    onInput: (v) => { cfg[zoomKey()] = v; paintZoom(); }, onChange: (v) => { cfg[zoomKey()] = v; persist(); paintZoom(); },
  });
  const zoomReset = h('button', { type: 'button', class: 'zoom-reset', title: 'Voltar ao zoom normal', onclick: () => { cfg[zoomKey()] = 100; persist(); paintZoom(); zoomSlider.set(100); } });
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
    btnMic.replaceChildren('🎤', h('span', { class: 'mic-lbl', text: mic.active ? ' Mic ligado' : ' Ligar mic' }));
    btnMic.classList.toggle('active', mic.active);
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
  const nav = createPracticeNav({
    instruments: INSTRUMENT_PROFILES,
    getCfg: () => cfg,
    onInstrument: (id) => { cfg.instr = id; persist(); remount(); }, // outro instrumento: a tela dele abre
    onArea: (id) => { cfg.area = id; persist(); remount(); },
  });
  const modeTabs = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Modo' }, MODES.map(([id, label]) =>
    h('button', { class: 'seg-btn', role: 'tab', 'data-mode': id, onclick: () => update({ songMode: id }) }, label)));
  const chips = h('div', { class: 'info-row' });
  const staff = h('div', { class: 'staff wide paper song-staff' });
  const status = h('div', { class: 'status big', 'aria-live': 'polite' });
  const statusEl = h('div', { class: 'chord-msg' });
  const badge = createTargetBadge();
  const holdFill = h('div', { class: 'hold-fill' });
  const hold = h('div', { class: 'hold-bar', role: 'progressbar', 'aria-label': 'Tempo na nota' }, holdFill);
  const feedback = h('div', { class: 'feedback', 'aria-live': 'polite' });
  const resultBox = h('div', { class: 'result' });
  const btnStart = h('button', { class: 'btn primary', onclick: () => start() });
  const btnStop = h('button', { class: 'btn', onclick: () => stop(), disabled: true }, kbd('■ Parar (Enter)'));
  const btnHear = h('button', { class: 'btn', onclick: () => hearNote() }, '🔊 Ouvir a nota');
  const btnSkip = h('button', { class: 'btn', onclick: () => skip() }, '⏭ Pular');
  const staffOnly = () => cfg.showBoard === false && !cfg.songNames;
  const btnStaff = staffOnlyButton(staffOnly, (v) => {
    const go = () => update(v ? { showBoard: false, songNames: false } : { showBoard: true, songNames: true });
    withStaffTransition(go);
  });
  const btnCfg = iconButton('ajustes', 'Ajustes', () => toggleDrawer(true), { 'aria-haspopup': 'dialog' });
  useHeaderSettings(btnCfg);
  const focus = createFocusMode({ iconOnly: true, onChange: () => setTimeout(() => drawStaff(), 60) });
  const rows = createExerciseRows();
  const quick = rows.el;
  quick.classList.add('keep-first'); // no celular a escolha da música/exercício fica sempre à vista; o resto abre em "Opções"
  const btnQuick = h('button', { class: 'btn quick-toggle', 'aria-expanded': 'false', onclick: () => {
    const open = quick.classList.toggle('open');
    btnQuick.setAttribute('aria-expanded', open);
  } }, '🎼 Opções');
  const bowPills = () => h('div', { class: 'bow-pills', role: 'group', 'aria-label': 'Mostrar o arco' }, BOW_OPTS.map(([key, label, , title]) =>
    h('button', { type: 'button', class: 'btn onoff bow-pill', 'data-bow': key, title, onclick: () => toggleBow(key) }, label)));
  const viewPills = () => h('div', { class: 'seg mini view-pills', role: 'group', 'aria-label': 'Visão do violino' }, VIEWS.map(([id, label, title]) =>
    h('button', { type: 'button', class: 'seg-btn', 'data-view': id, title, onclick: () => setView(id) }, label)));
  const boardHost = h('div', { class: 'graph-host' }, board.el, h('div', { class: 'bow-panel' }, viewPills(), h('div', { class: 'zoom-row' }, zoomReset, zoomSlider.el), bowPills()));
  const legend = h('p', { class: 'bow-legend' },
    h('span', {}, h('b', { class: 'bow-down', text: '⊓' }), ' arco para baixo'), h('span', {}, h('b', { class: 'bow-up', text: 'V' }), ' arco para cima'),
    h('span', { text: 'mais apagado = sugestão' }));
  const staffCard = h('section', { class: 'card staff-card song-card' }, chips, staff, legend, boardHost);
  const liveCard = h('section', { class: 'card live' },
    h('div', { class: 'live-top' }, badge.el, h('div', { class: 'live-info' }, status)),
    hold, feedback, statusEl,
    h('div', { class: 'actions' }, btnStart, h('div', { class: 'actions-sub' }, btnHear, btnSkip, btnStop)),
  );
  const result = h('section', { class: 'card result-card' }, resultBox);
  const drawerBody = h('div', { class: 'drawer-body' });
  const drawer = h('aside', { class: 'drawer card', 'aria-label': 'Ajustes da prática', inert: true },
    h('div', { class: 'drawer-head' }, h('b', { text: 'Ajustes da prática' }), h('button', { class: 'btn', 'aria-label': 'Fechar ajustes', onclick: () => toggleDrawer(false) }, '✕')),
    drawerBody);
  const scrim = h('div', { class: 'scrim', onclick: () => toggleDrawer(false) });
  root.classList.add('wide');
  root.append(
    nav.el,
    createPracticeBar([modeTabs], [micGroup(btnMic, meter.el), createVolumeControl({ iconOnly: true, song: true }).el, focus.btn, btnStaff, rows.btn, btnQuick, btnCfg]),
    quick,
    rows.fab,
    h('div', { class: 'inst-grid song-grid' }, staffCard, h('div', { class: 'inst-side' }, liveCard, result)),
    scrim, drawer, focus.exit,
  );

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
    if (kind === 'ok' || kind === 'warn' || kind === 'err') hit(staff, kind, kind === 'ok' ? 'Certo' : kind === 'warn' ? 'Quase' : 'Errou', staffCard);
  }

  // ---- arco ----------------------------------------------------------------------------------------
  /** liga e desliga na hora, sem parar a música */
  function toggleBow(key) {
    cfg[key] = !BOW_OPTS.find(([k]) => k === key)[2]();
    persist();
    paintBow();
    buildSettings();
  }
  function setView(id) {
    if (id === boardView()) return;
    cfg.boardView = id;
    persist();
    paintBow();
    buildSettings();
  }
  let bowStringOn = null;
  let viewOn = null;
  let camOn = null;
  let zoomOn = null;
  function paintZoom() { if (zoomOn !== boardZoom()) { zoomOn = boardZoom(); board.setViewZoom(zoomOn / 100); paintReset(); } }
  function paintReset() { zoomReset.textContent = `🔍 ${zoomOn}%`; zoomReset.setAttribute('aria-label', `Zoom ${zoomOn}%. Voltar ao normal`); }
  function paintBow() {
    boardHost.classList.toggle('no-bow', !bowShown.string());
    staff.classList.toggle('no-marks', !bowShown.marks());
    legend.hidden = !bowShown.marks();
    const cam = boardView() + (window.innerWidth <= 760 ? 'Near' : ''); // no celular as duas câmeras ficam mais perto
    if (camOn !== cam) { const first = !camOn; camOn = cam; viewOn = boardView(); zoomOn = boardZoom(); zoomSlider.set(zoomOn); paintReset(); board.setView(cam, { animate: !first && !reduceMotion() && !isLite(), zoom: zoomOn / 100 }); boardHost.dataset.view = viewOn; }
    root.querySelectorAll('.view-pills .seg-btn').forEach((b) => { const on = b.dataset.view === viewOn; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    if (bowStringOn !== bowShown.string()) { bowStringOn = bowShown.string(); board.setBowVisible(bowStringOn); }
    root.querySelectorAll('.bow-pill').forEach((b) => { const on = BOW_OPTS.find(([k]) => k === b.dataset.bow)[2](); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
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
  function drawStaff() {
    ctrl = renderSong(staff, song(), { names: cfg.songNames || !!finished, fingers: cfg.songFingers, big: cfg.showBoard === false, details: cfg.songMode === 'timed', bowing: bowPlan() });
    ctrl.setGrades(grades);
    ctrl.setDetails(details);
    ctrl.setActive(activeIdx);
    fitRows();
  }
  /** a janela da pauta mostra linhas inteiras (nunca corta uma no meio): duas, ou mais quando a tela tem altura para elas e o painel de baixo */
  const rowPx = () => {
    const svg = staff.querySelector('svg');
    const vb = svg?.viewBox?.baseVal;
    return svg && vb?.width ? (ctrl.rowH * svg.clientWidth) / vb.width : 0;
  };
  const pageTop = (e) => { let y = 0; for (let n = e; n; n = n.offsetParent) y += n.offsetTop; return y; }; // sem contar a animação de entrada da tela, que desloca tudo por um instante
  const boardMin = () => (boardView() === 'eye' ? 215 : 200); // altura mínima do violino no computador (na visão do violinista os dedos ficam longe: pede mais)
  let rowsShown = 2;
  function fitRows() {
    const px = ctrl ? rowPx() : 0;
    if (!px) { staff.style.removeProperty('max-height'); return; }
    rowsShown = 2;
    if (!narrow()) {
      const side = window.innerWidth > 960; // até 960 px o braço e o painel ficam um sob o outro
      const min = boardMin();
      const board0 = cfg.showBoard === false ? 0 : min;
      const other = side ? (board0 ? board0 + 20 : liveCard.offsetHeight) + 29 : liveCard.offsetHeight + board0 + 80;
      const free = window.innerHeight - pageTop(staff) - other - (legend.hidden ? 0 : legend.offsetHeight + 12);
      rowsShown = Math.max(2, Math.min(5, Math.floor(free / px)));
      // o que sobra de altura vai para o braço
      boardHost.style.setProperty('--fb-h', `${Math.round(Math.max(min, Math.min(300, min + free - px * Math.min(rowsShown, ctrl.rows))))}px`);
    }
    staff.style.maxHeight = ctrl.rows <= rowsShown ? 'none' : `${Math.round(px * rowsShown)}px`;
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

  function drawChips() {
    const s = song();
    const pr = load(PROGRESS_KEY, {})[s.id];
    fill(chips,
      h('span', { class: 'info-chip', text: s.title }),
      h('span', { class: 'info-chip', text: `${s.meter[0]}/${s.meter[1]} · ${tempo()} bpm` }),
      cfg.songRange !== 'all' ? h('span', { class: 'info-chip', text: rangeLabel() }) : null,
      pr ? h('span', { class: 'info-chip', title: `Melhor resultado: ${Math.round(pr.best * 100)}%`, text: `${'★'.repeat(pr.stars)}${'☆'.repeat(3 - pr.stars)}` }) : null,
    );
  }

  function newView() {
    stop(true);
    finished = null;
    grades = {};
    activeIdx = -1;
    resultBox.replaceChildren();
    holdFill.style.width = '0%';
    setFeedback(['', '']);
    drawChips();
    drawStaff();
    resetBoard();
    badge.set();
    status.textContent = {
      listen: `Ouça ${exMode ? 'o exercício' : 'a música'} com acompanhamento. Os dedos e as notas aparecem na pauta e no braço.`,
      follow: 'Guiado: o app espera cada nota e confirma quando estiver afinada. Notas repetidas pedem um novo golpe de arco.',
      timed: 'Tocar junto: o app dá a contagem, toca o acompanhamento e você toca no tempo.',
    }[cfg.songMode];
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
        e.midis.forEach((m) => queue.push({ at, dur: e.beats * b * (e.hand === 'lh' ? 1 : 0.95), run: (t, d) => scheduleFreq(midiHz(m), t, d, { bank: 'piano', gain, kind: 'accomp' }) }));
        const from = e.startBeat - b0 * s.barBeats;
        e.midis.forEach((m) => heard.push({ from, to: from + e.beats, midi: m }));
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
        queue.push({ at, dur: e.beats * b, voice: `v${n}`, run: (t, d) => scheduleFreq(midiHz(e.midi), t, d, { bank: vbank(), gain: 0.3, kind: 'accomp', legato: !!e.legato, voice: `v${n}` }) });
        if (!on.has(n)) continue;
        const from = e.startBeat - b0 * s.barBeats;
        heard.push({ from, to: from + e.beats, midi: e.midi });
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

  // ---- iniciar e parar ------------------------------------------------------------------------------------
  function setRunning(on) {
    if (on && narrow() && quick.classList.contains('open')) { quick.classList.remove('open'); btnQuick.setAttribute('aria-expanded', 'false'); } // celular: as opções fecham ao tocar, para a pauta subir
    btnStart.disabled = on;
    liveCard.classList.toggle('running', on);
    staffCard.classList.toggle('running', on);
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
    run = { mode: 'listen', countStart: perf0, startPerf, startSec: t1, end: startPerf + (rangeBeats() + 0.6) * beatMs(), evs, shown: -1 };
    setRunning(true);
    status.textContent = '';
    board.setConfig({ ahead: 0 });
    const loop = () => {
      if (!run) return;
      const now = performance.now();
      if (now >= run.end) { stop(true); status.textContent = 'Pronto. Agora tente tocar junto!'; setActive(-1); resetBoard(); return; }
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
        board.setTargets([{ t0: -Infinity, t1: Infinity, midi: cur.midi }]);
        badge.set({ name: pitchClassName(cur.midi) && spellMap([cur.pitch]).get(cur.midi), sub: `compasso ${cur.bar + 1}`, state: 'listen', label: '🔊 Ouvindo' });
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  // ---- guiado: espera cada nota ------------------------------------------------------------------------------
  function startFollow() {
    const notes = rangeEvents().filter((e) => !e.rest);
    run = {
      mode: 'follow', notes, i: 0, results: [], hits: 0, mistakes: 0,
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
    r.listenFrom = r.shownAt + (r.i ? 150 : 0);
    r.doneAt = null;
    r.errors = 0;
    r.sawOnset = false;
    const prev = r.i ? r.notes[r.i - 1].midi : null;
    r.needOnset = prev != null && Math.abs(prev - e.midi) < 0.6; // nota repetida: só vale com um novo golpe de arco
    holdFill.style.width = '0%';
    holdFill.classList.remove('in');
    setFeedback(['', r.needOnset ? 'Toque a nota de novo…' : 'Toque a nota…']);
    setActive(e.idx);
    board.setTargets([{ t0: -Infinity, t1: Infinity, midi: e.midi }]);
    badge.set({ name: spellMap([e.pitch]).get(e.midi), sub: `nota ${r.i + 1} de ${r.notes.length} · compasso ${e.bar + 1} · dedo ${e.finger}`, state: 'sing', label: '🎻 Toque' });
  }
  function followFrame(out) {
    const r = run;
    if (r.doneAt || out.t < r.listenFrom) return;
    const e = r.notes[r.i];
    const prev = r.i ? r.notes[r.i - 1].midi : null;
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
    hit(staff, clean ? 'ok' : 'warn', '', staffCard);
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
    clearTimers();
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    holdFill.style.width = '0%';
    finished = { mode: 'follow' };
    setActive(-1);
    drawStaff();
    const n = r.notes.length;
    const score = r.hits / n;
    status.textContent = `${song().title}: ${r.hits} de ${n} notas de primeira`;
    showResult({ score, total: n, hits: r.hits, lines: [`${r.mistakes} tentativa${r.mistakes === 1 ? '' : 's'} errada${r.mistakes === 1 ? '' : 's'} no caminho`] }, 'free');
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
      mode: 'timed', frames: [], evs, onsets: [], piano, guide, recording: !guide && mic.active && mic.startRecording(), countStart: perf0, startPerf, startSec: musicSec, end: startPerf + (rangeBeats() + 0.9) * b, shown: -2, shownFinal: -2,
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
    board.setTargets(run.evs.filter((e) => !e.rest).map((e) => ({ t0: run.startPerf + e.startBeat * b, t1: run.startPerf + (e.startBeat + e.beats) * b, midi: e.midi })));
  }
  /**
   * Andamento novo. Com a música tocando ela não para: segue do ponto em que está, já no novo tempo. O relógio da tomada é refeito
   * em volta do instante da troca, então os tempos já tocados (e as notas que o microfone ouviu neles) ficam no mesmo lugar da pauta.
   */
  function setTempo(v) {
    if (!run) { update({ songTempo: v }); return; }
    const ratio = tempo() / v;
    cfg.songTempo = v;
    persist();
    drawChips();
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
    if (now >= r.end) { finishTimed(); return; }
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
      if (cur) badge.set({ name: spellMap([cur.pitch]).get(cur.midi), sub: `compasso ${cur.bar + 1} · dedo ${cur.finger}`, state: 'sing', label: '🎻 Toque!' });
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
    const ev = evalNow(Infinity);
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    setActive(-1);
    if (!r.recording) { presentTimed(r, ev, { save: true }); return; }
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
  function presentTimed(r, ev, { save, note = null }) {
    finished = { mode: 'timed', ev };
    grades = {};
    ev.results.forEach((x, i) => { if (x) { grades[i] = x.grade; details[i] = { cents: x.cents, ms: x.deltaMs }; } });
    drawStaff();
    status.textContent = `${song().title}: ${Math.round(ev.score * 100)}%`;
    const res = resultOf(r, ev);
    if (note) res.lines.unshift(note);
    if (r.guide) res.lines.push('🎻 Com o violino guia tocando, use fones: pelo alto-falante o microfone ouve o guia como se fosse você.');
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
  function showResult(res, kind, { save = true } = {}) {
    const pct = Math.round(res.score * 100);
    const stars = starsFor(res.score);
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl, h('p', { class: 'score-sub' }, h('b', { text: `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` }), h('br'), h('span', { text: `${res.hits} de ${res.total} notas certas` }))),
      res.cats ? h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado' }, res.cats.filter((c) => c[0] > 0).map((c) => h('span', { class: `seg ${c[1]}`, style: `flex:${c[0]}`, title: `${c[0]} ${c[3]}` }))) : null,
      res.cats ? h('div', { class: 'legend' }, res.cats.filter((c) => c[0] > 0).map((c) => h('span', { class: `lg ${c[1]}` }, h('i', { text: c[2] }), h('b', { text: c[0] }), ` ${c[3]}`))) : null,
      ...(res.lines ?? []).filter(Boolean).map((t) => h('p', { class: 'hint', text: t })),
      res.med != null && Math.abs(res.med) >= 120 ? h('p', { class: 'hint', text: `Você ${res.med > 0 ? 'atrasa' : 'adianta'} cerca de ${Math.round(Math.abs(res.med))} ms: se for sempre assim, calibre a latência em Ajustes.` }) : null,
      h('p', { class: 'hint', text: 'Cores na pauta: verde certa · âmbar fora do tempo · vermelho errada ou sem som. Sob cada nota: ¢ = cents (− baixo, + alto) e ms = tempo (− adiantado, + atrasado).' }),
    );
    celebrate(scoreEl, pct);
    if (save) saveProgress(res, kind);
  }
  /** Guarda o resultado (melhor nota e estrelas da música, sessão para o Progresso). */
  function saveProgress(res, kind) {
    const stars = starsFor(res.score);
    const pr = load(PROGRESS_KEY, {});
    const old = pr[song().id] ?? { best: 0, stars: 0, plays: 0 };
    pr[song().id] = { best: Math.max(old.best, res.score), stars: Math.max(old.stars, stars), plays: old.plays + 1, last: Date.now() };
    save(PROGRESS_KEY, pr);
    drawChips();
    recordSession({
      mode: 'instrument', kind: kind === 'timed' ? 'timed' : 'free', instr: 'violin', score: res.score, total: res.total, hits: res.hits, scale: song().title, pattern: exMode ? 'exercise' : 'song', bpm: tempo(),
    });
  }

  // ---- microfone → tela ----------------------------------------------------------------------------------------------
  function onFrame(out) {
    if (!run) return;
    if (run.mode === 'follow') followFrame(out);
    else if (run.mode === 'timed' && out.onset) run.onsets.push(out.onset);
  }

  // ---- teclado -----------------------------------------------------------------------------------------------------------
  function onKey(e) {
    if (e.key === 'Escape' && settingsOpen) { toggleDrawer(false); return; }
    if (isFormTarget(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'Enter' && !run) start();
    else if (e.key === 'Enter' && run) { e.preventDefault(); stop(); }
    else if (e.key === 'Escape' && run) stop();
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
  /** Trecho livre: "Compassos [de] a [até]". Valores fora da música ou invertidos são ajustados. */
  function rangeField() {
    const n = song().bars;
    const [a, b] = rangeNums();
    const mk = (v, label) => h('input', { type: 'number', class: 'rng-in', min: 1, max: n, value: v, inputmode: 'numeric', 'aria-label': label });
    const from = mk(a, 'Primeiro compasso');
    const to = mk(b, 'Último compasso');
    const apply = (changed) => {
      let x = Math.round(Number(from.value)) || 1;
      let y = Math.round(Number(to.value)) || n;
      x = Math.min(n, Math.max(1, x)); y = Math.min(n, Math.max(1, y));
      if (x > y) { if (changed === from) y = x; else x = y; }
      from.value = x; to.value = y;
      const v = x === 1 && y === n ? 'all' : `${x}-${y}`;
      if (v !== cfg.songRange) update({ songRange: v });
    };
    from.onchange = () => apply(from);
    to.onchange = () => apply(to);
    return h('div', { class: 'field rng', role: 'group', 'aria-label': 'Trecho (compassos)' }, h('span', { text: `Compassos (1 a ${n})` }), h('div', { class: 'rng-row' }, from, h('i', { text: 'a' }), to));
  }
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
  const bowField = () => { const f = field('Visão do violino e arco', h('div', { class: 'bow-opts' }, viewPills(), bowPills())); f.classList.add('bow-field'); return f; };
  function buildQuick() {
    rows.set(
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
      [rangeField(), bowField(),
        field('Violino guia', h('button', {
          type: 'button', class: `btn onoff${guideOn(cfg) ? ' active' : ''}`, 'aria-pressed': String(guideOn(cfg)), text: guideOn(cfg) ? 'Ligado' : 'Desligado',
          onclick: (e) => {
            const on = !guideOn(cfg);
            const b = e.currentTarget;
            b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Ligado' : 'Desligado';
            update({ songGuide: on ? 'on' : 'off' });
          },
        }))],
    );
  }
  const paintQuick = () => { buildQuick(); paintBow(); };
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
      section('🎻', 'Violino e arco', row('Visão do violino', 'De cima: o violino inteiro, deitado. Do violinista: como você vê com o violino no queixo.', segmented(VIEWS, boardView(), setView)), ...[['O arco cruzando a corda que está sendo tocada, perto do cavalete.', 0], ['Um sinal ⊓ ou V em cada golpe, com a cor do sentido; o golpe de agora acende. Desligado, ficam só os sinais escritos na partitura.', 1]].map(([hint, i]) => {
        const [key, label, on] = BOW_OPTS[i];
        return row(label, hint, toggle(on(), () => toggleBow(key)));
      }), h('p', { class: 'hint', text: 'Sem arcada escrita na partitura, a direção é uma sugestão calculada. A quantidade de arco é sempre sugestão: siga o seu professor.' })),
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
    staffCard.classList.toggle('no-board', cfg.showBoard === false);
    btnStaff.paint();
    modeTabs.querySelectorAll('.seg-btn').forEach((b) => {
      const on = b.dataset.mode === cfg.songMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
    btnStart.textContent = kbd({ listen: exMode ? '▶ Ouvir o exercício (Enter)' : '▶ Ouvir a música (Enter)', follow: '▶ Começar (Enter)', timed: '▶ Tocar junto (Enter)' }[cfg.songMode]);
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
  // na primeira abertura os controles de cima ainda podem mudar de altura: refaz a conta de linhas quando a página assenta
  const pageObs = new ResizeObserver(() => { if (!run) fitRows(); });
  pageObs.observe(document.body);

  setInstrument(vbank());
  drawMic();
  paintQuick();
  paintTabs();
  buildSettings();
  newView();

  return () => {
    focus.destroy();
    stop(true);
    meter.destroy();
    nav.destroy();
    audioPanel?.close();
    calib?.close();
    echo?.close();
    mic.stop();
    board.destroy();
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDevChange);
    document.removeEventListener('keydown', onKey);
    resizeObs.disconnect();
    pageObs.disconnect();
    window.removeEventListener('resize', paintBow);
    root.classList.remove('wide');
  };
}
