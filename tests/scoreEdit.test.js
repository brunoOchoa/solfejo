import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftPitch, toRest, toNote, shorter, longer, moveToNextBar, normalize, addBar, removeLastBar, startSlot } from '../src/music/scoreEdit.js';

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
  const t = longer(G(), 0); // a vizinha é nota: a mais longa toma o lugar dela (o que sobra vira pausa)
  assert.deepEqual(sum(t.grid), [8, 8]);
  assert.equal(t.grid[0][0].slots, 3);
  assert.equal(t.grid[0][1].midi, null);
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

test('nota no fim da partitura: leva ao compasso seguinte e fica mais longa', () => {
  const g = [[{ midi: 62, slots: 7 }, { midi: 60, slots: 1 }]];
  assert.equal(longer(g, 1), null); // sem espaço no compasso
  const m = moveToNextBar(g, 1, 8);
  assert.equal(m.grid.length, 2);
  assert.deepEqual(m.grid[0].map((x) => [x.midi, x.slots]), [[62, 7], [null, 1]]);
  assert.equal(m.grid[1][0].midi, 60);
  assert.equal(m.idx, 2);
  let cur = m;
  for (let i = 0; i < 3; i++) cur = longer(cur.grid, cur.idx); // 1 → 2 → 3 → 4
  assert.equal(cur.grid[1][0].slots, 4);
  assert.deepEqual(cur.grid.map((b) => b.reduce((n, x) => n + x.slots, 0)), [8, 8]);
});
