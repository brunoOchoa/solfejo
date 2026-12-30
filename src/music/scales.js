// Escalas e padrões de estudo (escalas, terças, quintas, arpejos) em Dó fixo.
import { midiOf, keyAccidentals, noteName } from './theory.js';

/**
 * semis: semitons de cada grau a partir da tônica; mode: grau da escala maior de mesma armadura em que esta começa (5 = relativa menor);
 * letters: letra de cada grau, quando a escala não tem as sete notas (pentatônicas e blues).
 */
export const SCALE_TYPES = {
  major: { label: 'Maior', mode: 0, semis: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Menor natural', mode: 5, semis: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { label: 'Menor harmônica', mode: 5, semis: [0, 2, 3, 5, 7, 8, 11] },
  melodic: { label: 'Menor melódica', mode: 5, semis: [0, 2, 3, 5, 7, 9, 11], descSemis: [0, 2, 3, 5, 7, 8, 10] },
  pentMinor: { label: 'Pentatônica menor', mode: 5, semis: [0, 3, 5, 7, 10], letters: [0, 2, 3, 4, 6] },
  pentMajor: { label: 'Pentatônica maior', mode: 0, semis: [0, 2, 4, 7, 9], letters: [0, 1, 2, 4, 5] },
  blues: { label: 'Blues', mode: 5, semis: [0, 3, 5, 6, 7, 10], letters: [0, 2, 3, 4, 4, 6] },
  dorian: { label: 'Dórica', mode: 1, semis: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Frígia', mode: 2, semis: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lídia', mode: 3, semis: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Mixolídia', mode: 4, semis: [0, 2, 4, 5, 7, 9, 10] },
  locrian: { label: 'Lócria', mode: 6, semis: [0, 1, 3, 5, 6, 8, 10] },
  spanish: { label: 'Frígia maior (flamenca)', mode: 2, semis: [0, 1, 4, 5, 7, 8, 10] },
};
/** a escala tem as sete notas? Só essas formam campo harmônico, terças e arpejos */
export const isFull = (type) => SCALE_TYPES[type].semis.length === 7;
/** a terça é menor? */
export const isMinorish = (type) => SCALE_TYPES[type].semis.includes(3);

// Tônica maior de cada armadura: [índice da letra (Dó=0…Si=6), alteração]
const MAJOR_TONIC = {
  0: [0, 0], 1: [4, 0], 2: [1, 0], 3: [5, 0], 4: [2, 0], 5: [6, 0],
  '-1': [3, 0], '-2': [6, -1], '-3': [2, -1], '-4': [5, -1], '-5': [1, -1],
};

/** Tônica para uma armadura e um tipo de escala, na oitava indicada. */
export function tonicFor(keyN, type, octave = 4) {
  const l = (MAJOR_TONIC[keyN][0] + SCALE_TYPES[type].mode) % 7;
  return { step: octave * 7 + l, acc: keyAccidentals(keyN)[l] };
}

/** Nota do grau i (0 = tônica; 7 = tônica uma oitava acima). dir: 'up' | 'down'. */
export function degreePitch(tonic, type, i, dir = 'up') {
  const t = SCALE_TYPES[type];
  const semis = dir === 'down' && t.descSemis ? t.descSemis : t.semis;
  const n = semis.length;
  const oct = Math.floor(i / n);
  const d = ((i % n) + n) % n;
  const step = tonic.step + 7 * oct + (t.letters?.[d] ?? d);
  return { step, acc: midiOf(tonic) + 12 * oct + semis[d] - midiOf({ step, acc: 0 }) };
}

const range = (a, b) => (a <= b
  ? Array.from({ length: b - a + 1 }, (_, k) => a + k)
  : Array.from({ length: a - b + 1 }, (_, k) => a - k));

const pairs = (from, to, gap) => {
  const out = [];
  if (from <= to) for (let i = from; i <= to; i++) out.push(i, i + gap);
  else for (let i = from; i >= to; i--) out.push(i, i - gap);
  return out;
};

/** grupos de k notas, cada um começando um grau adiante: 1-2-3, 2-3-4… */
const groups = (from, to, k) => {
  const dir = from <= to ? 1 : -1;
  const out = [];
  for (let s = from; dir * (to - s) >= k - 1; s += dir) for (let j = 0; j < k; j++) out.push(s + dir * j);
  return out;
};

/** Padrões: graus tocados na subida (`up`) e na descida (`down`) para `top` graus acima da tônica. full: só para escalas de sete notas. */
export const PATTERNS = {
  scale: { label: 'Escala (grau a grau)', up: (top) => range(0, top), down: (top) => range(top, 0) },
  thirds: { label: 'Em terças', up: (top) => pairs(0, top - 2, 2), down: (top) => pairs(top, 2, 2) },
  seq3: { label: 'Em grupos de 3', up: (top) => groups(0, top, 3), down: (top) => groups(top, 0, 3) },
  seq4: { label: 'Em grupos de 4', up: (top) => groups(0, top, 4), down: (top) => groups(top, 0, 4) },
  fifths: { full: true, label: 'Em quintas', up: (top) => pairs(0, top - 4, 4), down: (top) => pairs(top, 4, 4) },
  sixths: { full: true, label: 'Em sextas', up: (top) => pairs(0, top - 5, 5), down: (top) => pairs(top, 5, 5) },
  arpeggio: {
    full: true,
    label: 'Arpejo da tríade',
    up: (top) => { const o = []; for (let b = 0; b < top; b += 7) o.push(b, b + 2, b + 4); o.push(top); return o; },
    down: (top) => { const o = [top]; for (let b = top - 7; b >= 0; b -= 7) o.push(b + 4, b + 2, b); return o; },
  },
  arp7: {
    full: true,
    label: 'Arpejo com sétima',
    up: (top) => { const o = []; for (let b = 0; b < top; b += 7) o.push(b, b + 2, b + 4, b + 6); o.push(top); return o; },
    down: (top) => { const o = [top]; for (let b = top - 7; b >= 0; b -= 7) o.push(b + 6, b + 4, b + 2, b); return o; },
  },
};
/** padrões que servem para a escala: [[id, padrão]] */
export const patternsFor = (type) => Object.entries(PATTERNS).filter(([, p]) => !p.full || isFull(type));
/** o padrão pedido ou, se ele não serve para a escala, grau a grau */
export const patternOf = (pattern, type) => (patternsFor(type).some(([id]) => id === pattern) ? pattern : 'scale');

export const DIRECTIONS = { up: 'Subindo', down: 'Descendo', both: 'Subindo e descendo' };

/**
 * Monta o exercício (notas escritas). `range` = [passo mínimo, passo máximo] do instrumento:
 * se a escala não couber, ela é deslocada por oitavas inteiras.
 */
export function buildExercise({
  keyN, type, pattern = 'scale', direction = 'up', octaves = 1, octave = 4, range: rng = null,
}) {
  const top = SCALE_TYPES[type].semis.length * octaves;
  const pat = PATTERNS[patternOf(pattern, type)];
  const seq = [];
  const push = (degrees, dir) => {
    degrees.forEach((i, k) => {
      // não repete a nota de emenda entre a subida e a descida
      if (k === 0 && seq.length && seq[seq.length - 1].i === i) return;
      seq.push({ i, dir });
    });
  };
  if (direction !== 'down') push(pat.up(top), 'up');
  if (direction !== 'up') push(pat.down(top), 'down');

  let tonic = tonicFor(keyN, type, octave);
  const build = (t) => seq.map(({ i, dir }) => degreePitch(t, type, i, dir));
  let notes = build(tonic);
  if (rng) {
    const lo = () => Math.min(...notes.map((n) => n.step));
    const hi = () => Math.max(...notes.map((n) => n.step));
    for (let g = 0; g < 4 && lo() < rng[0]; g++) { tonic = { ...tonic, step: tonic.step + 7 }; notes = build(tonic); }
    for (let g = 0; g < 4 && hi() > rng[1]; g++) { tonic = { ...tonic, step: tonic.step - 7 }; notes = build(tonic); }
  }
  return { notes, tonic, keyN, type, name: `${noteName(tonic)} ${SCALE_TYPES[type].label.toLowerCase()}` };
}
