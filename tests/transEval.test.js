// Régua da transcrição (amostra rápida): impede que uma mudança piore o que já funciona.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, SCENARIOS } from '../scripts/transEval.mjs';
import { SONGS } from '../src/music/songs.js';

test('transcrição: músicas do app tocadas com e sem oscilação de andamento', async () => {
  const songs = SONGS.filter((s) => ['may-song', 'allegretto'].includes(s.id));
  const { avg } = await evaluate({ songs, scenarios: { estavel: SCENARIOS.estavel, rubato: SCENARIOS.rubato } });
  assert.ok(avg.estavel.notes >= 0.8, `notas (estável) ${avg.estavel.notes}`);
  assert.ok(avg.estavel.ioi >= 0.75, `intervalos (estável) ${avg.estavel.ioi}`);
  assert.ok(avg.rubato.notes >= 0.75, `notas (oscilando) ${avg.rubato.notes}`);
  assert.ok(avg.rubato.ioi >= 0.65, `intervalos (oscilando) ${avg.rubato.ioi}`);
});
