// Tonalidade escolhida pela TÔNICA (Sol + menor natural = Sol menor natural), e não pela armadura.
// A armadura (quantos sustenidos ou bemóis) é calculada a partir da tônica e do tipo de escala.

import { noteName, midiOf } from './theory.js';
import { SCALE_TYPES, tonicFor } from './scales.js';

const TABLES = {};
/** por tipo de escala: classe de altura (0 = Dó … 11 = Si) da tônica → armadura (+ sustenidos, − bemóis) até 5 alterações, e → nome */
function table(type) {
  return (TABLES[type] ??= (() => {
    const keys = {};
    const names = {};
    for (let n = -5; n <= 5; n++) {
      const t = tonicFor(n, type);
      const pc = midiOf(t) % 12;
      keys[pc] = n;
      names[pc] = noteName(t);
    }
    return { keys, names };
  })());
}
const keysFor = (type) => table(SCALE_TYPES[type] ? type : 'major').keys;
const namesFor = (type) => table(type).names;

/** Armadura da escala com essa tônica (pc) e tipo, ou null se passar de 5 alterações. */
export const keyNFor = (pc, type) => keysFor(type)[pc] ?? null;

/** Opções do seletor de tonalidade para o tipo de escala: [['0', 'Dó'], …] na ordem das notas. */
export const tonicOptions = (type) => Object.keys(keysFor(type)).map(Number).sort((a, b) => a - b)
  .map((pc) => [String(pc), namesFor(type)[pc]]);

/** Tônica válida para o tipo: a própria, ou a vizinha (meio tom acima, depois abaixo) quando a escala passaria de 5 alterações. */
export function resolveTonic(pc, type) {
  const k = keysFor(type);
  for (const d of [0, 1, -1, 2, -2]) {
    const p = (((pc + d) % 12) + 12) % 12;
    if (k[p] != null) return p;
  }
  return 0;
}

/**
 * Configurações antigas guardavam a armadura (cfg.key). Converte para a tônica (cfg.tonic) mantendo a escala que o aluno via.
 * Retorna true se mudou alguma coisa (para gravar).
 */
export function migrateTonic(cfg) {
  if (cfg.tonic !== undefined) return false;
  if (cfg.key === 'auto') { cfg.tonic = 'auto'; return true; }
  const n = Number(cfg.key) || 0;
  const keys = keysFor(cfg.type);
  const pc = Object.keys(keys).map(Number).find((p) => keys[p] === n);
  cfg.tonic = String(pc ?? 0);
  return true;
}

/** Armadura a usar no exercício: da tônica escolhida, ou sorteada (até cfg.maxAcc alterações). */
export function pickKeyN(cfg, rand = Math.random) {
  if (cfg.tonic === 'auto') return cfg.maxAcc ? Math.floor(rand() * (2 * cfg.maxAcc + 1)) - cfg.maxAcc : 0;
  return keyNFor(resolveTonic(Number(cfg.tonic) || 0, cfg.type), cfg.type);
}
