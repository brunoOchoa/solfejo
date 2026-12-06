// Separações guardadas no aparelho (IndexedDB): só as trilhas com som, em 16 bits para ocupar metade do espaço.
const DB = 'solfejo-separar';
const STORE = 'sep';

export function toInt16(f) {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 32768 : v * 32767; }
  return o;
}
export function fromInt16(a) {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = a[i] < 0 ? a[i] / 32768 : a[i] / 32767;
  return o;
}
export const sepKey = (file, model, secs) => `${file.name}|${file.size}|${file.lastModified}|${model}|${secs}`;

function open() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'key' });
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
const run = async (mode, fn) => {
  const db = await open();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE, mode);
      const rq = fn(tx.objectStore(STORE));
      tx.oncomplete = () => res(rq?.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  } finally { db.close(); }
};

/** stems: { nome: { left, right } } (Float32). Guarda só as trilhas dadas. */
export async function saveSeparation({ key, name, model, secs, sr, stems, tone }) {
  const out = {};
  let bytes = 0;
  for (const [n, s] of Object.entries(stems)) { out[n] = { left: toInt16(s.left), right: toInt16(s.right) }; bytes += s.left.length * 4; }
  await run('readwrite', (st) => st.put({ key, name, model, secs, sr, stems: out, bytes, savedAt: Date.now(), tone: tone ?? null }));
}
export async function listSeparations() {
  const all = await run('readonly', (st) => st.getAll());
  return (all || []).map(({ key, name, model, secs, bytes, savedAt }) => ({ key, name, model, secs, bytes, savedAt })).sort((a, b) => b.savedAt - a.savedAt);
}
export async function getSeparation(key) {
  const r = await run('readonly', (st) => st.get(key));
  if (!r) return null;
  const stems = {};
  for (const [n, s] of Object.entries(r.stems)) stems[n] = { left: fromInt16(s.left), right: fromInt16(s.right) };
  return { ...r, stems };
}
export const deleteSeparation = (key) => run('readwrite', (st) => st.delete(key));
export const clearSeparations = () => run('readwrite', (st) => st.clear());
