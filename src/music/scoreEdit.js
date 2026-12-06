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
/** Duração maior: toma o espaço da pausa que vem logo depois (se houver o bastante). */
export function longer(grid, idx) {
  const f = at(grid, idx);
  if (!f) return null;
  const k = VALID.indexOf(f.it.slots);
  if (k < 0 || k >= VALID.length - 1) return null;
  const next = grid[f.b][f.i + 1];
  if (!next || next.midi != null) return null;
  // a pausa vizinha pode ter várias partes: junta todas as pausas seguidas do compasso
  let room = 0;
  let j = f.i + 1;
  while (j < grid[f.b].length && grid[f.b][j].midi == null) { room += grid[f.b][j].slots; j++; }
  const want = VALID.find((v) => v > f.it.slots && v - f.it.slots <= room);
  if (!want) return null;
  const s = startSlot(grid, idx);
  const g = clone(grid);
  const take = want - f.it.slots;
  g[f.b][f.i].slots = want;
  g[f.b].splice(f.i + 1, j - f.i - 1, { midi: null, slots: room - take });
  g[f.b] = g[f.b].filter((it) => it.slots > 0);
  return done(g, s);
}
/** Acrescenta um compasso de pausa no fim. */
export function addBar(grid, barSlots) {
  return normalize([...clone(grid), [{ midi: null, slots: barSlots }]]);
}
/** Tira o último compasso (se sobrar mais de um). */
export function removeLastBar(grid) {
  return grid.length > 1 ? clone(grid).slice(0, -1) : grid;
}
