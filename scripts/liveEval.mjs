// Régua da captação ao vivo: toca as músicas do app (violino sintético) pelo MESMO caminho do microfone — blocos do AudioWorklet
// (HopBuffer) → medidas do Worker (analyzeBlock/YIN) → NoteDetector — e mede o que o aluno sente na prática:
//  - notas pegas com a altura certa, erros de oitava, notas falsas (ataques que não existem);
//  - atraso: do ataque real até o app anunciar a nota (onset) e até a altura aparecer no braço/gráfico;
//  - erro de hora do onset (o que a calibração desconta) e quanto ele varia (o que ela não consegue descontar).
// Uso: node scripts/liveEval.mjs          (compara o motor atual com as opções)
//      import { evaluateLive } from './liveEval.mjs'  (nos testes)
import { SONGS, buildSong } from '../src/music/songs.js';
import { HopBuffer, analyzeBlock, captureConfig, ATK_MS } from '../src/music/captureCore.js';
import { NoteDetector, INSTRUMENT_PROFILES } from '../src/music/instrument.js';
import { render, beatClock } from './transEval.mjs';

const SR = 48000;
const LEAD = 0.4;

/** Escala rápida com notas repetidas (cada nota duas vezes, em colcheias a 132): o caso difícil de ataque sem mudar de altura. */
const FAST = buildSong({
  id: 'escala-repetida',
  title: 'Escala com notas repetidas',
  meter: [4, 4],
  tempo: 132,
  keyN: 2,
  notation: 'D4e D4e E4e E4e F#4e F#4e G4e G4e | A4e A4e B4e B4e C#5e C#5e D5e D5e | D5e D5e C#5e C#5e B4e B4e A4e A4e | G4e G4e F#4e F#4e E4e E4e D4q',
});
export const LIVE_SONGS = [...SONGS, FAST];

/** Clique de metrônomo (agudo e curto) em cada tempo: vaza no microfone quando não se usa fone. */
export function addClicks(x, song, sr, amp) {
  const clock = beatClock(song.tempo, song.totalBeats, 0);
  for (let b = 0; b <= song.totalBeats; b++) {
    const a = Math.floor((LEAD + clock(b)) * sr);
    for (let j = 0; j < 0.03 * sr && a + j < x.length; j++) {
      const tt = j / sr;
      x[a + j] += amp * (Math.sin(2 * Math.PI * 2000 * tt) + 0.6 * Math.sin(2 * Math.PI * 3100 * tt)) * Math.exp(-tt / 0.006);
    }
  }
}

/** Zumbido elétrico (60 Hz e harmônicos) e ruído de fundo constantes: a sala que nunca fica em silêncio. */
function addHum(x, sr, amp) {
  let r = 7;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    let s = 0;
    for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * 60 * h * t + h) / h;
    r = (r * 16807) % 2147483647;
    x[i] += amp * (s * 0.6 + (r / 2147483647 - 0.5));
  }
}

export const LIVE_SCENARIOS = {
  estavel: {},
  vibrato: { vibrato: 30 },
  sala: { reverb: 0.35, noise: 0.01 },
  metronomo: { click: 0.25 },
  'arco suave': { attack: 0.09 },
  dificil: { vibrato: 30, reverb: 0.35, noise: 0.015, click: 0.25, attack: 0.06 },
  // os casos em que o violino de verdade engana o detector
  'fund. fraca': { fund: 0.12 }, // corda grave/arco perto do cavalete: o 2º harmônico domina e o detector sobe uma oitava
  acompanhamento: { chords: 0.1, leak: 0.12 }, // piano do app saindo pela caixa e entrando no microfone
  desafinado: { detune: 35 }, // cada nota até ±35 centésimos fora
  'notas erradas': { wrong: true }, // o aluno erra algumas notas: a ajuda da partitura nunca pode aceitá-las como certas
};

/** O que o aluno toca no cenário "notas erradas": uma nota em cada seis sai meio tom acima ou um tom abaixo. */
export function played(song) {
  let k = 0;
  return {
    ...song,
    events: song.events.map((e) => {
      if (e.rest || e.hidden) return e;
      k++;
      return k % 6 === 3 ? { ...e, midi: e.midi + (k % 12 === 3 ? 1 : -2) } : e;
    }),
  };
}

/** Notas que a partitura espera por volta da hora t (ms): a da vez e a próxima, como a tela de prática sabe. */
export function expectFor(song, sc = {}) {
  const clock = beatClock(song.tempo, song.totalBeats, sc.rubato || 0);
  const ns = song.events.filter((e) => !e.rest && !e.hidden).map((e) => ({ midi: e.midi, t0: (LEAD + clock(e.startBeat)) * 1000, t1: (LEAD + clock(e.startBeat + e.beats)) * 1000 }));
  return (t) => {
    const i = ns.findIndex((n) => t >= n.t0 - 150 && t < n.t1);
    if (i < 0) { const nx = ns.find((n) => n.t0 > t); return nx ? [nx.midi] : []; }
    return ns[i + 1] ? [ns[i].midi, ns[i + 1].midi] : [ns[i].midi];
  };
}

/** A mesma música noutra oitava (violão e teclado tocam mais grave). */
const shift = (song, semis) => (semis ? { ...song, events: song.events.map((e) => (e.rest ? e : { ...e, midi: e.midi + semis })) } : song);

/** Passa o áudio pela captura simulada. Retorna os onsets ({ t, midi, emit }) e a altura mostrada quadro a quadro ({ emit, shown }). */
export function runCapture(x, sr, { fast = true, win, hopMs, detect = {}, detector = {}, atk = true, expect = null } = {}) {
  const cc = captureConfig(sr, detect, { fast, win, hopMs });
  const hb = new HopBuffer(cc.win, cc.hop);
  const det = new NoteDetector(detector);
  const lagMs = (cc.win / 2 / sr) * 1000;
  const onsets = [];
  const shown = [];
  const Q = 128; // o AudioWorklet entrega quanta de 128 amostras
  for (let i = 0; i < x.length; i += Q) {
    const r = hb.push(x.subarray(i, Math.min(x.length, i + Q)), i / sr, sr);
    if (!r) continue;
    const emit = r.endSec * 1000;
    const a = analyzeBlock(r.buf, sr, detect, false, expect ? expect(emit - lagMs) : null);
    const f = { t: emit - lagMs, rms: a.rmsLow, freq: a.freq, clarity: a.clarity, hints: a.hints };
    if (atk) { f.rmsAtk = a.rmsAtk; f.tAtk = emit - ATK_MS / 2; }
    const out = det.update(f);
    if (out.onset) onsets.push({ ...out.onset, emit });
    shown.push({ emit, shown: out.shown });
  }
  return { onsets, shown, cc };
}

const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pctl = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

/** Compara o que a captura achou com as notas tocadas de verdade. */
export function scoreLive(song, cap, sc = {}, target = song) {
  const clock = beatClock(song.tempo, song.totalBeats, sc.rubato || 0);
  const truth = song.events.filter((e) => !e.rest && !e.hidden).map((e) => ({
    midi: e.midi, t0: (LEAD + clock(e.startBeat)) * 1000, t1: (LEAD + clock(e.startBeat + e.beats)) * 1000,
  }));
  const want = target.events.filter((e) => !e.rest && !e.hidden).map((e) => e.midi);
  const used = new Set();
  let right = 0, octave = 0, wrong = 0, missed = 0, falseAccept = 0, errs = 0;
  const err = [];
  const lat = [];
  const showLat = [];
  truth.forEach((n, j) => {
    const dur = n.t1 - n.t0;
    const slip = want[j] !== n.midi; // o aluno tocou outra nota que não a da partitura
    if (slip) errs++;
    let best = -1;
    cap.onsets.forEach((o, k) => {
      if (used.has(k) || o.t < n.t0 - 120 || o.t > n.t0 + Math.min(250, dur * 0.7)) return;
      if (best < 0 || Math.abs(o.t - n.t0) < Math.abs(cap.onsets[best].t - n.t0)) best = k;
    });
    if (best < 0) missed++;
    else {
      used.add(best);
      const o = cap.onsets[best];
      const d = Math.round(o.midi) - n.midi;
      if (d === 0) { right++; err.push(o.t - n.t0); lat.push(o.emit - n.t0); } else if (d % 12 === 0) octave++; else wrong++;
      if (slip && Math.round(o.midi) === want[j]) falseAccept++;
    }
    const s = cap.shown.find((f) => f.emit >= n.t0 && f.emit < n.t1 && f.shown != null && Math.abs(f.shown - n.midi) < 0.5);
    if (s) showLat.push(s.emit - n.t0);
  });
  const N = truth.length;
  const e0 = median(err);
  return {
    falseAccept: errs ? falseAccept / errs : 0,
    right: right / N, octave: octave / N, wrong: wrong / N, missed: missed / N, extra: (cap.onsets.length - used.size) / N,
    errMed: e0, errSpread: median(err.map((v) => Math.abs(v - e0))), latMed: median(lat), latP90: pctl(lat, 0.9), showMed: median(showLat),
  };
}

const KEYS = ['falseAccept', 'right', 'octave', 'wrong', 'missed', 'extra', 'errMed', 'errSpread', 'latMed', 'latP90', 'showMed'];

/** Roda uma configuração da captura em todas as músicas e cenários: { rows, avg: { [cenário]: placar médio } }. */
export function evaluateLive({ songs = LIVE_SONGS, scenarios = LIVE_SCENARIOS, win, hopMs, detector = {}, atk = true, fast = true, hint = false, instrument = 'violin', transpose = 0 } = {}) {
  const detect = INSTRUMENT_PROFILES[instrument].mic;
  const rows = [];
  for (const s0 of songs) {
    const s = shift(s0, transpose);
    for (const [name, sc] of Object.entries(scenarios)) {
      const p = sc.wrong ? played(s) : s; // o que sai do violino
      const x = render(p, { ...sc, sr: SR, lead: LEAD });
      if (sc.click) addClicks(x, s, SR, sc.click);
      if (sc.hum) addHum(x, SR, sc.hum);
      const cap = runCapture(x, SR, { fast, win, hopMs, detect, detector, atk, expect: hint ? expectFor(s, sc) : null });
      rows.push({ song: s.id, scenario: name, ...scoreLive(p, cap, sc, s) });
    }
  }
  const avg = {};
  for (const name of Object.keys(scenarios)) {
    const rs = rows.filter((r) => r.scenario === name);
    avg[name] = Object.fromEntries(KEYS.map((k) => [k, rs.reduce((a, r) => a + (Number.isNaN(r[k]) ? 0 : r[k]), 0) / rs.length]));
  }
  return { rows, avg };
}

const pct = (v) => `${Math.round(v * 100)}%`.padStart(5);
const ms = (v) => `${Math.round(v)}`.padStart(5);
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('liveEval.mjs')) {
  const CONFIGS = [
    ['antigo 4096/30ms', { win: 4096, hopMs: 30, atk: false }],
    ['atual', {}],
    ['atual + partitura', { hint: true }],
    ...(process.argv.includes('--todas') ? [
      ['4096/30ms + ataque curto', { win: 4096, hopMs: 30 }],
      ['2048/30ms', { win: 2048, hopMs: 30 }],
      ['2048/10ms', { win: 2048, hopMs: 10 }],
      ['2048/10ms conf 40ms', { win: 2048, hopMs: 10, detector: { confirmMs: 40 } }],
      ['1024/10ms', { win: 1024, hopMs: 10 }],
      ['1024/10ms conf 40ms', { win: 1024, hopMs: 10, detector: { confirmMs: 40 } }],
    ] : []),
  ];
  for (const [label, c] of CONFIGS) {
    const { avg } = evaluateLive(c);
    console.log(`\n== ${label} ==`);
    console.log('cenário         certas oitava errada perdida falsas | hora±var  atraso(med/p90) mostra | erro aceito');
    for (const [k, v] of Object.entries(avg)) {
      console.log(`${k.padEnd(15)} ${pct(v.right)}  ${pct(v.octave)}  ${pct(v.wrong)}  ${pct(v.missed)}  ${pct(v.extra)} | ${ms(v.errMed)}±${Math.round(v.errSpread)}  ${ms(v.latMed)}/${ms(v.latP90)}    ${ms(v.showMed)}${k === 'notas erradas' ? `  | ${pct(v.falseAccept)}` : ''}`);
    }
  }
}
