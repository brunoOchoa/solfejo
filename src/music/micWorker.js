// Worker do microfone: recebe blocos do AudioWorklet (por uma porta direta), mede volume e afinação e devolve os resultados.
// Fica fora da thread principal: página pesada ou aba em segundo plano não atrapalham a medição.
import { analyzeBlock } from './captureCore.js';

let sr = 48000;
let detect = {};
let noPitch = false;
let expect = null; // notas que a tela espera agora (ajuda da partitura)
// gravação da tomada (para reavaliar no fim): de cada bloco, só as `hop` amostras novas — os blocos andam de hop em hop
let rec = null;

function recPush(buf, endSec) {
  const { hop } = rec;
  if (rec.startSec == null) rec.startSec = endSec - hop / sr;
  if (rec.n + hop > rec.max) return;
  rec.chunks.push(buf.slice(buf.length - hop));
  rec.n += hop;
}

function recFinish() {
  const r = rec;
  rec = null;
  if (!r || !r.n) { self.postMessage({ type: 'take', audio: null }); return; }
  const audio = new Float32Array(r.n);
  let o = 0;
  for (const c of r.chunks) { audio.set(c, o); o += c.length; }
  self.postMessage({ type: 'take', audio, sr, startSec: r.startSec }, [audio.buffer]);
}

function onBlock(e) {
  const { buf, endSec, seq } = e.data;
  if (rec) recPush(buf, endSec);
  const r = analyzeBlock(buf, sr, detect, noPitch, expect);
  self.postMessage({
    type: 'frame', endSec, seq, rms: r.rms, peak: r.peak, rmsLow: r.rmsLow, rmsAtk: r.rmsAtk, freq: r.freq, clarity: r.clarity, hints: r.hints,
  });
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    sr = m.sr;
    detect = m.detect || {};
    noPitch = !!m.noPitch;
    m.port.onmessage = onBlock;
    self.postMessage({ type: 'ready' });
  } else if (m.type === 'config') {
    if (m.detect) detect = m.detect;
    if (m.noPitch != null) noPitch = !!m.noPitch;
    if (m.expect !== undefined) expect = m.expect;
  } else if (m.type === 'record') {
    if (m.on) rec = { hop: m.hop, max: Math.round(sr * (m.maxSec || 600)), chunks: [], n: 0, startSec: null };
    else recFinish();
  }
};
