// Posição das notas pelo tempo, como numa partitura de verdade: a distância entre duas notas é proporcional à duração delas.
// `starts`: início de cada nota dentro do compasso (em qualquer unidade); `total`: duração do compasso na mesma unidade;
// `room`: largura útil (do início das notas até a barra final). Se alguma nota ficar apertada demais, usa a centralização simples.
const PAD = 12; // folga entre a barra e a primeira cabeça
const MIN_GAP = 21; // menor distância aceitável entre duas notas seguidas
const HEAD = 29; // largura medida de uma cabeça com a sua folga

export function placeByTime(notes, starts, total, room) {
  const tcs = notes.map((n) => n.getTickContext());
  if (!tcs.length) return;
  const usable = room - 2 * PAD;
  const xs = starts.map((t) => PAD + (t / total) * usable);
  const tight = xs.some((x, i) => i > 0 && x - xs[i - 1] < MIN_GAP);
  if (!tight) {
    tcs.forEach((tc, i) => tc.setX(xs[i]));
    return;
  }
  // apertado (muitas notas curtas): mantém a distribuição do VexFlow e só centraliza o conjunto
  const left = tcs[0].getX();
  const span = tcs[tcs.length - 1].getX() + HEAD - left;
  tcs.forEach((tc) => tc.setX(tc.getX() + (room - span) / 2 - left));
}
