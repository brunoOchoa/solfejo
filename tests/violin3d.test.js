import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, mixView, violinSize, VIOLIN_VIEWS } from '../src/ui/violin3d.js';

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
  assert.deepEqual(mixView(above, eye, 0), { ...above, zoom: 1 });
  assert.deepEqual(projector(mixView(above, eye, 1)).box.map(Math.round), projector(eye).box.map(Math.round));
  for (let t = 0.1; t < 1; t += 0.1) {
    const { p, box } = projector(mixView(above, eye, t));
    assert.ok(box.every(Number.isFinite) && box[2] > 100 && box[3] > 100);
    assert.ok(p([242, 30, 0])[0] > p([242, -30, 0])[0]);
  }
});

test('visão de cima: o violino inteiro cabe, da voluta ao fim do corpo', () => {
  const { p, box } = projector(VIOLIN_VIEWS.above);
  for (const q of [[-68, 0, -11], [-38, 38, -7], [357, 0, -24], [310, 74, -48], [310, -74, -48]]) { const [x, y] = p(q); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `${q} → ${x.toFixed()},${y.toFixed()} em ${box.map(Math.round)}`); }
});

test('visão de cima: no meio do golpe o arco inteiro cabe; com menos zoom, cabe também nas pontas', () => {
  const inside = (zoom, y, v = 'above') => { const { p, box } = projector({ ...VIOLIN_VIEWS[v], zoom }); const [a, b] = p([214, y, 15]); return a >= 0 && a <= box[2] && b >= 0 && b <= box[3]; };
  assert.ok(inside(1, 200) && inside(1, -200));
  assert.ok(inside(0.4, 470) && inside(0.4, -470));
  assert.ok(inside(0.2, 470, 'aboveNear') && inside(0.2, -470, 'aboveNear'));
});

for (const [name, view] of Object.entries(VIOLIN_VIEWS)) {
  test(`${name}: com zoom o quadro não muda e os dedos e o arco continuam à vista`, () => {
    const plain = projector(view);
    for (const zoom of [0.2, 0.5, 1.4, 1.8]) {
      const { p, box } = projector({ ...view, zoom });
      assert.deepEqual(box, plain.box);
      for (const x of [30, 214]) { const [a, b] = p([x, 0, 3]); assert.ok(a > 0 && a < box[2] && b > 0 && b < box[3], `zoom ${zoom}, x ${x} → ${a | 0},${b | 0} em ${box.map(Math.round)}`); }
    }
  });
}

test('proporções de um violino de verdade: arco 1,2 vez o violino, corpo mais comprido que largo', () => {
  const { violin, body, width, bow } = violinSize();
  assert.ok(Math.abs(bow / violin - 1.2) < 0.03, `arco/violino ${bow / violin}`);
  assert.ok(Math.abs(width / body - 0.57) < 0.03, `largura/corpo ${width / body}`);
  assert.ok(Math.abs(body / violin - 0.62) < 0.04, `corpo/violino ${body / violin}`);
});
