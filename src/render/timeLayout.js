// Posição das notas pelo tempo, como numa partitura de verdade: a distância entre duas notas é proporcional à duração delas.
// `starts`: início de cada nota dentro do compasso (em qualquer unidade); `total`: duração do compasso na mesma unidade;
// `room`: largura útil (do início das notas até a barra final). Se alguma nota ficar apertada demais, usa a centralização simples.
const PAD = 12; // folga entre a barra e a primeira cabeça
const MIN_GAP = 21; // menor distância entre duas notas seguidas (sem nomes); com nomes a pauta pede mais (minGap)
const HEAD = 29; // largura medida de uma cabeça com a sua folga

export function placeByTime(notes, starts, total, room, { minGap = MIN_GAP } = {}) {
  const tcs = notes.map((n) => n.getTickContext());
  if (!tcs.length) return;
  const usable = room - 2 * PAD;
  let xs = starts.map((t) => PAD + (t / total) * usable);
  // notas curtas muito juntas: afasta só o necessário (as seguintes empurram-se) e, se faltar largura, comprime tudo por igual
  for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + minGap);
  const last = xs[xs.length - 1] + HEAD - 6;
  if (last > room - PAD / 2) {
    const k = (room - PAD / 2 - PAD - (HEAD - 6)) / Math.max(1, xs[xs.length - 1] - PAD);
    if (k > 0 && k < 1) xs = xs.map((x) => PAD + (x - PAD) * k);
  }
  tcs.forEach((tc, i) => tc.setX(xs[i]));
}
