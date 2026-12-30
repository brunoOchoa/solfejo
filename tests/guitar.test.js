import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrill, chordBar, fretX, heardTarget, isArpeggio, outOfReach, PICKS, placeOnNeck, soundingKey, writtenPitch,
} from '../src/music/guitar.js';
import { buildChordExercise, GUITAR } from '../src/music/chords.js';
import { evaluateChordsTimed } from '../src/music/chroma.js';
import { midiOf, noteName } from '../src/music/theory.js';

const C = buildChordExercise({ keyN: 0, type: 'major', instr: 'guitar' }).chords[0];

test('capotraste: a forma de Sol com capo na 2ª casa soa em Lá', () => {
  assert.equal(soundingKey(7, 'major', 2), 'Lá');
  assert.equal(soundingKey(0, 'major', 3), 'Mi♭');
  assert.equal(soundingKey(9, 'minor', 0), 'Lá');
});
test('trastes: o 12º fica no meio da corda', () => { assert.equal(Math.round(fretX(12)), 325); assert.equal(fretX(0), 0); });
test('primeiras casas: usa cordas soltas; na 5ª posição, um dedo por casa', () => {
  assert.deepEqual(placeOnNeck(59), { string: 4, fret: 0, finger: 0 }); // Si: a corda solta, não a 4ª casa da corda Sol
  assert.deepEqual(placeOnNeck(48), { string: 1, fret: 3, finger: 3 });
  assert.deepEqual(placeOnNeck(45, 5), { string: 0, fret: 5, finger: 1 }); // Lá na corda Mi
  assert.deepEqual(placeOnNeck(60, 5), { string: 3, fret: 5, finger: 1 });
  assert.equal(placeOnNeck(39), null);
  assert.equal(outOfReach([45, 48, 50, 52, 55, 57], 5), 0);
  assert.ok(outOfReach([40], 5) > 0);
});
test('toda nota do braço vai parar na casa que a produz', () => {
  for (const pos of [0, 2, 5, 7, 9, 12]) for (let m = 40; m <= 83; m++) { const s = placeOnNeck(m, pos); assert.equal(GUITAR.midis[s.string] + s.fret, m); assert.ok(s.finger >= 0 && s.finger <= 4); }
});
test('aquecimento cromático: 24 notas, uma casa por dedo', () => {
  const d = buildDrill('spider');
  assert.equal(d.notes.length, 24);
  assert.equal(d.spots.size, 24);
  assert.deepEqual(d.notes.slice(0, 4).map((n) => noteName(n)), ['Fá', 'Fá♯', 'Sol', 'Sol♯']);
  assert.deepEqual(d.notes.map((n) => midiOf(n) - 12).slice(0, 5), [41, 42, 43, 44, 46]);
  assert.equal(buildDrill('spider', { direction: 'both' }).notes.length, 48);
});
test('levadas: enchem o compasso e tocam só cordas da forma', () => {
  for (const id of Object.keys(PICKS)) for (const beats of [2, 3, 4]) {
    const bar = chordBar(C.voicing, id, beats);
    assert.equal(bar.reduce((t, e) => t + e.dur, 0), beats, `${id} ${beats}`);
    bar.reduce((t, e) => { assert.equal(e.at, t); return t + e.dur; }, 0);
    assert.ok(bar.every((e) => e.strings.length && e.strings.every((s) => C.voicing.frets[s] >= 0)));
  }
  assert.ok(isArpeggio('pima') && !isArpeggio('pop') && !isArpeggio('waltz') && !isArpeggio('block'));
  assert.deepEqual(chordBar(C.voicing, 'pima').slice(0, 4).map((e) => e.strings[0]), [1, 3, 4, 5]);
});
test('a pauta do violão é escrita uma oitava acima, com a grafia do acorde', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((s) => midiOf(writtenPitch(C, s)) - 12), [48, 52, 55, 60, 64]);
  const eb = buildChordExercise({ keyN: -3, type: 'major', instr: 'guitar' }).chords[0];
  assert.ok([1, 2, 3, 4, 5].every((s) => ['Mi♭', 'Sol', 'Si♭'].includes(noteName(writtenPitch(eb, s)))));
});
test('o que ouvir na levada: só as cordas tocadas, e a partir de quando estão todas soando', () => {
  assert.equal(heardTarget(C, 'block', 4).full, 0);
  assert.deepEqual([...heardTarget(C, 'block', 4).alt].sort((a, b) => a - b), [0, 4, 7]);
  const p = heardTarget(C, 'pima', 4);
  assert.equal(p.full, 1.5); // p i m a: o Mi só chega na quarta colcheia
  assert.deepEqual([...p.alt].sort((a, b) => a - b), [0, 4, 7]);
});
test('tempo com dedilhado: a espera pelas cordas não conta como atraso', () => {
  const only = (pcs) => Array.from({ length: 12 }, (_, p) => (pcs.includes(p) ? 1 / pcs.length : 0));
  const samples = [];
  for (let t = 0; t < 2000; t += 30) samples.push({ t, chroma: t >= 750 ? only([0, 4, 7]) : null, level: -20 });
  const play = (more) => evaluateChordsTimed({ chords: [{ pcs: [0, 4, 7], ...more }], samples, startMs: 0, slotMs: 2000 }).results[0];
  assert.equal(play({}).grade === 'perfect', false);
  assert.equal(play({ lagMs: 750 }).grade, 'perfect');
  assert.ok(Math.abs(play({ lagMs: 750 }).deltaMs) < 40);
});
