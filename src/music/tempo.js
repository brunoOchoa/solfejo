// Andamento (bpm) de uma música: força dos ataques por quadro (fluxo espectral) e autocorrelação, com preferência por andamentos comuns.
import { fft } from './fft.js';

/** mono: Float32Array. Devolve { bpm, confidence } ou null se não achou pulso. */
export async function estimateBpm(mono, sr, { lo = 60, hi = 180, onYield } = {}) {
  const N = 1024;
  const hop = 512;
  const frames = Math.floor((mono.length - N) / hop);
  if (frames < 64) return null;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const bins = 160; // até ~6,9 kHz: onde estão os ataques
  let prev = new Float64Array(bins);
  const flux = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = f * hop;
    for (let i = 0; i < N; i++) { re[i] = mono[a + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let s = 0;
    const cur = new Float64Array(bins);
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) s += d;
    }
    flux[f] = s;
    prev = cur;
    if (onYield && f % 400 === 0) await onYield();
  }
  // tira a média móvel (deixa só os picos) e normaliza
  const env = new Float64Array(frames);
  const w = 20;
  let acc = 0;
  for (let i = 0; i < frames; i++) {
    acc += flux[i];
    if (i >= 2 * w + 1) acc -= flux[i - 2 * w - 1];
    const c = i - w;
    if (c >= 0) { const n = Math.min(frames, c + w + 1) - Math.max(0, c - w); env[c] = Math.max(0, flux[c] - acc / n); }
  }
  const fps = sr / hop;
  const lagLo = Math.floor((60 / hi) * fps);
  const lagHi = Math.ceil((60 / lo) * fps);
  const ac = new Float64Array(lagHi + 2);
  for (let lag = lagLo - 1; lag <= lagHi + 1; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < frames; i++) sum += env[i] * env[i + lag];
    ac[lag] = sum / (frames - lag);
  }
  // pontua cada lag: autocorrelação (+ a do dobro, que reforça o pulso) com preferência por ~110 bpm
  let best = -1; let bestScore = 0; let total = 0;
  for (let lag = lagLo; lag <= lagHi; lag++) {
    if (!(ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1])) continue;
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * ((Math.log2(bpm / 110)) / 0.7) ** 2);
    const sc = (ac[lag] + 0.5 * (ac[lag * 2] ?? 0)) * prior;
    total += sc;
    if (sc > bestScore) { bestScore = sc; best = lag; }
  }
  if (best < 0 || bestScore <= 0) return null;
  // refina com parábola entre os vizinhos
  const y0 = ac[best - 1]; const y1 = ac[best]; const y2 = ac[best + 1];
  const den = y0 - 2 * y1 + y2;
  const off = den ? (0.5 * (y0 - y2)) / den : 0;
  const bpm = (60 * fps) / (best + Math.max(-0.5, Math.min(0.5, off)));
  return { bpm, confidence: total ? bestScore / total : 0 };
}
