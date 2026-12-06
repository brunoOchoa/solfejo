// Mudança de tom sem mudar a velocidade: vocoder de fase (com fase travada nos picos) estica o som e depois se reamostra.
import { fft } from './fft.js';

const wrap = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));

/**
 * x: Float32Array (um canal). semitones: +2 sobe um tom inteiro. speed (<1 = mais lento) muda a duração sem mudar o tom. Devolve um Float32Array (do mesmo tamanho se speed = 1).
 * onProgress(0–1) e `yieldFn` (async) deixam a tela respirar em áudios longos.
 */
export async function pitchShift(x, semitones, { frame = 2048, hop = 512, speed = 1, onProgress, yieldFn } = {}) {
  if (!semitones && speed === 1) return Float32Array.from(x);
  const ratio = 2 ** (semitones / 12);
  const n = x.length;
  const Hs = Math.max(1, Math.round((hop * ratio) / speed));
  const st = Hs / hop; // esticamento efetivo
  const N = frame;
  const half = N / 2;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const frames = Math.max(1, Math.floor((n + N - 1) / hop) + 1);
  const outLen = (frames - 1) * Hs + N;
  const y = new Float64Array(outLen);
  const wsum = new Float64Array(outLen);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const mag = new Float64Array(half + 1);
  const ph = new Float64Array(half + 1);
  const prev = new Float64Array(half + 1);
  const syn = new Float64Array(half + 1);
  const omega = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) omega[k] = (2 * Math.PI * k * hop) / N;
  const peakOf = new Int32Array(half + 1);
  for (let f = 0; f < frames; f++) {
    const a = f * hop - half; // quadro centrado
    for (let i = 0; i < N; i++) { const idx = a + i; re[i] = (idx >= 0 && idx < n ? x[idx] : 0) * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= half; k++) { mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]); ph[k] = Math.atan2(im[k], re[k]); }
    // picos do espectro e a região de cada um
    let np = 0;
    const peaks = [];
    for (let k = 1; k < half; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) peaks.push(k);
    if (!peaks.length) peaks.push(1);
    for (let k = 0; k <= half; k++) {
      while (np < peaks.length - 1 && Math.abs(k - peaks[np + 1]) < Math.abs(k - peaks[np])) np++;
      peakOf[k] = peaks[np];
    }
    np = 0;
    if (f === 0) { for (let k = 0; k <= half; k++) syn[k] = ph[k]; } else {
      // fase dos picos avança pela frequência instantânea; os demais acompanham o pico (fase travada)
      const pk = new Set(peaks);
      for (const k of pk) {
        const dp = wrap(ph[k] - prev[k] - omega[k]);
        syn[k] = wrap(syn[k] + (omega[k] + dp) * (Hs / hop));
      }
      for (let k = 0; k <= half; k++) { const p = peakOf[k]; if (p !== k) syn[k] = syn[p] + wrap(ph[k] - ph[p]); }
    }
    for (let k = 0; k <= half; k++) prev[k] = ph[k];
    for (let k = 0; k <= half; k++) { re[k] = mag[k] * Math.cos(syn[k]); im[k] = mag[k] * Math.sin(syn[k]); }
    for (let k = 1; k < half; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    im[0] = 0; im[half] = 0;
    fft(re, im, true);
    const o = f * Hs;
    for (let i = 0; i < N; i++) { y[o + i] += re[i] * win[i]; wsum[o + i] += win[i] * win[i]; }
    if (yieldFn && f % 120 === 0) { onProgress?.(f / frames); await yieldFn(); }
  }
  for (let i = 0; i < outLen; i++) if (wsum[i] > 1e-6) y[i] /= wsum[i];
  // o quadro f estava centrado em f*hop (original) e agora em f*Hs + half: reamostra lendo a `ratio` por amostra
  const outN = speed === 1 ? n : Math.max(1, Math.floor((n * st) / ratio));
  const out = new Float32Array(outN);
  for (let i = 0; i < outN; i++) {
    const pos = i * ratio + half; // posição no sinal esticado
    const i0 = Math.floor(pos);
    const fr = pos - i0;
    const p0 = y[i0 - 1] ?? 0; const p1 = y[i0] ?? 0; const p2 = y[i0 + 1] ?? 0; const p3 = y[i0 + 2] ?? 0;
    // interpolação cúbica de Catmull-Rom
    out[i] = 0.5 * ((2 * p1) + (-p0 + p2) * fr + (2 * p0 - 5 * p1 + 4 * p2 - p3) * fr * fr + (-p0 + 3 * p1 - 3 * p2 + p3) * fr * fr * fr);
  }
  onProgress?.(1);
  return out;
}
