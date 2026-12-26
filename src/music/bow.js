// Arco do violino, parte pura (sem Web Audio, testável): os tempos de entrada, fusão e saída de cada nota, e o preparo das
// amostras (nivelar o volume, achar onde o som já está formado e repetir o miolo sem emenda audível).
//
// Regra que evita cortes: nada tem duração fixa. Toda janela é uma fração da nota (com um teto), então a entrada de uma nota
// sempre termina antes de começar a sua troca com a próxima, mesmo em semicolcheias muito rápidas.

const FADE_MAX = { slur: 0.1, bow: 0.06, auto: 0.09 };
const MIN_DUR = 0.05;

/**
 * Tempos de uma nota (segundos). `legato`: true = mesma arcada da anterior, false = arco novo, undefined = sem informação
 * (liga quando as notas estão coladas). `prev` é o plano da nota anterior da mesma voz.
 * mode: 'slur' (mesma arcada) | 'bow' (arco novo colado) | 'auto' | 'new' (depois de silêncio).
 * xfade { at, dur }: janela em que a anterior sai (e, na ligadura, a nova entra). inEnd: a nota já está no volume cheio.
 */
export function planBow({ start, dur, legato, prev = null, now = 0 }) {
  const d = Math.max(dur, MIN_DUR);
  const joined = !!prev && start > prev.start + 0.01 && start - prev.end < 0.08;
  const mode = !joined ? 'new' : legato === true ? 'slur' : legato === false ? 'bow' : 'auto';
  let xfade = null;
  if (joined) {
    const len = Math.min(FADE_MAX[mode], 0.4 * Math.min(start - prev.start, d));
    xfade = { at: Math.max(now, prev.inEnd + 0.002, start - len / 2), dur: len };
  }
  let t0; let attack; let inEnd;
  if (mode === 'slur') {
    t0 = xfade.at;
    attack = xfade.dur;
    inEnd = t0 + attack;
  } else {
    attack = Math.min(mode === 'bow' ? 0.035 : 0.05, d * 0.25);
    t0 = Math.max(now, start - attack / 2);
    inEnd = Math.max(t0 + attack + 0.004, start + Math.min(0.16, d * 0.45));
  }
  return { start, dur: d, mode, t0, attack, inEnd, xfade, end: Math.max(start + d, inEnd + 0.004), tau: legato === false ? 0.035 : 0.06 };
}

/** Ganho (0 a 1) de uma nota no instante t, quando ninguém a interrompe: 1 até o fim e queda exponencial depois. */
export const heldLevel = (plan, t) => (t <= plan.end ? 1 : Math.exp(-(t - plan.end) / plan.tau));

/** De onde começar a tocar a amostra: na ligadura, já no som formado; em arco novo, um pouco antes, para o ataque caber na nota. */
export function sampleOffset({ ready, loopStart }, plan, rnd = Math.random()) {
  if (plan.mode === 'slur') return Math.min(ready + 0.05 + rnd * 0.25, loopStart ?? Infinity); // ponto variado: notas repetidas não soam iguais
  return Math.max(0, ready - Math.min(0.12, plan.dur * 0.3));
}

/** Profundidade do vibrato (cents): nota rápida quase não vibra, nota longa vibra cheio. */
export const vibratoDepth = (dur) => (dur >= 0.6 ? 16 : dur >= 0.3 ? 9 : 2);

const HOP = 0.01;
function envelope(d, rate) {
  const hop = Math.round(rate * HOP);
  const n = Math.floor(d.length / hop);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let q = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) q += d[k] * d[k];
    e[i] = q / hop;
  }
  // média móvel de potência (±70 ms): segue o volume da arcada sem seguir a onda
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let q = 0; let c = 0;
    for (let j = Math.max(0, i - 7); j <= Math.min(n - 1, i + 7); j++) { q += e[j]; c++; }
    out[i] = Math.sqrt(q / c);
  }
  return out;
}

/**
 * Prepara uma amostra no lugar: suaviza as variações de volume da gravação e grava uma fusão no fim do miolo, para ele poder se
 * repetir em notas mais longas que a amostra. channels: Float32Array por canal.
 * Devolve { level (volume do miolo), ready (s: o som já está formado), loopStart, loopEnd (s, ou null se curta demais) }.
 */
export function prepareSample(channels, rate) {
  const env = envelope(channels[0], rate);
  const len = env.length * HOP;
  const avg = (a, b) => {
    let q = 0; let c = 0;
    for (let i = Math.round(a / HOP); i < Math.min(env.length, Math.round(b / HOP)); i++) { q += env[i] ** 2; c++; }
    return c ? Math.sqrt(q / c) : 0;
  };
  const level = len > 1.2 ? avg(0.6, Math.min(2, len)) : avg(len * 0.3, len * 0.7);
  if (!(level > 0)) return { level: 0, ready: 0, loopStart: null, loopEnd: null };
  const floor = level * 0.63; // −4 dB
  const first = Math.max(0, env.findIndex((x) => x >= floor));
  let last = env.length - 1;
  while (last > first && env[last] < floor) last--;
  const gains = Float32Array.from(env, (_, i) => Math.min(1.8, Math.max(0.6, (level / Math.max(1e-6, env[Math.min(last, Math.max(first, i))])) ** 0.7)));
  const hop = Math.round(rate * HOP);
  for (const d of channels) {
    for (let k = 0; k < d.length; k++) {
      const x = Math.max(0, k / hop - 0.5);
      const i = Math.min(gains.length - 1, Math.floor(x));
      const j = Math.min(gains.length - 1, i + 1);
      d[k] *= gains[i] + (gains[j] - gains[i]) * Math.min(1, x - i);
    }
  }
  const ready = first * HOP;
  const loopEnd = last * HOP - 0.1;
  const loopStart = Math.max(ready + 0.5, loopEnd - 2.5);
  if (loopEnd - loopStart < 0.8) return { level, ready, loopStart: null, loopEnd: null };
  const X = Math.round(0.3 * rate);
  const e = Math.round(loopEnd * rate) - X;
  const s = Math.round(loopStart * rate) - X;
  for (const d of channels) {
    const lead = d.slice(s, s + X);
    for (let i = 0; i < X; i++) {
      const a = (i / X) * Math.PI / 2;
      d[e + i] = d[e + i] * Math.cos(a) + lead[i] * Math.sin(a);
    }
  }
  return { level, ready, loopStart, loopEnd };
}

/** Saída sem estouro: curva transparente até `knee` e que se curva até 1 em ±range. Sem atraso (importa para a latência). */
export function softClipCurve(range = 3, knee = 0.8, n = 6001) {
  return Float32Array.from({ length: n }, (_, i) => {
    const x = ((i / (n - 1)) * 2 - 1) * range;
    const a = Math.abs(x);
    return a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
  });
}
