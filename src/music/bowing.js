// Arcadas: agrupa as notas em golpes de arco e propõe, para cada um, a direção (⊓ para baixo, V para cima) e o trecho do arco.
// Posição no arco: 0 = talão, 1 = ponta. Para baixo o contato anda do talão para a ponta; para cima, volta.
// A direção vem das marcas da partitura quando existem; o resto é regra comum de estudo (sugestão, não verdade única):
//  - o primeiro tempo do compasso pede arco para baixo e a anacruse, para cima; depois as arcadas se alternam;
//  - nota mais longa gasta mais arco: mínima ou mais = arco inteiro, semínima = meio, colcheia = um quarto, menos = pouco arco.
const EPS = 1e-6;
const REST = 0.5; // pausa (em tempos) que dá para tirar o arco da corda e recolocar
const HURRY = 2; // nota curta que devolve o arco anda no máximo o dobro do normal: mais que isso parece um puxão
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
      const want = clamp(0.5 - (dir * q) / 2, 0.02, 0.98);
      const reach = i && free ? 0.6 * gapBefore(i) : 1; // pausa curta: não dá tempo de levar o braço longe
      p = clamp(want, p - reach, p + reach);
      if (room() < q * 0.6) p = want;
    }
    let len = Math.min(q, room());
    const next = strokes[i + 1];
    if (next && gapBefore(i + 1) < REST - EPS) {
      const need = lengthFor(next.beats) * 0.8;
      const used = s.down ? p + len : 1 - (p - len); // quanto já andou no sentido deste golpe
      // o próximo volta: precisa ter arco para gastar (nota curta depois de longa anda mais, como no exercício "3 + 1")
      if (next.down !== s.down && used < need) len = Math.min(room(), len + need - used, q * HURRY);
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

const RAMP = 0.16; // parte do golpe gasta para ganhar (e para perder) velocidade: o braço não vira de estalo
/** Onde o arco está quando já passou a fração `u` (0–1) do golpe: arranca macio, anda por igual e chega macio. */
export function bowAt(s, u) {
  const x = clamp(u, 0, 1);
  const v = 1 / (1 - RAMP);
  const k = x < RAMP ? (v * x * x) / (2 * RAMP) : x > 1 - RAMP ? 1 - (v * (1 - x) ** 2) / (2 * RAMP) : v * (x - RAMP / 2);
  return s.from + (s.to - s.from) * k;
}
const soft = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * O gesto inteiro como função contínua do tempo (em tempos da música): sem saltos entre golpes, cordas e pausas.
 * Devolve { i, down, pos, string, lift, lo, hi, dir }: string pode ser fracionária (o braço passando de uma corda à outra);
 * lift 0–1 = arco fora da corda (volta na pausa); lo/hi = trecho do golpe (do lado do talão ao da ponta); dir de −1 (cima) a 1 (baixo).
 * still: parado na nota (guiado, antes de começar): já assentado na corda e no golpe dela.
 */
export function bowPose(plan, events, beat, { still = false } = {}) {
  const { strokes, strokeOf } = plan;
  if (!strokes.length) return null;
  let i = 0;
  while (i + 1 < strokes.length && strokes[i + 1].start <= beat + EPS) i++;
  const s = strokes[i];
  const next = strokes[i + 1];
  const end = s.start + s.beats;
  const sign = (x) => (x.down ? 1 : -1);
  const pose = { i, down: s.down, pos: bowAt(s, (beat - s.start) / s.beats), string: 0, lift: 0, lo: Math.min(s.from, s.to), hi: Math.max(s.from, s.to), dir: sign(s) };
  // pausa: o braço leva o arco, no ar, até onde o próximo golpe começa
  const rest = next ? next.start - end : 0;
  const air = rest > EPS && beat > end ? soft((beat - end) / rest) : 0;
  if (air) {
    pose.pos = lerp(s.to, next.from, air);
    pose.lift = Math.sin(Math.PI * air) * clamp(Math.abs(next.from - s.to) * 3, 0, 1);
  }
  // o trecho e a seta passam de um golpe ao outro no começo do novo
  const prev = strokes[i - 1];
  if (prev && !still) {
    const t = soft((beat - s.start) / Math.min(0.25, s.beats * 0.4));
    pose.lo = lerp(Math.min(prev.from, prev.to), pose.lo, t); pose.hi = lerp(Math.max(prev.from, prev.to), pose.hi, t); pose.dir = lerp(sign(prev), sign(s), t);
  }
  // corda: a troca começa um pouco antes da nota e termina um pouco depois; numa pausa, usa a pausa toda
  let k = s.notes[0];
  for (const n of s.notes) if (events[n].startBeat <= beat + EPS) k = n;
  const at = (n) => events[n].string ?? 0;
  const around = (d) => { for (let n = k + d; n >= 0 && n < events.length; n += d) if (strokeOf.has(n)) return n; return null; };
  pose.string = at(k);
  if (!still) {
    const a = around(-1);
    const b = around(1);
    const stop = (n) => events[n].startBeat + events[n].beats;
    const half = (x, y) => Math.min(0.12, 0.25 * Math.min(events[x].beats, events[y].beats));
    const cross = (x, y) => { const w = half(x, y); return soft((beat - (stop(x) - w)) / (events[y].startBeat - stop(x) + 2 * w)); };
    if (a != null && beat < events[k].startBeat + half(a, k)) pose.string = lerp(at(a), at(k), cross(a, k));
    else if (b != null && beat > stop(k) - half(k, b)) pose.string = lerp(at(k), at(b), cross(k, b));
  }
  return pose;
}
