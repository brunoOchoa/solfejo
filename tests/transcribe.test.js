import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentFrames, quantize, chooseKey, spell, transcribe } from '../src/music/transcribe.js';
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

test('áudio gravado: acha o andamento e escreve a escada', async () => {
  const { transcribeAudio } = await import('../src/music/fromAudio.js');
  const sr = 44100;
  const bpm = 100;
  const slot = 60 / bpm; // semínimas
  const midis = [60, 62, 64, 65, 67, 69, 71, 72];
  const x = new Float32Array(Math.round(sr * slot * midis.length));
  midis.forEach((m, i) => {
    const f = 440 * 2 ** ((m - 69) / 12);
    const a = Math.round(i * slot * sr);
    const len = Math.round(slot * 0.9 * sr);
    for (let j = 0; j < len; j++) x[a + j] = 0.3 * Math.sin((2 * Math.PI * f * j) / sr) * Math.min(1, j / 400, (len - j) / 400);
  });
  const r = await transcribeAudio(x, sr, { meter: [4, 4] });
  assert.equal(r.notes, 8);
  assert.ok(Math.abs(r.bpm - bpm) <= 4, `bpm ${r.bpm}`);
  assert.ok(r.bars >= 2, `compassos ${r.bars} bpm ${r.bpm} ${r.notation}`);
});

test('áudio gravado: usa o andamento e a armadura dados', async () => {
  const { transcribeAudio } = await import('../src/music/fromAudio.js');
  const sr = 44100;
  const bpm = 90;
  const slot = 60 / bpm;
  const midis = [62, 64, 66, 67, 69, 71, 73, 74]; // Ré maior
  const x = new Float32Array(Math.round(sr * slot * midis.length));
  midis.forEach((m, i) => {
    const f = 440 * 2 ** ((m - 69) / 12);
    const a = Math.round(i * slot * sr);
    const len = Math.round(slot * 0.9 * sr);
    for (let j = 0; j < len; j++) x[a + j] = 0.3 * Math.sin((2 * Math.PI * f * j) / sr) * Math.min(1, j / 400, (len - j) / 400);
  });
  const r = await transcribeAudio(x, sr, { bpm, keyN: 2 });
  assert.equal(r.bpm, bpm);
  assert.equal(r.keyN, 2);
  assert.equal(r.estimated, false);
  assert.equal(r.notes, 8);
  assert.ok(/F#4/.test(r.notation) && /C#5/.test(r.notation), r.notation);
});

test('erros de oitava e notas fora do tom', async () => {
  const { fixOctaves, snapToKey } = await import('../src/music/fromAudio.js');
  const fr = [72, 72, 72, 60, 72, 72, 72].map((m, i) => ({ t: i * 30, midi: m, rms: 0.1 }));
  assert.deepEqual(fixOctaves(fr).map((f) => f.midi), [72, 72, 72, 72, 72, 72, 72]);
  const real = [72, 74, 76, 77, 79].map((m, i) => ({ t: i * 30, midi: m, rms: 0.1 })); // sem erro: igual
  assert.deepEqual(fixOctaves(real).map((f) => f.midi), [72, 74, 76, 77, 79]);
  const notes = [{ t0: 0, t1: 200, midi: 61 }, { t0: 300, t1: 1500, midi: 61 }, { t0: 1600, t1: 1800, midi: 62 }];
  const out = snapToKey(notes, 0, 600); // Dó maior
  assert.equal(out[0].midi, 60); // curta e fora do tom: vai para Dó
  assert.equal(out[1].midi, 61); // longa: fica
  assert.equal(out[2].midi, 62);
});

test('notas abaixo do piso sobem de oitava em vez de sumir', async () => {
  const { foldToFloor } = await import('../src/music/fromAudio.js');
  const fr = [43, 50, 55, 60, null].map((m, i) => ({ t: i, midi: m, rms: 0.1 }));
  assert.deepEqual(foldToFloor(fr, 54).map((f) => f.midi), [55, 62, 55, 60, null]);
});
