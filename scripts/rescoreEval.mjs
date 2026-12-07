// Régua da reavaliação (Fase 3): a nota de cada compasso dada pela captura ao vivo × pelo Basic Pitch na gravação da tomada.
// Roda no navegador (o Basic Pitch usa o ONNX Runtime Web): sobe o Vite, abre o Chrome e avalia lá dentro.
// Para cada nota da partitura sabemos a verdade (tocou a nota certa? errou? ficou em silêncio?) e comparamos com a nota dada.
// Uso: node scripts/rescoreEval.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const VITE = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const BASE = 'http://localhost:5198/';

/** Roda dentro da página. */
async function inPage() {
  const L = await import('/scripts/liveEval.mjs');
  const { render } = await import('/scripts/transEval.mjs');
  const { evaluateSong, medianShift } = await import('/src/music/songEval.js');
  const { BP_LAG_MS } = await import('/src/music/rescore.js');
  const { INSTRUMENT_PROFILES } = await import('/src/music/instrument.js');
  const bp = await import('/src/music/basicPitch.js');
  const { loadOrt } = await import('/src/music/separate.js');
  const model = await bp.loadBasicPitch(loadOrt);
  const SR = 48000;
  const LEAD = 0.4;
  const SC = {
    estavel: {},
    dificil: L.LIVE_SCENARIOS.dificil,
    'piano forte': { chords: 0.1, leak: 0.12 },
    'notas erradas': { wrong: true },
    'erradas+piano': { wrong: true, chords: 0.07, leak: 0.084 },
    'silêncio+piano': { melody: 0, chords: 0.07, leak: 0.084 },
  };
  const detect = INSTRUMENT_PROFILES.violin.mic;
  const takes = [];
  let bpMs = 0;
  let audioS = 0;
  for (const s of L.LIVE_SONGS) {
    for (const [name, sc] of Object.entries(SC)) {
      const p = sc.wrong ? L.played(s) : s;
      const x = render(p, { ...sc, sr: SR, lead: LEAD });
      if (sc.click) L.addClicks(x, s, SR, sc.click);
      const cap = L.runCapture(x, SR, { detect, expect: L.expectFor(s, sc) });
      const t0 = performance.now();
      const { note, onset, frames } = await bp.runBasicPitch(model, bp.to22k(x, SR));
      bpMs += performance.now() - t0;
      audioS += x.length / SR;
      const poly = bp.notesFromPosteriors(note, onset, frames);
      const mono = bp.monophonic(poly);
      const truth = p.events.map((e, i) => (e.rest || e.hidden ? null : (sc.melody === 0 ? 'none' : e.midi === s.events[i].midi ? 'hit' : 'wrong')));
      takes.push({
        song: s.id, name, s, truth,
        live: cap.onsets.map((o) => ({ t: o.t, midi: o.midi })),
        poly: poly.map((n) => ({ t: n.t0, midi: n.midi })),
        // como o app faz: as notas da rede alinhadas aos ataques ao vivo da mesma tomada
        aligned: (() => { const raw = poly.map((n) => ({ t: n.t0, midi: n.midi })); const sh = medianShift(cap.onsets, raw) ?? -BP_LAG_MS; return raw.map((o) => ({ ...o, t: o.t + sh })); })(),
        mono: mono.map((n) => ({ t: n.t0, midi: n.midi })),
      });
    }
  }
  const grade = (tk, onsets, offsetMs) => evaluateSong({ events: tk.s.events, onsets, startMs: LEAD * 1000, beatMs: 60000 / tk.s.tempo, tolCents: 40, offsetMs }).results;
  // "calibração": o atraso típico de cada método, medido no cenário estável (como a calibração do app faz com o detector ao vivo)
  const bias = {};
  for (const m of ['live', 'poly', 'mono']) {
    const d = [];
    takes.filter((t) => t.name === 'estavel').forEach((tk) => grade(tk, tk[m], 0).forEach((r) => { if (r && r.deltaMs != null && r.grade !== 'wrong') d.push(r.deltaMs); }));
    d.sort((a, b) => a - b);
    bias[m] = d[d.length >> 1] ?? 0;
  }
  const HIT = new Set(['perfect', 'good']);
  const methods = {
    'ao vivo': (tk) => grade(tk, tk.live, bias.live),
    'Basic Pitch (poli)': (tk) => grade(tk, tk.poly, bias.poly),
    'Basic Pitch (mono)': (tk) => grade(tk, tk.mono, bias.mono),
    'melhor dos dois (app)': (tk) => {
      const a = grade(tk, tk.live, bias.live);
      const b = grade(tk, tk.aligned, bias.live); // mesma calibração da ao vivo, como no app
      const rank = { perfect: 4, good: 3, ok: 2, wrong: 1, none: 0 };
      return a.map((r, i) => (!r ? r : (rank[b[i].grade] > rank[r.grade] ? b[i] : r)));
    },
  };
  const out = { bias, bpMs: Math.round(bpMs), audioS: Math.round(audioS), table: {} };
  for (const [mn, fn] of Object.entries(methods)) {
    for (const name of Object.keys(SC)) {
      let n = 0, ok = 0, fc = 0, miss = 0, nMiss = 0, nHit = 0, perfect = 0;
      takes.filter((t) => t.name === name).forEach((tk) => {
        fn(tk).forEach((r, i) => {
          if (!r) return;
          const tr = tk.truth[i];
          const hit = HIT.has(r.grade);
          n++;
          if (tr === 'hit') { nHit++; if (hit) ok++; else miss++; if (r.grade === 'perfect') perfect++; } else { nMiss++; if (hit) fc++; else ok++; }
        });
      });
      out.table[`${mn}|${name}`] = { acerto: ok / n, creditoFalso: nMiss ? fc / nMiss : 0, perdeu: nHit ? miss / nHit : 0, perfeitas: nHit ? perfect / nHit : 0 };
    }
  }
  return out;
}

const v = spawn(process.execPath, [VITE, '--port', '5198', '--strictPort'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* subindo */ } await new Promise((r) => setTimeout(r, 400)); }
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext()).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(BASE);
  await p.waitForTimeout(800);
  p.setDefaultTimeout(0);
  const r = await p.evaluate(inPage);
  const pct = (x) => `${Math.round(x * 100)}%`.padStart(5);
  console.log(`atraso típico (ms): ${JSON.stringify(Object.fromEntries(Object.entries(r.bias).map(([k, x]) => [k, Math.round(x)])))} · Basic Pitch: ${r.bpMs} ms para ${r.audioS} s de áudio`);
  console.log('método               cenário          acerto  crédito falso  perdeu  perfeitas');
  for (const [k, x] of Object.entries(r.table)) {
    const [m, s] = k.split('|');
    console.log(`${m.padEnd(20)} ${s.padEnd(16)} ${pct(x.acerto)}   ${pct(x.creditoFalso)}        ${pct(x.perdeu)}   ${pct(x.perfeitas)}`);
  }
  await b.close();
} finally { v.kill(); }
