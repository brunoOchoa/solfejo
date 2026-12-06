// Régua com a rede Basic Pitch (precisa do navegador: sobe o Vite, abre o Chrome e roda scripts/transEval.mjs lá dentro).
// Uso: node scripts/transEvalBrowser.mjs [ajustes do pós-processamento em JSON] [mostrar linhas: 1] [cenários em JSON]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
const VITE = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const BASE = 'http://localhost:5199/';
const v = spawn(process.execPath, [VITE, '--port', '5199', '--strictPort'], { stdio: 'ignore' });
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 400)); }
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await (await b.newContext()).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  p.on('console', (m) => { if (m.type() === 'log') console.log('LOG', m.text()); });
  await p.goto(BASE); await p.waitForTimeout(800);
  const r = await p.evaluate(async (args) => {
    const ev = await import('/scripts/transEval.mjs');
    const { transcribeAudio } = await import('/src/music/fromAudio.js');
    const bp = await import('/src/music/basicPitch.js');
    const { loadOrt } = await import('/src/music/separate.js');
    const model = await bp.loadBasicPitch(loadOrt);
    const post = args.post;
    const noteFinder = (x, sr) => bp.basicPitchNotes(model, x, sr, { post });
    const t = performance.now();
    const sc = args.sc ? Object.fromEntries(Object.entries(args.sc).map(([k, v]) => [k, v])) : undefined;
    const res = await ev.evaluate({ scenarios: sc, transcriber: (x, sr, o) => transcribeAudio(x, sr, { ...o, noteFinder }) });
    const R = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 100) : v)));
    return { avg: R(res.avg), ms: Math.round(performance.now() - t), rows: res.rows.map((r) => `${r.song} ${r.scenario} ${Math.round(r.notes * 100)} ${Math.round(r.ioi * 100)} ${r.got}/${r.want}`) };
  }, { post: JSON.parse(process.argv[2] || '{}'), sc: process.argv[4] ? JSON.parse(process.argv[4]) : null });
  console.log(JSON.stringify(r.avg), r.ms, 'ms');
  if (process.argv[3]) console.log(r.rows.join('\n'));
  await b.close();
} finally { v.kill(); }
