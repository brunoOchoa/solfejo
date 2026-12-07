// Régua da captação ao vivo (amostra rápida): impede que uma mudança volte a perder notas repetidas ou a atrasar a resposta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLive, LIVE_SONGS, LIVE_SCENARIOS } from '../scripts/liveEval.mjs';
import { captureConfig, fastWindow } from '../src/music/captureCore.js';
import { practiceNotice } from '../src/music/audioProfile.js';

test('captura rápida: janela pela faixa do instrumento, passo de 10 ms; a normal fica como antes', () => {
  assert.equal(fastWindow(48000, 180), 1024); // violino
  assert.equal(fastWindow(48000, 75), 2048); // violão
  assert.equal(fastWindow(48000, 60), 2048); // teclado
  assert.equal(fastWindow(96000, 180), 2048); // mesma duração em taxa maior
  assert.equal(fastWindow(48000, 20), 4096); // nunca passa da janela normal
  assert.deepEqual(captureConfig(48000, { minFreq: 180 }, { fast: true }), { win: 1024, hop: 480 });
  assert.deepEqual(captureConfig(48000, { minFreq: 180 }), { win: 4096, hop: 1440 });
});

test('captação ao vivo: notas repetidas, sala e metrônomo, com resposta rápida', () => {
  const songs = LIVE_SONGS.filter((s) => ['song-of-the-wind', 'escala-repetida'].includes(s.id));
  const scenarios = { estavel: LIVE_SCENARIOS.estavel, dificil: LIVE_SCENARIOS.dificil };
  const { avg } = evaluateLive({ songs, scenarios });
  for (const [k, v] of Object.entries(avg)) {
    assert.ok(v.right >= 0.97, `${k}: certas ${v.right}`);
    assert.ok(v.extra <= 0.03, `${k}: falsas ${v.extra}`);
    assert.ok(v.octave === 0, `${k}: oitava ${v.octave}`);
    assert.ok(v.latMed <= 90, `${k}: atraso ${v.latMed} ms`);
    assert.ok(v.errSpread <= 15, `${k}: variação da hora ${v.errSpread} ms`);
  }
});

test('aviso da prática: Bluetooth tem prioridade; sem calibração; tudo certo', () => {
  assert.match(practiceNotice({ kind: 'bluetooth', saved: { offset: 100 } }), /Bluetooth/);
  assert.match(practiceNotice({ kind: 'wired', saved: null }), /Sem calibração/);
  assert.equal(practiceNotice({ kind: 'wired', saved: { offset: 40 } }), '');
  assert.equal(practiceNotice(null), '');
});

test('ajuda da partitura: com o piano vazando no microfone, acerta as notas sem aceitar nota errada nem nota que ninguém tocou', () => {
  const songs = LIVE_SONGS.filter((s) => ['may-song', 'allegretto'].includes(s.id));
  const scenarios = {
    piano: { chords: 0.07, leak: 0.084 },
    erradas: { wrong: true, chords: 0.07, leak: 0.084 },
    silencio: { melody: 0, chords: 0.07, leak: 0.084 },
  };
  const sem = evaluateLive({ songs, scenarios }).avg;
  const com = evaluateLive({ songs, scenarios, hint: true }).avg;
  assert.ok(com.piano.right >= 0.85, `com ajuda: certas ${com.piano.right}`);
  assert.ok(com.piano.right >= sem.piano.right + 0.3, `ganho ${sem.piano.right} → ${com.piano.right}`);
  assert.equal(com.erradas.falseAccept, 0, 'nota errada aceita como certa');
  assert.equal(com.silencio.right, 0, 'crédito para nota que só o piano tocou');
});
