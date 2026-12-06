// Partitura a partir de um áudio já gravado (uma trilha separada): mede altura e volume por quadro, acha o andamento e escreve.
import { WINDOW, hopFor, analyzeBlock } from './captureCore.js';
import { segmentFrames, estimateTempo, transcribe } from './transcribe.js';

/** mono: Float32Array. Devolve os quadros { t (ms), midi|null, rms }. */
export async function framesFromAudio(mono, sr, detect = {}, { yieldFn } = {}) {
  const hop = hopFor(sr);
  const frames = [];
  let k = 0;
  for (let i = 0; i + WINDOW <= mono.length; i += hop) {
    const r = analyzeBlock(mono.subarray(i, i + WINDOW), sr, detect);
    frames.push({ t: ((i + WINDOW / 2) / sr) * 1000, midi: r.freq && r.clarity >= 0.85 ? 12 * Math.log2(r.freq / 440) + 69 : null, rms: r.rms });
    if (yieldFn && ++k % 150 === 0) await yieldFn();
  }
  return frames;
}

/** Transcreve o áudio: andamento estimado (ou o dado em `bpm`), compasso `meter`. Devolve o resultado de transcribe() + bpm e se o andamento foi estimado. */
export async function transcribeAudio(mono, sr, { meter = [4, 4], bpm = null, keyN = null, detect = { minFreq: 80, maxFreq: 3000 }, yieldFn } = {}) {
  const frames = await framesFromAudio(mono, sr, detect, { yieldFn });
  const notes = segmentFrames(frames);
  const est = bpm ? estimateTempo(notes, { lo: bpm, hi: bpm }) : estimateTempo(notes); // com o andamento dado, só acha onde a grade começa
  // andamentos muito lentos costumam ser a metade do real (as notas caem em colcheias): prefere o dobro
  const use = bpm || (est ? (est.bpm < 70 ? est.bpm * 2 : est.bpm) : 80);
  const startMs = est ? est.startMs : (notes[0]?.t0 ?? 0);
  const r = transcribe(frames, { bpm: use, startMs, meter, minBars: 1, trim: true, keyN });
  return { ...r, bpm: use, estimated: !bpm && !!est, startMs };
}
