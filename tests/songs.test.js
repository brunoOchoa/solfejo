import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNotation, chordOf, buildSong, SONGS, getSong,
} from '../src/music/songs.js';
import { noteName } from '../src/music/theory.js';

test('leitor: notas, pausas, colcheias e pontuação', () => {
  const m = parseNotation('A4e B4e C#5q | rh', [2, 4]);
  assert.equal(m.length, 2);
  assert.deepEqual(m[0].items.map((i) => i.beats), [0.5, 0.5, 1]);
  assert.equal(m[0].items[2].pitch.acc, 1);
  assert.equal(m[1].items[0].rest, true);
  const d = parseNotation('G4q. G4e', [2, 4]); // semínima pontuada + colcheia = 2 tempos
  assert.deepEqual(d[0].items.map((i) => i.beats), [1.5, 0.5]);
});

test('leitor: erros claros', () => {
  assert.throws(() => parseNotation('A4q B4q C5q', [2, 4]), /tem 3 tempos/);
  assert.throws(() => parseNotation('H4q rq', [2, 4]), /não é uma nota/);
  assert.throws(() => parseNotation('A4q', [2, 4]), /tem 1 tempos/);
});

test('acordes do acompanhamento', () => {
  assert.deepEqual(chordOf('A').pcs, [9, 1, 4]); // Lá, Dó♯, Mi
  assert.deepEqual(chordOf('Am').pcs, [9, 0, 4]);
  assert.deepEqual(chordOf('Bb').pcs, [10, 2, 5]);
  assert.throws(() => chordOf('H'));
});

test('todas as músicas do catálogo fecham os compassos e têm acordes para cada um', () => {
  assert.ok(SONGS.length >= 1);
  for (const s of SONGS) {
    assert.ok(s.bars > 0 && s.notes.length > 0, s.id);
    assert.equal(s.harmony.length, s.bars, `${s.id}: um acorde por compasso`);
    const last = s.events[s.events.length - 1];
    assert.ok(Math.abs(last.startBeat + last.beats - s.totalBeats) < 1e-9, `${s.id}: duração total`);
    for (const e of s.notes) assert.ok(e.string != null && e.finger != null, `${s.id}: dedilhado da nota ${e.idx}`);
  }
});

test('Song of the Wind: 14 compassos de 2/4, as notas certas e o dedilhado natural da 1ª posição', () => {
  const s = getSong('song-of-the-wind');
  assert.equal(s.bars, 14);
  assert.deepEqual(s.meter, [2, 4]);
  assert.equal(s.keyN, 3);
  const names = s.notes.map((e) => noteName(e.pitch, { system: 'cifra' }));
  assert.deepEqual(names.slice(0, 12), ['A', 'B', 'C#', 'D', 'E', 'E', 'E', 'E', 'F#', 'D', 'A', 'F#']);
  assert.equal(s.notes.length, 46); // 14 compassos, menos as 4 pausas e as colcheias que viram semínimas
  const f = (i) => `${s.notes[i].string}/${s.notes[i].finger}`;
  assert.equal(f(0), '2/0'); // Lá solto na corda Lá
  assert.equal(f(1), '2/1'); // Si, 1º dedo
  assert.equal(f(3), '2/3'); // Ré, 3º dedo na corda Lá
  assert.equal(f(4), '3/0'); // Mi solto na corda Mi
  assert.equal(f(8), '3/1'); // Fá♯, 1º dedo na corda Mi
});

test('buildSong rejeita acordes em número errado', () => {
  assert.throws(() => buildSong({
    id: 'x', meter: [2, 4], notation: 'A4q A4q | A4q A4q', harmony: ['A'],
  }), /acordes para 2 compassos/);
});

test('acompanhamento de piano escrito: compassos fecham e cada música tem as duas mãos', async () => {
  const { parsePianoHand } = await import('../src/music/songs.js');
  const ev = parsePianoHand('C#5+E5q rq | A2e E3e A3e re', [2, 4], 2);
  assert.equal(ev.length, 4);
  assert.deepEqual(ev[0].midis, [73, 76]);
  assert.throws(() => parsePianoHand('A2q | A2q rq', [2, 4], 2), /não fecha/);
  assert.throws(() => parsePianoHand('A2q rq', [2, 4], 2), /1 compassos/);
  const s = getSong('song-of-the-wind');
  assert.ok(s.piano.some((e) => e.hand === 'lh') && s.piano.some((e) => e.hand === 'rh'));
});

test('ligaduras: parênteses viram pares de eventos e o exercício de legato fecha', async () => {
  const { EXERCISES } = await import('../src/music/songs.js');
  const s = buildSong({
    id: 'x', title: 'x', pt: 'x', keyN: 0, meter: [3, 4], tempo: 60, notation: '(C4q D4q E4q) | G4h.',
  });
  assert.deepEqual(s.slurs, [[0, 2]]);
  const ex = EXERCISES[0];
  assert.equal(ex.bars, 61);
  assert.equal(ex.slurs.length, 60);
  assert.equal(ex.notes[0].midi, 55); // Sol3, a corda solta mais grave
  assert.ok(ex.notes.every((n) => n.string != null && n.finger != null));
});

test('Allegretto: Ré maior, 2/2, anacruse com pausas invisíveis e 17 compassos fechados', async () => {
  const { getSong, SONGS, volumesOf } = await import('../src/music/songs.js');
  const a = getSong('allegretto');
  assert.equal(a.keyN, 2);
  assert.deepEqual(a.meter, [2, 2]);
  assert.equal(a.bars, 17);
  assert.equal(a.barBeats, 4);
  assert.equal(a.events.filter((e) => e.hidden).length, 3); // 2 pausas no começo + 1 no fim
  assert.equal(a.notes.filter((e) => !e.rest).length, a.notes.length);
  assert.deepEqual(a.notes.slice(0, 2).map((e) => e.midi), [62, 64]); // anacruse: Ré4 Mi4
  assert.equal(a.notes[0].startBeat, 3); // cai no último tempo do 1º compasso
  assert.deepEqual(volumesOf(SONGS), [1, 2, 'celtic', 'outros']);
  assert.ok(SONGS.every((s) => (s.volume ?? 1) === 'outros' || s.volume === 'celtic' || (s.volume ?? 1) >= 1));
});

test('Imagine: 4 partes de 56 compassos, a ligadura de união soma as durações e uma parte vira acompanhamento das outras', () => {
  const parts = SONGS.filter((s) => s.family === 'imagine');
  assert.deepEqual(parts.map((s) => s.voice), [1, 2, 3, 4]);
  for (const s of parts) {
    assert.equal(s.bars, 56);
    assert.deepEqual(Object.keys(s.voices).map(Number), [1, 2, 3, 4]);
    for (const n of [1, 2, 3, 4]) assert.equal(s.voices[n].at(-1).startBeat + s.voices[n].at(-1).beats, s.totalBeats, `parte ${n}: mesma duração total`);
  }
  const v1 = parts[0];
  // compassos 15-16: Ré5 colcheia ligada a Ré5 mínima = uma nota de 2,5 tempos; a 2ª vira pausa que ainda desenha a nota
  const tied = v1.events.find((e) => e.tie && e.bar === 14);
  assert.equal(tied.beats, 2.5);
  assert.equal(tied.nb, 0.5);
  const cont = v1.events[tied.idx + 1];
  assert.ok(cont.rest && cont.tiedCont && cont.bar === 15 && cont.midi === tied.midi);
  assert.ok(!v1.notes.includes(cont));
  assert.equal(parts[3].events.filter((e) => !e.rest).every((e) => [55, 69, 62, 76].includes(e.midi)), true); // violino 4: só as cordas soltas
});

test('ligadura de união "~" exige a mesma nota em seguida', () => {
  assert.throws(() => buildSong({ id: 'x', notation: 'C5q~ D5q rh', meter: [4, 4], title: 'x', pt: '' }), /ligada/);
});

test('arcadas: "^d" e "^u" ficam na nota; Imagine traz as arcadas dos PDFs', () => {
  const m = parseNotation('C5q^d D5q/2^u E5q F5q', [4, 4]);
  assert.deepEqual(m[0].items.map((i) => i.bow), ['d', 'u', null, null]);
  const v1 = SONGS.find((s) => s.id === 'imagine-1');
  const heads = v1.events.filter((e) => !e.rest || e.tiedCont);
  assert.equal(heads.filter((e) => e.bow === 'd').length, 30); // ⊓ no violino 1
  assert.equal(heads.filter((e) => e.bow === 'u').length, 51);
  assert.equal(v1.events.find((e) => !e.rest).bow, 'd'); // compasso 1: Dó com arco para baixo
  assert.equal(SONGS.find((s) => s.id === 'imagine-4').events.filter((e) => e.bow).length, 14);
});

test('Laoureaux nº 5: desenho da imagem (sobe saltando no fim, desce saltando no começo), ligaduras e dedos', async () => {
  const { getExercise } = await import('../src/music/songs.js');
  const ex = getExercise('laoureaux-23-5');
  assert.equal(ex.bars, 11);
  const steps = ex.notes.map((n) => n.pitch.step - 28); // 0 = Dó4
  const up = [0, 1, 2, 4, 1, 2, 3, 5];
  const down = [0, 2, 3, 4, 1, 3, 4, 5];
  const want = [0, 1, 2, 3, 4].flatMap((k) => up.map((d) => 2 * k + d)).concat([0, 1, 2, 3, 4].flatMap((k) => down.map((d) => 13 - 2 * k - d)), 0);
  assert.deepEqual(steps, want);
  const at = (f) => ex.notes.map((n, i) => (n.finger === f ? i : -1)).filter((i) => i >= 0);
  for (const i of [7, 14, 17, 23, 30, 56, 72]) assert.ok(at(4).includes(i), `4º dedo na nota ${i}`);
  for (const i of [20, 33, 36, 43, 46, 49]) assert.ok(at(0).includes(i), `corda solta na nota ${i}`);
  for (const i of [24, 27, 52, 55]) assert.ok(at(1).includes(i), `1º dedo na nota ${i}`);
});

test('Laoureaux nº 6: as notas do nº 5 em colcheias, quatro por arcada, com os dedos da imagem', async () => {
  const { getExercise } = await import('../src/music/songs.js');
  const ex = getExercise('laoureaux-23-6');
  assert.equal(ex.bars, 11);
  assert.deepEqual(ex.notes.map((n) => n.midi), getExercise('laoureaux-23-5').notes.map((n) => n.midi));
  assert.ok(ex.notes.slice(0, 80).every((n) => n.beats === 0.5));
  assert.equal(ex.slurs.length, 20);
  const fingers = { 4: [7, 23, 56, 72], 0: [1, 14, 17, 30, 62, 65], 1: [24, 27, 52, 55] };
  for (const [f, at] of Object.entries(fingers)) for (const i of at) assert.equal(ex.notes[i].finger, Number(f), `nota ${i}`);
});

test('Laoureaux nº 7: notas do nº 6, dedos da imagem e arco 2 + 1 + 1, sempre para baixo no começo do compasso', async () => {
  const { getExercise } = await import('../src/music/songs.js');
  const { planBowing } = await import('../src/music/bowing.js');
  const ex = getExercise('laoureaux-23-7');
  assert.equal(ex.bars, 11);
  assert.deepEqual(ex.notes.map((n) => n.midi), getExercise('laoureaux-23-6').notes.map((n) => n.midi));
  const fingers = { 4: [17, 23, 56, 72], 0: [20, 30, 36], 1: [24, 27, 52, 55] };
  for (const [f, at] of Object.entries(fingers)) for (const i of at) assert.equal(ex.notes[i].finger, Number(f), `nota ${i}`);
  const { strokes } = planBowing(ex.events, 4);
  assert.equal(strokes.length, 61);
  strokes.forEach((s, i) => {
    assert.equal(s.down, i % 2 === 0, `golpe ${i}`);
    assert.equal(s.notes.length, i < 60 && i % 3 === 0 ? 2 : 1, `golpe ${i}`);
    assert.equal(s.retake, false);
    if (i) assert.ok(Math.abs(s.from - strokes[i - 1].to) < 1e-9, `golpe ${i} começa onde o outro parou`);
  });
});
