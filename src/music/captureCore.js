// Núcleo da captura de áudio: peças puras (testáveis fora do navegador) usadas pelo AudioWorklet, pelo Worker e pelo modo clássico.
//
// Caminho novo:   microfone → AudioWorklet (recorta blocos com a hora exata do relógio de áudio)
//                          → Worker (mede volume e afinação, fora da thread principal) → Mic (converte a hora e avisa as telas)
// Caminho clássico (reserva): AnalyserNode lido por setInterval na thread principal.
import { detectPitch, periodicityAt } from './pitch.js';

export const WINDOW = 4096; // amostras analisadas por bloco (~85 ms a 48 kHz)
/** Passo entre blocos: ~30 ms (a cadência que o detector de notas já usava), nunca menor que um quantum de 128 amostras. */
export const hopFor = (sampleRate) => Math.max(128, Math.round(sampleRate * 0.03));

/** Passo da captura rápida (prática de instrumento): uma leitura a cada ~10 ms. */
export const FAST_HOP_MS = 10;

/**
 * Janela da captura rápida: a menor potência de 2 em que o YIN ainda vê 1,25 período da nota mais grave do instrumento
 * (janela de comparação = metade do bloco). Violino (180 Hz) → 1024 a 48 kHz (~21 ms); violão e teclado → 2048 (~43 ms).
 */
export function fastWindow(sampleRate, minFreq = 70) {
  const need = (2.5 * sampleRate) / Math.max(20, minFreq);
  let n = 1024;
  while (n < need && n < WINDOW) n *= 2;
  return n;
}

/**
 * Janela e passo (em amostras) da captura. Normal: 4096 e ~30 ms (afinador, canto: precisão e leitura calma).
 * fast: janela pela faixa do instrumento e passo de 10 ms (prática: notas aparecem ~3× mais cedo). win/hopMs forçam valores (régua).
 */
export function captureConfig(sampleRate, detect = {}, { fast = false, win, hopMs } = {}) {
  const ms = hopMs ?? (fast ? FAST_HOP_MS : null);
  return {
    win: win ?? (fast ? fastWindow(sampleRate, detect.minFreq) : WINDOW),
    hop: ms ? Math.max(128, Math.round((sampleRate * ms) / 1000)) : hopFor(sampleRate),
  };
}

/**
 * Guarda as últimas `win` amostras e entrega um bloco a cada `hop` amostras, com a hora exata do fim dele.
 * Roda dentro do AudioWorklet (o texto desta classe é copiado para lá), então não pode usar nada de fora dela. hop ≥ 128.
 */
export class HopBuffer {
  constructor(win, hop) {
    this.win = win;
    this.hop = hop;
    this.ring = new Float32Array(win);
    this.w = 0;
    this.filled = 0;
    this.since = 0;
  }

  /** x: amostras novas; startSec: hora (relógio do contexto) da primeira; sr: taxa. Retorna { buf, endSec } ou null. */
  push(x, startSec, sr) {
    let out = null;
    for (let i = 0; i < x.length; i++) {
      this.ring[this.w] = x[i];
      this.w = (this.w + 1) % this.win;
      this.since++;
      if (this.filled < this.win) this.filled++;
      if (this.since >= this.hop && this.filled >= this.win) {
        this.since = 0;
        const buf = new Float32Array(this.win);
        buf.set(this.ring.subarray(this.w), 0);
        buf.set(this.ring.subarray(0, this.w), this.win - this.w);
        out = { buf, endSec: startSec + (i + 1) / sr };
      }
    }
    return out;
  }
}

/** Código do AudioWorklet (módulo de texto): recorta blocos e os envia direto ao Worker por uma porta, sem passar pela thread principal. */
export function workletSource() {
  return `const HopBuffer = ${HopBuffer.toString()};
class SolfejoCapture extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = o.processorOptions;
    this.hb = new HopBuffer(p.win, p.hop);
    this.out = null;
    this.seq = 0;
    this.e0 = 0;
    this.e1 = 0;
    this.port.onmessage = (e) => {
      if (e.data && e.data.port) this.out = e.data.port;
      if (e.data && e.data.cfg) this.hb = new HopBuffer(e.data.cfg.win, e.data.cfg.hop); // outro instrumento: outra janela
    };
  }
  process(inputs) {
    const inp = inputs[0];
    if (!inp || !inp[0]) return true;
    let x = inp[0];
    if (inp[1]) {
      // microfones/interfaces estéreo: usa o canal que tem som (o outro pode estar vazio ou em oposição de fase)
      let a = 0, b = 0;
      for (let i = 0; i < x.length; i++) { a += x[i] * x[i]; b += inp[1][i] * inp[1][i]; }
      this.e0 = this.e0 * 0.98 + a;
      this.e1 = this.e1 * 0.98 + b;
      if (this.e1 > this.e0 * 2) x = inp[1];
    }
    const r = this.hb.push(x, currentTime, sampleRate);
    if (r && this.out) this.out.postMessage({ buf: r.buf, endSec: r.endSec, seq: this.seq++ }, [r.buf.buffer]);
    return true;
  }
}
registerProcessor('solfejo-capture', SolfejoCapture);`;
}

/**
 * Ataques de som numa série de volumes [{ t (ms), r (rms) }]: o volume sobe pelo menos `ratio` vezes em relação a 90–220 ms antes,
 * passa do chão de ruído (3×) e de um mínimo absoluto, e só conta um ataque a cada `refractoryMs`.
 */
export function findOnsets(levels, {
  floor = 0, minAbs = 0.008, ratio = 2.5, refractoryMs = 300,
} = {}) {
  const out = [];
  let last = -Infinity;
  for (let i = 0; i < levels.length; i++) {
    const { t, r } = levels[i];
    let lo = Infinity;
    for (let j = i - 1; j >= 0 && t - levels[j].t <= 220; j--) if (t - levels[j].t >= 90 && levels[j].r < lo) lo = levels[j].r;
    if (lo === Infinity) continue;
    if (r >= Math.max(minAbs, floor * 3, lo * ratio) && t - last > refractoryMs) { out.push({ t }); last = t; }
  }
  return out;
}

/** Duração (ms) do volume curto, medido no fim do bloco, para achar ataques. */
export const ATK_MS = 20;

/** Medidas de um bloco: volume (rms e pico), volume só da parte grave/média (sem estalos agudos) e altura (YIN). */
export function analyzeBlock(buf, sampleRate, detect = {}, noPitch = false, expect = null) {
  const n = buf.length;
  let s = 0;
  let pk = 0;
  for (let i = 0; i < n; i++) {
    const v = buf[i];
    s += v * v;
    const a = v < 0 ? -v : v;
    if (a > pk) pk = a;
  }
  const out = {
    rms: Math.sqrt(s / n), peak: pk, rmsLow: 0, rmsAtk: 0, freq: null, clarity: 0,
  };
  if (noPitch) return out;
  // volume só abaixo de ~1,8 kHz: estalos agudos, como o clique do metrônomo, quase não contam e não viram "ataques de nota"
  const alpha = 1 - Math.exp((-2 * Math.PI * 1800) / sampleRate);
  let y = 0;
  let sum = 0;
  let tail = 0;
  const k0 = n - Math.min(n, Math.round(sampleRate * ATK_MS / 1000));
  for (let i = 0; i < n; i++) {
    y += alpha * (buf[i] - y);
    sum += y * y;
    if (i >= k0) tail += y * y;
  }
  out.rmsLow = Math.sqrt(sum / n);
  out.rmsAtk = Math.sqrt(tail / (n - k0)); // só os últimos ~20 ms: o ataque de uma arcada aparece sem esperar a janela inteira
  const r = detectPitch(buf, sampleRate, detect);
  if (r) { out.freq = r.freq; out.clarity = r.clarity; }
  // ajuda da partitura: periodicidade exatamente nas notas esperadas (só com som o bastante para haver nota)
  if (expect && expect.length && out.rms >= (detect.minRms ?? 0.008)) {
    out.hints = expect.map((m) => { const h = periodicityAt(buf, sampleRate, m); return h && { ...h, want: m }; }).filter(Boolean);
  }
  return out;
}

/**
 * Converte a hora do relógio de áudio para a do performance.now(). Lemos os dois juntos de tempos em tempos; como um atraso
 * na leitura só aumenta (performance − áudio), o menor valor recente é o mais fiel. A memória é longa (~12 s) de propósito: com
 * poucas leituras, às vezes nenhuma é fresca e a hora convertida salta (testado: saltos de ~100 ms com 2 s de memória).
 */
export class ClockMap {
  constructor(max = 120) {
    this.max = max;
    this.s = [];
    this.off = 0;
  }

  add(ctxSec, perfMs) {
    this.s.push(perfMs - ctxSec * 1000);
    if (this.s.length > this.max) this.s.shift();
    this.off = Math.min(...this.s);
  }

  perfOf(ctxSec) {
    return ctxSec * 1000 + this.off;
  }
}

/** Regularidade dos quadros: desvio do intervalo entre horas e atraso de entrega (hora do quadro → chegada à tela). */
export class FrameStats {
  constructor(max = 200) {
    this.max = max;
    this.t = [];
    this.d = [];
  }

  add(tMs, deliverMs = 0) {
    this.t.push(tMs);
    this.d.push(deliverMs);
    if (this.t.length > this.max) { this.t.shift(); this.d.shift(); }
  }

  reset() { this.t = []; this.d = []; }

  summary() {
    const n = this.t.length;
    if (n < 3) return { n, dtMean: 0, dtStd: 0, dtMax: 0, deliverMean: 0, deliverMax: 0 };
    const dts = [];
    for (let i = 1; i < n; i++) dts.push(this.t[i] - this.t[i - 1]);
    const mean = dts.reduce((a, b) => a + b, 0) / dts.length;
    const std = Math.sqrt(dts.reduce((a, b) => a + (b - mean) ** 2, 0) / dts.length);
    return {
      n,
      dtMean: mean,
      dtStd: std,
      dtMax: Math.max(...dts),
      deliverMean: this.d.reduce((a, b) => a + b, 0) / n,
      deliverMax: Math.max(...this.d),
    };
  }
}
