// Régua da transcrição: toca as músicas do app (som sintético de violino, com vibrato e, se pedido, andamento oscilando e
// acompanhamento vazando), transcreve e compara com a partitura certa.
// Uso: node scripts/transEval.mjs            (tabela por música e cenário)
//      import { evaluate } from './transEval.mjs'  (nos testes)
import { SONGS } from '../src/music/songs.js';
import { transcribeAudio } from '../src/music/fromAudio.js';

const SR = 22050;

/** Hora (s) de cada batida, com o andamento oscilando `rubato` (0 = fixo; 0.08 = ±8%). */
function beatClock(bpm, totalBeats, rubato) {
  const t = [0];
  const step = 1 / 16;
  let acc = 0;
  for (let b = 0; b < totalBeats + 4; b += step) {
    const f = 1 + rubato * Math.sin((2 * Math.PI * b) / 16);
    acc += (60 / (bpm * f)) * step;
    t.push(acc);
  }
  return (beat) => { const k = beat / step; const i = Math.floor(k); const fr = k - i; return t[i] + (t[i + 1] - t[i]) * fr; };
}

/** Sintetiza a melodia: série harmônica tipo violino, vibrato, arco (ataque/soltura) e uma folga curta entre notas. */
export function render(song, { rubato = 0, leak = 0, seed = 1, lead = 0.4 } = {}) {
  const clock = beatClock(song.tempo, song.totalBeats, rubato);
  const total = lead + clock(song.totalBeats) + 0.5;
  const x = new Float32Array(Math.ceil(total * SR));
  let rnd = seed;
  const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  const notes = song.events.filter((e) => !e.rest && !e.hidden);
  for (const e of notes) {
    const t0 = lead + clock(e.startBeat);
    const t1 = lead + clock(e.startBeat + e.beats) - 0.025;
    const f = 440 * 2 ** ((e.midi - 69) / 12);
    const a = Math.floor(t0 * SR);
    const len = Math.max(1, Math.floor((t1 - t0) * SR));
    const ph = rand() * 6.28;
    const amp = 0.18 + rand() * 0.06;
    for (let j = 0; j < len && a + j < x.length; j++) {
      const tt = j / SR;
      const vib = 1 + 0.0045 * Math.sin(2 * Math.PI * 5.6 * tt + ph) * Math.min(1, tt / 0.25);
      let s = 0;
      for (let h = 1; h <= 7; h++) s += Math.sin(2 * Math.PI * f * h * vib * tt + h * ph) * (h === 1 ? 1 : 0.9 / h);
      const env = Math.min(1, tt / 0.03, (len - j) / SR / 0.03);
      x[a + j] += amp * s * env;
    }
  }
  if (leak > 0) {
    // acompanhamento vazando: a nota grave da harmonia (fundamental do acorde) um pouco abaixo, por compasso
    const per = song.barBeats;
    for (let b = 0; b < song.bars; b++) {
      const low = notes.filter((e) => e.bar === b).reduce((m, e) => Math.min(m, e.midi), 99);
      if (low === 99) continue;
      const midi = low - 12 - ((low - 12) % 12 === 0 ? 0 : 0);
      const f = 440 * 2 ** ((midi - 69) / 12);
      const t0 = lead + clock(b * per);
      const a = Math.floor(t0 * SR);
      const len = Math.floor((clock((b + 1) * per) - clock(b * per)) * SR);
      for (let j = 0; j < len && a + j < x.length; j++) {
        const tt = j / SR;
        x[a + j] += leak * (Math.sin(2 * Math.PI * f * tt) + 0.5 * Math.sin(4 * Math.PI * f * tt)) * Math.exp(-tt / 1.2);
      }
    }
  }
  return x;
}

/** Notas da grade transcrita, em batidas (semínimas), como a partitura: [{ midi, start, dur }]. */
function gridNotes(grid, slotBeats = 0.5) {
  const out = [];
  let s = 0;
  for (const bar of grid) for (const it of bar) { if (it.midi != null) out.push({ midi: it.midi, start: s * slotBeats, dur: it.slots * slotBeats }); s += it.slots; }
  return out;
}

/** Alinha as duas sequências de alturas (distância de edição) e devolve os pares casados. */
function align(a, b) {
  const n = a.length; const m = b.length;
  const D = Array.from({ length: n + 1 }, (_, i) => Int32Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1].midi === b[j - 1].midi ? 0 : 1));
  }
  const pairs = [];
  let i = n; let j = m;
  while (i > 0 && j > 0) {
    if (D[i][j] === D[i - 1][j - 1] + (a[i - 1].midi === b[j - 1].midi ? 0 : 1)) { if (a[i - 1].midi === b[j - 1].midi) pairs.unshift([i - 1, j - 1]); i--; j--; } else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
  }
  return { dist: D[n][m], pairs };
}

/**
 * Compara a transcrição com a partitura. notas: 1 − distância/total (alturas na ordem certa); ritmo: das notas casadas, quantas
 * começam no lugar certo (relativo ao começo); duração: quantas têm a figura certa; compassos: obtidos / esperados.
 */
export function score(song, result) {
  const truth = song.events.filter((e) => !e.rest && !e.hidden).map((e) => ({ midi: e.midi, start: e.startBeat, dur: e.beats }));
  const got = gridNotes(result.grid ?? []);
  const { dist, pairs } = align(truth, got);
  const notes = Math.max(0, 1 - dist / truth.length);
  if (!pairs.length) return { notes, rhythm: 0, ioi: 0, dur: 0, bars: (result.bars ?? 0) / song.bars, got: got.length, want: truth.length };
  // deslocamento: o que mais se repete entre os pares (a transcrição pode começar uns tempos antes/depois)
  const offs = new Map();
  for (const [i, j] of pairs) { const d = got[j].start - truth[i].start; offs.set(d, (offs.get(d) ?? 0) + 1); }
  const off = [...offs.entries()].sort((x, y) => y[1] - x[1])[0][0];
  const rhythm = pairs.filter(([i, j]) => Math.abs(got[j].start - off - truth[i].start) < 1e-6).length / truth.length;
  const dur = pairs.filter(([i, j]) => got[j].dur === truth[i].dur).length / truth.length;
  // intervalo: entre duas notas casadas seguidas, a distância (em tempos) está certa? Não pune um escorregão para sempre.
  let ioiOk = 0;
  for (let k = 1; k < pairs.length; k++) {
    const [i0, j0] = pairs[k - 1]; const [i1, j1] = pairs[k];
    if (Math.abs((got[j1].start - got[j0].start) - (truth[i1].start - truth[i0].start)) < 1e-6) ioiOk++;
  }
  const ioi = ioiOk / Math.max(1, truth.length - 1);
  return { notes, rhythm, ioi, dur, bars: (result.bars ?? 0) / song.bars, got: got.length, want: truth.length };
}

export const SCENARIOS = {
  estavel: { rubato: 0, leak: 0 },
  rubato: { rubato: 0.08, leak: 0 },
  vazamento: { rubato: 0.04, leak: 0.12 },
};

/** Roda tudo: { [música]: { [cenário]: placar } } e a média por cenário. tempo: 'conhecido' (vem do Separar) ou 'estimado'. */
export async function evaluate({ songs = SONGS, scenarios = SCENARIOS, tempo = 'conhecido', transcriber = transcribeAudio } = {}) {
  const rows = [];
  for (const s of songs) {
    for (const [name, sc] of Object.entries(scenarios)) {
      const x = render(s, sc);
      const r = await transcriber(x, SR, { meter: s.meter, bpm: tempo === 'conhecido' ? s.tempo : null, keyN: s.keyN });
      rows.push({ song: s.id, scenario: name, ...score(s, r), bpm: r.bpm });
    }
  }
  const avg = {};
  for (const name of Object.keys(scenarios)) {
    const rs = rows.filter((r) => r.scenario === name);
    avg[name] = Object.fromEntries(['notes', 'rhythm', 'ioi', 'dur', 'bars'].map((k) => [k, rs.reduce((a, r) => a + r[k], 0) / rs.length]));
  }
  return { rows, avg };
}

const pct = (v) => `${Math.round(v * 100)}%`.padStart(5);
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('transEval.mjs')) {
  for (const tempo of ['conhecido', 'estimado']) {
    const { rows, avg } = await evaluate({ tempo });
    console.log(`\n== andamento ${tempo} ==`);
    console.log('música              cenário     notas ritmo inter.  dur. compassos  bpm');
    for (const r of rows) console.log(`${r.song.padEnd(20)}${r.scenario.padEnd(11)}${pct(r.notes)} ${pct(r.rhythm)} ${pct(r.ioi)} ${pct(r.dur)}  ${pct(r.bars)}    ${r.bpm}`);
    for (const [k, v] of Object.entries(avg)) console.log(`MÉDIA ${k.padEnd(25)}${pct(v.notes)} ${pct(v.rhythm)} ${pct(v.ioi)} ${pct(v.dur)}  ${pct(v.bars)}`);
  }
}
