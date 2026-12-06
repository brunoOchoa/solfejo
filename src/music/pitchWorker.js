// Worker: muda tom/velocidade de um canal de áudio fora da tela principal.
import { pitchShift } from './pitchShift.js';

self.onmessage = async (e) => {
  const { id, data, shift, speed } = e.data;
  try {
    const out = await pitchShift(data, shift, { speed, yieldFn: async () => {}, onProgress: (p) => self.postMessage({ id, progress: p }) });
    self.postMessage({ id, out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
