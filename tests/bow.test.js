import test from 'node:test';
import assert from 'node:assert/strict';
import { planBow, heldLevel, sampleOffset, prepareSample, softClipCurve, vibratoDepth } from '../src/music/bow.js';

/** Potência somada das notas ao longo do tempo, seguindo os planos como o Web Audio os executa. */
function lowestLevel(notes) {
  let prev = null;
  const plans = notes.map((n) => { prev = planBow({ ...n, prev }); return prev; });
  const level = (i, t) => {
    const p = plans[i]; const nx = plans[i + 1];
    if (t < p.t0) return 0;
    const into = t < p.t0 + p.attack ? (t - p.t0) / p.attack : 1;
    const inn = p.mode === 'slur' ? Math.sin(into * Math.PI / 2) : into;
    if (!nx?.xfade || t < nx.xfade.at) return inn * heldLevel(p, t);
    const out = (t - nx.xfade.at) / nx.xfade.dur;
    return out >= 1 ? 0 : heldLevel(p, nx.xfade.at) * Math.cos(out * Math.PI / 2);
  };
  let min = 1;
  for (let t = plans[0].inEnd; t < plans.at(-1).end; t += 0.0005) {
    min = Math.min(min, Math.sqrt(plans.reduce((q, _, i) => q + level(i, t) ** 2, 0)));
  }
  return { min, plans };
}
const line = (durs, legato) => { let t = 0.5; return durs.map((dur, i) => { const n = { start: t, dur, legato: legato(i) }; t += dur; return n; }); };

test('ligadura não tem buraco em nenhum andamento', () => {
  for (let ms = 60; ms <= 1200; ms += 7) {
    const { min } = lowestLevel(line(Array(16).fill(ms / 1000), (i) => i > 0));
    assert.ok(min > 0.95, `${ms} ms: ${min}`);
  }
});

test('grupos ligados com arco novo no meio e durações misturadas não têm buraco', () => {
  const sizes = [0.07, 0.6, 0.12, 0.156, 0.156, 0.3, 0.09, 1.2, 0.08, 0.45];
  for (let g = 2; g <= 5; g++) {
    const { min } = lowestLevel(line([...sizes, ...sizes.toReversed()], (i) => i % g > 0));
    assert.ok(min > 0.5, `grupos de ${g}: ${min}`);
  }
});

test('a entrada de cada nota termina antes de começar a sua troca (senão a automação dela seria apagada)', () => {
  for (const ms of [55, 80, 125, 156, 200, 417, 900]) for (const legato of [true, false, undefined]) {
    const { plans } = lowestLevel(line(Array(10).fill(ms / 1000), (i) => (i ? legato : false)));
    for (let i = 1; i < plans.length; i++) {
      const { xfade } = plans[i];
      assert.ok(plans[i - 1].inEnd < xfade.at, `${ms} ms ${legato}`);
      assert.ok(Math.abs(xfade.at + xfade.dur / 2 - plans[i].start) < 0.03, `troca na hora certa: ${ms} ms ${legato}`);
    }
  }
});

test('depois de uma pausa a nota não se liga à anterior', () => {
  const prev = planBow({ start: 1, dur: 0.4, legato: false });
  assert.equal(planBow({ start: 1.8, dur: 0.4, legato: true, prev }).mode, 'new');
  assert.equal(planBow({ start: 1.4, dur: 0.4, legato: true, prev }).mode, 'slur');
  assert.equal(planBow({ start: 1.4, dur: 0.4, legato: false, prev }).mode, 'bow');
});

test('preparo da amostra: nivela o volume, acha o som formado e a repetição não dá estalo', () => {
  const rate = 8000;
  const d = Float32Array.from({ length: rate * 5 }, (_, i) => {
    const t = i / rate;
    return 0.3 * Math.min(1, t / 0.5) * (1 - 0.1 * t) * Math.sin(2 * Math.PI * 440 * t);
  });
  const p = prepareSample([d], rate);
  assert.ok(p.ready > 0.2 && p.ready < 0.45, `ready ${p.ready}`);
  assert.ok(p.loopEnd - p.loopStart > 1);
  const rms = (a, b) => Math.sqrt(d.slice(a * rate, b * rate).reduce((q, x) => q + x * x, 0) / ((b - a) * rate));
  assert.ok(Math.abs(20 * Math.log10(rms(0.6, 0.8) / rms(3.5, 3.7))) < 1);
  const jump = Math.abs(d[Math.round(p.loopEnd * rate) - 1] - d[Math.round(p.loopStart * rate) - 1]);
  assert.ok(jump < 0.02, `salto ${jump}`);
  // ligada começa no som formado; arco novo começa antes dele, menos quanto mais curta a nota
  assert.ok(sampleOffset(p, { mode: 'slur', dur: 0.1 }, 0) > p.ready);
  assert.ok(sampleOffset(p, { mode: 'bow', dur: 0.1 }) > sampleOffset(p, { mode: 'bow', dur: 1 }));
  assert.deepEqual(prepareSample([new Float32Array(rate)], rate).loopEnd, null);
});

test('saída: transparente até 0,8 e nunca passa de 1', () => {
  const c = softClipCurve(3, 0.8, 6001);
  assert.ok(Math.abs(c[3000]) < 1e-9);
  assert.ok(Math.abs(c[3700] - 0.7) < 1e-6);
  assert.ok(Math.max(...c) <= 1 && Math.min(...c) >= -1);
  assert.ok(vibratoDepth(0.1) < vibratoDepth(0.4) && vibratoDepth(0.4) < vibratoDepth(1));
});
