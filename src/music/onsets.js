// Ataques de nota num áudio gravado (fluxo espectral): acha notas repetidas da mesma altura, que a altura sozinha não separa.
import { fft } from './fft.js';

/** mono: Float32Array. Devolve as horas (ms) dos ataques. */
export async function detectOnsets(mono, sr, { yieldFn, delta = 0.3, waitMs = 70 } = {}) {
  const N = 2 ** Math.round(Math.log2(sr * 0.023)); // ~23 ms
  const hop = N >> 2;
  const frames = Math.floor((mono.length - N) / hop);
  if (frames < 8) return [];
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const bins = Math.min(N / 2, Math.round((6000 / sr) * N));
  let prev = new Float64Array(bins);
  const flux = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = f * hop;
    for (let i = 0; i < N; i++) { re[i] = mono[a + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(bins);
    let s = 0;
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(1000 * Math.sqrt(re[k] * re[k] + im[k] * im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) s += d;
    }
    flux[f] = s;
    prev = cur;
    if (yieldFn && f % 500 === 0) await yieldFn();
  }
  // normaliza e escolhe os picos acima da média local
  let mx = 0;
  for (let f = 0; f < frames; f++) if (flux[f] > mx) mx = flux[f];
  if (!mx) return [];
  for (let f = 0; f < frames; f++) flux[f] /= mx;
  const msPer = (hop / sr) * 1000;
  const w = Math.max(1, Math.round(30 / msPer));
  const W = Math.max(2, Math.round(200 / msPer));
  const wait = Math.round(waitMs / msPer);
  const out = [];
  let last = -Infinity;
  for (let f = 1; f < frames - 1; f++) {
    let isMax = true;
    for (let j = Math.max(0, f - w); j <= Math.min(frames - 1, f + w); j++) if (flux[j] > flux[f]) { isMax = false; break; }
    if (!isMax) continue;
    let m = 0; let c = 0;
    for (let j = Math.max(0, f - W); j <= Math.min(frames - 1, f + w); j++) { m += flux[j]; c++; }
    if (flux[f] < m / c + delta || f - last < wait) continue;
    out.push(((f * hop + N / 2) / sr) * 1000);
    last = f;
  }
  return out;
}

/** Corta uma nota onde houver um ataque no meio dela (nota repetida): cada parte vira uma nota. */
export function splitAtOnsets(notes, onsets, { minMs = 70 } = {}) {
  const out = [];
  let k = 0;
  for (const n of notes) {
    let t0 = n.t0;
    while (k < onsets.length && onsets[k] < n.t0 + minMs) k++;
    let j = k;
    while (j < onsets.length && onsets[j] <= n.t1 - minMs) {
      out.push({ ...n, t0, t1: onsets[j] });
      t0 = onsets[j];
      j++;
    }
    out.push({ ...n, t0 });
  }
  return out;
}
