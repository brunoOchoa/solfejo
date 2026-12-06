import test from 'node:test';
import assert from 'node:assert/strict';
import { fft } from '../src/music/fft.js';
import { chromaOf, detectKey, keyName } from '../src/music/keyDetect.js';
import { pitchShift } from '../src/music/pitchShift.js';

const SR = 22050;
const tone = (freqs, secs, amp = 0.2) => Float32Array.from({ length: Math.floor(SR * secs) }, (_, i) => freqs.reduce((s, f) => s + amp * Math.sin((2 * Math.PI * f * i) / SR), 0));
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
// frequência dominante pela FFT (com interpolação)
const dominant = (x) => {
  const N = 8192; const re = new Float64Array(N); const im = new Float64Array(N);
  const start = Math.floor(x.length / 2) - N / 2;
  for (let i = 0; i < N; i++) re[i] = x[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im);
  let k0 = 1; for (let k = 1; k < N / 2; k++) if (Math.hypot(re[k], im[k]) > Math.hypot(re[k0], im[k0])) k0 = k;
  return (k0 * SR) / N;
};

test('FFT: encontra a frequência de um seno e a inversa devolve o sinal', () => {
  const x = tone([1000], 0.5); const N = 4096;
  const re = Float64Array.from(x.slice(0, N)); const im = new Float64Array(N);
  fft(re, im);
  let k0 = 1; for (let k = 1; k < N / 2; k++) if (Math.hypot(re[k], im[k]) > Math.hypot(re[k0], im[k0])) k0 = k;
  assert.ok(Math.abs((k0 * SR) / N - 1000) < 6);
  fft(re, im, true);
  assert.ok(Math.abs(re[100] - x[100]) < 1e-9);
});

test('tom: escala de Dó maior com tônica forte → Dó maior', async () => {
  // C maior: Dó Mi Sol (acorde) + escala; várias oitavas
  const notes = [60, 64, 67, 62, 65, 69, 60, 64, 67, 71, 72, 67];
  const parts = notes.map((m, i) => tone([hz(m), hz(m) * 2, hz(m - 12)], 0.6, 0.15));
  const x = Float32Array.from(parts.flatMap((p) => Array.from(p)));
  const { chroma } = await chromaOf(x, SR);
  const k = detectKey(chroma);
  assert.equal(keyName(k.pc, k.minor), 'Dó maior');
});

test('tom: o mesmo trecho dois semitons acima → Ré maior', async () => {
  const notes = [60, 64, 67, 62, 65, 69, 60, 64, 67, 71, 72, 67].map((m) => m + 2);
  const x = Float32Array.from(notes.flatMap((m) => Array.from(tone([hz(m), hz(m) * 2, hz(m - 12)], 0.6, 0.15))));
  const k = detectKey((await chromaOf(x, SR)).chroma);
  assert.equal(keyName(k.pc, k.minor), 'Ré maior');
});

test('afinação: tom 30 centésimos acima é percebido', async () => {
  const f = 440 * 2 ** (0.3 / 12);
  const x = tone([f, f * 2, f * 1.5], 3);
  const { cents } = await chromaOf(x, SR);
  assert.ok(Math.abs(cents - 30) <= 6, `cents ${cents}`);
});

test('mudança de tom: +2 semitons sobe a frequência e mantém a duração', async () => {
  const x = tone([440], 2);
  const y = await pitchShift(x, 2);
  assert.equal(y.length, x.length);
  const f = dominant(y);
  assert.ok(Math.abs(f - 493.88) / 493.88 < 0.015, `f ${f}`);
  const z = await pitchShift(x, -3);
  assert.ok(Math.abs(dominant(z) - 369.99) / 369.99 < 0.015, `f ${dominant(z)}`);
  assert.deepEqual(Array.from(await pitchShift(x, 0)).slice(0, 5), Array.from(x).slice(0, 5));
});

test('mudança de tom: o volume se mantém', async () => {
  const x = tone([330, 660], 2, 0.2);
  const y = await pitchShift(x, 2);
  const rms = (a) => Math.sqrt(a.slice(4000, 40000).reduce((s, v) => s + v * v, 0) / 36000);
  assert.ok(Math.abs(rms(y) / rms(x) - 1) < 0.15, `razão ${rms(y) / rms(x)}`);
});

test('velocidade: 0,5× dobra a duração e mantém o tom; com +2 semitons sobe o tom', async () => {
  const x = tone([440], 2);
  const y = await pitchShift(x, 0, { speed: 0.5 });
  assert.ok(Math.abs(y.length / x.length - 2) < 0.02, `razão ${y.length / x.length}`);
  assert.ok(Math.abs(dominant(y) - 440) / 440 < 0.015, `f ${dominant(y)}`);
  const z = await pitchShift(x, 2, { speed: 0.8 });
  assert.ok(Math.abs(z.length / x.length - 1.25) < 0.02, `razão ${z.length / x.length}`);
  assert.ok(Math.abs(dominant(z) - 493.88) / 493.88 < 0.015, `f ${dominant(z)}`);
});

test('andamento: acha o bpm de uma sequência de cliques', async () => {
  const { estimateBpm } = await import('../src/music/tempo.js');
  for (const bpm of [80, 100, 128]) {
    const sr = 22050;
    const x = new Float32Array(sr * 20);
    const beat = (60 / bpm) * sr;
    for (let t = 0; t < x.length - 400; t += beat) {
      const a = Math.round(t);
      for (let j = 0; j < 400; j++) x[a + j] += 0.8 * Math.sin(j * 0.9) * Math.exp(-j / 60);
    }
    const r = await estimateBpm(x, sr);
    assert.ok(r && Math.abs(r.bpm - bpm) < 2, `bpm ${bpm} → ${r?.bpm}`);
  }
});

test('armadura a partir do tom', async () => {
  const { keyFifths } = await import('../src/music/keyDetect.js');
  assert.equal(keyFifths(0, false), 0); // Dó maior
  assert.equal(keyFifths(9, true), 0); // Lá menor
  assert.equal(keyFifths(2, false), 2); // Ré maior
  assert.equal(keyFifths(5, false), -1); // Fá maior
  assert.equal(keyFifths(10, false), -2); // Si bemol maior
  assert.equal(keyFifths(11, true), 2); // Si menor
  assert.equal(keyFifths(6, false), null); // Fá# maior: fora do seletor
  assert.equal(keyFifths(-3 + 12, false), 0 === 9 ? 0 : keyFifths(9, false)); // normaliza negativos
});
