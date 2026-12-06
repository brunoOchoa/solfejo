// Tom (e afinação) de uma gravação: cromagrama (energia em cada uma das 12 notas) comparado com os perfis de Krumhansl.
import { fft } from './fft.js';

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export const MAJOR_NAMES = ['Dó', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si'];
export const MINOR_NAMES = ['Dó', 'Dó♯', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Si♭', 'Si'];
export const keyName = (pc, minor) => `${(minor ? MINOR_NAMES : MAJOR_NAMES)[((pc % 12) + 12) % 12]} ${minor ? 'menor' : 'maior'}`;

const corr = (a, b) => {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0; let da = 0; let db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
};

/** Cromagrama [12] (somando 1) e desvio de afinação em centésimos de semitom (positivo = acima de 440 Hz). */
export async function chromaOf(mono, sampleRate, { frame = 8192, maxFrames = 300, fmin = 70, fmax = 2400, onYield } = {}) {
  const win = new Float64Array(frame);
  for (let i = 0; i < frame; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);
  const total = Math.max(0, Math.floor((mono.length - frame) / (frame / 2)) + 1);
  const stride = Math.max(1, Math.ceil(total / maxFrames));
  const binHz = sampleRate / frame;
  const lo = Math.max(2, Math.floor(fmin / binHz));
  const hi = Math.min(frame / 2 - 2, Math.ceil(fmax / binHz));
  const peaks = []; // { midi (decimal), w }
  const re = new Float64Array(frame);
  const im = new Float64Array(frame);
  const mag = new Float64Array(frame / 2);
  let done = 0;
  for (let f = 0; f < total; f += stride) {
    const o = f * (frame / 2);
    for (let i = 0; i < frame; i++) { re[i] = mono[o + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let mx = 0;
    for (let k = lo - 1; k <= hi + 1; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > mx) mx = mag[k]; }
    if (mx > 1e-6) {
      for (let k = lo; k <= hi; k++) {
        const a = mag[k];
        if (a < mx * 0.06 || a <= mag[k - 1] || a < mag[k + 1]) continue;
        const den = mag[k - 1] - 2 * a + mag[k + 1];
        const off = den ? Math.max(-0.5, Math.min(0.5, (0.5 * (mag[k - 1] - mag[k + 1])) / den)) : 0;
        const f0 = (k + off) * binHz;
        peaks.push({ midi: 69 + 12 * Math.log2(f0 / 440), w: (a / mx) ** 0.7 });
      }
    }
    if (onYield && ++done % 40 === 0) await onYield();
  }
  // afinação: média circular do desvio em relação à nota mais próxima
  let sx = 0; let sy = 0;
  peaks.forEach((p) => { const d = (p.midi - Math.round(p.midi)) * 2 * Math.PI; sx += p.w * Math.cos(d); sy += p.w * Math.sin(d); });
  const tuning = Math.atan2(sy, sx) / (2 * Math.PI); // em semitons (−0,5…0,5)
  const chroma = new Array(12).fill(0);
  peaks.forEach((p) => { chroma[((Math.round(p.midi - tuning) % 12) + 12) % 12] += p.w; });
  const s = chroma.reduce((a, b) => a + b, 0) || 1;
  return { chroma: chroma.map((x) => x / s), cents: Math.round(tuning * 100), peaks: peaks.length };
}

/** Melhor tom pelo cromagrama. confidence: 0–1 (distância para o segundo colocado). */
export function detectKey(chroma) {
  const scored = [];
  for (let pc = 0; pc < 12; pc++) {
    const rotMaj = MAJOR.map((_, i) => MAJOR[(i - pc + 12) % 12]);
    const rotMin = MINOR.map((_, i) => MINOR[(i - pc + 12) % 12]);
    scored.push({ pc, minor: false, score: corr(chroma, rotMaj) }, { pc, minor: true, score: corr(chroma, rotMin) });
  }
  scored.sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  return { pc: best.pc, minor: best.minor, score: best.score, confidence: Math.max(0, Math.min(1, (best.score - second.score) * 6)), ranking: scored.slice(0, 4) };
}

/** Armadura (−5 bemóis … +5 sustenidos) do tom dado; null se passar de 5 acidentes (o seletor do app vai até aí). */
export function keyFifths(pc, minor) {
  const major = ((minor ? pc + 3 : pc) % 12 + 12) % 12; // o menor usa a armadura do seu relativo maior
  let f = (major * 7) % 12; // 0..11 quintas acima de Dó
  if (f > 6) f -= 12; // 7..11 viram −5..−1
  return Math.abs(f) <= 5 ? f : null;
}
