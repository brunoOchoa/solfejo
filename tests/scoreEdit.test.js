import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftPitch, toRest, toNote, shorter, longer, normalize, addBar, removeLastBar, startSlot } from '../src/music/scoreEdit.js';

const sum = (g) => g.map((b) => b.reduce((s, x) => s + x.slots, 0));
const G = () => [[{ midi: 62, slots: 2 }, { midi: 64, slots: 2 }, { midi: 66, slots: 4 }], [{ midi: 67, slots: 8 }]];

test('altura: semitom e oitava, com limites', () => {
  assert.equal(shiftPitch(G(), 1, 1).grid[0][1].midi, 65);
  assert.equal(shiftPitch(G(), 1, -12).grid[0][1].midi, 52);
  assert.equal(shiftPitch(G(), 1, 100), null);
});

test('nota vira pausa e as pausas vizinhas se juntam; o compasso continua cheio', () => {
  const r = toRest(G(), 1);
  assert.deepEqual(sum(r.grid), [8, 8]);
  const r2 = toRest(r.grid, 0); // 62 vira pausa e junta com a outra (4 colcheias)
  assert.deepEqual(r2.grid[0].map((x) => [x.midi, x.slots]), [[null, 4], [66, 4]]);
  assert.equal(r2.idx, 0);
});

test('pausa vira nota com a altura da anterior', () => {
  const r = toRest(G(), 2);
  const n = toNote(r.grid, 2);
  assert.equal(n.grid[0][2].midi, 64);
});

test('mais curta: sobra vira pausa; mais longa: toma a pausa seguinte', () => {
  const s = shorter(G(), 2); // 4 → 3, sobra 1
  assert.deepEqual(s.grid[0].map((x) => x.slots), [2, 2, 3, 1]);
  assert.equal(s.grid[0][3].midi, null);
  const l = longer(s.grid, 2); // volta a 4
  assert.deepEqual(sum(l.grid), [8, 8]);
  assert.equal(l.grid[0][2].slots, 4);
  assert.equal(longer(G(), 0), null); // vizinha é nota
  assert.equal(shorter([[{ midi: 60, slots: 1 }, { midi: null, slots: 7 }]], 0), null);
});

test('compassos: acrescentar e tirar', () => {
  const g = addBar(G(), 8);
  assert.equal(g.length, 3);
  assert.equal(removeLastBar(g).length, 2);
  assert.equal(removeLastBar([[{ midi: null, slots: 8 }]]).length, 1);
  assert.equal(startSlot(G(), 3), 8);
  assert.deepEqual(normalize([[{ midi: null, slots: 5 }, { midi: null, slots: 3 }]])[0].map((x) => x.slots), [8]);
});
