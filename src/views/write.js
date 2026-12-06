// Escrever: toque o violino com o metrônomo e a partitura aparece na pauta, no tempo em que você toca.
import { h, select } from '../dom.js';
import { Mic } from '../music/mic.js';
import { INSTRUMENT_PROFILES } from '../music/instrument.js';
import { getCtx, scheduleClick, scheduleFreq, stopAll, outputLatencyMs, loadBank } from '../music/audio.js';
import { transcribe, segmentFrames, estimateTempo } from '../music/transcribe.js';
import { WINDOW, hopFor, analyzeBlock } from '../music/captureCore.js';
import { buildSong } from '../music/songs.js';
import { pitchClassName } from '../music/theory.js';
import { createSlider, tempoName } from '../ui/slider.js';
import { createVolumeControl } from '../ui/volume.js';
import { load, save } from '../storage.js';

const DEFAULTS = { bpm: 80, meter: '4/4', names: true, fingers: true };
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
  const fileIn = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.ogg', hidden: true, onchange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) fromFile(f); } });
  const btnFile = h('button', { class: 'btn wr-file', type: 'button', onclick: () => { if (!run && !busy) fileIn.click(); } }, '📂 Carregar áudio');
  let busy = false;
  const staff = h('div', { class: 'staff paper wide wr-staff' });
  const empty = h('div', { class: 'wr-empty' }, 'Aperte “Gravar”, escute a contagem e toque. As notas aparecem na pauta conforme você toca, no tempo do metrônomo.');
  const out = h('textarea', { class: 'wr-out', readonly: true, rows: 3, 'aria-label': 'Notação escrita' });
  const btnPlay = h('button', { class: 'btn primary wr-play', type: 'button', onclick: () => (play ? stopPlay() : startPlay()) }, '▶ Ouvir');
  const btnCopy = h('button', { class: 'btn', type: 'button', onclick: copy }, 'Copiar notação');
  const resultBox = h('div', { class: 'wr-result' }, h('div', { class: 'wr-result-h' }, h('strong', { text: 'Notação' }), h('div', { class: 'wr-result-b' }, btnPlay, btnCopy)), out);
  resultBox.hidden = true;

  const opts = h('div', { class: 'wr-opts' },
    h('label', { class: 'wr-opt' }, h('input', { type: 'checkbox', checked: cfg.names, onchange: (e) => { cfg.names = e.target.checked; persist(); draw(true); } }), ' Nomes das notas'),
    h('label', { class: 'wr-opt' }, h('input', { type: 'checkbox', checked: cfg.fingers, onchange: (e) => { cfg.fingers = e.target.checked; persist(); draw(true); } }), ' Dedos'));

  root.append(h('section', { class: 'card wr-card' },
    h('div', { class: 'wr-top' },
      h('div', {}, h('h2', { class: 'wr-title', text: 'Escrever partitura' }), h('p', { class: 'wr-sub', text: 'Toque o violino e a pauta se escreve sozinha.' })),
      h('div', { class: 'wr-heard-box' }, h('span', { class: 'wr-heard-l', text: 'Ouvindo' }), heard)),
    h('div', { class: 'wr-ctl' }, h('div', { class: 'wr-tempo' }, slider.el, bpmLbl), meterSel, vol.el, btnFile, fileIn, btnGo),
    status, opts, staff, empty, resultBox));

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
    const countBeats = meter()[0];
    const startPerf = performance.now() + lead * 1000 + countBeats * beatMs();
    result = null;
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
      scheduleClick(run.t0 + run.k * b, run.k % per === 0);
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

  // ---- arquivo de áudio (mp3, wav…): analisa o arquivo inteiro e escreve a partitura ------------------------
  async function fromFile(file) {
    if (busy || run) return;
    stopPlay();
    busy = true;
    btnFile.disabled = true;
    result = null;
    try {
      status.textContent = 'Lendo o arquivo…';
      const buf = await getCtx().decodeAudioData(await file.arrayBuffer());
      const maxSec = 90;
      const sr = buf.sampleRate;
      const n = Math.min(buf.length, Math.floor(maxSec * sr));
      const ch = buf.numberOfChannels;
      const mono = new Float32Array(n);
      for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
      const hop = hopFor(sr);
      const frames = [];
      for (let i = 0, k = 0; i + WINDOW <= n; i += hop, k++) {
        const r = analyzeBlock(mono.subarray(i, i + WINDOW), sr, prof.mic);
        frames.push({ t: ((i + WINDOW / 2) / sr) * 1000, midi: r.freq && r.clarity >= 0.85 ? 12 * Math.log2(r.freq / 440) + 69 : null, rms: r.rms });
        if (k % 40 === 0) { status.textContent = `Analisando… ${Math.round((i / n) * 100)}%`; await new Promise((res) => setTimeout(res)); }
      }
      const found = segmentFrames(frames);
      const first = found[0];
      if (!first) { status.textContent = 'Não encontrei notas nesse áudio. Funciona com uma nota por vez (violino ou outro instrumento solo), sem acompanhamento.'; draw(true); return; }
      // a 1ª nota vale o 1º tempo; o andamento é o do controle acima (ajuste e carregue de novo se ficar torto)
      // andamento: estimado pelos ataques das notas (grade de colcheias que melhor encaixa); a 1ª nota marca o começo do compasso
      const est = estimateTempo(found);
      if (est) { cfg.bpm = est.bpm; persist(); slider.set(est.bpm); paintBpm(); }
      result = transcribe(frames, { bpm: cfg.bpm, startMs: est ? est.startMs : first.t0, meter: meter(), minBars: 1, trim: true });
      status.textContent = `Pronto: ${result.bars} ${result.bars === 1 ? 'compasso' : 'compassos'}, ${result.notes} notas${buf.length > n ? ` (só os primeiros ${maxSec} s)` : ''}. Andamento estimado: ${cfg.bpm} bpm. Se o ritmo ficou torto, ajuste o andamento e carregue de novo.`;
    } catch (err) {
      status.textContent = 'Não consegui ler esse arquivo. Tente mp3, wav ou m4a.';
    } finally {
      busy = false;
      btnFile.disabled = false;
      draw(true);
    }
  }

  // ---- pauta ---------------------------------------------------------------------------------------
  function draw(force) {
    const key = `${result?.notation}|${result?.keyN}|${cfg.names}|${cfg.fingers}|${cfg.meter}`;
    if (!force && key === renderToken) return;
    renderToken = key;
    empty.hidden = !!result?.notation;
    staff.hidden = !result?.notation;
    resultBox.hidden = !result?.notation || !!run;
    out.value = result?.notation ?? '';
    if (!result?.notation) return;
    import('../render/songStaff.js').then(({ renderSong }) => {
      try {
        song = buildSong({ id: 'escrever', title: 'Minha partitura', keyN: result.keyN, meter: meter(), tempo: cfg.bpm, notation: result.notation, harmony: [] });
        ctrl = renderSong(staff, song, { names: cfg.names, fingers: cfg.fingers });
      } catch (err) { staff.textContent = `Não consegui desenhar: ${err.message}`; }
    });
  }
  // ---- ouvir a partitura escrita ----------------------------------------------------------------------------
  const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
  const vbank = () => (['violinSso', 'violinSsoN'].includes(load('pref.violinBank', 'violin')) ? load('pref.violinBank', 'violin') : 'violin');
  function startPlay() {
    if (!song || run) return;
    const c = getCtx();
    c.resume?.();
    const bank = vbank();
    loadBank(bank);
    const b = beatMs() / 1000;
    const t0 = c.currentTime + 0.35;
    song.events.forEach((e) => { if (!e.rest) scheduleFreq(midiHz(e.midi), t0 + e.startBeat * b, e.beats * b * 0.97, { bank, gain: 0.4, kind: 'inst' }); });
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
      if (cur && beat >= 0) { ctrl?.setPlayhead(cur.idx, (beat - cur.startBeat) / cur.beats); if (!cur.rest) ctrl?.setActive(cur.idx); }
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
  async function copy() {
    try { await navigator.clipboard.writeText(out.value); btnCopy.textContent = 'Copiado ✓'; } catch { out.select(); }
    setTimeout(() => { btnCopy.textContent = 'Copiar notação'; }, 1600);
  }
  draw(true);

  return () => {
    stopPlay();
    if (run) { clearInterval(run.timer); cancelAnimationFrame(run.raf); run = null; stopAll(); }
    mic.stop();
    vol.close();
  };
}
