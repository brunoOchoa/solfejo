import test from 'node:test';
import assert from 'node:assert/strict';
import { dialAngle } from '../src/ui/tuneDial.js';

test('mostrador do afinador: zero em pé, lados iguais, sempre crescente e parado no fim do arco', () => {
  assert.equal(dialAngle(0), 0);
  let last = -Infinity;
  for (let c = -60; c <= 60; c += 1) {
    assert.ok(Math.abs(dialAngle(c) + dialAngle(-c)) < 1e-9);
    assert.ok(dialAngle(c) > last);
    last = dialAngle(c);
  }
  assert.equal(dialAngle(500), dialAngle(200));
  assert.ok(dialAngle(500) < 90);
});
