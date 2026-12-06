// Separação de instrumentos no navegador (Beta): HTDemucs (MIT) rodando com onnxruntime-web, WebGPU quando houver.
// O áudio nunca sai do aparelho; só o modelo é baixado (uma vez: fica guardado no cache do navegador).

export const SAMPLE_RATE = 44100;
export const SEG = 343980; // amostras por janela do modelo (7,8 s)
export const MODELS = {
  6: {
    label: '6 trilhas: voz, bateria, baixo, piano, guitarra e outros', short: '6 trilhas · com piano e guitarra', desc: 'Separa voz, bateria, baixo, piano, guitarra e outros (o violino fica em “outros”).', mb: 285,
    url: 'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx',
    stems: ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'],
  },
  4: {
    label: '4 trilhas: voz, bateria, baixo e outros', short: '4 trilhas · mais leve', desc: 'Separa voz, bateria, baixo e outros (piano e violino ficam juntos).', mb: 172,
    url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx',
    stems: ['drums', 'bass', 'other', 'vocals'],
  },
};
const ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.min.mjs';
const DEMUCS_URL = 'https://esm.sh/demucs-web?external=onnxruntime-web';

/** Começos das janelas que cobrem n amostras (sobreposição de 25%). */
export function windowOffsets(n, seg = SEG, overlap = 0.25) {
  const step = Math.max(1, Math.floor(seg * (1 - overlap)));
  const out = [];
  for (let o = 0; o < n; o += step) { out.push(o); if (o + seg >= n) break; }
  return out;
}

/** Volume (rms) de cada trilha e quais merecem aparecer: as que têm pelo menos `ratio` do volume da mais forte. */
export function stemLevels(result) {
  const rms = {};
  for (const [name, s] of Object.entries(result)) {
    let sum = 0;
    const n = s.left.length;
    const step = Math.max(1, Math.floor(n / 200000)); // amostragem: não precisa ler tudo
    let cnt = 0;
    for (let i = 0; i < n; i += step) { sum += s.left[i] * s.left[i] + s.right[i] * s.right[i]; cnt += 2; }
    rms[name] = Math.sqrt(sum / Math.max(1, cnt));
  }
  return rms;
}
export function visibleStems(rms, ratio = 0.06) {
  const max = Math.max(0, ...Object.values(rms));
  return Object.keys(rms).filter((k) => max > 0 && rms[k] >= max * ratio);
}

// ---- modelo: download com cache ------------------------------------------------------------------------------
async function fetchModel(url, onProgress) {
  let cache = null;
  try { cache = await caches.open('solfejo-models'); } catch { /* sem cache */ }
  const hit = cache ? await cache.match(url) : null;
  if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); onProgress?.(1, true); return b; }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download falhou (HTTP ${r.status})`);
  const total = Number(r.headers.get('content-length')) || 0;
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    onProgress?.(total ? got / total : 0, false);
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* sem espaço: segue sem guardar */ }
  return buf;
}
export async function isModelCached(kind) {
  try { return !!(await (await caches.open('solfejo-models')).match(MODELS[kind].url)); } catch { return false; }
}
export async function clearModels() { try { await caches.delete('solfejo-models'); } catch { /* nada */ } }

let ortPromise = null;
export const loadOrt = () => {
  ortPromise ??= import(/* @vite-ignore */ ORT_URL).then((ort) => {
    ort.env.wasm.numThreads = 1; // sem SharedArrayBuffer: não exige cabeçalhos especiais do servidor
    ort.env.webgpu = { powerPreference: 'high-performance' };
    return ort;
  });
  return ortPromise;
};

const engines = new Map();
/** Prepara o modelo (baixa se preciso). Devolve { kind, stems, separate(L, R, onProgress) → { nome: { left, right } } }. */
export async function loadSeparator(kind, { onDownload, onStatus } = {}) {
  if (engines.has(kind)) return engines.get(kind);
  const m = MODELS[kind];
  onStatus?.('Carregando as bibliotecas…');
  const ort = await loadOrt();
  const bytes = await fetchModel(m.url, (p, cached) => onDownload?.(p, cached));
  onStatus?.('Preparando o modelo…');
  let engine;
  if (kind === 4) {
    const lib = await import(/* @vite-ignore */ DEMUCS_URL);
    let cb = null; // a biblioteca informa o progresso pelo callback do construtor
    const p2 = new lib.DemucsProcessor({ ort, sessionOptions: { enableCpuMemArena: false, enableMemPattern: false }, onProgress: (p) => cb?.(typeof p === 'number' ? p : p.progress) });
    await p2.loadModel(bytes.buffer);
    engine = { async separate(L, R, onProgress) { cb = onProgress; try { return await p2.separate(L, R); } finally { cb = null; } } };
  } else {
    const sess = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu', 'wasm'], graphOptimizationLevel: 'all' });
    engine = { separate: (L, R, onProgress) => separateWindows(ort, sess, m.stems, L, R, onProgress) };
  }
  const out = { kind, stems: m.stems, separate: engine.separate };
  engines.set(kind, out);
  return out;
}

/** Janelas de 7,8 s com 25% de sobreposição (janela triangular); volume normalizado antes e devolvido depois. */
async function separateWindows(ort, sess, names, L, R, onProgress) {
  const n = L.length;
  const S = names.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += (L[i] + R[i]) / 2;
  mean /= n;
  let v = 0;
  for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) / 2 - mean; v += m * m; }
  const std = Math.sqrt(v / n) || 1;
  const out = names.map(() => [new Float32Array(n), new Float32Array(n)]);
  const wsum = new Float32Array(n);
  const win = new Float32Array(SEG);
  for (let i = 0; i < SEG; i++) win[i] = Math.min(i + 1, SEG - i) / (SEG / 2);
  const offs = windowOffsets(n);
  for (let k = 0; k < offs.length; k++) {
    const o = offs[k];
    const len = Math.min(SEG, n - o);
    const inp = new Float32Array(2 * SEG);
    for (let i = 0; i < len; i++) { inp[i] = (L[o + i] - mean) / std; inp[SEG + i] = (R[o + i] - mean) / std; }
    const res = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', inp, [1, 2, SEG]) });
    const y = res[sess.outputNames[0]].data; // [1, trilhas, 2, SEG]
    for (let st = 0; st < S; st++) for (let c = 0; c < 2; c++) {
      const base = (st * 2 + c) * SEG;
      const dst = out[st][c];
      for (let i = 0; i < len; i++) dst[o + i] += y[base + i] * std * win[i];
    }
    for (let i = 0; i < len; i++) wsum[o + i] += win[i];
    onProgress?.((k + 1) / offs.length);
  }
  const result = {};
  names.forEach((nm, st) => {
    for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[st][c][i] = out[st][c][i] / (wsum[i] || 1) + mean;
    result[nm] = { left: out[st][0], right: out[st][1] };
  });
  return result;
}
