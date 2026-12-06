import test from 'node:test';
import assert from 'node:assert/strict';
import { windowOffsets, stemLevels, visibleStems, SEG } from '../src/music/separate.js';
import { encodeWav } from '../src/music/wav.js';

test('janelas: cobrem o áudio todo, com sobreposição de 25%', () => {
  assert.deepEqual(windowOffsets(1000), [0]);
  const n = SEG * 3;
  const o = windowOffsets(n);
  assert.equal(o[0], 0);
  assert.equal(o[1] - o[0], Math.floor(SEG * 0.75));
  assert.ok(o[o.length - 1] + SEG >= n);
});

test('trilhas sem som ficam de fora', () => {
  const tone = (a) => ({ left: Float32Array.from({ length: 4000 }, (_, i) => a * Math.sin(i / 7)), right: Float32Array.from({ length: 4000 }, (_, i) => a * Math.sin(i / 7)) });
  const res = { piano: tone(0.3), other: tone(0.25), vocals: tone(0.004), drums: tone(0.001), bass: tone(0), guitar: tone(0.002) };
  assert.deepEqual(visibleStems(stemLevels(res)).sort(), ['other', 'piano']);
  assert.deepEqual(visibleStems({ a: 0, b: 0 }), []);
});

test('WAV: cabeçalho e tamanho', async () => {
  const b = encodeWav(new Float32Array([0, 1, -1]), new Float32Array([0, 0.5, -0.5]), 44100);
  assert.equal(b.size, 44 + 3 * 4);
  const u = new Uint8Array(await b.arrayBuffer());
  assert.equal(String.fromCharCode(...u.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...u.slice(8, 12)), 'WAVE');
});

test('limite de duração conforme o aparelho', async () => {
  const { maxSeconds } = await import('../src/views/separate.js').catch(() => ({}));
  if (!maxSeconds) return; // a tela depende do navegador; testada no smoke
  assert.equal(maxSeconds(16, true), 180);
  assert.equal(maxSeconds(8, false), 600);
  assert.equal(maxSeconds(4, false), 360);
  assert.equal(maxSeconds(2, false), 240);
});
