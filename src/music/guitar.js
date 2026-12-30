// Violão: onde cada nota fica no braço, o que a mão direita faz em cada compasso e o capotraste. Funções puras (testáveis).
// Tudo aqui é contado a partir do capotraste, como nas cifras: casa 0 = corda solta (ou presa pelo capo).
import { GUITAR, PC_NAMES } from './chords.js';
import { midiOf } from './theory.js';
import { tonicOptions } from './tonic.js';

export const SCALE_MM = 650; // corda inteira, da pestana ao cavalete
/** distância (mm) da pestana ao traste f */
export const fretX = (f) => SCALE_MM * (1 - 2 ** (-f / 12));

// ---- capotraste ---------------------------------------------------------------------------------
export const CAPO_MAX = 9;
export const capoOf = (cfg) => (cfg.instr === 'guitar' ? Math.max(0, Math.min(CAPO_MAX, Math.round(Number(cfg.capo)) || 0)) : 0);
/** nome do tom que soa quando se toca na forma de `tonicPc` com o capo */
export function soundingKey(tonicPc, type, capo) {
  const pc = (tonicPc + capo) % 12;
  return tonicOptions(type).find(([p]) => Number(p) === pc)?.[1] ?? PC_NAMES[pc];
}

// ---- mão esquerda: notas soltas -------------------------------------------------------------------
/** regiões do braço: [casa do dedo 1, rótulo]; 0 = primeiras casas, com cordas soltas */
export const POSITIONS = [[0, 'Primeiras casas'], [2, '2ª posição'], [5, '5ª posição'], [7, '7ª posição'], [9, '9ª posição'], [12, '12ª posição']];
const LAST = 19;

/** Onde tocar a nota (MIDI, sem contar o capo) numa região, até a casa `last`: { string (0 = Mi grave … 5), fret, finger }; null se não existe no braço. */
export function placeOnNeck(midi, pos = 0, last = LAST) {
  const m = Math.round(midi);
  let best = null;
  GUITAR.midis.forEach((open, string) => {
    const fret = m - open;
    if (fret < 0 || fret > last) return;
    const out = pos ? (fret >= pos && fret <= pos + 3 ? 0 : fret === pos + 4 ? 1 : fret === pos - 1 ? 1.5 : 3 + Math.abs(fret - pos - 1.5)) : fret <= 4 ? fret / 10 : fret;
    if (!best || out < best.out) best = { string, fret, out };
  });
  if (!best) return null;
  const { string, fret } = best;
  return { string, fret, finger: fret === 0 ? 0 : Math.max(1, Math.min(4, fret - (pos || 1) + 1)) };
}
/** quantas notas da lista não cabem na região sem mudar a mão de lugar */
export const outOfReach = (midis, pos) => midis.filter((m) => { const s = placeOnNeck(m, pos); return !s || (pos ? s.fret < pos - 1 || s.fret > pos + 4 : s.fret > 5); }).length;

// nome das notas do aquecimento, com sustenidos
const SHARP = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
const pitchOf = (midi) => { const [l, acc] = SHARP[midi % 12]; return { step: (Math.floor(midi / 12) - 1) * 7 + l, acc }; };

/** Aquecimentos: um dedo por casa, corda por corda. */
export const DRILLS = {
  spider: { label: 'Cromático 1-2-3-4', fingers: [1, 2, 3, 4] },
  spider2: { label: 'Cromático 1-3-2-4', fingers: [1, 3, 2, 4] },
};
/** aquecimento na região: { notes (escritas, uma oitava acima do que soa), spots: MIDI → { string, fret, finger }, name, keyN } */
export function buildDrill(id, { pos = 0, direction = 'up' } = {}) {
  const { label, fingers } = DRILLS[id];
  const base = Math.max(1, pos);
  const walk = (strings, order) => strings.flatMap((string) => order.map((finger) => ({ string, finger, fret: base + finger - 1 })));
  const seq = [
    ...(direction !== 'down' ? walk([0, 1, 2, 3, 4, 5], fingers) : []),
    ...(direction !== 'up' ? walk([5, 4, 3, 2, 1, 0], [...fingers].reverse()) : []),
  ];
  const midis = seq.map((s) => GUITAR.midis[s.string] + s.fret);
  return { notes: midis.map((m) => pitchOf(m + 12)), spots: new Map(midis.map((m, i) => [m, seq[i]])), keyN: 0, name: label };
}

// ---- mão direita: o compasso de cada acorde ---------------------------------------------------------
const all = (at, dur, stroke) => ({ at, dur, stroke });
const eighths = (fingers) => [...fingers].map((f, i) => ({ at: i / 2, dur: 0.5, finger: f }));
/** Levadas. at e dur em tempos; stroke: batida para baixo ou para cima; finger: dedo da mão direita (p = baixo; i, m, a = as cordas de cima). three: em 3 tempos */
export const PICKS = {
  block: { label: 'Um toque por acorde' },
  four: { label: 'Batida simples', bar: [0, 1, 2, 3].map((t) => all(t, 1, 'down')) },
  pop: { label: 'Batida pop', bar: [all(0, 1, 'down'), all(1, 0.5, 'down'), all(1.5, 1, 'up'), all(2.5, 0.5, 'up'), all(3, 0.5, 'down'), all(3.5, 0.5, 'up')] },
  waltz: { label: 'Baixo e acorde', bar: [{ at: 0, dur: 1, finger: 'p' }, ...[1, 2, 3].map((t) => ({ at: t, dur: 1, finger: 'ima' }))] },
  pima: { label: 'Dedilhado p i m a', bar: eighths('pimapima'), three: eighths('pimaim') },
  pami: { label: 'Dedilhado p a m i', bar: eighths('pamipami'), three: eighths('pamima') },
  arch: { label: 'Dedilhado p i m a m i', bar: eighths('pimamimi'), three: eighths('pimami') },
};
export const isArpeggio = (pick) => !!PICKS[pick]?.bar?.every((e) => e.finger?.length === 1);

/** compasso de um acorde: [{ at, dur, strings (grave → aguda), stroke, finger }] com `beats` tempos */
export function chordBar(voicing, pick = 'block', beats = 4) {
  const played = voicing.frets.map((f, s) => (f >= 0 ? s : -1)).filter((s) => s >= 0);
  const p = PICKS[pick] ?? PICKS.block;
  if (!p.bar) return [{ at: 0, dur: beats, strings: played }];
  const top = played.slice(-3);
  const string = { p: played[0], i: top[0], m: top[1], a: top[2] };
  return ((beats === 3 && p.three) || p.bar).filter((e) => e.at < beats).map(({ at, dur, stroke, finger }) => ({
    at, dur: Math.min(dur, beats - at), strings: finger ? [...finger].map((f) => string[f]) : played, ...(stroke ? { stroke } : {}), ...(finger ? { finger } : {}),
  }));
}

/** nota escrita (uma oitava acima do que soa) da corda `s` da forma, com a grafia do acorde */
export function writtenPitch(chord, s) {
  const midi = GUITAR.midis[s] + chord.voicing.frets[s] + 12;
  const n = chord.notes.find((x) => (midiOf(x) - midi) % 12 === 0) ?? pitchOf(midi);
  const k = Math.round((midi - midiOf(n)) / 12);
  return { step: n.step + 7 * k, acc: n.acc };
}

/**
 * O que o microfone deve ouvir num acorde tocado com a levada: alt = as classes de altura das cordas tocadas (o dedilhado pode deixar
 * uma nota do acorde de fora) e full = em que tempo do compasso todas elas já soaram.
 */
export function heardTarget(chord, pick, beats) {
  const bar = chordBar(chord.voicing, pick, beats);
  const pc = (s) => (GUITAR.midis[s] + chord.voicing.frets[s]) % 12;
  const alt = [...new Set(bar.flatMap((e) => e.strings.map(pc)))];
  if (alt.length < 2) return { alt: chord.pcs, full: 0 };
  const got = new Set();
  for (const e of bar) { e.strings.forEach((s) => got.add(pc(s))); if (got.size === alt.length) return { alt, full: e.at }; }
  return { alt, full: 0 };
}
