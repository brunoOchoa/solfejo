// Basic Pitch (Spotify, Apache 2.0): rede neural leve que ouve o áudio e diz, a cada ~12 ms, a chance de cada nota estar
// soando e de estar começando. Roda com o onnxruntime-web (o mesmo do Separar). O modelo (225 KB) vem junto com o app.
// Pós-processamento portado do basic-pitch (note_creation.py): ataques → notas, depois o "truque da melodia" para o resto.

export const BP_SR = 22050;
const HOP = 256;
const N_SAMPLES = BP_SR * 2 - HOP; // 43844 amostras por janela
const N_FRAMES = 172; // quadros por janela
const OLAP_FRAMES = 30;
const OLAP = OLAP_FRAMES * HOP; // 7680
const STEP = N_SAMPLES - OLAP; // 36164
const KEYS = 88;
const MIDI0 = 21;
export const FRAME_MS = (HOP / BP_SR) * 1000; // ~11,6 ms
const MODEL_URL = `${import.meta.env?.BASE_URL ?? '/'}models/basic-pitch/nmp.onnx`;

let sessPromise = null;
/** Acha as notas de um áudio com a rede: devolve [{ t0, t1, midi, amp }] (uma por vez). */
export async function basicPitchNotes(model, mono, sr, opts = {}) {
  const x = to22k(mono, sr);
  const { note, onset, frames } = await runBasicPitch(model, x, opts);
  return monophonic(notesFromPosteriors(note, onset, frames, opts.post));
}

/** Carrega o modelo uma vez. ortLoader: () => Promise<ort>. */
export function loadBasicPitch(ortLoader) {
  sessPromise ??= (async () => {
    const ort = await ortLoader();
    const bytes = new Uint8Array(await (await fetch(MODEL_URL)).arrayBuffer());
    const sess = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return { ort, sess };
  })().catch((e) => { sessPromise = null; throw e; });
  return sessPromise;
}

/**
 * Roda a rede no áudio inteiro (mono, 22 050 Hz), em janelas de 2 s com sobreposição, e junta as saídas.
 * Devolve { note, onset (Float32Array quadros × 88), frames }.
 */
export async function runBasicPitch({ ort, sess }, audio, { onProgress, yieldFn } = {}) {
  const padded = new Float32Array(audio.length + OLAP / 2);
  padded.set(audio, OLAP / 2);
  const windows = Math.max(1, Math.ceil(padded.length / STEP));
  const keep = N_FRAMES - OLAP_FRAMES; // de cada janela fica o miolo (tira 15 quadros de cada ponta)
  const note = new Float32Array(windows * keep * KEYS);
  const onset = new Float32Array(windows * keep * KEYS);
  const names = sess.outputNames;
  const pick = (k) => names.find((n) => n.endsWith(`:${k}`));
  const nNote = pick(1); const nOnset = pick(2); // contorno :0, nota :1, ataque :2
  const inName = sess.inputNames[0];
  const buf = new Float32Array(N_SAMPLES);
  for (let w = 0; w < windows; w++) {
    buf.fill(0);
    const a = w * STEP;
    buf.set(padded.subarray(a, Math.min(padded.length, a + N_SAMPLES)));
    const out = await sess.run({ [inName]: new ort.Tensor('float32', buf, [1, N_SAMPLES, 1]) });
    const nd = out[nNote].data; const od = out[nOnset].data;
    const from = (OLAP_FRAMES / 2) * KEYS;
    note.set(nd.subarray(from, from + keep * KEYS), w * keep * KEYS);
    onset.set(od.subarray(from, from + keep * KEYS), w * keep * KEYS);
    onProgress?.((w + 1) / windows);
    if (yieldFn) await yieldFn();
  }
  const frames = Math.min(windows * keep, Math.max(1, Math.floor(audio.length / HOP)));
  return { note: note.subarray(0, frames * KEYS), onset: onset.subarray(0, frames * KEYS), frames };
}

/**
 * Notas a partir das saídas da rede (porte do note_creation.py do basic-pitch). Devolve [{ t0, t1 (ms), midi, amp }].
 * onsetThresh/frameThresh: confiança mínima de ataque e de nota soando; minFrames: duração mínima (11 ≈ 128 ms).
 * Os limiares são mais altos que os do basic-pitch (0,5/0,3) e sem ataques inferidos: medido na régua (scripts/transEval.mjs),
 * assim o vibrato largo do violino não quebra uma nota longa em várias e o acompanhamento vazado entra menos.
 */
export function notesFromPosteriors(note, onset, frames, { onsetThresh = 0.6, frameThresh = 0.5, minFrames = 11, energyTol = 11, inferOnsets = false, melodia = true } = {}) {
  const at = (i, f) => i * KEYS + f;
  const on = Float32Array.from(onset);
  if (inferOnsets) {
    // ataques que a rede não marcou mas aparecem como subida brusca da nota
    const diff = new Float32Array(frames * KEYS);
    let maxDiff = 0; let maxOn = 0;
    for (let i = 0; i < frames * KEYS; i++) if (on[i] > maxOn) maxOn = on[i];
    for (let i = 2; i < frames; i++) for (let f = 0; f < KEYS; f++) {
      const d = Math.max(0, Math.min(note[at(i, f)] - note[at(i - 1, f)], note[at(i, f)] - note[at(i - 2, f)]));
      diff[at(i, f)] = d; if (d > maxDiff) maxDiff = d;
    }
    if (maxDiff > 0) for (let i = 0; i < frames * KEYS; i++) on[i] = Math.max(on[i], (diff[i] * maxOn) / maxDiff);
  }
  const remaining = Float32Array.from(note);
  const events = [];
  // picos de ataque (máximo local no tempo) acima do limiar, do fim para o começo
  const peaks = [];
  for (let i = 1; i < frames - 1; i++) for (let f = 0; f < KEYS; f++) {
    const v = on[at(i, f)];
    if (v >= onsetThresh && v > on[at(i - 1, f)] && v > on[at(i + 1, f)]) peaks.push([i, f]);
  }
  peaks.sort((x, y) => y[0] - x[0]);
  const clearNb = (s, e, f) => { for (let i = s; i < e; i++) { remaining[at(i, f)] = 0; if (f > 0) remaining[at(i, f - 1)] = 0; if (f < KEYS - 1) remaining[at(i, f + 1)] = 0; } };
  for (const [t, f] of peaks) {
    if (t >= frames - 1) continue;
    let i = t + 1; let k = 0;
    while (i < frames - 1 && k < energyTol) { if (remaining[at(i, f)] < frameThresh) k++; else k = 0; i++; }
    i -= k;
    if (i - t <= minFrames) continue;
    clearNb(t, i, f);
    let amp = 0; for (let j = t; j < i; j++) amp += note[at(j, f)];
    events.push({ s: t, e: i, f, amp: amp / (i - t) });
  }
  if (melodia) {
    // o que ainda tem energia forte e não começou num ataque: cresce a partir do ponto mais forte
    for (;;) {
      let best = -1; let bv = frameThresh;
      for (let i = 0; i < frames * KEYS; i++) if (remaining[i] > bv) { bv = remaining[i]; best = i; }
      if (best < 0) break;
      const iMid = Math.floor(best / KEYS); const f = best % KEYS;
      remaining[best] = 0;
      let i = iMid + 1; let k = 0;
      while (i < frames - 1 && k < energyTol) { if (remaining[at(i, f)] < frameThresh) k++; else k = 0; remaining[at(i, f)] = 0; if (f > 0) remaining[at(i, f - 1)] = 0; if (f < KEYS - 1) remaining[at(i, f + 1)] = 0; i++; }
      const iEnd = i - 1 - k;
      i = iMid - 1; k = 0;
      while (i > 0 && k < energyTol) { if (remaining[at(i, f)] < frameThresh) k++; else k = 0; remaining[at(i, f)] = 0; if (f > 0) remaining[at(i, f - 1)] = 0; if (f < KEYS - 1) remaining[at(i, f + 1)] = 0; i--; }
      const iStart = i + 1 + k;
      if (iEnd - iStart <= minFrames) continue;
      let amp = 0; for (let j = iStart; j < iEnd; j++) amp += note[at(j, f)];
      events.push({ s: iStart, e: iEnd, f, amp: amp / (iEnd - iStart) });
    }
  }
  return events.map((ev) => ({ t0: ev.s * FRAME_MS, t1: ev.e * FRAME_MS, midi: ev.f + MIDI0, amp: ev.amp })).sort((a, b) => a.t0 - b.t0);
}

/**
 * Uma nota por vez (melodia): onde duas notas se sobrepõem, fica a mais forte (empate: a mais aguda, que costuma ser a melodia);
 * a anterior termina quando a seguinte começa.
 */
export function monophonic(notes, { minMs = 90 } = {}) {
  const sorted = [...notes].sort((a, b) => a.t0 - b.t0 || b.amp - a.amp);
  const out = [];
  for (const n of sorted) {
    const prev = out[out.length - 1];
    if (!prev || n.t0 >= prev.t1 - 30) { if (prev && prev.t1 > n.t0) prev.t1 = n.t0; out.push({ ...n }); continue; }
    // sobreposição: quem ganha?
    const score = (x) => x.amp * Math.min(1, (x.t1 - x.t0) / 400);
    const nWins = score(n) > score(prev) * 1.1 || (Math.abs(score(n) - score(prev)) <= score(prev) * 0.1 && n.midi > prev.midi);
    if (nWins) {
      if (n.t0 - prev.t0 >= minMs) { prev.t1 = n.t0; out.push({ ...n }); } else { out[out.length - 1] = { ...n, t0: prev.t0 }; }
    } else if (n.t1 > prev.t1 && n.t1 - prev.t1 >= minMs) {
      out.push({ ...n, t0: prev.t1 }); // o que sobra depois da vencedora
    }
  }
  return out.filter((x) => x.t1 - x.t0 >= minMs);
}

/** Reamostra para 22 050 Hz (interpolação linear com média simples antes, para não dobrar agudos). */
export function to22k(x, sr) {
  if (sr === BP_SR) return x;
  const ratio = sr / BP_SR;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  const w = Math.max(1, Math.round(ratio));
  for (let i = 0; i < n; i++) {
    const c = i * ratio;
    const a = Math.floor(c);
    let s = 0; let k = 0;
    for (let j = a - (w >> 1); j <= a + (w >> 1); j++) if (j >= 0 && j < x.length) { s += x[j]; k++; }
    out[i] = k ? s / k : 0;
  }
  return out;
}
