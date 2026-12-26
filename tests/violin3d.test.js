import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, mixView, VIOLIN_VIEWS } from '../src/ui/violin3d.js';

for (const [name, view] of Object.entries(VIOLIN_VIEWS)) {
  const { p, box } = projector(view);
  test(`${name}: tudo o que importa cabe no quadro`, () => {
    view.keys.forEach((k) => { const [x, y] = p(k); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `${k} → ${x},${y}`); });
  });
  test(`${name}: a voluta fica à esquerda/no alto e o cavalete embaixo, à direita`, () => {
    const nut = p([0, 0, 0]); const bridge = p([242, 0, 0]);
    assert.ok(nut[0] < bridge[0] && nut[1] < bridge[1]);
  });
  test(`${name}: a corda Mi fica à direita/acima da Sol (não espelhado)`, () => {
    const sol = p([242, -30, 0]); const mi = p([242, 30, 0]);
    assert.ok(mi[0] > sol[0] && mi[1] < sol[1]);
  });
}
test('perspectiva: na visão do violinista o cavalete está mais perto que a pestana', () => {
  const { p } = projector(VIOLIN_VIEWS.eye);
  assert.ok(p([242, 0, 0])[2] > p([0, 0, 0])[2] * 1.3);
});

test('troca de visão: começa e termina nas câmeras certas e no meio nada espelha nem some', () => {
  const { above, eye } = VIOLIN_VIEWS;
  assert.deepEqual(mixView(above, eye, 0), above);
  assert.deepEqual(projector(mixView(above, eye, 1)).box.map(Math.round), projector(eye).box.map(Math.round));
  for (let t = 0.1; t < 1; t += 0.1) {
    const { p, box } = projector(mixView(above, eye, t));
    assert.ok(box.every(Number.isFinite) && box[2] > 100 && box[3] > 100);
    assert.ok(p([242, 30, 0])[0] > p([242, -30, 0])[0]);
  }
});

test('visão de cima: o violino inteiro cabe, da voluta ao fim do corpo', () => {
  const { p, box } = projector(VIOLIN_VIEWS.above);
  for (const q of [[-136, 0, -22], [-74, 73, -14], [398, 0, -24], [320, 107, -54], [320, -107, -54]]) { const [x, y] = p(q); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `${q} → ${x.toFixed()},${y.toFixed()} em ${box.map(Math.round)}`); }
});
