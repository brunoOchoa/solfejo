import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, VIOLIN_VIEWS } from '../src/ui/violin3d.js';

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
