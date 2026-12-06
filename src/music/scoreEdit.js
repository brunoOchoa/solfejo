// Edição da partitura escrita: a grade são compassos de itens { midi | null (pausa), slots } (1 slot = colcheia).
// Cada função devolve { grid, idx } (idx = item que fica selecionado) ou null se a edição não for possível.
const VALID = [1, 2, 3, 4, 6, 8]; // durações permitidas, em colcheias
const splitSlots = (n) => { const out = []; for (const v of [...VALID].reverse()) while (n >= v) { out.push(v); n -= v; } return out; };

const flat = (grid) => grid.flatMap((bar, b) => bar.map((it, i) => ({ b, i, it })));
/** Colcheia (a partir do começo) em que o item idx começa. */
export function startSlot(grid, idx) {
  let s = 0;
  const f = flat(grid);
  for (let k = 0; k < idx && k < f.length; k++) s += f[k].it.slots;
  return s;
}
/** Índice do item que cobre a colcheia `slot`. */
export function idxAtSlot(grid, slot) {
  let s = 0;
  const f = flat(grid);
  for (let k = 0; k < f.length; k++) { if (slot < s + f[k].it.slots) return k; s += f[k].it.slots; }
  return Math.max(0, f.length - 1);
}
const clone = (grid) => grid.map((bar) => bar.map((it) => ({ ...it })));
/** Junta pausas vizinhas de cada compasso e as reparte em durações válidas. */
export function normalize(grid) {
  return grid.map((bar) => {
    const out = [];
    let rest = 0;
    const flush = () => { if (rest) splitSlots(rest).forEach((n) => out.push({ midi: null, slots: n })); rest = 0; };
    bar.forEach((it) => { if (it.midi == null) rest += it.slots; else { flush(); out.push(it); } });
    flush();
    return out;
  });
}
const done = (grid, slot) => { const g = normalize(grid); return { grid: g, idx: idxAtSlot(g, slot) }; };
const at = (grid, idx) => { const f = flat(grid)[idx]; return f ?? null; };

/** Sobe/desce a nota em semitons (12 = oitava). Pausa: nada a fazer. */
export function shiftPitch(grid, idx, semis) {
  const f = at(grid, idx);
  if (!f || f.it.midi == null) return null;
  const g = clone(grid);
  const m = f.it.midi + semis;
  if (m < 36 || m > 108) return null;
  g[f.b][f.i].midi = m;
  return { grid: g, idx };
}
/** Nota vira pausa. */
export function toRest(grid, idx) {
  const f = at(grid, idx);
  if (!f || f.it.midi == null) return null;
  const s = startSlot(grid, idx);
  const g = clone(grid);
  g[f.b][f.i].midi = null;
  return done(g, s);
}
/** Pausa vira nota (altura dada, ou a da nota anterior; Lá 4 se não houver). */
export function toNote(grid, idx, midi = null) {
  const f = at(grid, idx);
  if (!f || f.it.midi != null) return null;
  const all = flat(grid);
  let m = midi;
  for (let k = idx - 1; m == null && k >= 0; k--) if (all[k].it.midi != null) m = all[k].it.midi;
  const g = clone(grid);
  g[f.b][f.i].midi = m ?? 69;
  return { grid: g, idx };
}
/** Duração menor: o que sobra vira pausa depois da nota. */
export function shorter(grid, idx) {
  const f = at(grid, idx);
  if (!f) return null;
  const k = VALID.indexOf(f.it.slots);
  if (k <= 0) return null;
  const s = startSlot(grid, idx);
  const g = clone(grid);
  const left = f.it.slots - VALID[k - 1];
  g[f.b][f.i].slots = VALID[k - 1];
  g[f.b].splice(f.i + 1, 0, { midi: null, slots: left });
  return done(g, s);
}
/**
 * Duração maior: toma o espaço que vem logo depois no compasso. Pausas vêm primeiro; se o compasso não tiver pausa suficiente,
 * a nota toma também o lugar das notas seguintes (o que sobrar de uma nota cortada vira pausa).
 */
export function longer(grid, idx) {
  const f = at(grid, idx);
  if (!f) return null;
  const k = VALID.indexOf(f.it.slots);
  if (k < 0 || k >= VALID.length - 1) return null;
  const bar = grid[f.b];
  const after = bar.slice(f.i + 1);
  const restRoom = (() => { let r = 0; for (const it of after) { if (it.midi != null) break; r += it.slots; } return r; })();
  const allRoom = after.reduce((n, it) => n + it.slots, 0);
  const fits = (room) => VALID.find((v) => v > f.it.slots && v - f.it.slots <= room);
  const want = fits(restRoom) ?? fits(allRoom); // com pausa suficiente, só ela; senão, também as notas seguintes
  if (!want) return null;
  let need = want - f.it.slots;
  const s = startSlot(grid, idx);
  const g = clone(grid);
  g[f.b][f.i].slots = want;
  let j = f.i + 1;
  while (need > 0 && j < g[f.b].length) {
    const it = g[f.b][j];
    if (it.slots <= need) { need -= it.slots; g[f.b].splice(j, 1); } else {
      const left = it.slots - need;
      g[f.b][j] = { midi: null, slots: left }; // o resto da nota cortada vira pausa
      need = 0;
    }
  }
  return done(g, s);
}
/** Leva a nota para o começo do compasso seguinte (cria o compasso se for o último); no lugar dela fica uma pausa. */
export function moveToNextBar(grid, idx, barSlots) {
  const f = at(grid, idx);
  if (!f || f.it.midi == null) return null;
  const g = clone(grid);
  const note = { ...g[f.b][f.i] };
  g[f.b][f.i] = { midi: null, slots: note.slots };
  if (f.b === g.length - 1) g.push([{ midi: null, slots: barSlots }]);
  const nb = g[f.b + 1];
  let need = note.slots;
  while (need > 0 && nb.length) {
    const it = nb[0];
    if (it.slots <= need) { need -= it.slots; nb.shift(); } else { nb[0] = { midi: null, slots: it.slots - need }; need = 0; }
  }
  nb.unshift(note);
  const n = normalize(g);
  // posição do item movido: o primeiro item do compasso seguinte
  let k = 0;
  for (let b = 0; b <= f.b; b++) k += n[b].length;
  return { grid: n, idx: k };
}
/** Acrescenta um compasso de pausa no fim. */
export function addBar(grid, barSlots) {
  return normalize([...clone(grid), [{ midi: null, slots: barSlots }]]);
}
/** Tira o último compasso (se sobrar mais de um). */
export function removeLastBar(grid) {
  return grid.length > 1 ? clone(grid).slice(0, -1) : grid;
}
