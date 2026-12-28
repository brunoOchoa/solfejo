import test from 'node:test';
import assert from 'node:assert/strict';
import { loopTotal, hasNext, passLabel, clampRange, rangeText } from '../src/ui/loopPractice.js';
import { songRows } from '../src/render/songStaff.js';
import { SONGS } from '../src/music/songs.js';

test('repetir: quantas voltas e se ainda vem outra', () => {
  assert.equal(loopTotal({}), 1);
  assert.equal(loopTotal({ loop: 3 }), 3);
  assert.equal(loopTotal({ loop: 'inf' }), Infinity);
  assert.equal(hasNext({ loop: 3 }, 2), true);
  assert.equal(hasNext({ loop: 3 }, 3), false);
  assert.equal(hasNext({ loop: 'inf' }, 99), true);
});

test('repetir: rótulo da volta', () => {
  assert.equal(passLabel({ loop: 1 }, 1), '');
  assert.equal(passLabel({ loop: 4 }, 2), 'volta 2 de 4');
  assert.equal(passLabel({ loop: 'inf' }, 7), 'volta 7');
  assert.equal(passLabel({ loop: 2 }, 3), 'volta 3'); // diminuíram as voltas com a música tocando
});

test('trecho: limites, ordem e valores vazios', () => {
  assert.deepEqual(clampRange(3, 6, 10), [3, 6]);
  assert.deepEqual(clampRange(0, 99, 10), [1, 10]);
  assert.deepEqual(clampRange('', '', 10), [1, 10]);
  assert.deepEqual(clampRange(8, 4, 10, 'from'), [8, 8]);
  assert.deepEqual(clampRange(8, 4, 10, 'to'), [4, 4]);
  assert.equal(rangeText(2, 2), 'Compasso 2');
  assert.equal(rangeText(2, 5), 'Compassos 2 a 5');
});

test('pauta: as linhas contam só os compassos do trecho', () => {
  const s = SONGS[0];
  const all = songRows(s, 500, true);
  const two = songRows(s, 1200, true, [2, 3]);
  assert.equal(two.rows, 1);
  assert.equal(two.perRow, 2);
  assert.ok(all.rows > two.rows);
});
