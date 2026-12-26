// Arcadas: agrupa as notas em golpes de arco e propõe, para cada um, a direção (⊓ para baixo, V para cima) e o trecho do arco.
// Posição no arco: 0 = talão, 1 = ponta. Para baixo o contato anda do talão para a ponta; para cima, volta.
// A direção vem das marcas da partitura quando existem; o resto é regra comum de estudo (sugestão, não verdade única):
//  - o primeiro tempo do compasso pede arco para baixo e a anacruse, para cima; depois as arcadas se alternam;
//  - nota mais longa gasta mais arco: mínima ou mais = arco inteiro, semínima = meio, colcheia = um quarto, menos = pouco arco.
const EPS = 1e-6;
const REST = 0.5; // pausa (em tempos) que dá para tirar o arco da corda e recolocar
const lengthFor = (beats) => (beats >= 2 - EPS ? 0.95 : beats >= 1.5 - EPS ? 0.75 : beats >= 1 - EPS ? 0.5 : beats >= 0.5 - EPS ? 0.26 : 0.13);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * events: linha do tempo da música (songs.js). barBeats: tempos por compasso.
 * Devolve { strokes, strokeOf, written }: strokes[i] = { notes: [idx], start, beats, down, from, to, retake }; strokeOf: idx → i;
 * written: a partitura traz marcas de arco (senão tudo é sugestão).
 */
export function planBowing(events, barBeats) {
  const strokes = [];
  const strokeOf = new Map();
  for (const e of events) {
    if (e.rest) continue;
    let s = strokes[strokes.length - 1];
    if (e.legato && s) { s.notes.push(e.idx); s.beats = e.startBeat + e.beats - s.start; } else {
      s = { notes: [e.idx], start: e.startBeat, beats: e.beats, mark: e.bow ?? null };
      strokes.push(s);
    }
    strokeOf.set(e.idx, strokes.length - 1);
  }
  const written = strokes.some((s) => s.mark);
  const gapBefore = (i) => (i ? strokes[i].start - strokes[i - 1].start - strokes[i - 1].beats : Infinity);
  const onBar = (s) => { const r = s.start % barBeats; return r < EPS || barBeats - r < EPS; };
  // começo de frase: escolhe a direção que faz o próximo primeiro tempo cair para baixo
  const phraseDown = (i) => {
    let k = i;
    while (k < strokes.length && !onBar(strokes[k]) && k - i < 8 && (k === i || gapBefore(k) < REST)) k++;
    return k >= strokes.length || !onBar(strokes[k]) ? true : (k - i) % 2 === 0;
  };
  strokes.forEach((s, i) => {
    if (s.mark) s.down = s.mark === 'd';
    else if (i === 0 || (!written && gapBefore(i) >= REST - EPS)) s.down = phraseDown(i);
    else s.down = !strokes[i - 1].down;
  });

  let p = 0;
  strokes.forEach((s, i) => {
    const q = lengthFor(s.beats);
    const dir = s.down ? 1 : -1;
    const room = () => (s.down ? 1 - p : p);
    const free = gapBefore(i) >= REST - EPS;
    const same = i > 0 && strokes[i - 1].down === s.down;
    s.retake = false;
    if (free || (same && room() < q * 0.6)) { // recoloca o arco: golpe grande sai do começo, pequeno fica no meio
      s.retake = i > 0;
      p = clamp(0.5 - (dir * q) / 2, 0.02, 0.98);
    }
    let len = Math.min(q, room());
    const next = strokes[i + 1];
    if (next && gapBefore(i + 1) < REST - EPS) {
      const need = lengthFor(next.beats) * 0.8;
      const used = s.down ? p + len : 1 - (p - len); // quanto já andou no sentido deste golpe
      // o próximo volta: precisa ter arco para gastar (nota curta depois de longa anda mais, como no exercício "3 + 1")
      if (next.down !== s.down && used < need) len = Math.min(room(), len + need - used);
      // o próximo segue no mesmo sentido: guarda um pouco de arco para ele
      if (next.down === s.down && 1 - used < need) len = Math.max(Math.min(len, 0.1), len - (need - (1 - used)));
    }
    s.from = p;
    s.to = clamp(p + dir * len, 0, 1);
    p = s.to;
  });
  return { strokes, strokeOf, written };
}

/** Texto do golpe: { dir, amount, zone }. */
export function describeStroke(s) {
  const len = Math.abs(s.to - s.from);
  const mid = (s.from + s.to) / 2;
  const where = mid < 0.4 ? 0 : mid > 0.6 ? 2 : 1;
  const amount = len >= 0.8 ? 'arco inteiro' : len >= 0.62 ? 'quase todo o arco' : len >= 0.4 ? 'meio arco' : len >= 0.2 ? 'um quarto do arco' : 'pouco arco';
  const zone = len >= 0.8 ? 'do talão à ponta' : len >= 0.4 ? ['metade do talão', 'no meio', 'metade da ponta'][where] : ['perto do talão', 'no meio', 'perto da ponta'][where];
  return { dir: s.down ? 'para baixo' : 'para cima', amount, zone };
}

/** Onde o arco está quando já passou a fração `u` (0–1) do golpe. */
export const bowAt = (s, u) => s.from + (s.to - s.from) * clamp(u, 0, 1);
