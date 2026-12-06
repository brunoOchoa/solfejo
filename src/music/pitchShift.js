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
  const prevRe = new Float64Array(half + 1); // espectro do quadro anterior (entrada)
  const prevIm = new Float64Array(half + 1);
  const yRe = new Float64Array(half + 1); // espectro do quadro anterior (saída), de onde vem a fase de síntese
  const yIm = new Float64Array(half + 1);
  const omega = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) omega[k] = (2 * Math.PI * k * hop) / N;
  const peaks = new Int32Array(half + 1);
  const rotC = new Float64Array(half + 1);
  const rotS = new Float64Array(half + 1);
  // dois quadros por transformada: o real num lado, o seguinte no imaginário (metade das FFTs)
  const aR = new Float64Array(half + 1); const aI = new Float64Array(half + 1);
  const bR = new Float64Array(half + 1); const bI = new Float64Array(half + 1);
  const oAr = new Float64Array(half + 1); const oAi = new Float64Array(half + 1);

  /** um quadro: espectro de entrada (xr, xi) → espectro de saída em yRe/yIm */
  function synth(xr, xi, f) {
    for (let k = 0; k <= half; k++) mag[k] = xr[k] * xr[k] + xi[k] * xi[k]; // (quadrado: basta para achar picos)
    let np = 0;
    for (let k = 1; k < half; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) peaks[np++] = k;
    if (!np) peaks[np++] = 1;
    // rotação de cada pico: a fase de síntese avança pela frequência instantânea
    for (let j = 0; j < np; j++) {
      const k = peaks[j];
      let rot = 0;
      if (f > 0) {
        const phNow = Math.atan2(xi[k], xr[k]);
        const dp = wrap(phNow - Math.atan2(prevIm[k], prevRe[k]) - omega[k]);
        rot = wrap(Math.atan2(yIm[k], yRe[k]) + (omega[k] + dp) * (Hs / hop)) - phNow;
      }
      rotC[j] = Math.cos(rot); rotS[j] = Math.sin(rot);
    }
    // os demais bins giram com o pico da sua região (mesma rotação), sem calcular a fase de cada um
    let pi = 0;
    for (let k = 0; k <= half; k++) {
      while (pi < np - 1 && Math.abs(k - peaks[pi + 1]) < Math.abs(k - peaks[pi])) pi++;
      const c = rotC[pi]; const sn = rotS[pi];
      yRe[k] = xr[k] * c - xi[k] * sn; yIm[k] = xr[k] * sn + xi[k] * c;
    }
    yIm[0] = 0; yIm[half] = 0;
    for (let k = 0; k <= half; k++) { prevRe[k] = xr[k]; prevIm[k] = xi[k]; }
  }
  const load = (f, into) => {
    const a = f * hop - half; // quadro centrado
    for (let i = 0; i < N; i++) { const idx = a + i; into[i] = f < frames && idx >= 0 && idx < n ? x[idx] * win[i] : 0; }
  };
  for (let f = 0; f < frames; f += 2) {
    load(f, re); load(f + 1, im);
    fft(re, im);
    for (let k = 0; k <= half; k++) {
      const m = (N - k) % N;
      const zr = re[k]; const zi = im[k]; const cr = re[m]; const ci = -im[m];
      aR[k] = (zr + cr) / 2; aI[k] = (zi + ci) / 2;
      bR[k] = (zi - ci) / 2; bI[k] = -(zr - cr) / 2;
    }
    synth(aR, aI, f);
    oAr.set(yRe); oAi.set(yIm);
    const two = f + 1 < frames;
    if (two) synth(bR, bI, f + 1); else { yRe.fill(0); yIm.fill(0); }
    // Z = A + i·B (cada um hermitiano) → a inversa devolve A no real e B no imaginário
    for (let k = 0; k <= half; k++) {
      re[k] = oAr[k] - yIm[k]; im[k] = oAi[k] + yRe[k];
      if (k > 0 && k < half) { re[N - k] = oAr[k] + yIm[k]; im[N - k] = -oAi[k] + yRe[k]; }
    }
    fft(re, im, true);
    let o = f * Hs;
    for (let i = 0; i < N; i++) { y[o + i] += re[i] * win[i]; wsum[o + i] += win[i] * win[i]; }
    if (two) {
      o = (f + 1) * Hs;
      for (let i = 0; i < N; i++) { y[o + i] += im[i] * win[i]; wsum[o + i] += win[i] * win[i]; }
    }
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
