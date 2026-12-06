import test from 'node:test';
import assert from 'node:assert/strict';
import { notesFromPosteriors, monophonic, to22k } from '../src/music/basicPitch.js';

const K = 88;
function post(frames, spans) {
  const note = new Float32Array(frames * K); const onset = new Float32Array(frames * K);
  for (const [s, e, midi, amp = 0.9] of spans) {
    const f = midi - 21;
    for (let i = s; i < e; i++) note[i * K + f] = amp;
    onset[s * K + f] = 0.9; if (s > 0) onset[(s - 1) * K + f] = 0.3; onset[(s + 1) * K + f] = 0.3;
  }
  return { note, onset };
}

test('Basic Pitch: notas a partir das saídas da rede (ataque, duração, nota repetida)', () => {
  const { note, onset } = post(200, [[10, 50, 69], [50, 90, 69], [95, 160, 72]]);
  const n = notesFromPosteriors(note, onset, 200);
  assert.deepEqual(n.map((x) => x.midi), [69, 69, 72]);
  assert.ok(Math.abs(n[0].t0 - 10 * 11.61) < 1 && Math.abs(n[2].t1 - 160 * 11.61) < 15);
});

test('Basic Pitch: nota sem ataque marcado ainda entra (truque da melodia); curta demais não', () => {
  const { note, onset } = post(200, [[10, 60, 64]]);
  for (let i = 80; i < 140; i++) note[i * K + (67 - 21)] = 0.8; // sem ataque
  for (let i = 150; i < 155; i++) note[i * K + (71 - 21)] = 0.9; // 5 quadros: curta demais
  const n = notesFromPosteriors(note, onset, 200);
  assert.deepEqual(n.map((x) => x.midi), [64, 67]);
});

test('uma nota por vez: na sobreposição fica a mais forte e a anterior termina', () => {
  const out = monophonic([
    { t0: 0, t1: 1000, midi: 69, amp: 0.9 },
    { t0: 200, t1: 700, midi: 57, amp: 0.4 }, // acompanhamento fraco por baixo: some
    { t0: 1000, t1: 1500, midi: 71, amp: 0.8 },
  ]);
  assert.deepEqual(out.map((x) => x.midi), [69, 71]);
  assert.equal(out[0].t1, 1000);
});

test('reamostragem para 22 050 Hz mantém a duração', () => {
  const x = new Float32Array(44100);
  assert.equal(to22k(x, 44100).length, 22050);
});
