import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentFrames, estimateTempo, quantize, chooseKey, spell, transcribe } from '../src/music/transcribe.js';
import { buildSong } from '../src/music/songs.js';

// sintetiza quadros de 30 ms: lista de [midi|null, ms]
const synth = (parts, t0 = 0) => {
  const out = [];
  let t = t0;
  parts.forEach(([midi, ms]) => { for (let k = 0; k < ms; k += 30) { out.push({ t, midi: midi == null ? null : midi + Math.sin(t / 40) * 0.2, rms: midi == null ? 0 : 0.1 }); t += 30; } });
  return out;
};

test('segmentação: notas separadas, vibrato e falha curta não quebram', () => {
  const f = synth([[62, 500], [64, 500], [null, 200], [66, 500]]);
  f.splice(5, 1, { t: f[5].t, midi: 70, rms: 0.1 }); // glitch isolado
  const n = segmentFrames(f);
  assert.deepEqual(n.map((x) => x.midi), [62, 64, 66]);
});

test('segmentação: a mesma nota repetida (volume cai e volta) vira duas', () => {
  const f = synth([[62, 400]]);
  const g = synth([[62, 120]], 400).map((x) => ({ ...x, rms: 0.01 }));
  const h = synth([[62, 400]], 520);
  const n = segmentFrames([...f, ...g, ...h]);
  assert.equal(n.length, 2);
});

test('quantização em 4/4 a 120 bpm: semínimas e colcheias nas casas certas', () => {
  // 1 tempo = 500 ms; começa em 1000 ms
  const notes = [
    { t0: 1000, t1: 1480, midi: 62 }, { t0: 1500, t1: 1980, midi: 64 }, { t0: 2000, t1: 2230, midi: 66 }, { t0: 2250, t1: 2480, midi: 67 },
    { t0: 2500, t1: 2980, midi: 69 },
  ];
  const g = quantize(notes, { beatMs: 500, startMs: 1000, barSlots: 8 });
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map((x) => x.slots), [2, 2, 1, 1, 2]);
});

test('pausa entre notas e fechamento do compasso', () => {
  const notes = [{ t0: 0, t1: 480, midi: 60 }, { t0: 1500, t1: 1980, midi: 62 }];
  const g = quantize(notes, { beatMs: 500, startMs: 0, barSlots: 8 });
  assert.equal(g[0].reduce((s, x) => s + x.slots, 0), 8);
  assert.equal(g[0][1].midi, null);
});

test('armadura e grafia: Ré maior escreve F# e C#', () => {
  const grid = [[62, 66, 69, 73].map((midi) => ({ midi, slots: 2 }))];
  assert.equal(chooseKey(grid), 2);
  assert.equal(spell(66, 2), 'F#4');
  assert.equal(spell(61, 2), 'C#4');
  assert.equal(spell(70, -1), 'Bb4');
  assert.equal(spell(68, 0), 'G#4');
  assert.equal(spell(62, -5), 'D4'); // natural fora da armadura
  for (let k = -5; k <= 5; k++) for (let m = 48; m < 96; m++) assert.match(spell(m, k), /^[A-G][#b]?\d$/);
});

test('transcribe devolve notação que o leitor de músicas aceita', () => {
  const f = synth([[null, 1000], [62, 480], [null, 20], [64, 480], [null, 20], [66, 480], [null, 20], [67, 480], [null, 20], [69, 1950]], 0);
  const r = transcribe(f, { bpm: 120, startMs: 1000 });
  assert.ok(r.bars >= 1);
  assert.doesNotThrow(() => buildSong({ id: 't', title: 't', keyN: r.keyN, meter: [4, 4], notation: r.notation, tempo: 120, harmony: [] }));
});

test('estimativa de andamento: acha ~100 bpm numa melodia com leve imprecisão', () => {
  const slot = 300; // colcheia a 100 bpm
  const pos = [0, 2, 4, 5, 6, 8, 10, 11, 12, 14, 16];
  const notes = pos.map((p, i) => ({ t0: 500 + p * slot + ((i * 37) % 40) - 20, t1: 600 + p * slot, midi: 60 }));
  const r = estimateTempo(notes);
  assert.ok(Math.abs(r.bpm - 100) <= 2, `bpm ${r.bpm}`);
  assert.ok(Math.abs(r.startMs - 500) < 60);
  assert.equal(estimateTempo(notes.slice(0, 2)), null);
});
