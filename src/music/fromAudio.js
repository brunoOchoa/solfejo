// Partitura a partir de um áudio já gravado (uma trilha separada): mede altura e volume por quadro, acha o andamento e escreve.
import { analyzeBlock } from './captureCore.js';
import { detectOnsets, splitAtOnsets } from './onsets.js';
import { segmentFrames, estimateTempo, transcribe } from './transcribe.js';

/** mono: Float32Array. Devolve os quadros { t (ms), midi|null, rms }. */
export async function framesFromAudio(mono, sr, detect = {}, { yieldFn, winMs = 46, hopMs = 12 } = {}) {
  // áudio gravado: janela curta (~46 ms) e passo curto, para pegar notas rápidas e repetidas (o microfone ao vivo usa outra)
  const win = 2 ** Math.round(Math.log2((sr * winMs) / 1000));
  const hop = Math.max(64, Math.round((sr * hopMs) / 1000));
  const frames = [];
  let k = 0;
  for (let i = 0; i + win <= mono.length; i += hop) {
    const r = analyzeBlock(mono.subarray(i, i + win), sr, detect);
    frames.push({ t: ((i + win / 2) / sr) * 1000, midi: r.freq && r.clarity >= 0.85 ? 12 * Math.log2(r.freq / 440) + 69 : null, rms: r.rms });
    if (yieldFn && ++k % 150 === 0) await yieldFn();
  }
  return frames;
}

export const SEG = { minMs: 90, gapMs: 70, switchFrames: 8, tol: 0.8 };

/** Faixa de frequências onde procurar a nota, conforme a trilha (evita achar a oitava de baixo). */
export function detectFor(label) {
  const L = String(label || '').toLowerCase();
  if (L.includes('voz')) return { minFreq: 80, maxFreq: 1100, floor: 48 };
  if (L.includes('baixo')) return { minFreq: 40, maxFreq: 400, floor: 28 };
  if (L.includes('piano')) return { minFreq: 60, maxFreq: 2200, floor: 36 };
  if (L.includes('guitarra')) return { minFreq: 80, maxFreq: 1400, floor: 40 };
  return { minFreq: 80, maxFreq: 3000, floor: 54 }; // "Outros": o violino começa no Sol 3 (55); o que cai abaixo disso é a oitava errada
}

/** Notas abaixo do piso viram a mesma nota nas oitavas de cima (em vez de sumirem): quase sempre é erro de oitava do detector. */
export function foldToFloor(frames, floor) {
  if (floor == null) return frames;
  return frames.map((f) => (f.midi != null && f.midi < floor ? { ...f, midi: f.midi + 12 * Math.ceil((floor - f.midi) / 12) } : f));
}

/** Erros de oitava do detector: um quadro uma oitava (ou mais) fora da mediana dos vizinhos volta para a oitava dos vizinhos. */
export function fixOctaves(frames, radius = 5) {
  const out = frames.map((f) => ({ ...f }));
  for (let i = 0; i < frames.length; i++) {
    const m = frames[i].midi;
    if (m == null) continue;
    const nb = [];
    for (let j = Math.max(0, i - radius); j <= Math.min(frames.length - 1, i + radius); j++) if (j !== i && frames[j].midi != null) nb.push(frames[j].midi);
    if (nb.length < 3) continue;
    nb.sort((a, b) => a - b);
    const med = nb[nb.length >> 1];
    const d = med - m;
    const k = Math.round(d / 12);
    if (k !== 0 && Math.abs(d - 12 * k) < 3) out[i].midi = m + 12 * k;
  }
  return out;
}

/** Notas curtas fora da escala do tom (armadura keyN) vão para a nota da escala mais próxima: quase sempre é erro do detector. */
export function snapToKey(notes, keyN, maxMs) {
  const tonic = (((keyN * 7) % 12) + 12) % 12;
  const scale = new Set([0, 2, 4, 5, 7, 9, 11].map((i) => (tonic + i) % 12));
  return notes.map((n) => {
    if (scale.has(((n.midi % 12) + 12) % 12) || n.t1 - n.t0 >= maxMs) return n;
    for (const d of [-1, 1]) if (scale.has((((n.midi + d) % 12) + 12) % 12)) return { ...n, midi: n.midi + d };
    return n;
  });
}

/** Transcreve o áudio: andamento estimado (ou o dado em `bpm`), compasso `meter`. Devolve o resultado de transcribe() + bpm e se o andamento foi estimado. */
/**
 * Transcreve o áudio. noteFinder (opcional): async (mono, sr) → notas [{ t0, t1, midi }] de outro detector (rede neural);
 * sem ele, usa o detector clássico (altura por quadro + ataques).
 */
export async function transcribeAudio(mono, sr, { meter = [4, 4], bpm = null, keyN = null, detect = { minFreq: 80, maxFreq: 3000 }, yieldFn, noteFinder = null } = {}) {
  let notes;
  let stats;
  if (noteFinder) {
    notes = (await noteFinder(mono, sr)).map((n) => (detect.floor != null && n.midi < detect.floor ? { ...n, midi: n.midi + 12 * Math.ceil((detect.floor - n.midi) / 12) } : n));
    const dur = (mono.length / sr) * 1000;
    stats = { frames: Math.max(1, Math.round(dur)), voiced: Math.round(notes.reduce((a, n) => a + (n.t1 - n.t0), 0)) };
  } else {
    const raw = await framesFromAudio(mono, sr, detect, { yieldFn });
    const frames = fixOctaves(foldToFloor(raw, detect.floor));
    stats = { frames: raw.length, voiced: raw.filter((f) => f.midi != null).length };
    notes = splitAtOnsets(segmentFrames(frames, SEG), await detectOnsets(mono, sr, { yieldFn })); // notas repetidas: o ataque separa
  }
  if (keyN != null && bpm) notes = snapToKey(notes, keyN, (60000 / bpm) * 1.5); // só com o andamento conhecido: "curta" = menos que uma semínima e meia
  const est = bpm ? estimateTempo(notes, { lo: bpm, hi: bpm }) : estimateTempo(notes); // com o andamento dado, só acha onde a grade começa
  // andamentos muito lentos costumam ser a metade do real (as notas caem em colcheias): prefere o dobro
  const use = bpm || (est ? (est.bpm < 70 ? est.bpm * 2 : est.bpm) : 80);
  const startMs = est ? est.startMs : (notes[0]?.t0 ?? 0);
  const r = transcribe([], { bpm: use, startMs, meter, minBars: 1, trim: true, keyN, notes, follow: true });
  return { ...r, bpm: use, estimated: !bpm && !!est, startMs, stats };
}
