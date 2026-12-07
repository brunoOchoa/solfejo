// Reavaliação da tomada (Fase 3): no fim de "Tocar junto", a rede Basic Pitch ouve a gravação inteira e confere cada nota.
// A captura ao vivo é rápida e acerta o tempo com precisão; a rede é mais robusta a acompanhamento vazando e a sons difíceis.
// Medido na régua (scripts/rescoreEval.mjs): ficar com a melhor das duas, nota a nota, acerta 100% nos cenários com piano vazando
// (ao vivo: 81%), sem dar crédito a nota errada nem a silêncio.
import { loadBasicPitch, runBasicPitch, notesFromPosteriors, to22k } from './basicPitch.js';
import { loadOrt } from './separate.js';
import { evaluateSong, medianShift } from './songEval.js';

/** A rede marca o ataque ~60 ms depois do detector ao vivo (régua). Só vale quando não dá para alinhar pela própria tomada. */
export const BP_LAG_MS = 60;

/**
 * take: { audio, sr, startPerf } (Mic.stopRecording). evalOpts: os mesmos de evaluateSong (events, startMs, beatMs, tolCents…).
 * live: os ataques ao vivo da mesma tomada — as notas da rede são alinhadas a eles (mesma altura, diferença mediana), para valer a
 * mesma calibração de latência mesmo que o relógio da gravação e o dos quadros ao vivo difiram um pouco.
 * Devolve a avaliação feita com as notas da rede (todas as que ela ouviu, não só a mais forte: a partitura escolhe a que importa).
 */
export async function rescoreTake(take, evalOpts, live = [], { onProgress } = {}) {
  const model = await loadBasicPitch(loadOrt);
  const yieldFn = () => new Promise((r) => setTimeout(r));
  const { note, onset, frames } = await runBasicPitch(model, to22k(take.audio, take.sr), { onProgress, yieldFn });
  const raw = notesFromPosteriors(note, onset, frames).map((n) => ({ t: take.startPerf + n.t0, midi: n.midi }));
  const shift = medianShift(live, raw) ?? -BP_LAG_MS;
  const onsets = raw.map((o) => ({ ...o, t: o.t + shift }));
  return evaluateSong({ ...evalOpts, onsets });
}
