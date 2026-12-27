import test from 'node:test';
import assert from 'node:assert/strict';
import { projector, mixView, orbitOf, orbitView, clampOrbit, violinSize, fingerX, BOW_VIEW, bowColumn, orbitBow, BOW_TILT, VIOLIN_VIEWS } from '../src/ui/violin3d.js';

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
  assert.ok(p([242, 0, 0])[2] > p([0, 0, 0])[2] * 1.1);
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

test('visão de cima: da voluta ao fim do corpo no comprimento, e o braço ocupa boa parte da largura', () => {
  const { p, box } = projector(VIOLIN_VIEWS.above);
  for (const q of [[-68, 0, -11], [357, 0, -24]]) { const [x, y] = p(q); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `${q} → ${x},${y}`); }
  assert.ok((p([242, 0, 0])[0] - p([0, 0, 0])[0]) / box[2] > 0.5);
});

test('o 4º dedo na 1ª posição cai no braço, a um terço da corda e antes do corpo, como num violino de verdade', () => {
  const x = fingerX(700);
  assert.ok(Math.abs(x / 242 - 1 / 3) < 0.01, `4º dedo em ${x}`);
  assert.ok(x < violinSize().start - 15, `4º dedo em ${x}, corpo começa em ${violinSize().start}`);
  assert.equal(fingerX(0), 0);
  assert.equal(fingerX(-50), 0);
});

for (const [name, view] of Object.entries(VIOLIN_VIEWS)) {
  test(`${name}: com zoom o quadro não muda e os dedos (do 1º ao 4º) continuam à vista; o arco também, até 100%`, () => {
    const plain = projector(view);
    for (const zoom of [0.2, 0.5, 1.4, 1.8]) {
      const { p, box } = projector({ ...view, zoom });
      assert.deepEqual(box, plain.box);
      for (const x of zoom > 1 ? [fingerX(100), fingerX(700)] : [0, fingerX(700), 214]) { const [a, b] = p([x, 0, 3]); assert.ok(a > 0 && a < box[2] && b > 0 && b < box[3], `zoom ${zoom}, x ${x} → ${a | 0},${b | 0} em ${box.map(Math.round)}`); }
    }
  });
}

test('proporções de um violino de verdade: arco 1,2 vez o violino, corpo mais comprido que largo', () => {
  const { violin, body, width, bow } = violinSize();
  assert.ok(Math.abs(bow / violin - 745 / 593) < 0.02, `arco/violino ${bow / violin}`);
  assert.ok(Math.abs(width / body - 0.57) < 0.03, `largura/corpo ${width / body}`);
  assert.ok(Math.abs(body / violin - 0.62) < 0.04, `corpo/violino ${body / violin}`);
});

for (const [name, view] of Object.entries(VIOLIN_VIEWS)) {
  test(`${name}: os ângulos da câmera pronta devolvem a mesma câmera (começar a ajustar não dá salto)`, () => {
    const again = orbitView(view, orbitOf(view));
    again.eye.forEach((v, i) => assert.ok(Math.abs(v - view.eye[i]) < 1e-6));
    assert.ok(Math.abs(again.roll - view.roll) < 1e-9 && again.zoom === 1);
  });
  test(`${name}: em qualquer ângulo o violino continua no quadro, sem números quebrados`, () => {
    for (let az = -180; az <= 180; az += 30) for (const el of [0, 15, 45, 90]) for (const roll of [-180, -50, 0, 90]) {
      const v = orbitView(view, { az, el, roll, zoom: 100 });
      const { p, box } = projector(v);
      assert.ok(box.every((n) => Number.isFinite(n) && n < 1000));
      for (const k of view.keys) { const [x, y] = p(k); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `${az} ${el} ${roll}`); }
      for (const y of [-500, 500]) assert.ok(p([214, y, 20]).every(Number.isFinite));
    }
  });
}
test('faixa do arco: cabe inteiro na largura nos golpes comuns, com a Mi do lado direito', () => {
  const { p, box } = projector(BOW_VIEW);
  for (const pos of [0.2, 0.5, 0.8]) for (const q of [-0.076, 1.022]) { const [x] = p([214, (pos - q) * 486, 10]); assert.ok(x >= 0 && x <= box[2], `golpe ${pos}, arco ${q}: ${x}`); }
  assert.ok(p([242, 30, 0])[0] > p([242, -30, 0])[0]);
});
test('faixa do arco: na tela, a largura do violino e o comprimento do arco guardam a proporção de verdade', () => {
  const { p } = projector(BOW_VIEW);
  const { width, bow } = violinSize();
  const wide = (x, w, z) => p([x, w / 2, z])[0] - p([x, -w / 2, z])[0];
  const k = wide(310, width, -24) / wide(214, bow, 14);
  assert.ok(Math.abs(k / (207 / 745) - 1) < 0.08, `violino/arco ${k}`);
});
test('coluna do arco: em qualquer altura cabe o arco nos golpes comuns, com a voluta no alto e à esquerda do cavalete', () => {
  for (const h of [250, 320, 420]) {
    const { p, box } = projector(bowColumn(320, h));
    for (const pos of [0.2, 0.8]) for (const q of [-0.076, 1.022]) for (const up of [-1, 18]) { const [x, y] = p([214, (pos - q) * 486, 14 + up]); assert.ok(x >= 0 && x <= box[2] && y >= 0 && y <= box[3], `altura ${h}, golpe ${pos}, arco ${q}: ${x | 0},${y | 0} em ${box}`); }
    const nut = p([0, 0, 0]); const bridge = p([242, 0, 0]);
    assert.ok(nut[0] < bridge[0] && nut[1] < bridge[1]);
  }
});
test('câmera do arco: começar a ajustar não dá salto, e em qualquer ângulo o tamanho não dispara', () => {
  for (const base of [BOW_VIEW, bowColumn(240, 260)]) {
    const a = projector(base); const b = projector(orbitBow(base, orbitOf(base)));
    for (const q of [[214, -400, 14], [0, 10, 0], [330, 60, -24]]) a.p(q).forEach((v, i) => assert.ok(Math.abs(v - b.p(q)[i]) < 1e-6));
    for (let az = -180; az <= 180; az += 30) for (const el of [15, 50, 88]) for (const zoom of [40, 100, 250]) {
      const { p, box } = projector(orbitBow(base, { az, el, roll: 20, zoom }));
      assert.deepEqual(box, a.box);
      const [x, y, k] = p([214, 0, 0]);
      assert.ok(x > 0 && x < box[2] && y > 0 && y < box[3] && Math.abs(k / a.p([214, 0, 0])[2] - zoom / 100) < 1e-6);
    }
  }
});
test('ajuste da câmera: as voltas dão a volta e o resto para no limite', () => {
  const same = clampOrbit({ az: 190, el: 200, roll: -190, zoom: 999 });
  assert.equal(same.az, -170); assert.equal(same.roll, 170); assert.ok(same.el < 90 && same.zoom <= 250);
});

test('arco inteiro: na Sol cruza reto com o violino e inclina cada vez mais até a Mi, sempre dentro do quadro', () => {
  const deg = BOW_TILT.map((t) => (t * 180) / Math.PI);
  assert.ok(deg[0] - deg[3] > 40 && deg[0] - deg[3] < 55); // Sol → Mi, o que a curva do cavalete pede
  for (const base of [BOW_VIEW, bowColumn(240, 260), bowColumn(240, 180)]) {
    const { p, box } = projector(base);
    const angle = (a, b) => (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180) / Math.PI;
    const neck = angle(p([242, 0, 14]), p([0, 0, 0])); // do cavalete à pestana
    const off = BOW_TILT.map((t) => { // quanto o arco foge de cruzar reto com o braço
      const end = (l) => p([214, l * Math.cos(t), 14 + l * Math.sin(t)]);
      for (const l of [-395, 420]) { const [x, y] = end(l); assert.ok(x > 0 && x < box[2] && y > 0 && y < box[3], `${t} ${l}`); }
      return neck - 90 - angle(end(-400), end(400));
    });
    assert.ok(Math.abs(off[0]) < 4, `Sol: ${off}`);
    for (let i = 1; i < 4; i += 1) assert.ok(off[i] - off[i - 1] > 8, `cada corda inclina mais: ${off}`);
  }
});
