import test from 'node:test';
import assert from 'node:assert/strict';
import { planBowing, describeStroke, bowAt, bowPose } from '../src/music/bowing.js';
import { SONGS, EXERCISES, getSong, getExercise } from '../src/music/songs.js';

const line = (list, { start = 0 } = {}) => {
  let t = start;
  return list.map(([beats, o = {}], idx) => { const e = { idx, startBeat: t, beats, rest: false, ...o }; t += beats; return e; });
};
const dirs = (r) => r.strokes.map((s) => (s.down ? 'd' : 'u')).join('');

test('primeiro tempo para baixo e alternância', () => {
  assert.equal(dirs(planBowing(line([[1], [1], [1], [1]]), 4)), 'dudu');
});
test('anacruse: uma nota sobe, duas começam para baixo; o primeiro tempo desce', () => {
  assert.equal(dirs(planBowing(line([[1], [2], [2]], { start: 3 }), 4)), 'udu');
  assert.equal(dirs(planBowing(line([[0.5], [0.5], [2]], { start: 3 }), 4)), 'dud');
});
test('ligadura é um golpe só', () => {
  const r = planBowing(line([[1], [1, { legato: true }], [1, { legato: true }], [1]]), 4);
  assert.equal(r.strokes.length, 2);
  assert.deepEqual(r.strokes[0].notes, [0, 1, 2]);
  assert.equal(r.strokes[0].beats, 3);
  assert.equal(r.strokeOf.get(2), 0);
});
test('marcas da partitura mandam, inclusive duas seguidas no mesmo sentido', () => {
  const r = planBowing(line([[1, { bow: 'u' }], [1, { bow: 'u' }], [1], [1]]), 4);
  assert.equal(dirs(r), 'uudu');
  assert.equal(r.written, true);
});
test('sem marcas, depois de uma pausa a frase recomeça para baixo no primeiro tempo', () => {
  const ev = line([[1], [1], [1, { rest: true }], [1, { rest: true }], [1]]);
  assert.equal(dirs(planBowing(ev, 4)), 'dud');
});
test('quantidade de arco cresce com a duração', () => {
  const len = (b) => { const s = planBowing(line([[b]]), 4).strokes[0]; return Math.abs(s.to - s.from); };
  assert.ok(len(0.25) < len(0.5) && len(0.5) < len(1) && len(1) < len(2));
  assert.equal(describeStroke(planBowing(line([[4]]), 4).strokes[0]).amount, 'arco inteiro');
  assert.equal(describeStroke(planBowing(line([[1]]), 4).strokes[0]).amount, 'meio arco');
});
test('3 + 1: a nota curta devolve o arco para a longa seguinte', () => {
  const { strokes } = planBowing(line([[3], [1], [3], [1]]), 4);
  assert.ok(Math.abs(strokes[2].to - strokes[2].from) > 0.7);
});
test('todo o catálogo: o arco nunca sai do comprimento nem salta sem pausa ou recolocação', () => {
  const all = [...SONGS.map((s) => getSong(s.id)), ...EXERCISES.map((s) => getExercise(s.id))];
  for (const s of all) {
    const { strokes, strokeOf } = planBowing(s.events, s.barBeats);
    assert.equal(strokeOf.size, s.notes.length, s.id);
    strokes.forEach((k, i) => {
      assert.ok(k.from >= 0 && k.from <= 1 && k.to >= 0 && k.to <= 1, `${s.id} ${i}`);
      assert.ok(k.down ? k.to - k.from > 0.05 : k.from - k.to > 0.05, `${s.id} golpe ${i}: ${k.from} → ${k.to}`);
      if (i && !k.retake) assert.ok(Math.abs(k.from - strokes[i - 1].to) < 1e-9, `${s.id} salto no golpe ${i}`);
    });
  }
});
test('posição no meio do golpe', () => {
  assert.ok(Math.abs(bowAt({ from: 0.2, to: 0.8 }, 0.5) - 0.5) < 1e-9);
  assert.equal(bowAt({ from: 0.2, to: 0.8 }, 3), 0.8);
});

test('todo o catálogo: o gesto do arco é contínuo, em golpes, cordas e pausas', () => {
  for (const s of [...SONGS.map((x) => getSong(x.id)), ...EXERCISES.map((x) => getExercise(x.id))]) {
    const plan = planBowing(s.events, s.barBeats);
    const last = s.events[s.events.length - 1];
    let a = null;
    for (let b = 0; b < last.startBeat + last.beats; b += 0.004) {
      const p = bowPose(plan, s.events, b);
      if (a) for (const k of ['pos', 'string', 'lift', 'lo', 'hi', 'dir']) assert.ok(Math.abs(p[k] - a[k]) < 0.14, `${s.id} tempo ${b.toFixed(3)}: ${k} ${a[k]} → ${p[k]}`);
      if (a) assert.ok(Math.abs(p.pos - a.pos) < 0.02, `${s.id} tempo ${b.toFixed(3)}: posição ${a.pos} → ${p.pos}`);
      a = p;
    }
  }
});
test('parado na nota, o arco já está na corda e no golpe dela', () => {
  const ev = line([[1, { string: 0 }], [1, { string: 2 }]]);
  const plan = planBowing(ev, 4);
  assert.deepEqual([bowPose(plan, ev, 1, { still: true }).string, bowPose(plan, ev, 1, { still: true }).dir], [2, -1]);
  assert.ok(Math.abs(bowPose(plan, ev, 1).string - 1) < 1e-6);
});
