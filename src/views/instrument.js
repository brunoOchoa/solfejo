// Prática de instrumento (teclado, violino, violão): escalas, terças, quintas e arpejos.
// O microfone escuta o que você toca e valida nota a nota, sem tempo (espera cada nota) ou no tempo do metrônomo.
import { COUNT_BEATS } from '../count.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { withStaffTransition } from '../ui/staffTransition.js';
import { h, field, select, checkbox, isFormTarget } from '../dom.js';
import {
  MAX_ACCIDENTALS, noteName, midiOf, transpose, pitchClassName,
} from '../music/theory.js';
import { SCALE_TYPES, patternOf, PATTERNS, patternsFor, DIRECTIONS, buildExercise } from '../music/scales.js';
import { buildDrill, CAPO_MAX, capoOf, DRILLS, outOfReach, POSITIONS, soundingKey } from '../music/guitar.js';
import {
  INSTRUMENT_PROFILES, NoteDetector, evaluateTimed, centsOff, pairCalibration, summarizeTimed, alignScale,
} from '../music/instrument.js';
import { HoldTracker } from '../music/smooth.js';
import { Mic } from '../music/mic.js';
import {
  getCtx, scheduleClick, scheduleNote, stopAll, setInstrument, outputLatencyMs,
} from '../music/audio.js';
import {
  renderExercise, exerciseRows, MIN_DRAW, movePlayhead, fadePlayhead, clefFor, FIGURES, FIGURE_BEATS, FIGURE_NAME,
} from '../render/exerciseStaff.js';
import { fitStaff } from '../ui/staffZoom.js';
import { createPitchGraph } from '../ui/pitchGraph.js';
import { createFingerboard } from '../ui/fingerboard.js';
import { createGuitarBoard } from '../ui/guitarBoard.js';
import { createGuitarView, GUITAR_VIEW_HINT, GUITAR_VIEW_LIST } from '../ui/guitarView.js';
import { createViolinView, VIEWS, VIEW_HINT } from '../ui/violinView.js';
import { planBowing, bowPose } from '../music/bowing.js';
import { placeNote } from '../music/fingering.js';
import { spellMap } from '../music/fingering.js';
import { createTargetBadge, createDots } from '../ui/targetBadge.js';
import { createLoopReport, loopSession } from '../ui/loopReport.js';
import { load, save, recordSession } from '../storage.js';
import { swap } from '../ui/motion.js';
import { hit } from '../ui/fx.js';
import { awakeSupported, awakeEnabled, setAwakeEnabled } from '../ui/wake.js';
import { instrumentField } from './singShared.js';
import {
  migrateTonic, pickKeyN, resolveTonic, tonicOptions,
} from '../music/tonic.js';
import { createVolumeControl } from '../ui/volume.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createMicMeter } from '../ui/micMeter.js';
import { openAudioPanel } from '../ui/audioPanel.js';
import { openEchoCalibration } from '../ui/echoCalibration.js';
import { activeProfile, practiceNotice, saveProfile, calStats, extraTolerance, clickLeak, leakText } from '../music/audioProfile.js';
import { mountChords, wantsChords, CHORD_DEFAULTS } from './chordPractice.js';
import { mountSong, SONG_DEFAULTS } from './songPractice.js';
import { createPracticeStage, iconButton, narrow, staffOnlyButton } from '../ui/practiceStage.js';
import { labelled, setLabel, setMicLabel } from '../ui/stage.js';
import {
  clampRange, createLoopSummary, createRangeField, hasNext, loopField, loopTotal, passLabel, rangeText,
} from '../ui/loopPractice.js';

const DEFAULTS = {
  instr: 'piano', mode: 'free', type: 'major', pattern: 'scale', direction: 'up', octaves: 1,
  key: '0', maxAcc: 0, reg: { piano: 4, violin: 3, guitar: 4 }, regVer: 3, showScale: true,
  tol: 40, anyOctave: false, names: true, showBoard: true,
  bpm: 60, figure: 'q', position: '1', click: true, clickSub: true, tonicRef: true, rigor: 'normal', offset: 0,
  ...CHORD_DEFAULTS,
  ...SONG_DEFAULTS,
};

// nota certa, mas fora da tolerância de afinação (menos de 1 semitom de erro)
const closeMiss = (r) => r.cents != null && Math.abs(r.cents) < 100;
const sgnC = (c) => `${c > 0 ? '+' : '−'}${Math.abs(Math.round(c))}`;
/** Texto curto sob cada nota da pauta: acerto + desvio de tempo em ms. */
/** Cor da nota na pauta: nota certa mas desafinada ('tune') tem cor própria, distinta de "outra nota". */
const gradeOf = (x) => (x ? (x.grade === 'wrong' && closeMiss(x) ? 'tune' : x.grade) : null);
const resultLabel = (x, dense = false) => {
  if (!x) return null;
  const ms = x.deltaMs == null ? '' : `${x.deltaMs > 0 ? '+' : x.deltaMs < 0 ? '−' : '±'}${Math.abs(Math.round(x.deltaMs))}${dense ? '' : 'ms'}`;
  if (x.grade === 'none') return '✗ —';
  if (x.grade === 'wrong') return closeMiss(x) ? `≈ ${x.cents > 0 ? '+' : '−'}${Math.abs(Math.round(x.cents))}¢` : `✗ ${pitchClassName(x.played)}`;
  return `${x.grade === 'ok' ? '~' : '✓'} ${ms}`;
};
/** Rótulo sob a nota no modo sem tempo: acertou de primeira (com o tempo gasto), errou antes de acertar ou pulou. */
const freeLabel = (it) => {
  if (!it) return null;
  if (it.skipped) return '✗ pulou';
  const secs = `${(it.ms / 1000).toFixed(1).replace('.', ',')}s`;
  return it.errors ? `~ ${it.errors}× ${secs}` : `✓ ${secs}`;
};
const round5 = (x) => Math.round(x / 5) * 5;
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Número do resultado sobe até o valor final; 100% ganha um "pop" de comemoração. */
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

/** Reinicia uma animação CSS curta (classe) no elemento. */
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

const REG_VER = 3; // sobe quando o registro padrão de algum instrumento mudar

/** Violino pratica notas; violão e teclado praticam acordes (ou notas soltas, se o aluno preferir). Troca de tela sem recarregar. */
export function mountInstrument(root) {
  let off = null;
  let at = null; // posição da tela atual (instrumento e área), para animar de que lado a nova chega
  const posOf = (cfg) => {
    const instrs = Object.keys(INSTRUMENT_PROFILES);
    const area = cfg.instr === 'violin' ? { songs: 1, exercises: 2 }[cfg.area] ?? 0 : (cfg.content === 'notes' ? 1 : 0);
    return Math.max(0, instrs.indexOf(cfg.instr)) * 10 + area;
  };
  const build = () => {
    off?.();
    root.replaceChildren();
    const cfg = load('cfg.instrument', DEFAULTS);
    if (cfg.instr === 'violin' && (cfg.area === 'songs' || cfg.area === 'exercises')) off = mountSong(root, { defaults: DEFAULTS, remount: go }); // músicas (só violino)
    else off = wantsChords(cfg) ? mountChords(root, { defaults: DEFAULTS, remount: go }) : mountNotes(root, { remount: go });
  };
  // troca de instrumento ou de área: mesma animação da troca de abas; o submenu flutuante fica no lugar
  function go() {
    const next = posOf(load('cfg.instrument', DEFAULTS));
    const dir = at == null ? 0 : Math.sign(next - at);
    const first = at == null;
    at = next;
    if (first) build();
    else swap(root, dir, build);
  }
  go();
  return () => { off?.(); off = null; };
}

function mountNotes(root, { remount }) {
  const cfg = load('cfg.instrument', DEFAULTS);
  const persist = () => save('cfg.instrument', cfg);
  if (cfg.mode === 'ear') { cfg.mode = 'free'; persist(); } // o antigo modo "No ouvido" foi removido
  if (migrateTonic(cfg)) persist(); // a tonalidade passou a ser a tônica (Sol + menor = Sol menor), não a armadura
  if (!INSTRUMENT_PROFILES[cfg.instr]) cfg.instr = 'piano';
  // violino: escalas começam na corda Sol solta. A versão precisa ser lida do que está GRAVADO: o load() preenche campos
  // ausentes com os padrões, então cfg.regVer sempre parecia atualizado e quem tinha configuração antiga ficava no registro errado.
  const stored = load('cfg.instrument', null);
  if (!stored || stored.regVer !== REG_VER) {
    cfg.reg = { ...DEFAULTS.reg, ...(cfg.reg || {}), violin: 3 };
    cfg.regVer = REG_VER;
    persist();
  }
  const prof = () => INSTRUMENT_PROFILES[cfg.instr];
  const guitar = cfg.instr === 'guitar'; // trocar de instrumento refaz a tela
  const strings = cfg.instr !== 'piano'; // violino e violão: o instrumento em 3D no lugar do gráfico de afinação
  const capo = () => capoOf(cfg);

  let ex = null; // exercício atual
  let run = null; // execução em andamento
  let finished = null; // avaliação do último exercício
  let raf = 0;
  let timers = [];
  let settingsOpen = false;
  let lastFeedback = '';

  // ---- microfone e detecção -------------------------------------------------------------
  // No violino o braço do instrumento substitui o gráfico de afinação; os dois recebem os mesmos dados
  // e só um fica visível (applyGraphView).
  const gPitch = createPitchGraph({ height: 140 });
  const gBoard = guitar ? createGuitarBoard() : createFingerboard({ position: cfg.position });
  const both = [gPitch, gBoard];
  const violin = (guitar ? createGuitarView : createViolinView)({ board: gBoard, cfg, persist, onChange: () => { paintViolin(); buildSettings(); }, onLayout: () => fitBoard() });
  const graph = {
    el: h('div', { class: 'graph-host' }, gPitch.el, violin.panel, gBoard.el, violin.cameraBox),
    push: (x) => both.forEach((g) => g.push(x)),
    setTargets: (x, next) => both.forEach((g) => g.setTargets(x, next)),
    setConfig: (x) => both.forEach((g) => g.setConfig(x)),
    setMarkers: (x) => both.forEach((g) => g.setMarkers(x)),
    setMessage: (x) => both.forEach((g) => g.setMessage(x)),
    setHeight: (x) => gPitch.setHeight(x),
    setNext: (x) => gBoard.setNext(x),
    setScale: (x) => gBoard.setScale(x),
    setNames: (x) => gBoard.setNames(x),
    resetView: () => gBoard.resetView(),
    freeze: () => both.forEach((g) => g.freeze()),
    unfreeze: () => both.forEach((g) => g.unfreeze()),
    reset: () => both.forEach((g) => g.reset()),
    destroy: () => both.forEach((g) => g.destroy()),
  };
  function applyGraphView() {
    const board = strings;
    gBoard.el.hidden = !board;
    gPitch.el.hidden = board;
    violin.panel.hidden = !board;
    if (!board) violin.cameraBox.hidden = true;
    gBoard.setConfig({ position: cfg.position });
  }
  applyGraphView();
  const detector = new NoteDetector();
  /**
   * Notas que a partitura espera na hora t (ajuda da partitura no detector): no guiado, a da vez (menos enquanto o app toca a
   * nota de referência); no tempo, a da fatia atual e a próxima. Nos outros modos, nenhuma.
   */
  function expectNow(t) {
    const r = run;
    if (!r || !ex) return null;
    if (r.mode === 'free') return performance.now() < (r.hearUntil ?? 0) ? null : [ex.targets[r.i]];
    if (r.mode === 'timed') {
      const i = Math.max(0, Math.floor((t - cfg.offset - r.startPerf) / r.slot));
      return ex.targets.slice(i, i + 2);
    }
    return null;
  }
  /** com capotraste, o que o microfone ouve é contado a partir dele: a mesma linguagem da pauta e das casas */
  const fromCapo = (f) => {
    const n = capo();
    if (!n) return f;
    const k = 2 ** (-n / 12);
    return { ...f, freq: f.freq && f.freq * k, hints: f.hints?.map((x) => ({ ...x, freq: x.freq * k, midi: x.midi - n, want: x.want - n })) };
  };
  const mic = new Mic((heardFrame) => {
    const frame = fromCapo(heardFrame);
    mic.setExpect(expectNow(frame.t)?.map((m) => m + capo()));
    const out = detector.update(frame);
    // com metrônomo o gráfico usa a altura crua e já compensa a latência: o que você vê é o que é avaliado
    const rawView = run && run.mode !== 'free';
    const timedView = run?.mode === 'timed'; // só o modo com metrônomo desloca o gráfico pela latência
    if (run?.mode === 'calib' && out.shown != null) run.lastVoiced = performance.now();
    graph.push({ t: out.t - (timedView ? cfg.offset : 0), midi: rawView ? out.shown : out.midi });
    onFrame(out);
  }, prof().mic, { fast: true });

  async function ensureMic() {
    if (!mic.active) {
      try {
        mic.detect = prof().mic;
        await mic.start();
        graph.setMessage('');
        syncProfile();
      } catch (err) {
        const why = err.name === 'NotSupportedError'
          ? 'Este navegador não permite microfone (use HTTPS ou localhost).'
          : 'Microfone bloqueado. Permita o acesso no ícone de cadeado da barra de endereço e tente de novo.';
        graph.setMessage(why);
        if (strings) setFeedback(['err', why]); // o violino não tem o gráfico, onde a mensagem aparece
        drawMicButton();
        return false;
      }
    }
    drawMicButton();
    return true;
  }

  // ---- áudio: perfil do aparelho (entrada + saída), medidor e painel -----------------------------
  let profile = null;
  let audioPanel = null;
  const meter = createMicMeter(mic, { onClick: () => openAudio(), expectSound: () => !!run && run.mode !== 'calib' && run.mode !== 'listen' });
  async function syncProfile() {
    profile = await activeProfile(mic);
    const saved = profile.saved;
    if (saved && saved.offset !== cfg.offset) { cfg.offset = saved.offset; persist(); buildSettings(); paintTabs(); } // cada aparelho com a sua latência
    meter.setNotice(practiceNotice(profile));
    if (mic.fellBack) graph.setMessage('A entrada escolhida não está disponível: usando a padrão do sistema.');
  }
  mic.onEnded = () => { drawMicButton(); meter.setNotice(''); graph.setMessage('O microfone foi desconectado. Ligue de novo.'); };
  const onDevChange = () => { if (mic.active) syncProfile(); };
  navigator.mediaDevices?.addEventListener?.('devicechange', onDevChange);
  function openAudio() {
    audioPanel = openAudioPanel({
      mic, ensureMic, host: root, getProfile: () => profile,
      restartMic: async () => { mic.stop(); detector.reset(); graph.reset(); await ensureMic(); },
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

  const btnMic = h('button', { class: 'btn', onclick: async () => {
    if (mic.active) {
      mic.stop();
      detector.reset();
      graph.reset();
      drawMicButton();
    } else {
      await ensureMic();
    }
  } });
  function drawMicButton() {
    setMicLabel(btnMic, mic.active);
    graph.el.classList.toggle('mic-off', strings && !mic.active); // sem microfone não há leitura de afinação para mostrar
    idleOpen();
  }

  // ---- elementos da tela -----------------------------------------------------------------
  const chips = h('div', { class: 'info-row' });
  const status = h('div', { class: 'status big', 'aria-live': 'polite' });
  const badge = createTargetBadge();
  const dots = createDots();
  const staff = h('div', { class: 'staff wide paper' });
  const holdFill = h('div', { class: 'hold-fill' });
  const hold = h('div', { class: 'hold-bar', role: 'progressbar', 'aria-label': 'Tempo na nota' }, holdFill);
  const feedback = h('div', { class: 'feedback', 'aria-live': 'polite' });
  const resultBox = h('div', { class: 'result' });
  const btnStart = h('button', { class: 'btn primary', onclick: () => start() });
  const btnListen = labelled(h('button', { class: 'btn', onclick: () => listen() }), '🔊 Ouvir');
  const btnSkip = labelled(h('button', { class: 'btn', onclick: () => skip() }), '⏭ Pular');
  const btnStop = labelled(h('button', { class: 'btn act-stop', onclick: () => (run?.mode === 'open' ? finishOpen(true) : halt()), disabled: true }), '■ Parar (Enter)');
  const btnNew = labelled(h('button', { class: 'btn', onclick: () => newExercise() }), '↻ Novo');
  const btnCfg = iconButton('ajustes', 'Ajustes', () => toggleDrawer(true), { 'aria-haspopup': 'dialog' });
  useHeaderSettings(btnCfg);
  const staffOnly = () => cfg.showBoard === false && !cfg.names;
  const btnStaff = staffOnlyButton(staffOnly, (v) => withStaffTransition(() => update(v ? { showBoard: false, names: false } : { showBoard: true, names: true }, false)));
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
    onArea: (id) => { if (cfg.instr === 'violin') { cfg.area = id; persist(); remount(); } else update({ content: id }); },
    modes: [['free', 'Guiado'], ['open', 'Livre'], ['timed', 'Metrônomo']],
    getMode: () => cfg.mode,
    onMode: (id) => update({ mode: id }),
    live: [badge.el, dots.el, hold, feedback, status],
    actions: [btnStart, btnStop, btnListen, btnSkip, btnNew],
    mic: btnMic,
    meter: meter.el,
    volume: createVolumeControl().el,
    staffOnly: btnStaff,
    main: [chips, staff, graph.el, violin.strip].filter(Boolean),
    resultBox,
    onRoom: () => fitBoard({ force: true }),
    cls: guitar ? 'vs gt' : strings ? 'vs' : 'ns',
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
  const slotMs = () => bMs() * FIGURE_BEATS[cfg.figure];
  const instrIcon = () => prof().icon;
  const nameOf = (i) => (cfg.names || finished ? noteName(ex.notes[i]) : '?');
  const sounding = (p) => { const s = transpose(p, prof().transposeOct); return capo() ? { ...s, acc: s.acc + capo() } : s; }; // o capotraste sobe meio tom por casa

  function setFeedback([kind, text]) {
    const key = `${kind}|${text}`;
    if (key === lastFeedback) return;
    lastFeedback = key;
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
    if (kind === 'ok' || kind === 'err') replay(feedback, 'bump');
    if (kind === 'ok' || kind === 'warn' || kind === 'err') hit(staff, kind, kind === 'ok' ? 'Certo' : kind === 'warn' ? 'Quase' : 'Errou', ps.card);
  }

  // ---- violino em 3D: visão, câmera e arco -------------------------------------------------
  function paintViolin() {
    if (!strings) return;
    violin.paint();
    fitBoard();
  }
  /** no computador, a altura que sobra na janela vai para o violino */
  let lastFollow = -1;
  let lastDraw = {};
  let zoom = 1; // notas maiores com os controles ocultos (fitStaff)
  function fitBoard({ force = false } = {}) {
    if ((run && !force) || !ex) return;
    const names = cfg.names || !!finished;
    const figure = cfg.mode === 'timed' ? cfg.figure : 'q';
    const box = staff.querySelector('svg')?.viewBox.baseVal;
    if (!box?.width || !staff.clientWidth) return;
    const layout = (z, w = staff.clientWidth) => { const n = exerciseRows(ex.notes.length, figure, Math.max(MIN_DRAW[figure], Math.min(w, 1400) / z), names); return { rows: n, perRow: n }; };
    const drawn = exerciseRows(ex.notes.length, figure, box.width, names);
    const line = ((box.height - 20) / drawn) * (staff.clientWidth / Math.max(MIN_DRAW[figure], Math.min(staff.clientWidth, 1400))); // uma linha sem zoom
    const bow = strings;
    const { room, violinH, min } = violin.room(ps, bow ? { on: !graph.el.hidden } : { on: false, others: chips.offsetHeight + (graph.el.offsetHeight || 0) + 24 });
    const free = room - 26; // 26: a folga embaixo do desenho
    const full = layout(1, staff.clientWidth - ps.railGain()).rows;
    const graded = line + (cfg.names && !lastDraw.labels ? 16 : 0); // com a linha do resultado sob cada nota, que aparece ao tocar
    const row = guitar ? graded : line;
    const fit = Math.max(1, Math.floor((free - min) / row));
    const fb = violinH(free - row * Math.min(fit, full)); // com a conta feita na largura com os controles à vista, o violino não muda quando eles somem
    const least = !guitar && narrow() && full > 1 && 2 * line <= free - fb + ps.scrollRoom() ? 2 : 1; // no celular a página pode subir: duas linhas da pauta valem mais que o cabeçalho
    const space = Math.max(120, free - fb, least * line + 26);
    const got = fitStaff({ free: space, line: graded, layout, least });
    staff.style.maxHeight = layout(got.zoom).rows <= got.shown ? 'none' : `${Math.round(space)}px`;
    staff.classList.toggle('roomy', layout(got.zoom).rows <= got.shown);
    setZoom(narrow() ? 1 : got.zoom); // no celular a pauta já ocupa a largura toda
  }
  function setZoom(z) { if (z !== zoom) { zoom = z; draw(lastDraw); } }
  let bowKey = '';
  let bowEvents = [];
  let bowing = null;
  /** arcadas da escala: um golpe por nota, alternando para baixo e para cima; a corda é a da digitação mostrada */
  function bowPlan() {
    const beats = cfg.mode === 'timed' || run?.mode === 'listen' ? FIGURE_BEATS[cfg.figure] : 1;
    const key = [ex.targets.join(), cfg.position, beats].join('|');
    if (key !== bowKey) {
      bowKey = key;
      bowEvents = ex.targets.map((m, idx) => ({ idx, startBeat: idx * beats, beats, string: placeNote(m, cfg.position, { flat: noteName(ex.notes[idx]).includes('♭') })?.string ?? 0 }));
      bowing = planBowing(bowEvents, 4);
    }
    return bowing;
  }
  /** Arco na nota i, com a fração (0–1) já tocada dela; sem fração, fica parado na corda, pronto para o golpe. */
  function moveBow(i, frac = null) {
    if (cfg.instr !== 'violin' || !ex?.targets[i]) return;
    const plan = bowPlan();
    const e = bowEvents[i];
    const still = frac == null;
    const beat = e.startBeat + Math.max(0, Math.min(1, frac ?? 0)) * e.beats;
    const pose = bowPose(plan, bowEvents, beat, { still });
    if (pose) gBoard.setBow({ ...pose, beat, still });
  }

  // ---- exercício -------------------------------------------------------------------------
  function newExercise() {
    stop(true);
    const keyN = pickKeyN(cfg);
    const p = prof();
    const octave = cfg.reg[cfg.instr] ?? p.defOct;
    const make = (oct) => buildExercise({
      keyN, type: cfg.type, pattern: cfg.pattern, direction: cfg.direction, octaves: cfg.octaves, octave: oct, range: [p.lo, p.hi],
    });
    if (guitar && DRILLS[cfg.pattern]) ex = buildDrill(cfg.pattern, { pos: region(), direction: cfg.direction });
    else if (guitar && region()) { // numa região do braço vale a oitava que cabe na mão parada
      const far = (e) => outOfReach(e.notes.map((n) => midiOf(n) - 12), region());
      ex = p.octaves.map(make).reduce((a, b) => (far(b) < far(a) ? b : a));
    } else ex = make(octave);
    ex.clef = clefFor(ex.notes, cfg.instr === 'piano');
    staff.scrollTop = 0;
    lastFollow = -1;
    cutToRange();
    ex.targets = ex.notes.map((n) => midiOf(n) + 12 * p.transposeOct);
    if (guitar) {
      gBoard.setPlaces(region(), ex.spots ?? null);
      ex.tab = ex.targets.map((m) => gBoard.place(m));
      const at = ex.tab.map((t) => t.fret);
      violin.paint([gBoard.setCapo(capo()), gBoard.look(Math.min(...at), Math.max(...at, 4))].some(Boolean)); // casas à vista: as deste exercício
    }
    finished = null;
    resultBox.replaceChildren();
    graph.setTargets([]);
    graph.setConfig({
      fold: cfg.anyOctave, back: 4000, ahead: 0, tolCents: cfg.tol, nearest: false, maxSamples: 400,
    });
    graph.unfreeze();
    graph.resetView(); // o braço volta ao zoom inicial e se ajusta às notas do novo exercício
    graph.setMarkers([]);
    applyScaleView();
    graph.setHeight(140);
    if (cfg.mode === 'open') setOpenGraph();
    holdFill.style.width = '0%';
    setFeedback(['', '']);
    drawChips();
    draw();
    paintViolin();
    moveBow(0);
    status.textContent = '';
    ps.setIntro({
      free: 'Toque a primeira nota: o app espera cada nota e confirma quando estiver certa.',
      open: 'Prática livre: toque a escala do seu jeito, sem metrônomo e sem pressa. No fim você vê o que acertou.',
      timed: 'O app toca a tônica, dá a contagem (1, 2, 3) e você toca uma nota por pulso.',
    }[cfg.mode]);
    armedAt = performance.now() + 600;
    idleOpen();
  }

  const region = () => (POSITIONS.some(([f]) => f === cfg.guitarPos) ? cfg.guitarPos : 0);

  /** Trecho: só os compassos escolhidos ficam no exercício (na pauta, no som e na avaliação). A escolha vale enquanto a escala tiver o mesmo tamanho. */
  function cutToRange() {
    const per = Math.round(4 / FIGURE_BEATS[cfg.mode === 'timed' ? cfg.figure : 'q']);
    ex.bars = Math.ceil(ex.notes.length / per);
    const r = cfg.scaleRange;
    ex.range = r && r.bars === ex.bars ? clampRange(r.from, r.to, ex.bars) : [1, ex.bars];
    ex.notes = ex.notes.slice((ex.range[0] - 1) * per, ex.range[1] * per);
    paintLoop();
  }
  const ranged = () => ex.range[0] > 1 || ex.range[1] < ex.bars;

  /** Guiado e metrônomo: a escala toda (posição e dedos de cada nota) fica no braço; a nota da vez pulsa. */
  function applyScaleView() {
    graph.setNames(ex ? spellMap(ex.notes) : new Map()); // os nomes no braço seguem a pauta (Si♭, não Lá♯)
    graph.setScale(ex && cfg.showScale && cfg.mode !== 'open' ? [...new Set(ex.targets)] : []);
  }

  function drawChips() {
    const n = ex.notes.length;
    chips.replaceChildren(...[
      h('span', { class: 'info-chip', text: ex.name }),
      h('span', { class: 'info-chip', text: (DRILLS[cfg.pattern] ?? PATTERNS[patternOf(cfg.pattern, cfg.type)]).label.replace(' (grau a grau)', '') }),
      ranged() ? h('span', { class: 'info-chip', text: rangeText(...ex.range) }) : null,
      h('span', { class: 'info-chip', text: `${n} notas` }),
      cfg.mode === 'open' ? h('span', { class: 'info-chip', text: 'prática livre' }) : null,
      cfg.mode === 'timed' ? h('span', { class: 'info-chip', text: `${cfg.bpm} bpm · ${FIGURE_NAME[cfg.figure]}` }) : null,
      cfg.mode === 'timed' && slotMs() < 220 ? h('span', { class: 'info-chip warn-chip', title: 'Notas muito curtas: o microfone pode não separá-las bem', text: '⚠ muito rápido' }) : null,
    ].filter(Boolean));
  }

  function draw(opts = {}) {
    if (!ex) return;
    lastDraw = opts;
    // redesenhar esvazia a pauta e o navegador zera a rolagem: guarda e devolve a posição, senão ela "pula" a cada nota
    // e segura a altura dela: vazia, a página encolhia e voltava ao topo (no celular, o painel cobria o violino)
    const keep = staff.scrollTop;
    staff.style.minHeight = `${staff.offsetHeight}px`;
    renderExercise(staff, {
      notes: ex.notes, keyN: ex.keyN, clef: ex.clef, figure: cfg.mode === 'timed' ? cfg.figure : 'q',
      names: cfg.names || !!finished, big: strings && cfg.showBoard === false, zoom, grades: opts.grades || null, active: opts.active ?? -1, labels: opts.labels || null,
      firstBar: ex.range[0] - 1, repeat: loopTotal(cfg) > 1, tab: guitar && cfg.tab !== false ? ex.tab : null, octave: guitar,
    });
    staff.style.minHeight = '';
    staff.scrollTop = keep;
    const a = opts.active ?? -1;
    if (a < 0) lastFollow = -1;
    else if (a !== lastFollow) { lastFollow = a; followActive(); } // só ao mudar de nota
  }

  /** Pauta longa rola dentro do próprio quadro (o braço fica sempre à vista): leva a nota atual para o meio dela, sem animação. */
  function followActive() {
    const el = staff.querySelector('.playhead .ph-bar');
    if (!el || staff.scrollHeight <= staff.clientHeight + 2) return;
    const sr = staff.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.top >= sr.top + 8 && er.bottom <= sr.bottom - 8) return; // já está à vista: não mexe
    staff.scrollTop += (er.top - sr.top) - (staff.clientHeight - er.height) / 2;
  }

  /** Opções de desenho da pauta com o resultado do último exercício (cores + rótulos). */
  function finishedOpts() {
    if (finished?.marks) return finished.marks; // repetição: o resumo ou a volta escolhida
    if (finished?.ev) {
      const dense = cfg.figure === '8' || cfg.figure === '16';
      return { grades: finished.ev.results.map(gradeOf), labels: finished.ev.results.map((x) => resultLabel(x, dense)) };
    }
    if (finished?.al) return { grades: finished.al.results.map((x) => OPEN_GRADE[x.status]), labels: finished.al.results.map(openLabel) };
    if (finished?.items) return { grades: finished.items.map((x) => x.grade), labels: finished.items.map(freeLabel) };
    return {};
  }

  function setRunning(on) {
    btnStart.disabled = on;
    ps.setRunning(on);
    
    btnNew.disabled = on;
    btnStop.disabled = !on;
    btnSkip.hidden = !(on && run?.mode === 'free');
    btnListen.disabled = on && run?.mode !== 'free';
  }

  // ---- voltas (repetir) ------------------------------------------------------------------
  const passSub = () => { const t = run && passLabel(cfg, run.pass ?? 1); return t ? ` · ${t}` : ''; };
  const asMap = (grades) => Object.fromEntries(grades.map((g, i) => [i, g]));
  /** resultado de uma repetição: todas as voltas juntas. Cada volta traz score, grades e labels (um por nota). */
  function presentLoop(passes, kind, words, extra = []) {
    finished = { mode: kind };
    const per = ex.notes.length / (ex.range[1] - ex.range[0] + 1);
    const notes = ex.notes.map((p, i) => ({ idx: i, name: noteName(p), bar: ex.range[0] + Math.floor(i / per + 1e-9) }));
    const report = createLoopReport({
      passes: passes.map((p) => ({ score: p.score, grades: asMap(p.grades) })), notes, words, extra: extra.filter(Boolean),
      show(k, rates) {
        const sign = { perfect: '✓', ok: '~', wrong: '✗' };
        finished.marks = k == null
          ? { grades: rates.map((r) => r.grade), labels: rates.map((r) => `${sign[r.grade]} ${r.hits}/${r.of}`) }
          : { grades: passes[k].grades, labels: passes[k].labels };
        draw(finished.marks);
      },
    });
    resultBox.replaceChildren(...report.el);
    report.open();
    status.textContent = `${ex.name}: ${report.pct}% em ${passes.length} voltas`;
    celebrate(report.scoreEl, report.pct);
    recordSession({
      mode: 'instrument', kind, instr: cfg.instr, ...loopSession(passes, notes.length), scale: ex.name, pattern: cfg.pattern, ...(kind === 'timed' ? { bpm: cfg.bpm, figure: cfg.figure } : {}),
    });
  }
  /** Parar no meio de uma repetição: as voltas completas valem; a que ficou pela metade é descartada. */
  function halt() {
    const r = run;
    if (r?.closing) closePass(r);
    if (!r?.passes?.length) { stop(); return; }
    stop(true);
    if (r.mode === 'free') presentFree(r.passes); else presentTimed(r.passes);
  }

  // ---- começar / parar -------------------------------------------------------------------
  async function start() {
    if (run) return;
    if (!(await ensureMic())) return;
    if (cfg.mode === 'free') startFree();
    else if (cfg.mode === 'open') startOpen();
    else startTimed('timed');
  }

  function stop(silent = false) {
    cancelAnimationFrame(raf);
    clearTimers();
    stopAll();
    if (run?.timer) clearInterval(run.timer);
    run = null;
    armedAt = performance.now() + 800; // evita reiniciar sozinho com o resto do som
    holdFill.style.width = '0%';
    setRunning(false);
    graph.setTargets([]);
    if (cfg.mode === 'open' && ex) setOpenGraph();
    badge.set();
    dots.clear();
    setFeedback(['', '']);
    if (!silent) {
      status.textContent = 'Parado.';
      draw();
    }
  }

  function listen() {
    if (run?.mode === 'free') {
      stopAll();
      scheduleNote(sounding(ex.notes[run.i]), getCtx().currentTime + 0.03, 1.2);
      run.hearUntil = performance.now() + 1500; // a nota do alto-falante não pode ganhar a ajuda da partitura
      return;
    }
    if (!run) {
      if (cfg.mode === 'open') listenOpen();
      else startTimed('listen');
    }
  }

  // ---- sem tempo: espera cada nota -------------------------------------------------------
  function startFree() {
    finished = null;
    resultBox.replaceChildren();
    run = { mode: 'free', i: 0, marks: [], items: [], ms: 0, hits: 0, mistakes: 0, pass: 1, passes: [] };
    detector.reset();
    setRunning(true);
    status.textContent = '';
    showTarget();
  }

  function showTarget() {
    const r = run;
    if (!r) return;
    r.tracker = new HoldTracker({ tolCents: cfg.tol, holdMs: 180, graceMs: 200 });
    r.shownAt = performance.now();
    r.listenFrom = r.shownAt + (r.i || r.pass > 1 ? 150 : 0);
    r.needOnset = r.i === 0 && r.pass > 1 && Math.abs(ex.targets.at(-1) - ex.targets[0]) < 0.6; // volta nova na mesma nota em que a outra acabou: só com um novo ataque
    r.doneAt = null;
    r.errors = 0;
    r.wrong = null;
    holdFill.style.width = '0%';
    holdFill.classList.remove('in');
    setFeedback(['', 'Toque a nota…']);
    graph.reset();
    graph.setConfig({ fold: cfg.anyOctave, back: 5000, ahead: 0, tolCents: cfg.tol });
    graph.setTargets([{ t0: -Infinity, t1: Infinity, midi: ex.targets[r.i] }], ex.targets[r.i + 1] ?? (hasNext(cfg, r.pass) ? ex.targets[0] : null));
    moveBow(r.i);
    dots.set(ex.notes.length, r.marks, r.i);
    badge.set({
      name: nameOf(r.i), sub: `nota ${r.i + 1} de ${ex.notes.length} · ${ex.name}${passSub()}`, state: 'sing', label: `${instrIcon()} Toque`,
    });
    draw({ grades: r.items.map((x) => x.grade), active: r.i, labels: r.items.map(freeLabel) });
  }

  function describe(out, target, prevTarget) {
    if (out.midi == null) return ['', 'Toque a nota…'];
    if (prevTarget != null && Math.abs(centsOff(out.midi, prevTarget, cfg.anyOctave)) <= 60 && performance.now() - run.shownAt < 1200) {
      return ['', 'Toque a próxima nota…'];
    }
    const c = centsOff(out.midi, target, cfg.anyOctave);
    const rc = Math.round(c);
    if (Math.abs(c) <= cfg.tol) return ['ok', `Afinado (${rc > 0 ? '+' : ''}${rc} cents) — segure…`];
    if (Math.abs(c) > 100) return ['err', `Você tocou ${pitchClassName(out.midi)} — procure ${noteName(ex.notes[run.i])}`];
    return ['warn', c > 0 ? `Um pouco alto (+${rc} cents) ↓` : `Um pouco baixo (${rc} cents) ↑`];
  }

  function freeFrame(out) {
    const r = run;
    if (r.doneAt || out.t < r.listenFrom) return;
    const target = ex.targets[r.i];
    const prevTarget = r.i > 0 ? ex.targets[r.i - 1] : r.pass > 1 ? ex.targets.at(-1) : null;
    if (r.needOnset) {
      if (!(out.onset && out.onset.t >= r.shownAt + 60)) { setFeedback(['', 'Toque a nota de novo…']); return; }
      r.needOnset = false;
    }
    const cents = out.midi == null ? null : centsOff(out.midi, target, cfg.anyOctave);
    const tr = r.tracker.update(out.t, cents);
    holdFill.style.width = `${Math.round(tr.progress * 100)}%`;
    holdFill.classList.toggle('in', tr.inTol);
    if (tr.done) { freeSuccess(); return; }

    if (out.onset && out.onset.t >= r.shownAt + 250) {
      const oc = centsOff(out.onset.midi, target, cfg.anyOctave);
      const ringing = prevTarget != null && Math.abs(centsOff(out.onset.midi, prevTarget, cfg.anyOctave)) <= 60;
      if (Math.abs(oc) > 60 && !ringing) {
        r.errors++;
        r.wrong = pitchClassName(out.onset.midi);
      }
    }
    setFeedback(describe(out, target, prevTarget));
  }

  function freeSuccess() {
    const r = run;
    r.doneAt = performance.now();
    const ms = r.doneAt - r.shownAt;
    const clean = r.errors === 0;
    r.marks.push(clean ? 'ok' : 'warn');
    r.items.push({ grade: clean ? 'perfect' : 'warn', name: noteName(ex.notes[r.i]), errors: r.errors, ms });
    r.ms += ms;
    r.mistakes += r.errors;
    if (clean) r.hits++;
    dots.set(ex.notes.length, r.marks, r.i + 1);
    holdFill.style.width = '100%';
    holdFill.classList.add('in');
    feedback.className = `feedback ${clean ? 'ok' : 'warn'}`;
    lastFeedback = 'done';
    replay(feedback, 'bump');
    replay(ps.live, clean ? 'flash-ok' : 'flash-warn');
    feedback.textContent = clean ? `✓ ${noteName(ex.notes[r.i])}` : `✓ ${noteName(ex.notes[r.i])} (depois de ${r.errors} tentativa${r.errors > 1 ? 's' : ''} errada${r.errors > 1 ? 's' : ''})`;
    graph.setTargets([{ t0: -Infinity, t1: Infinity, midi: ex.targets[r.i], grade: 'perfect' }], ex.targets[r.i + 1]);
    draw({ grades: r.items.map((x) => x.grade), active: -1, labels: r.items.map(freeLabel) });
    if (r.i + 1 >= ex.notes.length) { later(finishFree, hasNext(cfg, r.pass) ? 350 : 700); return; }
    r.i++;
    later(showTarget, 350);
  }

  function skip() {
    const r = run;
    if (!r || r.mode !== 'free' || r.doneAt) return;
    r.marks.push('skip');
    r.items.push({ grade: 'none', name: noteName(ex.notes[r.i]), errors: r.errors, ms: 0, skipped: true });
    r.mistakes += r.errors;
    if (r.i + 1 >= ex.notes.length) { finishFree(); return; }
    r.i++;
    showTarget();
  }

  function finishFree() {
    const r = run;
    if (!r) return;
    r.passes.push({ score: r.hits / ex.notes.length, items: r.items, hits: r.hits, mistakes: r.mistakes, ms: r.ms });
    if (hasNext(cfg, r.pass)) {
      status.textContent = `Volta ${r.pass}: ${Math.round((r.hits / ex.notes.length) * 100)}%`;
      Object.assign(r, { i: 0, marks: [], items: [], ms: 0, hits: 0, mistakes: 0, pass: r.pass + 1 });
      showTarget();
      return;
    }
    clearTimers();
    run = null;
    setRunning(false);
    graph.setTargets([]);
    badge.set();
    dots.clear();
    holdFill.style.width = '0%';
    setFeedback(['', '']);
    presentFree(r.passes);
  }
  function presentFree(passes) {
    if (passes.length > 1) {
      presentLoop(passes.map((p) => ({ score: p.score, grades: p.items.map((x) => x.grade), labels: p.items.map(freeLabel) })), 'free', { perfect: 'de primeira', ok: 'depois de errar', none: 'puladas' });
      return;
    }
    const r = passes[0];
    finished = { mode: 'free', items: r.items };
    const n = ex.notes.length;
    const done = r.items.filter((x) => !x.skipped);
    const avg = done.length ? (r.ms / done.length / 1000).toFixed(1) : '—';
    draw({ grades: r.items.map((x) => x.grade), labels: r.items.map(freeLabel) });
    const pct = Math.round((r.hits / n) * 100);
    status.textContent = `${ex.name}: ${r.hits} de ${n} notas de primeira`;
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    resultBox.replaceChildren(
      h('div', { class: 'score-row' }, scoreEl,
        h('p', { text: `de primeira · ${r.mistakes} nota${r.mistakes === 1 ? '' : 's'} errada${r.mistakes === 1 ? '' : 's'} no caminho · ${avg}s por nota` })),
      h('p', { class: 'hint', text: 'Sob cada nota: ✓ de primeira (tempo gasto) · ~ errou antes de acertar (tentativas erradas) · ✗ pulou.' }),
    );
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'free', instr: cfg.instr, score: r.hits / n, total: n, hits: r.hits, scale: ex.name, pattern: cfg.pattern,
    });
  }

  // ---- com metrônomo ---------------------------------------------------------------------
  function startTimed(mode) {
    stop(true);
    finished = null;
    resultBox.replaceChildren();
    const c = getCtx();
    const lead = 0.25;
    const b = bMs();
    const slot = slotMs();
    const t0 = c.currentTime + lead;
    const perf0 = performance.now() + lead * 1000;
    const n = ex.notes.length;
    const withRef = cfg.tonicRef;
    const refDur = withRef ? 1.2 : 0;
    if (withRef) scheduleNote(sounding(ex.notes[0]), t0, 1.0);
    const countStart = t0 + refDur;
    // subdivisão: em colcheias/semicolcheias o clique marca cada nota (tempos fortes + cliques suaves entre eles)
    const perBeat = cfg.clickSub && FIGURE_BEATS[cfg.figure] < 1 ? Math.round(1 / FIGURE_BEATS[cfg.figure]) : 1;
    const clicks = (startSec, nBeats, limitMs) => {
      for (let k = 0; k < nBeats; k++) {
        for (let q = 0; q < perBeat; q++) {
          const off = k * b + (q * b) / perBeat;
          if (off >= limitMs - 1) return;
          scheduleClick(startSec + off / 1000, k % 4 === 0 && q === 0, q > 0);
        }
      }
    };
    clicks(countStart, COUNT_BEATS, COUNT_BEATS * b);
    const noteStart = countStart + (COUNT_BEATS * b) / 1000;
    const beats = Math.ceil(n * FIGURE_BEATS[cfg.figure] - 1e-9);
    const passBeats = Math.ceil(beats / 4) * 4; // a volta seguinte começa no 1º tempo de um compasso
    const schedulePass = (at, more) => {
      if (mode === 'listen') ex.notes.forEach((p, i) => scheduleNote(sounding(p), at + (i * slot) / 1000, (slot * 0.9) / 1000));
      else if (cfg.click) clicks(at, more ? passBeats : beats, more ? passBeats * b : n * slot);
    };
    schedulePass(noteStart, hasNext(cfg, 1));
    const startPerf = perf0 + refDur * 1000 + COUNT_BEATS * b;
    run = {
      mode, n, slot, b, onsets: [], countStart: perf0 + refDur * 1000, startPerf, end: startPerf + n * slot + 450,
      shownActive: -2, shownFinal: -2, pass: 1, passes: [], passMs: passBeats * b, startSec: noteStart, schedulePass, queued: false,
    };
    detector.reset();
    graph.reset();
    graph.setConfig({ fold: cfg.anyOctave, back: 1800, ahead: 4200, tolCents: cfg.tol });
    setTimedTargets();
    setRunning(true);
    status.textContent = '';
    draw();
    moveBow(0);
    loop();
  }

  function setTimedTargets() {
    const { startPerf, slot, passMs, queued } = run;
    const at = (m, i, from = startPerf) => ({ t0: from + i * slot, t1: from + (i + 1) * slot, midi: m });
    graph.setTargets([...ex.targets.map((m, i) => at(m, i)), ...(queued ? [at(ex.targets[0], 0, startPerf + passMs)] : [])]);
  }
  /**
   * Repetir: a volta seguinte começa no pulso, sem contagem. O som dela é agendado um pouco antes de esta acabar e, na hora,
   * o relógio da tomada anda uma volta para a frente.
   */
  function tickPass(r, now) {
    const end = r.startPerf + r.passMs;
    if (r.closing && now >= r.closing.at) closePass(r);
    if (!r.queued && hasNext(cfg, r.pass) && now > end - 1200 && now < end - 60) {
      r.schedulePass(r.startSec + r.passMs / 1000, hasNext(cfg, r.pass + 1));
      r.queued = true;
      setTimedTargets();
    }
    if (!r.queued || now - outputLatencyMs() < end) return;
    if (r.closing) closePass(r);
    if (r.mode === 'timed') {
      const bound = end + cfg.offset - Math.min(110, r.slot * 0.5); // a 1ª nota da volta nova pode vir um pouco adiantada
      r.closing = { bound, at: now + 250 + Math.max(0, cfg.offset), startPerf: r.startPerf, onsets: r.onsets.filter((o) => o.t < bound) };
      r.onsets = r.onsets.filter((o) => o.t >= bound);
    }
    Object.assign(r, { startPerf: end, startSec: r.startSec + r.passMs / 1000, end: r.end + r.passMs, pass: r.pass + 1, queued: false, shownActive: -2, shownFinal: -2 });
    setTimedTargets();
  }
  /** avalia a volta que acabou, depois da folga para o microfone entregar as últimas notas */
  function closePass(r) {
    const ev = evalRun({ ...r, ...r.closing }, Infinity);
    r.closing = null;
    r.passes.push({ score: ev.score, ev });
    status.textContent = `Volta ${r.passes.length}: ${Math.round(ev.score * 100)}%`;
  }

  const evalNow = (upTo) => evalRun(run, upTo);
  const evalRun = (r, upTo) => evaluateTimed({
    targets: ex.targets, startMs: r.startPerf, slotMs: r.slot, onsets: r.onsets, tolCents: cfg.tol,
    anyOctave: cfg.anyOctave, rigor: cfg.rigor, offsetMs: cfg.offset, upTo, extraMs: extraTolerance(profile?.saved?.std ?? 0),
  });

  // ---- calibração guiada da latência -----------------------------------------------------------
  let calibModal = null;
  let calibUi = null;
  function closeCal() {
    if (run?.mode === 'calib') stop(true);
    calibModal?.remove();
    calibModal = null;
    calibUi = null;
  }
  function openCal() {
    closeCal();
    const body = h('div', { class: 'cal-body' });
    calibModal = h('div', { class: 'modal-scrim', onclick: (e) => { if (e.target === calibModal) closeCal(); } },
      h('div', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Calibrar latência' }, body));
    calibModal.body = body;
    root.append(calibModal);
    calIntro();
  }
  const calDots = (n = 8) => Array.from({ length: n }, (_, i) => h('div', { class: 'cal-dot wait' }, h('span', { class: 'cd-n', text: i + 1 }), h('small', { class: 'cd-ms', text: '' })));
  const calSgn = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round(d))} ms`;

  function calIntro() {
    fill(calibModal.body,
      h('h2', { text: '🎯 Calibrar a latência' }),
      h('p', { class: 'hint', text: 'Microfone e caixa de som têm um pequeno atraso. Vou medir o do seu equipamento para o app descontar nas avaliações com metrônomo.' }),
      h('ol', { class: 'cal-steps' },
        h('li', {}, h('b', { text: 'Use fones de ouvido' }), ', para o clique não entrar no microfone.'),
        h('li', {}, h('b', { text: 'Escolha UMA nota fácil' }), ` no ${prof().label.toLowerCase()} e deixe-a pronta.`),
        h('li', {}, 'Vão soar ', h('b', { text: '4 cliques de contagem' }), ' e depois ', h('b', { text: '8 cliques' }), '. Toque a nota ', h('b', { text: 'no instante de cada um dos 8' }), '.'),
      ),
      h('div', { class: 'cal-dots preview' }, calDots()),
      h('div', { class: 'cal-actions' },
        h('button', { class: 'btn primary', onclick: () => startCal() }, mic.active ? '▶ Começar' : '🎤 Ligar o microfone e começar'),
        h('button', { class: 'btn', onclick: () => closeCal() }, 'Cancelar')),
    );
    (calibModal.body.querySelector('.btn.primary') || calibModal.body.querySelector('.btn'))?.focus();
  }

  async function startCal() {
    if (run && run.mode !== 'calib') return;
    if (!(await ensureMic())) { calibModal && fill(calibModal.body, h('h2', { text: 'Microfone indisponível' }), h('p', { class: 'hint', text: 'Permita o microfone no navegador e tente de novo.' }), h('div', { class: 'cal-actions' }, h('button', { class: 'btn', onclick: () => closeCal() }, 'Fechar'))); return; }
    stop(true);
    finished = null;
    const c = getCtx();
    const b = 750;
    const lead = 0.35;
    const t0 = c.currentTime + lead;
    const perf0 = performance.now() + lead * 1000;
    for (let i = 0; i < 12; i++) scheduleClick(t0 + (i * b) / 1000, i === 0 || i === 4);
    run = {
      mode: 'calib', onsets: [], b, countStart: perf0, clicks: Array.from({ length: 8 }, (_, i) => perf0 + (4 + i) * b), end: perf0 + 12 * b + 650, lastVoiced: 0,
    };
    detector.reset();
    graph.reset();
    graph.setConfig({ fold: true, back: 3000, ahead: 0, tolCents: 50 });
    graph.setTargets([]);
    setRunning(true);
    const dots = calDots();
    const head = h('div', { class: 'cal-head', 'aria-live': 'polite' });
    const micEl = h('div', { class: 'cal-mic' }, h('span', { class: 'pulse-dot' }), ' ouvindo você…');
    calibUi = { dots, head, micEl };
    fill(calibModal.body,
      h('h2', { text: 'Toque junto com o clique' }),
      head,
      h('div', { class: 'cal-dots' }, dots),
      micEl,
      h('div', { class: 'cal-actions' }, h('button', { class: 'btn', onclick: () => closeCal() }, 'Cancelar')),
    );
    calLoop();
  }

  function calLoop() {
    if (run?.mode !== 'calib' || !calibUi) return;
    const now = performance.now();
    if (now >= run.end) { finishCal(); return; }
    const k = Math.floor((now - run.countStart) / run.b);
    const { dots, head, micEl } = calibUi;
    if (k < 0) head.textContent = 'Já vai começar…';
    else if (k < 4) head.textContent = `Prepare-se… ${k + 1}`;
    else head.textContent = '🎵 Toque agora, um por clique!';
    head.classList.toggle('go', k >= 4);
    const pr = pairCalibration(run.clicks, run.onsets);
    dots.forEach((d, i) => {
      const click = run.clicks[i];
      const delta = pr.deltas[i];
      let st = 'wait';
      if (delta !== null) st = 'hit';
      else if (now > click + 380) st = 'miss';
      else if (now >= click - 150) st = 'now';
      if (!d.classList.contains(st)) d.className = `cal-dot ${st}`;
      d.querySelector('.cd-ms').textContent = delta !== null ? calSgn(delta) : st === 'miss' ? '—' : '';
    });
    micEl.classList.toggle('on', now - run.lastVoiced < 300);
    raf = requestAnimationFrame(calLoop);
  }

  function finishCal() {
    const r = run;
    cancelAnimationFrame(raf);
    run = null;
    setRunning(false);
    badge.set();
    status.textContent = '';
    if (!calibModal) return;
    const pr = pairCalibration(r.clicks, r.onsets);
    const dots = calDots();
    pr.deltas.forEach((d, i) => {
      dots[i].className = `cal-dot ${d === null ? 'miss' : 'hit'}`;
      dots[i].querySelector('.cd-ms').textContent = d === null ? '—' : calSgn(d);
    });
    if (pr.matched < 5) {
      fill(calibModal.body,
        h('h2', { text: 'Não consegui medir' }),
        h('p', { class: 'hint', text: `Só detectei ${pr.matched} de 8 notas. Toque mais forte, mais perto do microfone, uma nota por clique, e tente de novo.` }),
        h('div', { class: 'cal-dots' }, dots),
        h('div', { class: 'cal-actions' }, h('button', { class: 'btn primary', onclick: () => calIntro() }, '↻ Tentar de novo'), h('button', { class: 'btn', onclick: () => closeCal() }, 'Fechar')));
      return;
    }
    const off = Math.max(-100, Math.min(400, round5(pr.median)));
    const cs = calStats(pr.deltas);
    const stats = { std: cs.std, n: cs.n, source: 'play' };
    const leak = clickLeak([0, 1, 2, 3].map((i) => r.countStart + i * r.b), r.onsets.map((o) => o.t));
    const quality = pr.spread <= 100 ? ['good', 'Medida confiável'] : pr.spread <= 200 ? ['mid', 'Medida razoável'] : ['bad', 'Notas muito espalhadas: repita para ter mais certeza'];
    fill(calibModal.body,
      h('h2', { text: 'Resultado' }),
      h('div', { class: 'cal-result' }, h('div', { class: 'big-score', text: calSgn(off) }), h('span', { class: `chip cal-q ${leak >= 2 ? 'bad' : quality[0]}`, text: leak >= 2 ? 'Clique vazando' : quality[1] })),
      leak >= 2 ? h('p', { class: 'hint', text: leakText(leak) }) : null,
      h('p', { class: 'hint', text: off > 0
        ? `Suas notas chegam cerca de ${off} ms depois do clique (atraso do equipamento + seu tempo). Vou considerá-las ${off} ms mais cedo na avaliação.`
        : off < 0 ? `Suas notas chegam cerca de ${-off} ms antes do clique. Vou considerá-las ${-off} ms mais tarde na avaliação.` : 'Suas notas chegam junto com o clique: não precisa de ajuste.' }),
      h('div', { class: 'cal-dots' }, dots),
      h('div', { class: 'cal-actions' },
        h('button', { class: `btn${leak >= 2 || cs.std > 50 ? '' : ' primary'}`, onclick: () => { update({ offset: off }, false); if (profile) saveProfile(profile.key, { offset: off, ...stats }); closeCal(); } }, leak >= 2 || cs.std > 50 ? `Usar ${calSgn(off)} mesmo assim` : `✓ Usar ${calSgn(off)}`),
        h('button', { class: 'btn', onclick: () => calIntro() }, '↻ Repetir'),
        h('button', { class: 'btn', onclick: () => closeCal() }, 'Fechar')),
    );
    calibModal.body.querySelector('.btn.primary').focus();
  }

  function loop() {
    if (!run) return;
    const now = performance.now();
    const r = run;
    if (r.passMs) tickPass(r, now);
    if (now >= r.end && !r.queued) { finishTimed(); return; }
    if (now < r.countStart) {
      badge.set({ name: noteName(ex.notes[0]), sub: 'tônica', state: 'listen', label: '🔊 Ouça a tônica' });
    } else if (now < r.startPerf) {
      if (!r.waitShown) { r.waitShown = true; movePlayhead(staff, 0, 0); }
      fadePlayhead(staff, (now - r.countStart) / (r.startPerf - r.countStart));
      const k = Math.floor((now - r.countStart) / r.b) + 1;
      badge.set({ name: String(k), sub: 'contagem', state: 'count', label: 'Prepare-se' });
    } else {
      const i = Math.min(r.n - 1, Math.floor((now - r.startPerf) / r.slot));
      const lastFinal = r.mode === 'timed'
        ? Math.min(r.n - 1, Math.floor((now - r.startPerf - r.slot / 2 - 160 - Math.max(0, cfg.offset)) / r.slot))
        : -1;
      badge.set({
        name: nameOf(i), sub: `nota ${i + 1} de ${r.n}${passSub()}`, state: r.mode === 'timed' ? 'sing' : 'listen',
        label: r.mode === 'timed' ? `${instrIcon()} Toque!` : '🔊 Ouvindo',
      });
      fadePlayhead(staff, 1);
      const tv = Math.max(0, now - outputLatencyMs() - r.startPerf); // posição ouvida, não a agendada
      const j = Math.min(r.n - 1, Math.floor(tv / r.slot));
      movePlayhead(staff, j, (tv - j * r.slot) / r.slot);
      moveBow(j, (tv - j * r.slot) / r.slot);
      if (i !== r.shownActive || lastFinal !== r.shownFinal) {
        r.shownActive = i;
        r.shownFinal = lastFinal;
        const ev = r.mode === 'timed' && lastFinal >= 0 ? evalNow(lastFinal) : null;
        draw({ active: i, grades: ev ? ev.results.map(gradeOf) : null, labels: ev ? ev.results.map((x) => resultLabel(x, cfg.figure === '8' || cfg.figure === '16')) : null });
        const last = ev && ev.results[lastFinal];
        if (last) setFeedback(timedFeedback(last, lastFinal));
      }
    }
    raf = requestAnimationFrame(loop);
  }

  function timedFeedback(res, i) {
    const name = noteName(ex.notes[i]);
    const ms = res.deltaMs === null ? '' : ` ${res.deltaMs > 0 ? '+' : ''}${Math.round(res.deltaMs)} ms`;
    if (res.grade === 'none') return ['err', `${name}: não ouvi`];
    if (res.grade === 'wrong') return ['err', closeMiss(res) ? `${name}: afinação ${sgnC(res.cents)} cents` : `${name}: você tocou ${pitchClassName(res.played)}`];
    if (res.grade === 'ok') return ['warn', `${name} certa, mas fora do tempo${ms}`];
    return ['ok', `${name} ✓${ms}`];
  }

  function finishTimed() {
    const r = run;
    cancelAnimationFrame(raf);
    run = null;
    setRunning(false);
    graph.setTargets([]);
    badge.set();
    if (r.mode === 'listen') {
      status.textContent = 'Agora é com você: toque “Tocar no tempo”.';
      draw();
      return;
    }
    if (r.closing) closePass(r);
    const ev = evalRun(r, Infinity);
    r.passes.push({ score: ev.score, ev });
    presentTimed(r.passes);
  }
  /** atraso (ou adianto) sempre igual: oferece compensar */
  function latencyBox(ev) {
    const med = ev.medianDelta;
    if (ev.matched < 4 || Math.abs(med) < 25) return null;
    return h('div', { class: 'calib-box' },
      h('p', { class: 'hint', text: 'Se você sempre erra para o mesmo lado, pode ser o atraso do microfone/áudio do seu equipamento, não o seu tempo.' }),
      h('button', { class: 'btn', onclick: () => {
        update({ offset: Math.max(-100, Math.min(400, round5(cfg.offset + med))) }, false);
        resultBox.querySelector('.calib-box')?.replaceChildren(h('p', { class: 'hint', text: `✓ Ajuste de ${cfg.offset} ms aplicado. Tente de novo.` }));
      } }, `⚙ Compensar ${Math.round(Math.abs(med))} ms (${med > 0 ? 'você atrasa' : 'você adianta'})`),
    );
  }
  function presentTimed(passes) {
    const { ev } = passes.at(-1);
    setFeedback(['', '']);
    const dense = cfg.figure === '8' || cfg.figure === '16';
    if (passes.length > 1) {
      presentLoop(passes.map((p) => ({ score: p.score, grades: p.ev.results.map(gradeOf), labels: p.ev.results.map((x) => resultLabel(x, dense)) })), 'timed', { perfect: 'no tempo', ok: 'fora do tempo', tune: 'desafinadas', miss: 'outra nota', none: 'sem nota' }, [latencyBox(ev)]);
      return;
    }
    finished = { mode: 'timed', ev };
    draw({ grades: ev.results.map(gradeOf), labels: ev.results.map((x) => resultLabel(x, dense)) });
    const pct = Math.round(ev.score * 100);
    status.textContent = `${ex.name}: ${pct}%`;

    const med = ev.medianDelta;
    const cents = ev.meanCents;
    const sm = summarizeTimed(ev);
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    const pl = (n, one, many) => (n === 1 ? one : many);
    const cats = [
      { n: sm.onTime, cls: 'perfect', icon: '✓', text: 'no tempo', tip: 'Nota certa e dentro da janela de tempo.' },
      { n: sm.late, cls: 'ok', icon: '~', text: 'fora do tempo', tip: 'Nota certa, mas adiantada ou atrasada demais.' },
      { n: sm.offTune, cls: 'tune', icon: '≈', text: pl(sm.offTune, 'desafinada', 'desafinadas'), tip: 'Era a nota certa, mas fora da tolerância de afinação.' },
      { n: sm.wrong, cls: 'miss', icon: '✗', text: pl(sm.wrong, 'outra nota', 'outras notas'), tip: 'Você tocou uma nota diferente da pauta.' },
      { n: sm.none, cls: 'none', icon: '—', text: pl(sm.none, 'sem nota', 'sem notas'), tip: 'Nenhuma nota foi detectada nesse tempo.' },
    ].filter((c) => c.n > 0); // categorias vazias não aparecem
    const timeTile = Math.abs(med) < 25
      ? ['ok', '⏱', 'Tempo', 'no ponto']
      : ['warn', '⏱', 'Tempo', `${med > 0 ? 'atrasa' : 'adianta'} ~${Math.round(Math.abs(med))} ms`];
    const tuneTile = ev.matched && Math.abs(cents) >= 12
      ? ['warn', '🎯', 'Afinação', `${cents > 0 ? 'alta' : 'baixa'} ~${Math.round(Math.abs(cents))}¢`]
      : ['ok', '🎯', 'Afinação', ev.matched ? 'centrada' : '—'];
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl,
        h('p', { class: 'score-sub' }, h('b', { text: `${sm.rightNotes} de ${sm.total}` }), ` ${pl(sm.rightNotes, 'nota certa', 'notas certas')}`,
          h('br'), h('span', { text: `${sm.onTime} no tempo` }))),
      h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado' }, cats.map((c) => h('span', {
        class: `seg ${c.cls}`, style: `flex:${c.n}`, title: `${c.n} ${c.text}`,
      }))),
      h('div', { class: 'legend' }, cats.map((c) => h('span', { class: `lg ${c.cls}`, title: c.tip }, h('i', { text: c.icon }), h('b', { text: c.n }), ` ${c.text}`))),
      sm.extra
        ? h('p', { class: 'extra-note', title: 'Toques sem nota correspondente na pauta' },
          h('b', { text: `+${sm.extra} ${pl(sm.extra, 'toque extra', 'toques extras')}` }),
          ' sem nota na pauta: repetição, ruído ou nota fora do tempo.')
        : null,
      h('div', { class: 'tiles' }, [timeTile, tuneTile].map(([k, ic, name, val]) => h('div', { class: `tile ${k}` }, h('span', { class: 't-ic', text: ic }), h('small', { text: name }), h('b', { text: val })))),
      latencyBox(ev),
      h('p', { class: 'hint', text: 'Sob cada nota: ✓ no tempo · ~ fora do tempo · ≈ desafinada (cents) · ✗ outra nota ou nada. Em ms: − adiantou, + atrasou.' }),
    );
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'timed', instr: cfg.instr, score: ev.score, total: ex.notes.length, scale: ex.name, pattern: cfg.pattern, bpm: cfg.bpm, figure: cfg.figure,
    });
  }

  // ---- prática livre: toque a escala do seu jeito e veja o resultado no fim ---------------------
  const OPEN_GRADE = { ok: 'perfect', tune: 'tune', wrong: 'wrong', miss: 'none' };
  const OPEN_MARKER = { ok: 'ok', tune: '#a855f7', wrong: 'err', extra: 'muted' };

  function openLabel(r) {
    if (!r || r.status === 'miss') return r ? '✗ —' : null;
    if (r.status === 'wrong') return `✗ ${pitchClassName(r.played)}`;
    return `${r.status === 'ok' ? '✓' : '≈'} ${sgnC(r.cents)}¢`;
  }

  /** Gráfico em modo livre: todas as notas da escala viram faixas fixas e o gráfico fica mais alto. */
  function setOpenGraph() {
    const uniq = [...new Set(ex.targets)];
    graph.setConfig({
      fold: cfg.anyOctave, back: 14000, ahead: 0, tolCents: cfg.tol, nearest: true, maxSamples: 2400,
    });
    graph.setTargets(uniq.map((midi) => ({ t0: -Infinity, t1: Infinity, midi })), ex.targets[0]);
    // altura proporcional ao tamanho da escala (≈14 px por semitom): 2 oitavas ficam legíveis
    const span = Math.max(...ex.targets) - Math.min(...ex.targets) + 3;
    graph.setHeight(Math.round(Math.min(400, Math.max(230, span * 14))));
  }

  /** Marcadores do gráfico; a nota desafinada leva o nome da nota da escala (não o semitom mais próximo). */
  function openMarkers(onsets, al) {
    return onsets.map((o, j) => {
      const st = al.playedStatus[j];
      const i = st === 'tune' ? al.results.findIndex((x) => x.played === o.midi) : -1;
      return {
        t: o.t, midi: o.midi, label: i >= 0 ? noteName(ex.notes[i]) : pitchClassName(o.midi), color: OPEN_MARKER[st], extra: st === 'extra',
      };
    });
  }

  function openAlign(onsets) {
    return alignScale(ex.targets, onsets, { tol: cfg.tol, anyOctave: cfg.anyOctave });
  }

  // A prática livre começa sozinha: com o microfone ligado, a primeira nota que o app ouvir inicia a sessão.
  let armedAt = 0; // ignora notas antes disso (eco do som do próprio app, troca de tela)
  const canAutoStart = () => cfg.mode === 'open' && !run && !finished && mic.active && performance.now() >= armedAt && ex;
  function idleOpen() {
    if (cfg.mode !== 'open' || run || finished || !ex) return;
    badge.set({
      name: noteName(ex.notes[0]), sub: mic.active ? 'toque para começar' : 'ligue o microfone', state: 'listen', label: mic.active ? '🎤 Ouvindo você' : '🎤 Microfone desligado',
    });
    status.textContent = mic.active
      ? 'É só tocar: a prática começa sozinha na primeira nota que o app ouvir. Toque a escala do seu jeito, sem metrônomo.'
      : 'Ligue o microfone (botão acima): depois é só tocar, e a prática começa sozinha.';
  }

  function startOpen(auto = false) {
    finished = null;
    resultBox.replaceChildren();
    run = {
      mode: 'open', onsets: [], lastAt: performance.now(), startedAt: performance.now(), complete: false, pass: 1, passes: [],
    };
    badge.set();
    if (!auto) { // início automático: a primeira nota já está soando; não reiniciar o detector (viraria uma nota repetida)
      detector.reset();
      graph.reset();
    }
    setOpenGraph();
    setRunning(true);
    status.textContent = 'Toque a escala do seu jeito, no seu ritmo. Ao completar, o app avisa; ou toque “Terminar”.';
    setFeedback(['', 'Pode começar…']);
    badge.set({
      name: noteName(ex.notes[0]), sub: 'primeira nota', state: 'sing', label: `${instrIcon()} Toque livremente`,
    });
    draw({ active: 0 });
    moveBow(0);
    run.timer = setInterval(openTick, 250);
  }

  function liveOpen() {
    const r = run;
    const al = openAlign(r.onsets);
    let lastMatched = -1;
    al.results.forEach((x, i) => { if (x.status !== 'miss') lastMatched = i; });
    const next = Math.min(ex.notes.length - 1, lastMatched + 1);
    const grades = al.results.map((x, i) => (i <= lastMatched ? OPEN_GRADE[x.status] : null));
    const labels = al.results.map((x, i) => (i <= lastMatched ? openLabel(x) : null));
    draw({ active: lastMatched + 1 < ex.notes.length ? next : -1, grades, labels });
    const again = lastMatched + 1 >= ex.notes.length && hasNext(cfg, r.pass);
    graph.setNext(lastMatched + 1 < ex.notes.length ? ex.targets[next] : again ? ex.targets[0] : null); // destaca no braço a próxima nota da escala
    if (lastMatched + 1 < ex.notes.length) moveBow(next);
    graph.setMarkers(openMarkers(r.onsets, al));
    r.complete = al.results.every((x) => x.status === 'ok' || x.status === 'tune');
    // comentário sobre a última nota tocada
    const j = r.onsets.length - 1;
    const st = al.playedStatus[j];
    const o = r.onsets[j];
    const expectedNow = ex.notes[next];
    if (st === 'ok') setFeedback(['ok', `✓ ${pitchClassName(o.midi)} certa`]);
    else if (st === 'tune') {
      const i = al.results.findIndex((x) => x.played === o.midi);
      const c = i >= 0 ? al.results[i].cents : 0;
      setFeedback(['warn', `${pitchClassName(o.midi)}: ${c > 0 ? 'um pouco alta' : 'um pouco baixa'} (${sgnC(c)}¢)`]);
    } else if (st === 'wrong') setFeedback(['err', `Você tocou ${pitchClassName(o.midi)}; a escala pede ${noteName(expectedNow)}`]);
    else setFeedback(['warn', 'Nota a mais (repetida ou fora da escala)']);
    badge.set(lastMatched + 1 < ex.notes.length
      ? { name: noteName(expectedNow), sub: `próxima · ${lastMatched + 1} de ${ex.notes.length} tocadas${passSub()}`, state: 'sing', label: `${instrIcon()} Toque livremente` }
      : { name: '✓', sub: again ? `volta ${r.pass} completa: comece a próxima` : 'escala completa', state: 'ok', label: again ? 'De novo!' : 'Terminou?' });
  }

  const openScore = (al) => (al.results.filter((x) => x.status === 'ok').length + 0.6 * al.results.filter((x) => x.status === 'tune').length) / al.results.length;
  /** livre com repetição: a escala ficou completa e a nota seguinte já abre a volta nova */
  function nextOpenPass() {
    const r = run;
    const al = openAlign(r.onsets);
    r.passes.push({ score: openScore(al), onsets: r.onsets });
    status.textContent = `Volta ${r.pass}: ${Math.round(openScore(al) * 100)}%`;
    Object.assign(r, { onsets: [], complete: false, pass: r.pass + 1 });
  }

  function openTick() {
    if (run?.mode !== 'open') return;
    if (run.complete && !hasNext(cfg, run.pass) && performance.now() - run.lastAt > 2500) finishOpen();
  }

  function finishOpen(byHand = false) {
    const r = run;
    if (r?.mode !== 'open') return;
    if (byHand && r.passes.length && !r.complete) r.onsets = r.passes.at(-1).onsets; // parou no meio de uma volta: vale a última completa
    else r.passes.push({ score: openScore(openAlign(r.onsets)), onsets: r.onsets });
    clearInterval(r.timer);
    run = null;
    setRunning(false);
    badge.set();
    setFeedback(['', '']);
    graph.setNext(null);
    if (r.passes.length > 1) {
      const all = r.passes.map((p) => { const { results } = openAlign(p.onsets); return { score: p.score, grades: results.map((x) => OPEN_GRADE[x.status]), labels: results.map(openLabel) }; });
      graph.freeze();
      presentLoop(all, 'open', { perfect: 'certas e afinadas', tune: 'desafinadas', miss: 'outra nota', none: 'não tocadas' });
      return;
    }
    const al = openAlign(r.onsets);
    const n = ex.notes.length;
    const count = (s) => al.results.filter((x) => x.status === s).length;
    const ok = count('ok');
    const tune = count('tune');
    const wrong = count('wrong');
    const miss = count('miss');
    finished = { mode: 'open', al };
    draw({ grades: al.results.map((x) => OPEN_GRADE[x.status]), labels: al.results.map(openLabel) });
    graph.setMarkers(openMarkers(r.onsets, al));
    graph.setConfig({ back: Math.min(60000, Math.max(14000, performance.now() - r.startedAt + 1500)) });
    graph.freeze(); // o gráfico para: dá para rever cada nota tocada
    const score = (ok + 0.6 * tune) / n;
    const pct = Math.round(score * 100);
    const pl = (k, one, many) => (k === 1 ? one : many);
    let verdict;
    if (ok === n) verdict = '🎉 Escala completa e afinada!';
    else if (wrong === 0 && miss === 0) verdict = `Escala completa, com ${tune} ${pl(tune, 'nota desafinada', 'notas desafinadas')}.`;
    else if (wrong === 0) verdict = `Faltaram ${miss} ${pl(miss, 'nota', 'notas')} da escala.`;
    else verdict = `${wrong} ${pl(wrong, 'nota saiu', 'notas saíram')} diferente${wrong === 1 ? '' : 's'} da escala.`;
    status.textContent = `${ex.name}: ${verdict}`;
    const cats = [
      { n: ok, cls: 'perfect', icon: '✓', text: pl(ok, 'certa e afinada', 'certas e afinadas'), tip: 'Nota certa, dentro da tolerância de afinação.' },
      { n: tune, cls: 'tune', icon: '≈', text: pl(tune, 'desafinada', 'desafinadas'), tip: 'Era a nota certa, mas fora da tolerância.' },
      { n: wrong, cls: 'miss', icon: '✗', text: pl(wrong, 'outra nota', 'outras notas'), tip: 'Você tocou uma nota diferente da escala.' },
      { n: miss, cls: 'none', icon: '—', text: pl(miss, 'não tocada', 'não tocadas'), tip: 'Esta nota da escala não foi tocada.' },
    ].filter((c) => c.n > 0);
    const played = al.results.filter((x) => x.cents != null && (x.status === 'ok' || x.status === 'tune'));
    const meanC = played.length ? played.reduce((s, x) => s + x.cents, 0) / played.length : 0;
    const meanAbs = played.length ? played.reduce((s, x) => s + Math.abs(x.cents), 0) / played.length : 0;
    const scoreEl = h('div', { class: 'big-score', text: '0%' });
    fill(resultBox,
      h('div', { class: 'score-row' }, scoreEl,
        h('p', { class: 'score-sub' }, h('b', { text: verdict }), h('br'), h('span', { text: `${ok + tune} de ${n} ${pl(ok + tune, 'nota tocada', 'notas tocadas')}` }))),
      h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado' }, cats.map((c) => h('span', { class: `seg ${c.cls}`, style: `flex:${c.n}`, title: `${c.n} ${c.text}` }))),
      h('div', { class: 'legend' }, cats.map((c) => h('span', { class: `lg ${c.cls}`, title: c.tip }, h('i', { text: c.icon }), h('b', { text: c.n }), ` ${c.text}`))),
      al.extras
        ? h('p', { class: 'extra-note' }, h('b', { text: `+${al.extras} ${pl(al.extras, 'nota a mais', 'notas a mais')}` }), ' (repetidas ou fora da escala). Não contam como erro.')
        : null,
      h('div', { class: 'tiles' },
        h('div', { class: `tile ${meanAbs <= cfg.tol / 2 ? 'ok' : 'warn'}` }, h('span', { class: 't-ic', text: '🎯' }), h('small', { text: 'Afinação média' }), h('b', { text: played.length ? `±${Math.round(meanAbs)}¢${Math.abs(meanC) >= 12 ? (meanC > 0 ? ' · alta' : ' · baixa') : ''}` : '—' })),
        h('div', { class: 'tile ok' }, h('span', { class: 't-ic', text: '🎼' }), h('small', { text: 'Notas tocadas' }), h('b', { text: `${r.onsets.length}` }))),
      h('p', { class: 'hint', text: 'Sob cada nota: ✓ certa (desvio em cents) · ≈ desafinada · ✗ outra nota ou não tocada. No gráfico, cada bolinha é uma nota que você tocou.' }),
    );
    celebrate(scoreEl, pct);
    recordSession({
      mode: 'instrument', kind: 'open', instr: cfg.instr, score, total: n, hits: ok, scale: ex.name, pattern: cfg.pattern,
    });
  }

  /** Ouvir a escala (sem clique): cada nota 0,65 s, destacando na pauta. */
  function listenOpen(pass = 1) {
    stop(true);
    run = { mode: 'hear', pass };
    setRunning(true);
    const c = getCtx();
    const step = 0.65;
    const t0 = c.currentTime + 0.15;
    ex.notes.forEach((p, i) => {
      scheduleNote(sounding(p), t0 + i * step, step * 0.95);
      later(() => draw({ active: i }), 150 + i * step * 1000);
    });
    later(() => { if (hasNext(cfg, pass)) { listenOpen(pass + 1); return; } run = null; setRunning(false); draw(); armedAt = performance.now() + 1200; idleOpen(); }, 150 + ex.notes.length * step * 1000 + 300);
  }

  function onFrame(out) {
    if (!run) {
      if (out.onset && canAutoStart()) {
        startOpen(true);
        run.onsets.push(out.onset);
        run.lastAt = performance.now();
        liveOpen();
      }
      return;
    }
    if (run.mode === 'free') freeFrame(out);
    else if (run.mode === 'open') {
      if (out.onset) { if (run.complete && hasNext(cfg, run.pass)) nextOpenPass(); run.onsets.push(out.onset); run.lastAt = performance.now(); liveOpen(); }
    }
    else if ((run.mode === 'timed' || run.mode === 'calib') && out.onset) (run.closing && out.onset.t < run.closing.bound ? run.closing : run).onsets.push(out.onset);
  }

  // ---- teclado e configurações -----------------------------------------------------------
  function onKey(e) {
    if (e.key === 'Escape' && calibModal) { closeCal(); return; }
    if (e.key === 'Escape' && settingsOpen) { toggleDrawer(false); return; }
    if (isFormTarget(e) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'Enter' && run?.mode === 'open') finishOpen(true);
    else if (e.key === 'Enter' && !run) start();
    else if (e.key === 'Enter' && run) { e.preventDefault(); halt(); }
    else if (e.key === 'Escape' && run) { if (run.mode === 'open') stop(); else halt(); }
    else if (e.key === ' ' && run?.mode === 'free') { e.preventDefault(); listen(); }
    else if (e.key === 'ArrowRight' && run?.mode === 'free') skip();
  }
  document.addEventListener('keydown', onKey);

  const regLabel = (o) => (cfg.instr === 'violin'
    ? { 3: 'Grave (a partir do Sol da corda solta)', 4: 'Média (a partir do Sol da corda Ré)', 5: 'Aguda' }[o]
    : `Oitava ${o}${o === 4 ? ' (central)' : ''}`);

  // seletores rápidos, sempre à vista (não são recriados a cada mudança: o foco do teclado não se perde)
  const bpmSlider = createSlider({
    label: 'Andamento', min: 40, max: 140, step: 2, value: cfg.bpm, compact: true,
    format: (v) => `${v} bpm`, onChange: (v) => update({ bpm: v }, false),
  });
  const bpmField = field('Andamento', bpmSlider.el);
  const figField = field('Figura (metrônomo)', select(FIGURES, cfg.figure, (v) => update({ figure: v })));
  const rangeField = createRangeField(([from, to]) => { cfg.scaleRange = { from, to, bars: ex.bars }; update({}); });
  const summary = createLoopSummary(() => { cfg.loop = 1; cfg.scaleRange = null; buildQuick(); update({}); });
  function paintLoop() { rangeField.set(ex.bars, ex.range); summary.set(cfg, ex.range, ex.bars); }
  /** repetir: vale na hora, mesmo tocando */
  function setLoop(v) {
    cfg.loop = v;
    persist();
    paintLoop();
    if (!run) draw(lastDraw);
  }
  const tonicField = () => field('Tonalidade', select([['auto', 'Sorteada'], ...tonicOptions(cfg.type)], cfg.tonic, (v) => update({ tonic: v })));
  const scaleField = () => field('Escala', select(Object.entries(SCALE_TYPES).map(([k, v]) => [k, v.label]), cfg.type, (v) => update({ type: v })));
  const patternField = () => field(guitar ? 'Exercício' : 'Padrão', select([...patternsFor(cfg.type), ...(guitar ? Object.entries(DRILLS) : [])].map(([k, v]) => [k, v.label.replace(' (grau a grau)', '')]), DRILLS[cfg.pattern] && guitar ? cfg.pattern : patternOf(cfg.pattern, cfg.type), (v) => update({ pattern: v })));
  function buildQuick() {
    ps.setFields(
      [
        guitar ? h('div', { class: 'fld-pair' }, tonicField(), scaleField()) : tonicField(),
        guitar ? field('Capotraste', select(Array.from({ length: CAPO_MAX + 1 }, (_, n) => [n, n ? `${n}ª casa${cfg.tonic === 'auto' ? '' : ` · soa em ${soundingKey(Number(cfg.tonic), cfg.type, n)}`}` : 'Sem capotraste']), capo(), (v) => update({ capo: Number(v) }))) : null,
        guitar ? field('Região do braço', select(POSITIONS, region(), (v) => update({ guitarPos: Number(v) }))) : null,
        guitar ? null : scaleField(),
        guitar ? patternField() : null,
        bpmField,
      ],
      [
      guitar ? null : patternField(),
      field('Direção', select(Object.entries(DIRECTIONS), cfg.direction, (v) => update({ direction: v }))),
      field('Oitavas', select([[1, '1 oitava'], [2, '2 oitavas']], cfg.octaves, (v) => update({ octaves: Number(v) }))),
      figField,
      rangeField.el,
      loopField(cfg, setLoop),
      ],
      summary.el,
    );
  }

  // componentes da gaveta: seções, linhas com explicação, interruptores e botões segmentados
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
    const p = prof();
    fill(drawerBody,
      section('🎼', 'Exercício',
        cfg.instr !== 'violin'
          ? row('O que praticar', 'Acordes (escala harmonizada e progressões) ou notas soltas, uma por vez.', segmented([['chords', 'Acordes'], ['notes', guitar ? 'Escalas' : 'Notas soltas']], cfg.content, (v) => update({ content: v })))
          : null,
        cfg.instr === 'violin'
          ? row('Posição do braço', 'Digitação sugerida que aparece no braço do violino: 1ª posição (a mais comum) ou 3ª.', segmented([['1', '1ª posição'], ['3', '3ª posição']], cfg.position, (v) => update({ position: v }, false)))
          : null,
        guitar ? row('Tablatura', 'As seis cordas com o número da casa, embaixo da pauta.', toggle(cfg.tab !== false, (v) => update({ tab: v }, false))) : null,
        guitar ? row('Visão do violão', GUITAR_VIEW_HINT, segmented(GUITAR_VIEW_LIST, violin.view(), violin.setView)) : null,
        strings
          ? row('Escala toda no braço', 'Guiado e metrônomo: mostra a posição e o dedo de todas as notas da escala, e a nota da vez pulsa (muda de cor conforme a hora de tocar). Desligado: só a nota atual.', toggle(cfg.showScale, (v) => { cfg.showScale = v; persist(); applyScaleView(); }))
          : null,
        strings
          ? row(`Mostrar o braço do ${guitar ? 'violão' : 'violino'}`, 'Desligue para ver só a pauta, bem maior, como numa partitura de verdade.', toggle(cfg.showBoard !== false, (v) => update({ showBoard: v }, false)))
          : null,
        row('Mostrar nomes das notas', 'Esconda para treinar leitura sem “colar”.', toggle(cfg.names, (v) => update({ names: v }, false))),
        guitar && region() ? null : row(`Registro do ${p.label.toLowerCase()}`, 'Em que oitava a escala começa.', select(p.octaves.map((o) => [o, regLabel(o)]), cfg.reg[cfg.instr] ?? p.defOct, (v) => update({ reg: { ...cfg.reg, [cfg.instr]: Number(v) } }))),
        row('Tonalidade sorteada', 'Quando a tonalidade está em “Sorteada”: máximo de sustenidos/bemóis.', select(
          Array.from({ length: MAX_ACCIDENTALS + 1 }, (_, n) => [n, n === 0 ? 'Só Dó maior / Lá menor' : `Até ${n} alterações`]),
          cfg.maxAcc, (v) => update({ maxAcc: Number(v) }))),
      ),
      cfg.instr === 'violin' ? section('🎻', 'Violino e arco',
        row('Visão do violino', VIEW_HINT, segmented(VIEWS, violin.view(), violin.setView)),
        row('Arco na corda', 'O arco cruzando a corda que está sendo tocada. A direção e a quantidade de arco são sugestão: siga o seu professor.', toggle(violin.isOn('bowString'), () => violin.toggleBow('bowString'))),
        row('Arco inteiro', 'Uma faixa embaixo do violino com o arco todo, do talão à ponta, como quem toca vê.', toggle(violin.isOn('bowStrip'), () => violin.toggleBow('bowStrip')))) : null,
      section('🎯', 'Validação',
        row('Tolerância de afinação', 'Quantos cents de erro ainda contam como certo (1 semitom = 100 cents).',
          segmented([[25, '±25'], [40, '±40'], [50, '±50']], cfg.tol, (v) => update({ tol: Number(v) }, false))),
        row('Aceitar qualquer oitava', 'A nota certa vale em qualquer oitava. Útil se o microfone confunde a oitava.', toggle(cfg.anyOctave, (v) => update({ anyOctave: v }, false))),
      ),
      section('⏱', 'Metrônomo',
        row('Rigor do tempo', 'Quão perto do pulso você precisa tocar.', segmented([['easy', 'Leve'], ['normal', 'Normal'], ['hard', 'Exigente']], cfg.rigor, (v) => update({ rigor: v }, false))),
        row('Clique do metrônomo', null, toggle(cfg.click, (v) => update({ click: v }, false))),
        row('Clicar em cada nota', 'Em colcheias e semicolcheias o clique marca todas as notas (tempos fortes e cliques suaves entre eles), em vez de só um por tempo.', toggle(cfg.clickSub, (v) => update({ clickSub: v }, false))),
        row('Tocar a tônica antes da contagem', 'Referência do tom para você começar afinado.', toggle(cfg.tonicRef, (v) => update({ tonicRef: v }, false))),
        row('Latência do equipamento', 'Atraso do microfone e do áudio. Se o app diz que você “atrasa ~100 ms”, coloque 100.', createSlider({
          label: 'Latência', compact: true, min: -100, max: 400, step: 5, value: cfg.offset, mark: 0,
          format: (v) => `${v > 0 ? '+' : ''}${v} ms`, onChange: (v) => update({ offset: v }, false),
        }).el),
        row('Medir a latência', 'Assistente passo a passo: você toca no clique e o app calcula. O valor fica salvo para este microfone e esta saída de som.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openCal(); } }, '🎯 Calibrar')),
        row('Calibrar por eco', 'Automático: o app toca sinais pela caixa de som e mede o atraso, sem você tocar. Não funciona com fones fechados.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openEcho(); } }, '🔊 Calibrar')),
        row('Áudio e microfone', 'Escolher a entrada, ver o nível do sinal, perfis por aparelho e relatório de diagnóstico.',
          h('button', { class: 'btn', onclick: () => { toggleDrawer(false); openAudio(); } }, '🎚 Abrir')),
      ),
      section('🔊', 'Som', h('div', { class: 'set-row stacked' }, instrumentField())),
      ...(awakeSupported()
        ? [section('📱', 'Tela', row('Manter a tela ligada', 'Evita que o celular apague a tela enquanto você pratica (vale para todas as abas de prática).', toggle(awakeEnabled(), (v) => setAwakeEnabled(v))))]
        : []),
      h('div', { class: 'set-tips' },
        h('p', { text: '🎧 Use fones: assim a referência e o clique não entram no microfone.' }),
        h('p', { text: '🎸 Violão: a pauta é escrita uma oitava acima do que soa.' }),
        h('p', { text: '🎤 O microfone ouve uma nota por vez (sem acordes).' }),
        h('p', { text: '⌨ Sem tempo: Enter começa · Espaço ouve a nota · → pula · Esc para.' }),
      ),
    );
  }

  function paintTabs() {
    const hideBoard = strings && cfg.showBoard === false; // só pauta: o instrumento sai e a pauta ganha o espaço
    graph.el.hidden = hideBoard;
    ps.stage.el.classList.toggle('no-board', hideBoard);
    btnStaff.hidden = !strings;
    ps.paint();
    setLabel(btnStart, { free: '▶ Começar (Enter)', open: '▶ Começar (Enter)', timed: '▶ Tocar no tempo (Enter)' }[cfg.mode]);
    setLabel(btnStop, cfg.mode === 'open' ? '✓ Terminar (Enter)' : '■ Parar (Enter)');
    btnSkip.hidden = true;
    bpmField.hidden = cfg.mode !== 'timed';
    figField.hidden = cfg.mode !== 'timed';
    paintViolin();
  }

  function update(patchIn, regenerate = true) {
    let patch = patchIn;
    // trocar o tipo de escala mantém a tônica (Sol maior → Sol menor); se ela não existir no tipo novo, usa a vizinha
    if (patch.type && cfg.tonic !== 'auto') patch = { ...patch, tonic: String(resolveTonic(Number(cfg.tonic), patch.type)) };
    const modeChanged = patch.mode && patch.mode !== cfg.mode;
    const was = cfg.instr;
    Object.assign(cfg, patch);
    if (patch.instr || patch.position) applyGraphView();
    if (patch.instr) setInstrument(patch.instr); // o som acompanha o instrumento (dá para trocar em Ajustes › Som)
    mic.detect = prof().mic;
    persist();
    if (((patch.instr || patch.content) && wantsChords(cfg)) || was !== cfg.instr) { remount(); return; } // violão/teclado voltam para os acordes; o violino tem a sua própria tela
    if (patch.offset !== undefined && profile) saveProfile(profile.key, { offset: patch.offset }); // vale para este aparelho
    if (patch.type !== undefined || patch.tonic !== undefined) buildQuick(); // a lista de tônicas muda com o tipo de escala
    paintTabs();
    buildSettings();
    if (regenerate || modeChanged) newExercise();
    else if (ex && !run) { drawChips(); draw(finishedOpts()); paintViolin(); if (patch.position) moveBow(0); }
    if (modeChanged && cfg.mode === 'open') ensureMic();
  }

  let lastW = 0;
  const resizeObs = new ResizeObserver(() => {
    const w = Math.round(staff.clientWidth);
    if (!ex || run || !w || w === lastW) return;
    lastW = w;
    draw(finishedOpts());
    fitBoard();
  });
  resizeObs.observe(staff);
  window.addEventListener('resize', paintViolin);
  ps.stage.onOff(() => { draw(lastDraw); fitBoard({ force: true }); followActive(); });

  drawMicButton();
  graph.setMessage('Use fones de ouvido para a referência e o metrônomo não entrarem no microfone.');
  buildQuick();
  paintTabs();
  buildSettings();
  newExercise();
  if (cfg.mode === 'open') ensureMic();

  return () => {
    ps.destroy();
    stop(true);
    meter.destroy();
    audioPanel?.close();
    echo?.close();
    navigator.mediaDevices?.removeEventListener?.('devicechange', onDevChange);
    calibModal?.remove();
    mic.stop();
    graph.destroy();
    document.removeEventListener('keydown', onKey);
    resizeObs.disconnect();
    window.removeEventListener('resize', paintViolin);
  };
}
