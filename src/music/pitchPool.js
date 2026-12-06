// Roda várias mudanças de tom/velocidade ao mesmo tempo, uma por núcleo do processador (Web Workers).
// Se o navegador não criar workers, cai para a linha principal (mais lento, mas funciona).
import { pitchShift } from './pitchShift.js';

export const poolSize = () => Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));

/**
 * jobs: [{ data: Float32Array, shift, speed }]. Devolve { promise → Float32Array[] (na mesma ordem), cancel() }.
 * onProgress(0–1) é a média de todas as tarefas.
 */
export function runPitchJobs(jobs, { workers = poolSize(), onProgress } = {}) {
  let cancelled = false;
  const live = new Set();
  const results = new Array(jobs.length);
  const prog = new Float64Array(jobs.length);
  const report = () => onProgress?.(prog.reduce((a, b) => a + b, 0) / Math.max(1, jobs.length));
  let next = 0;
  const cancel = () => { cancelled = true; live.forEach((w) => w.terminate()); live.clear(); };

  async function viaMain(i) {
    const j = jobs[i];
    results[i] = await pitchShift(j.data, j.shift, { speed: j.speed, yieldFn: () => new Promise((r) => setTimeout(r)), onProgress: (p) => { prog[i] = p; report(); } });
    prog[i] = 1;
  }
  async function lane() {
    let w = null;
    try { w = new Worker(new URL('./pitchWorker.js', import.meta.url), { type: 'module' }); live.add(w); } catch { w = null; }
    while (!cancelled) {
      const i = next++;
      if (i >= jobs.length) break;
      if (!w) { await viaMain(i); continue; }
      try {
        results[i] = await new Promise((res, rej) => {
          w.onmessage = (e) => { if (e.data.progress != null) { prog[i] = e.data.progress; report(); } else if (e.data.error) rej(new Error(e.data.error)); else res(e.data.out); };
          w.onerror = (e) => rej(new Error(e.message || 'worker'));
          w.postMessage({ id: i, data: jobs[i].data, shift: jobs[i].shift, speed: jobs[i].speed });
        });
        prog[i] = 1;
      } catch (err) {
        if (cancelled) return;
        try { w.terminate(); } catch { /* já parou */ }
        live.delete(w); w = null; // este núcleo falhou: refaz na linha principal
        await viaMain(i);
      }
    }
    if (w) { w.terminate(); live.delete(w); }
  }
  const promise = Promise.all(Array.from({ length: Math.max(1, Math.min(workers, jobs.length)) }, lane)).then(() => (cancelled ? null : (report(), results)));
  return { promise, cancel };
}
