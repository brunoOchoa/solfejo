// Escrever: toque o violino com o metrônomo e a partitura aparece na pauta, no tempo em que você toca.
import { COUNT_BEATS } from '../count.js';
import { h, select, isFormTarget } from '../dom.js';
import { Mic } from '../music/mic.js';
import { INSTRUMENT_PROFILES } from '../music/instrument.js';
import { getCtx, scheduleClick, scheduleFreq, stopAll, outputLatencyMs, loadBank, enqueue } from '../music/audio.js';
import { transcribe, toNotation } from '../music/transcribe.js';
import { shiftPitch, toRest, toNote, shorter, longer, moveToNextBar, addBar, removeLastBar } from '../music/scoreEdit.js';
import { buildSong } from '../music/songs.js';
import { pitchClassName, keyLabel } from '../music/theory.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createVolumeControl } from '../ui/volume.js';
import { load, save } from '../storage.js';
import { createDrawer, section, row, toggle } from '../ui/drawer.js';
import { useHeaderSettings } from '../ui/settingsHub.js';
import { createFingerboard } from '../ui/fingerboard.js';
import { spellMap } from '../music/fingering.js';
import { takeForWrite } from '../ui/handoff.js';
import { transcribeAudio, detectFor } from '../music/fromAudio.js';

const DEFAULTS = { bpm: 80, meter: '4/4', names: true, fingers: true, sound: 'violin', board: true };
const SOUNDS = [['violin', 'Violino solo'], ['violinSso', 'Violino SSO (vibrato gravado)'], ['violinSsoN', 'Violino SSO (vibrato próprio)'], ['piano', 'Piano'], ['guitar', 'Violão de nylon']];
const METERS = [['4/4', '4/4 (quatro tempos)'], ['3/4', '3/4 (valsa)'], ['2/4', '2/4 (dois tempos)']];
const LOOKAHEAD = 0.25; // segundos de cliques agendados à frente

export function mountWrite(root) {
  const cfg = { ...DEFAULTS, ...load('cfg.write', DEFAULTS) };
  const persist = () => save('cfg.write', cfg);
  const meter = () => cfg.meter.split('/').map(Number);
  const beatMs = () => 60000 / cfg.bpm;

  let run = null; // { startPerf, countBeats, frames, nextClick, t0, timer, raf, last }
  let result = null; // { notation, keyN, bars }
  let renderToken = '';
  let ctrl = null; // controle da pauta desenhada
  let song = null;
  let play = null; // { raf, end }
  let alive = true;
  let sel = -1; // nota selecionada para editar (índice do evento)

  // ---- microfone -----------------------------------------------------------------------------------
  const prof = INSTRUMENT_PROFILES.violin;
  const heard = h('div', { class: 'wr-heard', 'aria-live': 'off' }, '—');
  const mic = new Mic((f) => {
    const midi = f.freq && f.clarity >= 0.85 ? 12 * Math.log2(f.freq / 440) + 69 : null;
    if (run) run.frames.push({ t: f.t, midi, rms: f.rms ?? 0 });
    heard.textContent = midi == null ? '—' : `${pitchClassName(midi)}${Math.floor(Math.round(midi) / 12) - 1}`;
  }, prof.mic);

  // ---- tela ----------------------------------------------------------------------------------------
  const status = h('div', { class: 'wr-status', role: 'status' });
  const btnGo = h('button', { class: 'btn primary wr-go', type: 'button', onclick: () => (run ? stop() : start()) });
  const bpmLbl = h('span', { class: 'wr-bpm' });
  const slider = createSlider({
    label: 'Andamento', min: 40, max: 160, step: 1, value: cfg.bpm, compact: true, format: () => '',
    onInput: (v) => setBpm(v), onChange: (v) => setBpm(v),
  });
  slider.el.querySelector('.sl-val')?.remove();
  const meterSel = select(METERS, cfg.meter, (v) => { cfg.meter = v; persist(); });
  const vol = createVolumeControl({ inst: false, iconOnly: true });
  const staff = h('div', { class: 'staff paper wide wr-staff' });
  const empty = h('div', { class: 'wr-empty' }, 'Aperte “Gravar”, escute a contagem e toque. As notas aparecem na pauta conforme você toca, no tempo do metrônomo.');
  const out = h('textarea', { class: 'wr-out', readonly: true, rows: 3, 'aria-label': 'Notação escrita' });
  const btnPlay = h('button', { class: 'btn wr-go wr-play', type: 'button', onclick: () => (play ? stopPlay() : startPlay()) }, '▶ Ouvir');
  const btnCopy = h('button', { class: 'btn', type: 'button', onclick: copy }, 'Copiar notação');
  const resultBox = h('details', { class: 'wr-result' }, h('summary', { text: 'Texto da partitura (avançado)' }), h('div', { class: 'wr-result-h' }, h('span', { class: 'wr-edit-hint', text: 'O mesmo formato das músicas do app, para copiar e guardar.' }), btnCopy), out);
  btnPlay.hidden = true;
  resultBox.hidden = true;

  // ---- edição ---------------------------------------------------------------------------------------
  const tb = (label, title, fn) => h('button', { class: 'btn wr-tb', type: 'button', title, 'aria-label': title, onclick: fn }, label);
  const keySel = select(Array.from({ length: 11 }, (_, i) => [String(i - 5), keyLabel(i - 5)]), '0', (v) => {
    if (!result?.grid) return;
    result.keyN = Number(v);
    result.notation = toNotation(result.grid, result.keyN);
    draw(true);
  });
  const btnRest = tb('Pausa', 'Transforma a nota em pausa (e a pausa em nota)', () => edit((g, i) => (song?.events[i]?.rest ? toNote(g, i) : toRest(g, i))));
  const editBar = h('div', { class: 'wr-edit' },
    h('div', { class: 'wr-edit-h' }, h('strong', { text: 'Editar' }), h('span', { class: 'wr-edit-hint' }, 'Toque numa nota da pauta e ajuste.', h('span', { class: 'wr-keys', text: ' Teclas: ← → escolhem, ↑ ↓ mudam a altura (Shift = oitava), [ ] a duração, Delete vira pausa.' }))),
    h('div', { class: 'wr-edit-b' },
      tb('◀', 'Nota anterior', () => select_(sel - 1)), tb('▶', 'Próxima nota', () => select_(sel + 1)),
      tb('½ tom ↑', 'Sobe meio tom', () => edit((g, i) => shiftPitch(g, i, 1), true)), tb('½ tom ↓', 'Desce meio tom', () => edit((g, i) => shiftPitch(g, i, -1), true)),
      tb('8ª ↑', 'Sobe uma oitava', () => edit((g, i) => shiftPitch(g, i, 12), true)), tb('8ª ↓', 'Desce uma oitava', () => edit((g, i) => shiftPitch(g, i, -12), true)),
      tb('Mais curta', 'Diminui a duração (o que sobra vira pausa)', () => edit((g, i) => shorter(g, i))), tb('Mais longa', 'Aumenta a duração, usando a pausa seguinte', () => edit((g, i) => longer(g, i))),
      tb('Compasso ▸', 'Leva a nota para o começo do próximo compasso (depois use “Mais longa” para ela durar)', () => edit((g, i) => moveToNextBar(g, i, meter()[0] * 2))),
      btnRest,
      tb('+ Compasso', 'Acrescenta um compasso no fim', () => edit((g) => ({ grid: addBar(g, meter()[0] * 2), idx: sel }), false, true)),
      tb('− Compasso', 'Tira o último compasso', () => edit((g) => ({ grid: removeLastBar(g), idx: Math.min(sel, g.flat().length - 1) }), false, true)),
      h('label', { class: 'wr-key' }, 'Armadura ', keySel)));
  editBar.hidden = true;

  const banner = h('div', { class: 'wr-incoming' });
  banner.hidden = true;
  const btnCfg = h('button', { type: 'button', hidden: true, onclick: () => dr.set(true) });
  const dr = createDrawer('Ajustes de Escrever', btnCfg);
  dr.body.append(section('🎼', 'Partitura',
    row('Nomes das notas', 'Escreve o nome (Dó, Ré…) embaixo de cada nota.', toggle(cfg.names, (v) => { cfg.names = v; persist(); draw(true); })),
    row('Dedos', 'Mostra o número do dedo acima das notas.', toggle(cfg.fingers, (v) => { cfg.fingers = v; persist(); draw(true); })),
    row('Braço do violino', 'Mostra no braço as notas que vão tocar, como em Praticar.', toggle(cfg.board !== false, (v) => { cfg.board = v; persist(); paintBoard(); }))),
  section('🔊', 'Som',
    row('Som ao ouvir', 'Instrumento usado em “Ouvir” e ao tocar uma nota.', select(SOUNDS, cfg.sound, (v) => { cfg.sound = v; persist(); loadBank(v); }))));
  useHeaderSettings(btnCfg);

  // braço do violino (o mesmo de Praticar): mostra a nota da vez e as do compasso atual e do próximo
  const board = createFingerboard({ position: '1' });
  const boardHost = h('div', { class: 'graph-host wr-board' }, board.el);
  boardHost.hidden = true;
  let boardIdx = -2;
  function paintBoard() { boardHost.hidden = cfg.board === false || !song || !!run || !result?.notation; if (!boardHost.hidden) { board.setConfig({ fold: false, back: 4000, ahead: 0, tolCents: 40, nearest: false, maxSamples: 400, position: '1' }); boardIdx = -2; showBoardFor(sel >= 0 ? sel : (song.events.find((e) => !e.rest)?.idx ?? 0)); } }
  function showBoardFor(idx) {
    if (!song || boardHost.hidden || idx === boardIdx) return;
    boardIdx = idx;
    const e = song.events[idx];
    if (!e) return;
    const bar = e.bar;
    const notes = song.events.filter((x) => !x.rest && x.bar >= bar && x.bar <= bar + 1);
    if (!notes.length) return;
    board.setNames(spellMap(notes.map((n) => ({ step: n.pitch.step, acc: n.pitch.acc }))));
    board.setScale([...new Set(notes.map((n) => n.midi))]);
    if (!e.rest) board.setTargets([{ t0: -Infinity, t1: Infinity, midi: e.midi }]);
  }

  root.append(h('section', { class: 'card wr-card' },
    h('div', { class: 'wr-top' },
      h('div', {}, h('h2', { class: 'wr-title', text: 'Escrever partitura' }), h('p', { class: 'wr-sub', text: 'Toque o violino e a pauta se escreve sozinha.' })),
      h('div', { class: 'wr-heard-box' }, h('span', { class: 'wr-heard-l', text: 'Ouvindo' }), heard)),
    h('div', { class: 'wr-ctl' }, h('div', { class: 'wr-tempo' }, h('div', { class: 'wr-tr' }, slider.el, vol.el), bpmLbl), meterSel, h('div', { class: 'wr-btns' }, btnGo, btnPlay))),
  // a tela entra em dois blocos, como as outras abas (barra de controles + área de trabalho): a animação de troca fica igual
  h('section', { class: 'card wr-card' }, banner, status, staff, boardHost, empty, editBar, resultBox), dr.scrim, dr.drawer, btnCfg);

  // trilha vinda do Separar: vira partitura a partir do áudio (andamento estimado)
  const incoming = takeForWrite();
  if (incoming) {
    const info = h('span', { class: 'wr-in-t', text: `Trilha pronta: ${incoming.label} — ${incoming.name} (${incoming.seconds.toFixed(0)} s). ${incoming.info ?? ''}` });
    const bTr = h('button', { class: 'btn primary wr-go', type: 'button', onclick: async () => {
      bTr.disabled = true; status.textContent = 'Analisando a trilha…';
      try {
        // detector: a rede Basic Pitch (melhor com vibrato e acompanhamento vazado); se não carregar, o detector simples
        let noteFinder = null;
        try {
          const [bp, sep] = await Promise.all([import('../music/basicPitch.js'), import('../music/separate.js')]);
          status.textContent = 'Carregando o detector de notas…';
          const model = await bp.loadBasicPitch(sep.loadOrt);
          noteFinder = (x, sr) => bp.basicPitchNotes(model, x, sr, { yieldFn: () => new Promise((res) => setTimeout(res)), onProgress: (p) => { status.textContent = `Ouvindo as notas… ${Math.round(p * 100)}%`; } });
        } catch { status.textContent = 'Analisando a trilha (detector simples)…'; }
        const r = await transcribeAudio(incoming.mono, incoming.sr, { noteFinder, meter: meter(), bpm: incoming.bpm ? Math.max(40, Math.min(160, incoming.bpm)) : null, keyN: incoming.keyN ?? null, detect: detectFor(incoming.label), yieldFn: () => new Promise((res) => setTimeout(res)) });
        if (!alive) return;
        cfg.bpm = Math.max(40, Math.min(160, r.bpm)); persist(); slider.set(cfg.bpm); paintBpm();
        result = r; sel = -1;
        status.textContent = r.notes ? `Pronto: ${r.bars} ${r.bars === 1 ? 'compasso' : 'compassos'}, ${r.notes} notas, andamento ${r.estimated ? 'estimado em ' : ''}${cfg.bpm} bpm. Havia nota em ${Math.round(Math.min(1, r.stats.voiced / Math.max(1, r.stats.frames)) * 100)}% do trecho. Confira e ajuste: o andamento e as notas podem precisar de correção.` : 'Não encontrei notas nessa trilha.';
        draw(true);
      } catch (err) { status.textContent = `Não consegui transcrever: ${err?.message || err}`; } finally { bTr.disabled = false; }
    } }, '✍ Transcrever');
    banner.append(info, bTr);
    banner.hidden = false;
  }
  function setBpm(v) { cfg.bpm = Math.round(v); persist(); paintBpm(); }
  function paintBpm() { bpmLbl.textContent = `${cfg.bpm} bpm · ${tempoName(cfg.bpm)}`; }
  function paintBtn() { btnGo.textContent = run ? '■ Parar' : '● Gravar'; btnGo.classList.toggle('on', !!run); btnGo.setAttribute('aria-pressed', String(!!run)); }
  paintBpm(); paintBtn();

  // ---- gravação ------------------------------------------------------------------------------------
  async function start() {
    stopPlay();
    status.textContent = '';
    if (!mic.active) {
      try { mic.detect = prof.mic; await mic.start(); } catch (err) {
        status.textContent = err.name === 'NotSupportedError' ? 'Este navegador não permite microfone (use HTTPS ou localhost).' : 'Microfone bloqueado. Permita o acesso no ícone de cadeado da barra de endereço e tente de novo.';
        return;
      }
    }
    const c = getCtx();
    await c.resume?.();
    const lead = 0.5;
    const t0 = c.currentTime + lead;
    const countBeats = COUNT_BEATS;
    const startPerf = performance.now() + lead * 1000 + countBeats * beatMs();
    result = null;
    sel = -1;
    run = { t0, startPerf, countBeats, frames: [], k: 0, last: '' };
    run.timer = setInterval(schedule, 60);
    schedule();
    run.raf = requestAnimationFrame(tick);
    resultBox.hidden = true;
    paintBtn();
  }
  function schedule() {
    if (!run) return;
    const c = getCtx();
    const b = beatMs() / 1000;
    const per = meter()[0];
    while (run.t0 + run.k * b < c.currentTime + LOOKAHEAD) {
      scheduleClick(run.t0 + run.k * b, run.k < COUNT_BEATS ? run.k === 0 : (run.k - COUNT_BEATS) % per === 0); // acento: 1 da contagem e 1º tempo de cada compasso depois dela
      run.k++;
    }
  }
  const startMs = () => run.startPerf + outputLatencyMs(); // você toca no que ouve: o relógio do que se ouve está atrasado pela saída
  function build(final) {
    const r = run ?? result?.run;
    const now = performance.now();
    const elapsedBars = Math.max(1, Math.floor((now - startMs()) / (beatMs() * meter()[0])) + 1);
    return transcribe(r.frames, { bpm: cfg.bpm, startMs: startMs(), meter: meter(), minBars: final ? 1 : elapsedBars, trim: final });
  }
  function tick() {
    if (!run) return;
    const now = performance.now();
    if (now < run.startPerf) {
      const k = Math.floor((now - outputLatencyMs() - (run.startPerf - run.countBeats * beatMs())) / beatMs()) + 1;
      status.textContent = k < 1 ? 'Prepare-se…' : `Contagem: ${Math.min(k, run.countBeats)}`;
    } else {
      const bar = Math.floor((now - startMs()) / (beatMs() * meter()[0])) + 1;
      status.textContent = `Gravando — compasso ${Math.max(1, bar)}`;
      if (now - (run.lastBuild ?? 0) > 280) { run.lastBuild = now; result = { ...build(false), run }; draw(); }
    }
    run.raf = requestAnimationFrame(tick);
  }
  function stop() {
    if (!run) return;
    clearInterval(run.timer);
    cancelAnimationFrame(run.raf);
    stopAll();
    const r = run;
    run = null;
    mic.stop();
    heard.textContent = '—';
    run = r; // build usa o relógio da gravação
    result = { ...build(true), run: r };
    run = null;
    status.textContent = result.notes ? `Pronto: ${result.bars} ${result.bars === 1 ? 'compasso' : 'compassos'}, ${result.notes} notas.` : 'Não ouvi nenhuma nota. Confira o microfone e toque mais perto.';
    paintBtn();
    draw(true);
  }

  // ---- pauta ---------------------------------------------------------------------------------------
  function draw(force) {
    const key = `${result?.notation}|${result?.keyN}|${cfg.names}|${cfg.fingers}|${cfg.meter}`;
    if (!force && key === renderToken) return;
    renderToken = key;
    empty.hidden = !!result?.notation;
    staff.hidden = !result?.notation;
    resultBox.hidden = !result?.notation || !!run;
    btnPlay.hidden = !result?.notation || !!run;
    editBar.hidden = !result?.grid || !result?.notation || !!run;
    if (result?.grid) keySel.value = String(result.keyN);
    out.value = result?.notation ?? '';
    if (!result?.notation) return;
    import('../render/songStaff.js').then(({ renderSong }) => {
      try {
        song = buildSong({ id: 'escrever', title: 'Minha partitura', keyN: result.keyN, meter: meter(), tempo: cfg.bpm, notation: result.notation, harmony: [] });
        ctrl = renderSong(staff, song, { names: cfg.names, fingers: cfg.fingers });
        paintSel();
        paintBoard();
      } catch (err) { staff.textContent = `Não consegui desenhar: ${err.message}`; }
    });
  }
  // ---- ouvir a partitura escrita ----------------------------------------------------------------------------
  const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
  const vbank = () => (SOUNDS.some(([k]) => k === cfg.sound) ? cfg.sound : 'violin');
  async function startPlay() {
    if (!song || run || play) return;
    const c = getCtx();
    c.resume?.();
    const bank = vbank();
    btnPlay.textContent = 'Carregando o som…';
    btnPlay.disabled = true;
    await loadBank(bank); // sem isso a primeira vez toca o sintetizador simples
    btnPlay.disabled = false;
    if (!song || run) { btnPlay.textContent = '▶ Ouvir'; return; }
    const b = beatMs() / 1000;
    const t0 = c.currentTime + 0.35;
    enqueue(song.events.filter((e) => !e.rest).map((e) => {
      const run = (t, d) => scheduleFreq(midiHz(e.midi), t, d, { bank, gain: 0.4, kind: 'inst' });
      return { at: t0 + e.startBeat * b, dur: e.beats * b * 0.97, voice: 'main', run };
    }));
    const total = song.bars * song.barBeats;
    play = { raf: 0, end: t0 + total * b + 0.3 };
    btnPlay.textContent = '■ Parar';
    const step = () => {
      if (!play) return;
      const now = c.currentTime;
      if (now >= play.end) { stopPlay(); return; }
      const beat = (now - outputLatencyMs() / 1000 - t0) / b;
      ctrl?.fadePlayhead?.(Math.min(1, Math.max(0, (beat + 0.5) / 0.5)));
      let cur = song.events[0];
      for (const e of song.events) { if (e.startBeat <= Math.max(0, beat) + 1e-6) cur = e; else break; }
      if (cur && beat >= 0) { ctrl?.setPlayhead(cur.idx, (beat - cur.startBeat) / cur.beats); if (!cur.rest) { ctrl?.setActive(cur.idx); showBoardFor(cur.idx); } }
      play.raf = requestAnimationFrame(step);
    };
    play.raf = requestAnimationFrame(step);
  }
  function stopPlay() {
    if (!play) return;
    cancelAnimationFrame(play.raf);
    play = null;
    stopAll();
    ctrl?.fadePlayhead?.(0);
    ctrl?.setActive?.(-1);
    btnPlay.textContent = '▶ Ouvir';
  }
  // ---- edição: escolher a nota na pauta e ajustar -------------------------------------------------------------
  function paintSel() {
    staff.querySelectorAll('.wr-selbox').forEach((n) => n.remove());
    if (!ctrl || !song || run) return;
    const g = sel >= 0 ? ctrl.noteEl(sel) : null;
    const svg = staff.querySelector('svg');
    if (!g || !svg) return;
    try {
      const b = g.getBBox();
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('class', 'wr-selbox');
      r.setAttribute('x', b.x - 5); r.setAttribute('y', b.y - 4); r.setAttribute('width', b.width + 10); r.setAttribute('height', b.height + 8); r.setAttribute('rx', 6);
      svg.appendChild(r);
    } catch { /* sem caixa */ }
  }
  function select_(i) {
    if (!song || run) return;
    sel = Math.max(0, Math.min(song.events.length - 1, i));
    paintSel();
    const e = song.events[sel];
    showBoardFor(sel);
    if (e && !e.rest) hear(e.midi);
  }
  async function hear(midi) { const c = getCtx(); c.resume?.(); const bank = vbank(); await loadBank(bank); scheduleFreq(midiHz(midi), c.currentTime + 0.02, 0.6, { bank, gain: 0.4, kind: 'inst' }); }
  /** aplica uma edição na grade; `listen`: toca a nota nova; `anySel`: vale mesmo sem nota escolhida (compassos) */
  function edit(fn, listen = false, anySel = false) {
    if (!result?.grid || run) return;
    if (sel < 0 && !anySel) { status.textContent = 'Toque numa nota da pauta para escolher o que editar.'; return; }
    stopPlay();
    const r = fn(result.grid, sel);
    if (!r) { status.textContent = 'Essa edição não cabe aqui. Se a nota está no fim do compasso, use “Compasso ▸” para levá-la ao começo do próximo e então “Mais longa”.'; return; }
    result.grid = r.grid;
    result.bars = r.grid.length;
    result.notation = toNotation(r.grid, result.keyN);
    sel = r.idx ?? sel;
    status.textContent = '';
    draw(true);
    if (listen) { const e = song?.events[sel]; if (e && !e.rest) hear(e.midi); }
  }
  staff.addEventListener('click', (ev) => {
    if (run || !ctrl || !song || !result?.grid) return;
    let best = -1;
    let bd = 26;
    for (const e of song.events) {
      const g = ctrl.noteEl(e.idx);
      if (!g) continue;
      const r = g.getBoundingClientRect();
      const dx = ev.clientX < r.left ? r.left - ev.clientX : ev.clientX > r.right ? ev.clientX - r.right : 0;
      const dy = ev.clientY < r.top ? r.top - ev.clientY : ev.clientY > r.bottom ? ev.clientY - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; best = e.idx; }
    }
    if (best >= 0) select_(best); else { sel = -1; paintSel(); }
  });
  const onKey = (e) => {
    if (isFormTarget(e) || run || sel < 0 || !result?.grid || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    const oct = e.shiftKey ? 12 : 1;
    const act = {
      ArrowLeft: () => select_(sel - 1), ArrowRight: () => select_(sel + 1),
      ArrowUp: () => edit((g, i) => shiftPitch(g, i, oct), true), ArrowDown: () => edit((g, i) => shiftPitch(g, i, -oct), true),
      '[': () => edit((g, i) => shorter(g, i)), ']': () => edit((g, i) => longer(g, i)),
      Delete: () => edit((g, i) => toRest(g, i)), Backspace: () => edit((g, i) => toRest(g, i)),
    }[k];
    if (act) { e.preventDefault(); act(); }
  };
  document.addEventListener('keydown', onKey);
  async function copy() {
    try { await navigator.clipboard.writeText(out.value); btnCopy.textContent = 'Copiado ✓'; } catch { out.select(); }
    setTimeout(() => { btnCopy.textContent = 'Copiar notação'; }, 1600);
  }
  draw(true);

  return () => {
    alive = false;
    document.removeEventListener('keydown', onKey);
    stopPlay();
    if (run) { clearInterval(run.timer); cancelAnimationFrame(run.raf); run = null; stopAll(); }
    mic.stop();
    vol.close();
    board.destroy();
  };
}
