// Mede o som do violino como ele sai de verdade: renderiza músicas do catálogo no motor de áudio do app, dentro de um Chrome, e
// falha se alguma nota ficar muda, se as notas curtas sumirem ou se a saída estourar.
// Uso: node scripts/violinEval.mjs [pasta para gravar WAV]   (CHROME_PATH aponta para outro navegador)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.argv[2];
const CASES = [['gavotte', 1], ['gavotte', 1.4], ['hunters-chorus', 1], ['hunters-chorus', 1.4], ['imagine-1', 1], ['swallowtail-jig', 1.25]];
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html>'); return; }
  const file = [ROOT, path.join(ROOT, 'public')].map((b) => path.join(b, p)).find((f) => f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile());
  if (!file) { res.statusCode = 404; res.end(); return; }
  if (file.endsWith('.js')) res.setHeader('content-type', 'text/javascript');
  res.end(fs.readFileSync(file));
});
await new Promise((r) => { server.listen(0, r); });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });

/** flat: troca as amostras por um valor constante, o que deixa ver só os ganhos; mix: junta o piano e as outras partes. */
async function render({ id, mult, flat = false, mix = false, wav = false }) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  const r = await page.evaluate(async ({ id, mult, flat, mix, wav }) => {
    const RATE = 44100;
    const { getSong } = await import('/src/music/songs.js');
    const s = getSong(id);
    const b = 60 / (s.tempo * mult);
    const bars = Math.min(s.bars, 20);
    const inside = (e) => !e.rest && e.bar < bars;
    const o = new OfflineAudioContext(1, Math.ceil(RATE * (bars * s.barBeats * b + 2)), RATE);
    o.resume = async () => {};
    if (flat) {
      o.decodeAudioData = async () => { const x = o.createBuffer(1, RATE * 6, RATE); x.getChannelData(0).fill(0.1); return x; };
      o.createConvolver = () => { const g = o.createGain(); g.gain.value = 0; return g; };
    }
    window.AudioContext = function Fake() { return o; };
    const a = await import('/src/music/audio.js');
    await Promise.all([a.loadBank('violinSsoN'), a.loadBank('piano')]);
    const T0 = 0.6;
    const hz = (m) => 440 * 2 ** ((m - 69) / 12);
    const play = (evs, opt) => evs.filter(inside).forEach((e) => a.scheduleFreq(hz(e.midi), T0 + e.startBeat * b, e.beats * b, { legato: !!e.legato, ...opt }));
    // em peça a várias partes, a sua também passa pelo volume de voz (como em "Ouvir")
    const mine = mix && s.voices ? `v${s.voice}` : 'main';
    if (mine !== 'main') a.setVoiceOn(mine, true, 0.6);
    play(s.events, { bank: 'violinSsoN', kind: 'melody', voice: mine });
    if (mix) {
      for (const e of s.piano ?? []) if (e.bar < bars) for (const m of e.midis) a.scheduleFreq(hz(m), T0 + e.startBeat * b, e.beats * b, { bank: 'piano', kind: 'accomp' });
      for (const v of Object.keys(s.voices ?? {})) if (Number(v) !== s.voice) { a.setVoiceOn(`v${v}`, true, 0.6); play(s.voices[v], { bank: 'violinSsoN', kind: 'accomp', voice: `v${v}` }); }
    }
    const d = (await o.startRendering()).getChannelData(0);
    let peak = 0; let hot = 0;
    for (const x of d) { peak = Math.max(peak, Math.abs(x)); if (Math.abs(x) > 0.8) hot++; }
    const evs = s.events.filter(inside);
    const levels = []; let holes = 0;
    const full = 0.1 * 2 * 0.8; // amostra constante × ganho do banco × folga da saída
    evs.forEach((e, i) => {
      const t = T0 + e.startBeat * b; const L = e.beats * b;
      const prev = evs[i - 1];
      if (flat) {
        let low = 0;
        if (prev && Math.abs(prev.startBeat + prev.beats - e.startBeat) < 1e-6) for (let k = Math.round((t - 0.03) * RATE); k < (t + L - 0.03) * RATE; k++) if (d[k] < full * 0.5) low++;
        if (low > RATE * 0.01) holes++;
      } else {
        let q = 0; const k0 = Math.round((t + 0.02) * RATE); const k1 = Math.round((t + Math.min(L, 1) - 0.02) * RATE);
        for (let k = k0; k < k1; k++) q += d[k] * d[k];
        levels.push([L, 10 * Math.log10(q / (k1 - k0) + 1e-9)]);
      }
    });
    const stat = (x) => { const m = x.reduce((p, c) => p + c, 0) / x.length; return x.length ? { n: x.length, m, sd: Math.sqrt(x.reduce((p, c) => p + (c - m) ** 2, 0) / x.length) } : null; };
    return {
      notes: evs.length, holes, peak, hot, short: stat(levels.filter((x) => x[0] < 0.22).map((x) => x[1])), long: stat(levels.filter((x) => x[0] >= 0.4).map((x) => x[1])),
      pcm: wav ? Array.from(d, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767)) : null,
    };
  }, { id, mult, flat, mix, wav });
  await page.close();
  return r;
}
function writeWav(file, pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(44100, 24); h.writeUInt32LE(88200, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length * 2, 40);
  fs.writeFileSync(file, Buffer.concat([h, Buffer.from(Int16Array.from(pcm).buffer)]));
}
const fmt = (s) => (s ? `${s.m.toFixed(1)} dB (±${s.sd.toFixed(1)}, ${s.n} notas)` : '–');
let bad = 0;
try {
  await Promise.all(CASES.map(async ([id, mult]) => {
    const env = await render({ id, mult, flat: true });
    const real = await render({ id, mult, wav: !!OUT });
    const mix = await render({ id, mult, mix: true });
    const why = [];
    if (env.holes) why.push(`${env.holes} notas com buraco`);
    if (real.short && real.long && real.short.m < real.long.m - 4) why.push('notas curtas fracas');
    if (Math.max(real.peak, mix.peak) > 1) why.push('saída estourando');
    if (why.length) bad++;
    console.log(`${why.length ? '✗' : '✓'} ${id} ×${mult}: ${env.notes} notas, ${env.holes} com buraco · curtas ${fmt(real.short)} · longas ${fmt(real.long)} · pico ${real.peak.toFixed(2)}, com acompanhamento ${mix.peak.toFixed(2)} (${mix.hot} amostras arredondadas)${why.length ? ` → ${why.join(', ')}` : ''}`);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); writeWav(path.join(OUT, `${id}-x${mult}.wav`), real.pcm); }
  }));
} finally { await browser.close(); server.close(); }
process.exitCode = bad ? 1 : 0;
