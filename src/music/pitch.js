// Detecção de afinação (algoritmo YIN) — função pura, testável fora do navegador.

/**
 * Estima a frequência fundamental de um bloco de áudio.
 * Retorna { freq, clarity } ou null se não houver som afinado (silêncio, ruído).
 */
export function detectPitch(buf, sampleRate, { minFreq = 70, maxFreq = 1200, threshold = 0.15, minRms = 0.008 } = {}) {
  const n = buf.length;
  const W = Math.floor(n / 2);

  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
  if (Math.sqrt(sum / n) < minRms) return null;

  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  const tauMax = Math.min(W - 2, Math.floor(sampleRate / minFreq));

  // Diferença cumulativa normalizada (CMNDF)
  const cmnd = new Float32Array(tauMax + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let d = 0;
    for (let j = 0; j < W; j++) {
      const diff = buf[j] - buf[j + tau];
      d += diff * diff;
    }
    running += d;
    cmnd[tau] = running === 0 ? 1 : (d * tau) / running;
  }

  // Primeiro vale abaixo do limiar; se não houver, o menor vale global.
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.4) return null;
    tau = best;
  }

  // Interpolação parabólica para precisão sub-amostra
  const a = cmnd[tau - 1];
  const b = cmnd[tau];
  const c = cmnd[tau + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (a - c) / (2 * denom) : 0;
  const refined = tau + Math.max(-1, Math.min(1, shift));

  return { freq: sampleRate / refined, clarity: 1 - b };
}

/** Desvio em cents de f em relação a ref. */
export const centsBetween = (f, ref) => 1200 * Math.log2(f / ref);

/** MIDI (fracionário) de uma frequência, com Lá4 = 440 Hz. */
export const midiFromFreq = (f) => 69 + 12 * Math.log2(f / 440);

/**
 * Quanto o bloco se repete no período de uma nota esperada (MIDI), procurando até ±`spread` semitons em volta dela:
 * NSDF (McLeod), de −1 a 1; perto de 1 = periódico ali. Serve para a "ajuda da partitura": quando o YIN se confunde com um
 * acompanhamento mais grave, conferimos direto se a nota que a partitura pede está soando. Retorna { midi, freq, clarity } ou null.
 */
export function periodicityAt(buf, sampleRate, midi, { spread = 1.2 } = {}) {
  const W = Math.floor(buf.length / 2);
  const f0 = 440 * 2 ** ((midi - 69) / 12);
  const lo = Math.max(2, Math.floor(sampleRate / (f0 * 2 ** (spread / 12))));
  const hi = Math.min(W - 2, Math.ceil(sampleRate / (f0 * 2 ** (-spread / 12))));
  if (hi <= lo) return null;
  const nsdf = (tau) => {
    let r = 0;
    let m = 0;
    for (let j = 0; j < W; j++) {
      const a = buf[j];
      const b = buf[j + tau];
      r += a * b;
      m += a * a + b * b;
    }
    return m > 0 ? (2 * r) / m : 0;
  };
  let best = lo;
  let bv = -2;
  const vals = new Map();
  for (let tau = lo - 1; tau <= hi + 1; tau++) vals.set(tau, nsdf(tau));
  for (let tau = lo; tau <= hi; tau++) if (vals.get(tau) > bv) { bv = vals.get(tau); best = tau; }
  // interpolação parabólica no pico
  const a = vals.get(best - 1);
  const b = vals.get(best);
  const c = vals.get(best + 1);
  const den = a - 2 * b + c;
  const shift = den ? (0.5 * (a - c)) / den : 0;
  const tau = best + Math.max(-0.5, Math.min(0.5, shift));
  const freq = sampleRate / tau;
  // pico na borda da busca = a periodicidade está numa nota vizinha (o pico do NSDF é largo); não vale como "a nota esperada soa"
  const edge = best === lo || best === hi;
  return { midi: midiFromFreq(freq), freq, clarity: b, edge };
}
