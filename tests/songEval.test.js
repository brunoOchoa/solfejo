import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSong, starsFor } from '../src/music/songEval.js';
import { getSong } from '../src/music/songs.js';

const song = getSong('song-of-the-wind');
const beatMs = 750; // 80 bpm
const START = 10000;
const onsetFor = (e, dt = 0, midi = e.midi) => ({ t: START + e.startBeat * beatMs + dt, midi });

test('toca tudo no tempo: nota máxima e nenhuma sobra', () => {
  const onsets = song.notes.map((e) => onsetFor(e, 12));
  const ev = evaluateSong({ events: song.events, onsets, startMs: START, beatMs });
  assert.equal(ev.results.filter(Boolean).length, song.notes.length);
  assert.ok(ev.results.filter(Boolean).every((r) => r.grade === 'perfect'));
  assert.equal(ev.score, 1);
  assert.equal(ev.extra, 0);
  song.events.filter((e) => e.rest).forEach((e) => assert.equal(ev.results[e.idx], null)); // pausa não vale nota
});

test('atraso grande, nota errada e nota que faltou', () => {
  const evs = song.notes;
  const onsets = evs.map((e, i) => {
    if (i === 3) return onsetFor(e, 170); // atrasada, mas certa
    if (i === 5) return onsetFor(e, 0, e.midi + 3); // outra nota
    return onsetFor(e, 0);
  }).filter((_, i) => i !== 7); // a nota 7 não foi tocada
  const ev = evaluateSong({ events: song.events, onsets, startMs: START, beatMs });
  const r = (i) => ev.results[evs[i].idx];
  assert.equal(r(3).grade, 'ok');
  assert.equal(r(5).grade, 'wrong');
  assert.equal(r(7).grade, 'none');
  assert.equal(r(0).grade, 'perfect');
  assert.ok(ev.score < 1 && ev.score > 0.8);
});

test('notas repetidas (Mi Mi Mi Mi) casam cada uma com o seu toque', () => {
  const four = song.notes.slice(4, 8); // E E E E em colcheias
  const onsets = four.map((e, i) => onsetFor(e, i % 2 ? 25 : -20));
  const ev = evaluateSong({ events: song.events, onsets, startMs: START, beatMs, upTo: four[3].idx });
  four.forEach((e) => assert.ok(['perfect', 'good'].includes(ev.results[e.idx].grade)));
  assert.equal(ev.extra, 0);
});

test('afinação fora da tolerância vira "outra nota"; folga extra aceita mais atraso', () => {
  const e = song.notes[0];
  const sharp = evaluateSong({ events: song.events, onsets: [onsetFor(e, 0, e.midi + 0.8)], startMs: START, beatMs, upTo: e.idx });
  assert.equal(sharp.results[e.idx].grade, 'wrong');
  const late = [onsetFor(e, 170)];
  assert.equal(evaluateSong({ events: song.events, onsets: late, startMs: START, beatMs, upTo: e.idx }).results[e.idx].grade, 'ok');
  assert.ok(['perfect', 'good'].includes(evaluateSong({
    events: song.events, onsets: late, startMs: START, beatMs, upTo: e.idx, extraMs: 60,
  }).results[e.idx].grade));
});

test('estrelas', () => {
  assert.equal(starsFor(0.95), 3);
  assert.equal(starsFor(0.75), 2);
  assert.equal(starsFor(0.5), 1);
  assert.equal(starsFor(0.2), 0);
});

import { mergeEvaluations } from '../src/music/songEval.js';

test('mergeEvaluations: fica a melhor nota de cada uma, nunca piora; protect mantém a ao vivo', () => {
  const g = (grade) => ({ grade, cents: 0, deltaMs: grade === 'none' ? null : 0, played: 60 });
  const live = { results: [g('perfect'), g('none'), g('wrong'), null, g('good'), g('none')], extra: 2 };
  const re = { results: [g('ok'), g('perfect'), g('good'), null, g('none'), g('perfect')] };
  const m = mergeEvaluations(live, re, (i) => i === 5);
  assert.deepEqual(m.results.map((r) => r?.grade ?? null), ['perfect', 'perfect', 'good', null, 'good', 'none']);
  assert.equal(m.recovered, 2);
  assert.equal(m.extra, 2);
  assert.ok(m.score > 0.6 && m.score < 0.8);
});

import { medianShift } from '../src/music/songEval.js';

test('medianShift: alinha os ataques de outro detector pelos pares de mesma altura; poucos pares → null', () => {
  const live = [60, 62, 64, 65, 67, 69].map((m, i) => ({ t: 1000 + i * 500, midi: m }));
  const other = live.map((o) => ({ t: o.t + 47, midi: o.midi })).concat([{ t: 1010, midi: 48 }]); // + uma nota do piano
  assert.equal(medianShift(live, other), -47);
  assert.equal(medianShift(live.slice(0, 3), other.slice(0, 3)), null);
});
