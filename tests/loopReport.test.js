import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loopSession, noteRates, trend, weakest } from '../src/ui/loopReport.js';
import { sessionXp } from '../src/music/xp.js';

const passes = [
  { score: 0.5, grades: { 4: 'perfect', 5: 'wrong', 6: 'none' } },
  { score: 0.8, grades: { 4: 'good', 5: 'ok', 6: 'perfect' } },
  { score: 1, grades: { 4: 'perfect', 5: 'perfect', 6: 'perfect' } },
];
const notes = [{ idx: 4 }, { idx: 5 }, { idx: 6 }];

test('acertos de cada nota somam as voltas; fora do tempo não conta como acerto', () => {
  const r = noteRates(passes, notes);
  assert.deepEqual(r.map((x) => `${x.hits}/${x.of}`), ['3/3', '1/3', '2/3']);
  assert.deepEqual(r.map((x) => x.grade), ['perfect', 'wrong', 'ok']);
  assert.deepEqual(weakest(r).map((x) => x.idx), [5, 6]);
});

test('evolução compara a primeira metade das voltas com a última', () => {
  assert.equal(trend([0.5, 0.8, 1]), 50);
  assert.equal(trend([0.9, 0.9]), 0);
  assert.equal(trend([0.7]), 0);
});

test('repetir não multiplica os pontos: vale a melhor volta mais um bônus com teto', () => {
  const once = sessionXp({ mode: 'instrument', score: 1, total: 8 });
  const loop = (n) => sessionXp({ mode: 'instrument', ...loopSession(Array.from({ length: n }, () => ({ score: 1 })), 8) });
  assert.equal(loop(3), once + 4);
  assert.equal(loop(50), once + 10);
  assert.equal(loop(500), once + 10);
  const mixed = loopSession(passes, 8);
  assert.equal(mixed.passes, 3);
  assert.equal(mixed.best, 1);
  assert.equal(sessionXp({ mode: 'instrument', ...mixed }), once + 3);
  assert.equal(sessionXp({ mode: 'instrument', ...loopSession([{ score: 0 }, { score: 0 }], 8) }), 0);
});
