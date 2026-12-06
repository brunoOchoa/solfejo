// Transcrição: de quadros de áudio (hora, altura, volume) para uma partitura no formato das músicas do app.
// Só uma nota por vez (violino). Etapas: segmentar em notas → quantizar no tempo do metrônomo → armadura → texto de notação.
import { keyAccidentals } from './theory.js';

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const NAT = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = Object.keys(NAT);

/**
 * frames: [{ t (ms), midi (decimal ou null), rms }] em ordem. Devolve as notas tocadas [{ t0, t1, midi (inteiro) }].
 * Aguenta vibrato (±0,8 semitom), falhas curtas do detector e repetição da mesma nota (o volume cai e volta a subir).
 */
export function segmentFrames(frames, { minRms = 0.01, minMs = 80, gapMs = 90, switchFrames = 3, tol = 0.8 } = {}) {
  const notes = [];
  let cur = null;
  let pend = [];
  const hop = frames.length > 1 ? Math.max(10, (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1)) : 30;
  const start = (f) => ({ t0: f.t, last: f.t, ms: [f.midi], peak: f.rms, valley: f.rms });
  const close = (at) => {
    if (!cur) return;
    const t1 = Math.min(at ?? Infinity, cur.last + hop);
    if (t1 - cur.t0 >= minMs && cur.ms.length >= 2) notes.push({ t0: cur.t0, t1, midi: Math.round(median(cur.ms)) });
    cur = null;
  };
  for (const f of frames) {
    const voiced = f.midi != null && f.rms >= minRms;
    if (!voiced) { if (cur && f.t - cur.last > gapMs) { close(); pend = []; } continue; }
    if (!cur) { cur = start(f); pend = []; continue; }
    if (Math.abs(f.midi - median(cur.ms)) <= tol) {
      // mesma nota: um novo ataque (o volume desceu bastante e voltou a subir) é a mesma nota repetida
      if (f.rms > cur.valley * 2.2 && cur.valley < cur.peak * 0.5 && cur.ms.length >= 3) { close(f.t); cur = start(f); pend = []; continue; }
      cur.ms.push(f.midi); cur.last = f.t; pend = [];
      if (f.rms > cur.peak) { cur.peak = f.rms; cur.valley = f.rms; } else if (f.rms < cur.valley) cur.valley = f.rms;
    } else {
      pend.push(f);
      if (pend.length >= switchFrames && Math.max(...pend.map((p) => p.midi)) - Math.min(...pend.map((p) => p.midi)) <= tol * 1.5) {
        close(pend[0].t);
        cur = start(pend[0]);
        pend.slice(1).forEach((p) => { cur.ms.push(p.midi); cur.last = p.t; });
        pend = [];
      }
    }
  }
  close();
  return notes;
}

// durações válidas em colcheias (1 colcheia = meio tempo) e o texto delas
const SLOT_TOKEN = { 1: 'e', 2: 'q', 3: 'q.', 4: 'h', 6: 'h.', 8: 'w' };
const VALID = [8, 6, 4, 3, 2, 1];
const split = (n) => { const out = []; for (const v of VALID) while (n >= v) { out.push(v); n -= v; } return out; };

/**
 * Encaixa as notas na grade de colcheias do metrônomo. beatMs: duração de um tempo; startMs: hora do 1º tempo do 1º compasso;
 * barSlots: colcheias por compasso (4/4 → 8). Devolve os compassos [[{ midi|null, slots }]] (null = pausa), sem passar da barra de compasso.
 */
export function quantize(notes, { beatMs, startMs, barSlots = 8, minBars = 0, trim = false, map = null } = {}) {
  const slotMs = beatMs / 2;
  const at = map ?? ((t) => (t - startMs) / slotMs); // hora (ms) → posição em colcheias
  const q = [];
  for (const n of notes) {
    const s = Math.round(at(n.t0));
    if (s < -1) continue; // antes da contagem
    const start = Math.max(0, s);
    const end = Math.max(start + 1, Math.round(at(n.t1)));
    const prev = q[q.length - 1];
    if (prev && prev.start === start) { if (end > prev.end) { prev.end = end; prev.midi = n.midi; } continue; }
    q.push({ start, end, midi: n.midi });
  }
  q.forEach((n, i) => {
    const next = q[i + 1];
    if (next) { if (n.end > next.start || next.start - n.end <= 1) n.end = next.start; } // notas ligadas: dura até a próxima
  });
  const last = q.length ? q[q.length - 1].end : 0;
  const bars = Math.max(minBars, Math.ceil(last / barSlots), q.length ? 1 : 0);
  const grid = Array.from({ length: bars }, () => []);
  const put = (bar, midi, slots) => { for (const d of split(slots)) grid[bar].push({ midi, slots: d }); };
  let cur = 0;
  const fillRest = (to) => {
    while (cur < to) {
      const bar = Math.floor(cur / barSlots);
      const n = Math.min(to, (bar + 1) * barSlots) - cur;
      put(bar, null, n);
      cur += n;
    }
  };
  q.forEach((n) => {
    if (n.start < cur) return;
    fillRest(n.start);
    const bar = Math.floor(n.start / barSlots);
    const room = (bar + 1) * barSlots - n.start;
    const d = Math.min(n.end - n.start, room);
    const valid = VALID.find((v) => v <= d); // a maior duração válida que cabe; o resto vira pausa
    put(bar, n.midi, valid);
    cur = n.start + valid;
    if (d > valid) { fillRest(n.start + d); }
  });
  fillRest(bars * barSlots);
  if (trim) while (grid.length > Math.max(1, minBars) && grid[grid.length - 1].every((x) => x.midi == null)) grid.pop(); // compassos finais só de pausa
  return grid;
}

/**
 * Grade que acompanha o pulso de quem toca (sem metrônomo, o andamento oscila): segue os começos das notas, um por um, e
 * corrige aos poucos a duração da colcheia pelo erro de cada intervalo. Devolve a função hora (ms) → posição (colcheias).
 */
export function tempoMap(notes, { beatMs, startMs, alpha = 0.2, span = [0.75, 1.33] } = {}) {
  const base = beatMs / 2;
  if (!notes.length) return (t) => (t - startMs) / base;
  let P = base;
  const first = notes[0].t0;
  const anchors = [{ t: first, s: Math.max(0, Math.round((first - startMs) / base)), P }];
  for (let i = 1; i < notes.length; i++) {
    const last = anchors[anchors.length - 1];
    const dt = notes[i].t0 - last.t;
    if (dt < base * 0.3) continue; // ataque grudado no anterior: mesma posição
    const k = Math.max(1, Math.round(dt / P));
    const err = dt - k * P;
    P = Math.min(base * span[1], Math.max(base * span[0], P + (alpha * err) / k));
    anchors.push({ t: notes[i].t0, s: last.s + k, P });
  }
  return (t) => {
    if (t <= anchors[0].t) return anchors[0].s - (anchors[0].t - t) / anchors[0].P;
    let lo = 0; let hi = anchors.length - 1;
    if (t >= anchors[hi].t) return anchors[hi].s + (t - anchors[hi].t) / anchors[hi].P;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (anchors[m].t <= t) lo = m; else hi = m; }
    const a = anchors[lo]; const b = anchors[hi];
    return a.s + ((t - a.t) / (b.t - a.t)) * (b.s - a.s);
  };
}

/** Armadura (−5…5) em que mais notas (pelo tempo) ficam dentro da escala; empata a favor de menos acidentes. */
export function chooseKey(grid) {
  const pcs = new Array(12).fill(0);
  grid.flat().forEach((x) => { if (x.midi != null) pcs[x.midi % 12] += x.slots; });
  const total = pcs.reduce((s, v) => s + v, 0);
  if (!total) return 0;
  let best = 0;
  let bestScore = -Infinity;
  for (let n = -5; n <= 5; n++) {
    const acc = keyAccidentals(n);
    const inKey = new Set(LETTERS.map((L, i) => (NAT[L] + acc[i] + 12) % 12));
    let score = 0;
    pcs.forEach((v, pc) => { if (inKey.has(pc)) score += v; });
    score = score / total - Math.abs(n) * 0.012;
    if (score > bestScore + 1e-9) { bestScore = score; best = n; }
  }
  return best;
}

/** Nome da nota no formato do app ("F#4", "Bb3"), escrita de acordo com a armadura. */
export function spell(midi, keyN) {
  const acc = keyAccidentals(keyN);
  const pc = midi % 12;
  let letter = null;
  let a = 0;
  LETTERS.forEach((L, i) => { if ((NAT[L] + acc[i] + 12) % 12 === pc) { letter = L; a = acc[i]; } });
  if (letter == null && LETTERS.some((L) => NAT[L] === pc)) { letter = LETTERS.find((L) => NAT[L] === pc); a = 0; } // nota natural fora da armadura: bequadro
  if (letter == null) {
    const sharp = keyN >= 0;
    letter = LETTERS.find((L) => NAT[L] === (sharp ? (pc + 11) % 12 : (pc + 1) % 12));
    a = sharp ? 1 : -1;
  }
  const oct = Math.floor((midi - a - NAT[letter]) / 12) - 1;
  return `${letter}${a === 1 ? '#' : a === -1 ? 'b' : ''}${oct}`;
}

/** Texto de notação (o mesmo das músicas): compassos separados por " | ". */
export function toNotation(grid, keyN) {
  return grid.map((bar) => bar.map((x) => `${x.midi == null ? 'r' : spell(x.midi, keyN)}${SLOT_TOKEN[x.slots]}`).join(' ')).join(' | ');
}

/** Tudo junto: quadros → { notation, keyN, bars, notes }. */
export function transcribe(frames, { bpm, startMs, meter = [4, 4], minBars = 0, keyN = null, trim = false, notes: given = null, follow = false } = {}) {
  const beatMs = 60000 / bpm;
  const barSlots = ((meter[0] * 4) / meter[1]) * 2;
  const notes = given ?? segmentFrames(frames);
  const map = follow ? tempoMap(notes, { beatMs, startMs }) : null; // sem metrônomo: a grade segue o pulso
  const grid = quantize(notes, { beatMs, startMs, barSlots, minBars, trim, map });
  const key = keyN ?? chooseKey(grid);
  return { grid, notation: grid.length ? toNotation(grid, key) : '', keyN: key, bars: grid.length, notes: notes.length };
}

/**
 * Estima o andamento (bpm) e o início da grade a partir dos começos das notas: testa cada andamento e vê qual deixa os começos
 * mais perto de colcheias. notes: [{ t0 }] em ms. Devolve { bpm, startMs, error } ou null se há poucas notas.
 */
export function estimateTempo(notes, { lo = 50, hi = 150 } = {}) {
  if (notes.length < 4) return null;
  const t0 = notes[0].t0;
  const ons = notes.map((n) => n.t0 - t0);
  let best = null;
  for (let bpm = lo; bpm <= hi; bpm += 0.25) {
    const slot = 30000 / bpm;
    const res = ons.map((t) => { const x = t / slot; return x - Math.round(x); });
    const err = res.reduce((sum, r) => sum + Math.abs(r), 0) / res.length;
    const score = err + 0.0005 * Math.abs(bpm - 90); // empate: o andamento mais comum
    if (!best || score < best.score) best = { bpm, score, err, shift: median(res) * slot };
  }
  return { bpm: Math.round(best.bpm), startMs: t0 + best.shift, error: best.err };
}
