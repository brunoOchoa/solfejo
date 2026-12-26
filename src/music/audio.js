// Áudio com Web Audio API (sem dependências).
import { frequencyOf } from './theory.js';
import { load, save } from '../storage.js';
import { planBow, heldLevel, sampleOffset, vibratoDepth, prepareSample, softClipCurve } from './bow.js';

let ctx = null;
let scheduled = [];
const startsAt = new WeakMap(); // nó → hora em que começa a soar (para desmarcar só o que ainda não começou)

export function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    if (BANKS[instrument]) queueMicrotask(() => loadBank(instrument));
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function voice(freq, start, dur, { type = 'triangle', gain = 0.3 } = {}) {
  const c = getCtx();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g).connect(masterBus(c));
  osc.start(start);
  osc.stop(start + dur + 0.05);
  scheduled.push(osc);
  osc.onended = () => {
    scheduled = scheduled.filter((o) => o !== osc);
  };
  return osc;
}

// ---- Instrumentos -------------------------------------------------------------------------
export const INSTRUMENTS = [
  ['piano', 'Piano (som real)'], ['violin', 'Violino solo (som real)'], ['violinSso', 'Violino SSO (vibrato gravado)'], ['violinSsoN', 'Violino SSO (vibrato próprio)'], ['guitar', 'Violão de nylon (som real)'], ['synth', 'Sintetizador simples'],
];
let instrument = load('pref.instrument', 'piano');
if (!INSTRUMENTS.some(([k]) => k === instrument)) instrument = 'piano';

export const getInstrument = () => instrument;
export function setInstrument(name) {
  instrument = name;
  save('pref.instrument', name);
  if (BANKS[name]) loadBank(name);
}

// Amostras reais. Piano: Salamander Grand Piano (Alexander Holm, CC-BY 3.0). Violão:
// tonejs-instruments (Nicholas Brosowsky, CC-BY 3.0). Notas intermediárias: muda-se a velocidade
// de reprodução (poucos semitons). `release`: tempo de soltar a nota; `hold`: sustenta até o fim da duração.
const range = (names) => names.split(' ');
const SSO_NOTES = (() => {
  const f = [];
  for (let m = 55; m <= 91; m++) f.push(`${['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'][m % 12]}${Math.floor(m / 12) - 1}`);
  return f;
})();
const BANKS = {
  piano: {
    dir: 'piano', release: 0.25, gain: 0.9, hold: true,
    files: (() => {
      const f = [];
      for (let o = 1; o <= 6; o++) {
        if (o <= 5) f.push(`A${o}`);
        if (o >= 2) f.push(`C${o}`);
        if (o >= 3 && o <= 5) f.push(`Ds${o}`);
        if (o >= 2 && o <= 5) f.push(`Fs${o}`);
      }
      return f;
    })(),
  },
  // Violino: VSCO 2 Community Edition (Versilian Studios, CC0). Cada nota tem duas intensidades (suave e forte) que se misturam.
  violin: {
    dir: 'violin-solo', layers: ['p', 'f'], bow: true, gain: 2, hold: true,
    files: range('G3 A3 C4 E4 G4 A4 C5 E5 G5 A5 C6 E6 G6 A6 C7'),
  },
  // Sonatina Symphonic Orchestra (Peter Astman, Creative Commons Sampling Plus 1.0), solo violin 2: uma amostra por semitom
  // (sem esticar notas), com vibrato gravado ou sem vibrato (aí o vibrato é feito aqui, entrando depois do início da nota).
  violinSso: {
    dir: 'violin-sso-v', bow: true, gain: 2, hold: true, files: SSO_NOTES,
  },
  violinSsoN: {
    dir: 'violin-sso-n', bow: true, lfo: true, gain: 2, hold: true, files: SSO_NOTES,
  },
  guitar: {
    dir: 'guitar', release: 0.18, gain: 1, hold: false,
    files: range('B1 D2 E2 A2 Gs2 Fs2 B2 Cs3 D3 E3 Fs3 G3 A3 B3 Cs4 Ds4 E4 Fs4 Gs4 A4 B4 D5 E5 Cs5 Fs5 G5 A5 As5 Gs5'),
  },
};
const SEMI = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };
const midiOfSample = (name) => { const m = /^([A-G]s?)(\d)/.exec(name); return 12 * (Number(m[2]) + 1) + SEMI[m[1]]; };
const loaded = {}; // nome -> [{ midi, buf }]
const loading = {};

export function loadBank(name) {
  const bank = BANKS[name];
  if (!bank) return Promise.resolve();
  if (loading[name]) return loading[name];
  const c = getCtx();
  const list = [];
  loaded[name] = list;
  const layers = bank.layers ?? [null];
  loading[name] = Promise.all(bank.files.map(async (file) => {
    try {
      const bufs = await Promise.all(layers.map(async (ly) => {
        const res = await fetch(`./samples/${bank.dir}/${ly ? `${file}_${ly}` : file}.mp3`);
        if (!res.ok) throw new Error(res.status);
        return c.decodeAudioData(await res.arrayBuffer());
      }));
      // violino: nivela a gravação, acha onde o som já está formado e deixa o miolo pronto para se repetir em notas longas
      const prep = bank.bow ? bufs.map((b) => prepareSample(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate)) : null;
      list.push({ midi: midiOfSample(file), bufs, prep });
    } catch {
      /* amostra indisponível: a nota cai para o sintetizador */
    }
  })).then(() => {
    list.sort((x, y) => x.midi - y.midi);
    if (!bank.bow || !list.length) return;
    // iguala o volume entre as notas: cada camada vai para o volume mediano do banco
    layers.forEach((_, i) => {
      const lv = list.map((b) => b.prep[i].level).sort((x, y) => x - y);
      const mid = lv[lv.length >> 1];
      for (const b of list) b.prep[i].trim = b.prep[i].level > 0 ? Math.min(2, Math.max(0.5, mid / b.prep[i].level)) : 1;
    });
  });
  return loading[name];
}
export const loadPiano = () => loadBank('piano');

// curvas de fusão com potência igual (cos/sen): uma sai enquanto a outra entra sem que o volume total caia
const EQP_IN = Array.from({ length: 24 }, (_, i) => Math.sin((i / 23) * Math.PI / 2));
const EQP_OUT = EQP_IN.map((_, i) => Math.cos((i / 23) * Math.PI / 2));
function sampleVoice(name, freq, start, dur, kind = 'inst', legatoOpt, voiceKey = 'main') {
  const bank = BANKS[name];
  const list = loaded[name];
  if (!list?.length) return false;
  const midi = 69 + 12 * Math.log2(freq / 440);
  let best = list[0];
  for (const b of list) if (Math.abs(b.midi - midi) < Math.abs(best.midi - midi)) best = b;
  const c = getCtx();
  const rate = 2 ** ((midi - best.midi) / 12);
  // mistura das intensidades: pesos de potência igual entre a camada suave e a forte
  const v = best.bufs.length > 1 ? 0.3 + Math.random() * 0.4 : 0;
  const weights = best.bufs.length > 1 ? [Math.cos(v * Math.PI / 2), Math.sin(v * Math.PI / 2)] : [1];
  const srcs = best.bufs.map((buf, i) => {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const lg = c.createGain();
    lg.gain.value = weights[i];
    src.connect(lg);
    return { src, lg };
  });
  const g = c.createGain();
  const end = start + Math.max(dur, 0.3);
  const gn = bank.gain; // o volume fica no barramento do tipo (kind), assim vale também para notas já agendadas
  if (bank.bow) {
    return bowVoice({ c, bank, srcs, g, prep: best.prep, start, dur, legato: legatoOpt, voiceKey, kind });
  }
  g.gain.setValueAtTime(gn, start);
  g.gain.setValueAtTime(gn, end);
  g.gain.exponentialRampToValueAtTime(0.0001, end + bank.release);
  g.connect(kindBus(c, kind, false));
  const all = srcs.map((o) => o.src);
  srcs.forEach(({ lg }) => lg.connect(g));
  for (const src of all) { src.start(start); src.stop(end + bank.release + 0.05); }
  scheduled.push(...all);
  for (const o of all) startsAt.set(o, start);
  all[0].onended = () => {
    scheduled = scheduled.filter((o) => !all.includes(o));
  };
  return true;
}

/**
 * Nota de violino. Notas da mesma ligadura dividem uma só arcada (o mesmo ganho de arco e o mesmo vibrato, que não recomeçam);
 * a cada troca, a anterior se dissolve na nova. Os tempos vêm de planBow (sempre proporcionais à nota).
 */
function bowVoice({ c, bank, srcs, g, prep, start, dur, legato, voiceKey, kind }) {
  const last = lastVs.get(voiceKey); // cada voz (parte) liga as suas próprias notas
  const prev = last?.ctx === c ? last : null;
  const plan = planBow({ start, dur, legato, prev, now: c.currentTime });
  const gv = bank.gain * (0.96 + Math.random() * 0.08);
  const base = (Math.random() - 0.5) * 8; // afinação levemente diferente a cada nota, como numa mão de verdade
  const stopAt = plan.end + plan.tau * 7;

  if (plan.xfade) {
    // a anterior sai do volume em que estiver; cancelar em xfade.at é seguro porque a entrada dela já terminou (inEnd < xfade.at)
    const { at, dur: len } = plan.xfade;
    const from = prev.gv * heldLevel(prev, at);
    prev.g.gain.cancelScheduledValues(at);
    prev.g.gain.setValueCurveAtTime(Float32Array.from(EQP_OUT, (x) => x * from), at, len);
    try { for (const o of prev.srcs) o.stop(at + len + 0.02); } catch { /* já parou */ }
  }

  // a arcada: continua na ligadura; senão começa outra
  let arc = plan.mode === 'slur' ? prev.arc : null;
  const extra = [];
  if (!arc) {
    const out = c.createGain();
    out.gain.setValueAtTime(0.93, plan.t0); // o arco "pega" a corda e cresce um pouco
    out.gain.setTargetAtTime(1, plan.t0, 0.12);
    out.connect(voiceKey === 'main' ? kindBus(c, kind, true) : voiceBus(c, voiceKey, kind));
    arc = { out, lfo: null, depth: null };
    if (bank.lfo) {
      arc.lfo = c.createOscillator();
      arc.lfo.frequency.value = 5.2 + Math.random() * 0.8;
      arc.depth = c.createGain();
      arc.depth.gain.setValueAtTime(0, plan.t0);
      arc.lfo.connect(arc.depth);
      const swell = c.createGain(); // o vibrato de verdade também mexe um pouco no volume
      swell.gain.value = 0.002;
      arc.depth.connect(swell).connect(out.gain);
      arc.lfo.start(plan.t0);
      extra.push(arc.lfo);
    }
  }
  if (arc.lfo) {
    // entra depois do ataque e se ajusta ao tamanho de cada nota, sem recomeçar dentro da ligadura
    const wait = plan.mode === 'slur' ? 0 : Math.min(0.2, plan.dur * 0.3);
    arc.depth.gain.setTargetAtTime(vibratoDepth(plan.dur) * (0.85 + Math.random() * 0.3), plan.t0 + wait, plan.mode === 'slur' ? 0.1 : 0.18);
    arc.lfo.stop(stopAt);
  }

  srcs.forEach(({ src, lg }, i) => {
    const p = prep[i];
    lg.gain.value *= p.trim ?? 1;
    src.detune.value = base;
    if (arc.depth) arc.depth.connect(src.detune);
    if (p.loopEnd) { src.loop = true; src.loopStart = p.loopStart; src.loopEnd = p.loopEnd; }
    lg.connect(g);
    src.start(plan.t0, sampleOffset(p, plan));
    src.stop(stopAt);
  });
  if (plan.mode === 'slur') {
    g.gain.value = 0;
    g.gain.setValueCurveAtTime(Float32Array.from(EQP_IN, (x) => x * gv), plan.xfade.at, plan.xfade.dur); // potência igual à da que sai
  } else {
    g.gain.setValueAtTime(0, plan.t0);
    g.gain.linearRampToValueAtTime(gv * (legato === false ? 1.06 : 1), plan.t0 + plan.attack); // arco novo: leve "mordido"
    g.gain.linearRampToValueAtTime(gv, plan.inEnd);
  }
  g.gain.setTargetAtTime(0, plan.end, plan.tau);
  g.connect(arc.out);

  const all = srcs.map((o) => o.src);
  const rec = { ...plan, ctx: c, g, gv, arc, srcs: all };
  lastVs.set(voiceKey, rec);
  history.set(voiceKey, [...(prev ? history.get(voiceKey) ?? [] : []).filter((n) => n.end > c.currentTime - 1), rec]);
  scheduled.push(...all, ...extra);
  for (const o of [...all, ...extra]) startsAt.set(o, plan.t0);
  all[0].onended = () => { scheduled = scheduled.filter((o) => !all.includes(o)); };
  if (extra.length) arc.lfo.onended = () => { scheduled = scheduled.filter((o) => o !== arc.lfo); };
  return true;
}

// Vozes (partes) de uma peça a várias partes: cada voz passa por um ganho próprio que se liga e desliga ao vivo, sem parar a música.
const voiceOn = new Map(); // voz → ligada?
const voiceLevel = new Map(); // voz → volume relativo (para a soma de várias partes não estourar)
const voiceBuses = new Map(); // voz → { ctx, node }
function voiceBus(c, key, kind) {
  let b = voiceBuses.get(key);
  if (!b || b.ctx !== c) {
    const node = c.createGain();
    node.gain.value = voiceOn.get(key) === false ? 0 : voiceLevel.get(key) ?? 1;
    node.connect(kindBus(c, kind, true));
    b = { ctx: c, node };
    voiceBuses.set(key, b);
  }
  return b.node;
}
export function setVoiceOn(key, on, level) {
  voiceOn.set(key, !!on);
  if (level != null) voiceLevel.set(key, level);
  const b = voiceBuses.get(key);
  if (b) b.node.gain.setTargetAtTime(on ? voiceLevel.get(key) ?? 1 : 0, b.ctx.currentTime, 0.03);
}
const lastVs = new Map(); // última nota de violino agendada em cada voz (para ligar as notas)
const history = new Map(); // voz → notas recentes e já agendadas, em ordem (para mudar o andamento com a música tocando)

// Saída geral: uma folga de volume (as proporções entre os sons não mudam) e uma curva que arredonda os picos em vez de estourar.
const HEADROOM = 0.8;
const CLIP_RANGE = 3;
let master = null;
function masterBus(c) {
  if (master?.ctx === c) return master.input;
  const input = c.createGain();
  input.gain.value = HEADROOM / CLIP_RANGE; // a curva recebe −1 a 1 e representa ±CLIP_RANGE
  const clip = c.createWaveShaper();
  clip.curve = softClipCurve(CLIP_RANGE);
  input.connect(clip).connect(c.destination);
  master = { ctx: c, input };
  return input;
}

// Sala e timbre do violino: um pouco de calor nos graves-médios, brilho áspero domado e reverberação curta.
let vBus = null;
function violinBus(c) {
  if (vBus?.ctx === c) return vBus.input;
  const input = c.createGain();
  const warm = c.createBiquadFilter();
  warm.type = 'peaking'; warm.frequency.value = 500; warm.Q.value = 0.9; warm.gain.value = 3;
  const air = c.createBiquadFilter();
  air.type = 'lowpass'; air.frequency.value = 7500; air.Q.value = 0.5;
  const len = Math.ceil(c.sampleRate * 1.7);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += (Math.random() * 2 - 1 - lp) * 0.35; // ruído mais escuro, como uma sala de verdade
      d[i] = lp * (1 - i / len) ** 3.2 * 1.6;
    }
  }
  const verb = c.createConvolver();
  verb.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.2;
  input.connect(warm).connect(air);
  air.connect(masterBus(c));
  air.connect(verb).connect(wet).connect(masterBus(c));
  vBus = { ctx: c, input };
  return input;
}

function noteVoice(pitch, start, dur) {
  const f = frequencyOf(pitch);
  if (BANKS[instrument] && sampleVoice(instrument, f, start, dur)) return;
  const vol = getVolume('inst');
  if (vol > 0) voice(f, start, dur, { type: 'triangle', gain: 0.35 * vol });
}

/**
 * Nota por frequência (afinador). bank: 'piano' | 'violin' | 'guitar' usa as amostras reais; senão tom puro
 * (seno) sustentado por `dur` segundos.
 */
export function scheduleFreq(freq, at, dur = 2.5, { bank = null, gain = 0.3, kind = 'inst', legato, voice = 'main' } = {}) {
  if (bank && BANKS[bank]) {
    loadBank(bank);
    if (sampleVoice(bank, freq, at, dur, kind, legato, voice)) return;
  }
  const vol = getVolume(kind);
  if (vol <= 0) return;
  gain = Math.min(1, gain * vol);
  const c = getCtx();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.04);
  g.gain.setValueAtTime(gain, at + dur - 0.12);
  g.gain.linearRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(masterBus(c));
  osc.start(at);
  osc.stop(at + dur + 0.05);
  scheduled.push(osc);
  osc.onended = () => {
    scheduled = scheduled.filter((o) => o !== osc);
  };
}

/** Sinal curto e firme (calibração por eco): toca pela saída com volume próprio, para o microfone conseguir ouvir. */
export function scheduleBeep(at, freq = 1000, dur = 0.09) {
  voice(freq, at, dur, { type: 'sine', gain: 0.75 }); // 0,6 na saída, já com a folga geral
}

/** Agenda uma nota (at em segundos do AudioContext). */
export function scheduleNote(pitch, at, dur = 0.8) {
  noteVoice(pitch, at, dur);
}

export function playPitch(pitch, dur = 0.9) {
  noteVoice(pitch, getCtx().currentTime + 0.01, dur);
}

/** Clique do metrônomo (accent = primeiro tempo). `at` em segundos do AudioContext. */
// Barramentos de volume: cada tipo (instrumento, melodia, acompanhamento, metrônomo) passa por um ganho único que segue o
// controle de volume ao vivo, inclusive para notas já agendadas (ex.: a música tocando em "Ouvir"). O violino passa antes pela sala.
// O metrônomo é feito de estalos curtos e, no mesmo volume, soava bem mais baixo que o piano e o violino: este ganho fixo
// nivela os três (medido: pico do clique ≈ pico do piano); os 100% do controle ficam equivalentes entre si.
const CLICK_TRIM = 2.2;
const trim = (kind) => (kind === 'click' ? CLICK_TRIM : 1);
const buses = new Map(); // `${kind}:${bow}` → { ctx, node, kind }
function kindBus(c, kind, bow) {
  const key = `${kind}:${bow ? 1 : 0}`;
  let b = buses.get(key);
  if (!b || b.ctx !== c) {
    const node = c.createGain();
    node.gain.value = getVolume(kind) * trim(kind);
    node.connect(bow ? violinBus(c) : masterBus(c));
    b = { ctx: c, node, kind };
    buses.set(key, b);
  }
  return b.node;
}
function refreshBuses() {
  for (const b of buses.values()) b.node.gain.setTargetAtTime(getVolume(b.kind) * trim(b.kind), b.ctx.currentTime, 0.02);
}

// ---- Volumes por aba ------------------------------------------------------------------------
// Cada aba (notas, ritmo, cantar, instrumento, afinador) guarda o seu volume de "inst" (som de instrumento e
// referências) e de "click" (metrônomo e batidas). 1 = 100%; vai até 2 (200%). O volume do clique usava uma
// preferência global antiga (pref.clickVol): ela vira o valor inicial das abas.
const LEGACY_CLICK = (() => { const v = Number(load('pref.clickVol', 0.6)); return v >= 0 && v <= 2 ? v : 0.6; })();
const DEFAULT_VOL = { inst: 1, click: LEGACY_CLICK, melody: 1, accomp: 1 };
let currentTab = 'notas';
const vols = load('pref.vol', {});
const clampVol = (v) => Math.max(0, Math.min(2, v));
export function setAudioTab(name) { currentTab = name; refreshBuses(); }
export function getVolume(kind, tab = currentTab) {
  const v = vols[tab]?.[kind];
  return typeof v === 'number' && v >= 0 && v <= 2 ? v : DEFAULT_VOL[kind];
}
export function setVolume(kind, v, tab = currentTab) {
  vols[tab] = { ...vols[tab], [kind]: clampVol(v) };
  save('pref.vol', vols);
  refreshBuses();
}
// ---- Metrônomo: vários sons ---------------------------------------------------------------------------------------
// Cada som tem 3 vozes: `accent` (1º tempo), `beat` (demais tempos) e `soft` (subdivisões entre os tempos).
// O padrão "Clique" é um "tic" curto de ruído em frequência alta (3,5–6 kHz): ruído não tem altura definida e fica acima da faixa
// dos instrumentos, então o detector de notas do microfone não o confunde com uma nota. Os outros sons são sintetizados aqui
// (sem arquivos); os que têm altura definida (`pitched`) podem ser lidos como nota pelo microfone — a tela avisa.
let hitScale = 1; // equilibra o volume dos sons entre si (o "Clique" é a referência)
let noiseBuf = null;
function noiseBuffer(c) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, Math.ceil(c.sampleRate * 0.6), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}
function track(node, at) {
  startsAt.set(node, at);
  scheduled.push(node);
  node.onended = () => { scheduled = scheduled.filter((o) => o !== node); };
}
/** Golpe de ruído filtrado (chimbal, caixa, ovinho…): envelope de ataque curto e queda exponencial. */
function noiseHit(c, at, { type = 'bandpass', freq, q = 1, gain = 1, attack = 0.002, dur = 0.05 }) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * hitScale), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(kindBus(c, 'click', false));
  src.start(at, Math.random() * 0.4);
  src.stop(at + dur + 0.03);
  track(src, at);
}
/** Golpe com altura (bloco, clave, bumbo, sino…): senoide/onda com queda de afinação opcional. */
function toneHit(c, at, { freq, freqEnd = freq, type = 'sine', gain = 1, attack = 0.001, dur = 0.08, glide = 0.03 }) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (freqEnd !== freq) o.frequency.exponentialRampToValueAtTime(freqEnd, at + glide);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * hitScale), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(kindBus(c, 'click', false));
  o.start(at);
  o.stop(at + dur + 0.03);
  track(o, at);
}
const hat = (c, at, gain, dur, freq = 7500) => noiseHit(c, at, { type: 'highpass', freq, q: 0.7, gain, dur });
// Bumbo acústico: pancada do pedal na pele (estalo curto e surdo), corpo do tambor com pouca queda de afinação, "pof" de ar na caixa e ressonância da pele de baixo.
function kick(c, at, v) {
  noiseHit(c, at, { type: 'bandpass', freq: 2600, q: 0.8, gain: 0.5 * v, dur: 0.008 }); // ataque do batedor
  noiseHit(c, at, { type: 'lowpass', freq: 380, q: 0.7, gain: 0.7 * v, attack: 0.004, dur: 0.07 }); // pancada de ar/pele
  toneHit(c, at, { freq: 112, freqEnd: 66, type: 'sine', gain: 0.95 * v, attack: 0.003, dur: 0.2, glide: 0.04 }); // corpo
  toneHit(c, at, { freq: 190, freqEnd: 120, type: 'triangle', gain: 0.3 * v, attack: 0.002, dur: 0.06, glide: 0.025 }); // harmônicos da pele
  toneHit(c, at + 0.004, { freq: 58, freqEnd: 54, type: 'sine', gain: 0.4 * v, attack: 0.01, dur: 0.3, glide: 0.1 }); // ressonância grave
}
export const CLICK_SOUNDS = [
  { id: 'click', label: 'Clique', level: 1, hint: 'o padrão: um tic curto e agudo',
    accent: (c, at) => noiseHit(c, at, { freq: 6000, q: 1.2, gain: 1, dur: 0.05 }),
    beat: (c, at) => noiseHit(c, at, { freq: 4500, q: 1.2, gain: 1, dur: 0.045 }),
    soft: (c, at) => noiseHit(c, at, { freq: 3500, q: 1.2, gain: 0.5, dur: 0.03 }) },
  { id: 'hihat', level: 0.52, label: 'Chimbal', hint: 'prato de condução fechado; o 1º tempo é mais aberto',
    accent: (c, at) => hat(c, at, 1.0, 0.16, 6500),
    beat: (c, at) => hat(c, at, 0.7, 0.055),
    soft: (c, at) => hat(c, at, 0.3, 0.03, 8500) },
  { id: 'snare', level: 0.56, label: 'Caixa', hint: 'caixa da bateria; o 1º tempo é mais forte',
    accent: (c, at) => { noiseHit(c, at, { freq: 2300, q: 0.6, gain: 1, dur: 0.14 }); toneHit(c, at, { freq: 230, freqEnd: 170, type: 'triangle', gain: 0.8, dur: 0.1 }); },
    beat: (c, at) => { noiseHit(c, at, { freq: 2300, q: 0.6, gain: 0.6, dur: 0.1 }); toneHit(c, at, { freq: 220, freqEnd: 170, type: 'triangle', gain: 0.45, dur: 0.07 }); },
    soft: (c, at) => noiseHit(c, at, { freq: 2600, q: 0.6, gain: 0.25, dur: 0.05 }) },
  { id: 'kit', level: 0.42, label: 'Bumbo', hint: 'bumbo de bateria acústica: o 1º tempo é mais forte, os outros mais leves',
    accent: (c, at) => kick(c, at, 1), beat: (c, at) => kick(c, at, 0.6), soft: (c, at) => kick(c, at, 0.25) },
  { id: 'wood', level: 0.36, label: 'Bloco de madeira', hint: 'dois blocos: agudo no 1º tempo e grave nos outros', pitched: true,
    accent: (c, at) => { toneHit(c, at, { freq: 1900, freqEnd: 1650, gain: 1, dur: 0.07 }); noiseHit(c, at, { freq: 3000, q: 1, gain: 0.3, dur: 0.01 }); },
    beat: (c, at) => { toneHit(c, at, { freq: 1350, freqEnd: 1200, gain: 0.85, dur: 0.07 }); noiseHit(c, at, { freq: 2500, q: 1, gain: 0.25, dur: 0.01 }); },
    soft: (c, at) => toneHit(c, at, { freq: 1350, freqEnd: 1200, gain: 0.35, dur: 0.045 }) },
  { id: 'claves', level: 0.34, label: 'Clave', hint: 'duas varetas de madeira batendo', pitched: true,
    accent: (c, at) => toneHit(c, at, { freq: 2900, freqEnd: 2700, gain: 1, dur: 0.1 }),
    beat: (c, at) => toneHit(c, at, { freq: 2450, freqEnd: 2300, gain: 0.85, dur: 0.09 }),
    soft: (c, at) => toneHit(c, at, { freq: 2450, freqEnd: 2300, gain: 0.35, dur: 0.05 }) },
  { id: 'cowbell', level: 0.4, label: 'Sino (cowbell)', hint: 'sino de metal, bom para ritmos latinos e populares', pitched: true,
    accent: (c, at) => { toneHit(c, at, { freq: 587, type: 'square', gain: 0.5, dur: 0.22 }); toneHit(c, at, { freq: 845, type: 'square', gain: 0.5, dur: 0.22 }); },
    beat: (c, at) => { toneHit(c, at, { freq: 587, type: 'square', gain: 0.32, dur: 0.12 }); toneHit(c, at, { freq: 845, type: 'square', gain: 0.32, dur: 0.12 }); },
    soft: (c, at) => toneHit(c, at, { freq: 845, type: 'square', gain: 0.12, dur: 0.06 }) },
  { id: 'triangle', level: 0.3, label: 'Triângulo', hint: 'metal agudo que soa e vai sumindo; o 1º tempo ressoa mais', pitched: true,
    accent: (c, at) => [4300, 6400, 9100].forEach((f, i) => toneHit(c, at, { freq: f, gain: 0.55 / (i + 1) + 0.15, dur: 0.5 })),
    beat: (c, at) => [4300, 6400, 9100].forEach((f, i) => toneHit(c, at, { freq: f, gain: 0.4 / (i + 1) + 0.1, dur: 0.22 })),
    soft: (c, at) => toneHit(c, at, { freq: 6400, gain: 0.15, dur: 0.08 }) },
  { id: 'shaker', level: 0.6, label: 'Ovinho (shaker)', hint: 'chocalho suave, parece o pandeiro baixinho',
    accent: (c, at) => noiseHit(c, at, { freq: 5200, q: 0.5, gain: 1, attack: 0.012, dur: 0.11 }),
    beat: (c, at) => noiseHit(c, at, { freq: 5800, q: 0.5, gain: 0.6, attack: 0.01, dur: 0.08 }),
    soft: (c, at) => noiseHit(c, at, { freq: 6200, q: 0.5, gain: 0.25, attack: 0.008, dur: 0.05 }) },
];
let clickSound = load('pref.clickSound', 'click');
if (!CLICK_SOUNDS.some((x) => x.id === clickSound)) clickSound = 'click';
export const getClickSound = () => clickSound;
export function setClickSound(id) {
  if (!CLICK_SOUNDS.some((x) => x.id === id)) return;
  clickSound = id;
  save('pref.clickSound', id);
}

// accent: primeiro tempo do compasso (mais forte). soft: subdivisão entre os tempos (mais fraca).
export function scheduleClick(at, accent = false, soft = false, sound = clickSound) {
  const c = getCtx();
  // se o relógio de áudio ainda estava acordando (ou a página engasgou) e a hora já passou, toca agora em vez de ficar mudo:
  // um envelope inteiro no passado não soa
  const when = Math.max(at, c.currentTime + 0.005);
  const set = CLICK_SOUNDS.find((x) => x.id === sound) ?? CLICK_SOUNDS[0];
  hitScale = set.level ?? 1;
  set[soft ? 'soft' : accent ? 'accent' : 'beat'](c, when);
}

// Mantém a saída de áudio acordada (fones sem fio e placas de som dormem quando nada toca e "engolem" o começo do próximo
// som — era o 1º clique da contagem sumindo às vezes). Um ruído inaudível (cerca de −76 dB) toca desde o primeiro toque na tela.
let keepAlive = null;
export function primeAudio() {
  const c = getCtx();
  if (keepAlive?.ctx === c) return;
  const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 1.5e-4;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(c.destination);
  src.start();
  keepAlive = { ctx: c, src };
}

export function scheduleBeat(at) {
  const vol = getVolume('click');
  if (vol <= 0) return;
  voice(660, at, 0.09, { type: 'sine', gain: Math.min(1, 0.4 * (vol / 0.6)) }); // 60% = volume de sempre
}

export function feedbackTick() {
  const c = getCtx();
  voice(880, c.currentTime, 0.06, { type: 'sine', gain: 0.15 });
}

// ---- Agenda ----------------------------------------------------------------------------------
// Uma música inteira são centenas de nós de áudio. Em vez de criar todos ao dar play, cada som entra na fila com a sua hora e só
// é criado alguns segundos antes. A folga é grande de propósito: o navegador atrasa os timers quando a aba vai para o fundo.
const AHEAD = 4;
let queue = [];
let fired = []; // já criados, mas que ainda podem ser refeitos se o andamento mudar
let pumpTimer = 0;
function pump() {
  const now = getCtx().currentTime;
  const until = now + AHEAD;
  let n = 0;
  while (n < queue.length && queue[n].at <= until) n++;
  const due = queue.splice(0, n);
  for (const it of due) it.run(it.at, it.dur);
  fired = [...fired.filter((it) => it.at > now - 1), ...due];
  if (!queue.length) { clearInterval(pumpTimer); pumpTimer = 0; }
}
/**
 * Enfileira sons: [{ at (segundos do AudioContext), dur, voice (voz do violino, se for uma), run(at, dur) }].
 * stopAll() esvazia a fila; retime() muda o andamento do que falta.
 */
export function enqueue(items) {
  queue = [...queue, ...items].sort((a, b) => a.at - b.at); // em ordem: cada nota de violino precisa conhecer a anterior
  if (!pumpTimer) pumpTimer = setInterval(pump, 200);
  pump();
}

/**
 * Muda o andamento da música enfileirada sem parar: a partir de `at`, todo intervalo passa a durar `ratio` vezes o que durava.
 * A nota de violino que está soando não é atacada de novo, só ganha um fim novo; o que ainda não começou é refeito.
 */
export function retime(at, ratio) {
  const map = (t) => at + (t - at) * ratio;
  const after = new Map(); // voz → início da nota que está soando: só as seguintes são refeitas
  const cancel = (nodes) => { for (const o of nodes) { try { o.stop(at); } catch { /* já parou */ } } };
  for (const [key, notes] of history) {
    const isOn = (n) => (n.xfade?.at ?? n.t0) <= at;
    const cur = notes.findLast(isOn);
    after.set(key, cur ? cur.start : -Infinity);
    for (const n of notes) if (!isOn(n)) cancel(n.arc === cur?.arc || !n.arc.lfo ? n.srcs : [...n.srcs, n.arc.lfo]);
    history.set(key, notes.filter(isOn));
    if (!cur) { lastVs.delete(key); continue; }
    lastVs.set(key, cur);
    if (cur.end <= at) continue; // já estava em silêncio
    const from = Math.max(at, cur.inEnd + 0.001); // nunca no meio da entrada da nota
    cur.end = Math.max(from + 0.002, map(cur.end));
    cur.g.gain.cancelScheduledValues(from); // desfaz o fim antigo e a troca com a próxima
    cur.g.gain.setTargetAtTime(0, cur.end, cur.tau);
    cur.arc.depth?.gain.cancelScheduledValues(Math.max(at, cur.t0 + 0.25));
    const stopAt = cur.end + cur.tau * 7;
    try { for (const o of cur.srcs) o.stop(stopAt); cur.arc.lfo?.stop(stopAt); } catch { /* já parou */ }
  }
  const bowed = new Set([...history.values()].flat().flatMap((n) => [...n.srcs, n.arc.lfo]));
  cancel(scheduled.filter((o) => !bowed.has(o) && startsAt.get(o) >= at)); // piano e cliques que já soam terminam sozinhos
  const redo = fired.filter((it) => (after.has(it.voice) ? it.at > after.get(it.voice) + 1e-6 : it.at >= at));
  fired = fired.filter((it) => !redo.includes(it));
  const later = [...redo, ...queue].map((it) => ({ ...it, at: Math.max(at, map(it.at)), dur: it.dur * ratio }));
  queue = [];
  enqueue(later);
}

export function stopAll() {
  queue = [];
  fired = [];
  clearInterval(pumpTimer);
  pumpTimer = 0;
  for (const o of scheduled) {
    try {
      o.stop();
    } catch {
      /* já parado */
    }
  }
  scheduled = [];
  lastVs.clear();
  history.clear();
}

/** Latência de saída estimada em ms (para compensar a leitura de batidas). */
export function outputLatencyMs() {
  const c = getCtx();
  return ((c.outputLatency || 0) + (c.baseLatency || 0)) * 1000;
}
