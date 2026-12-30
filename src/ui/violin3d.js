// Violino em 3D desenhado em SVG: a mesma peça vista por câmeras diferentes. Medidas em mm, com licenças para caber na tela:
// comprimentos, corpo, cabeça e arco têm a proporção de um violino de verdade; só o braço é um pouco mais largo.
// Eixos: x da pestana ao cavalete, y da corda Sol (−) à Mi (+), z para cima do tampo.
import { stringFraction } from '../music/fingering.js';

const NS = 'http://www.w3.org/2000/svg';
export const sv = (tag, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  if (text != null) e.textContent = text;
  return e;
};

/** Câmeras. eye/to: de onde e para onde olha; roll: inclinação da cabeça; keys: pontos que têm de aparecer; size: escala do desenho. */
export const VIOLIN_VIEWS = {
  above: { // de cima: da voluta ao fim do corpo, deitado para o braço ter toda a largura da moldura; a lateral do corpo sai um pouco do quadro
    eye: [175, -215, 690], to: [140, 0, 0], roll: 0, size: 800, pad: [4, 8, 4, 8],
    keys: [[-72, 0, -10], [357, 0, -24], [20, 40, 0], [214, -40, 0]], marker: 0.98, focus: 90,
  },
  aboveNeck: { // de cima com a faixa do arco aberta: o arco inteiro está embaixo, então aqui o braço chega mais perto
    eye: [93, -110, 700], to: [85, 0, 0], roll: 0, size: 960, pad: [14, 6, 14, 8],
    keys: [[-58, 0, 0], [226, 0, 0], [0, 17, 0], [200, -23, 0]], marker: 1.15, focus: 64,
  },
  aboveNear: { // a mesma visão no celular: só o braço e o arco, senão os números ficam pequenos demais
    eye: [140, -205, 560], to: [95, 0, 0], roll: -0.06, size: 420, pad: [16, 4, 4, 12],
    keys: [[-4, 0, 0], [226, 0, 0], [0, 26, 0], [214, -36, 0]], marker: 0.8, focus: 64,
  },
  eye: { // o que se vê com o violino no queixo, olhando para a esquerda
    eye: [330, -200, 400], to: [95, 0, 0], roll: -0.2, size: 460, pad: [20, 40, 4, 40],
    keys: [[-4, -18, 0], [0, 20, 0], [228, -30, 0], [228, 30, 0]], marker: 0.86, focus: 64,
  },
  eyeNear: { // idem, no celular
    eye: [330, -200, 400], to: [95, 0, 0], roll: -0.2, size: 400, pad: [20, 6, 4, 20],
    keys: [[-4, -18, 0], [0, 20, 0], [220, -10, 0], [220, 10, 0]], marker: 0.8, focus: 64,
  },
};

/**
 * Inclinação do arco em cada corda (radianos; + = mão direita e cotovelo no alto): o cavalete é um arco de uns 42 mm de raio,
 * com 11,5 mm entre as cordas, e o arco encosta nele de raspão. Do Sol ao Mi são uns 47° de diferença.
 */
export const BOW_TILT = [0.41, 0.137, -0.137, -0.41];
/** até onde vão as pontas do arco em cada corda. Num golpe de arco inteiro elas podem sair um pouco do quadro: assim o normal fica mais perto */
const BOW_REACH = BOW_TILT.flatMap((t) => [-400, 426].map((l) => [214, l * Math.cos(t), 14 + l * Math.sin(t)]));
/**
 * No ombro o violino fica tombado para o lado da corda Mi: na Sol o arco sai quase reto e nas agudas vai descendo.
 * HELD: quanto ele tomba. A câmera dá essa volta no lugar dele; HELD_ROLL deixa o chão na horizontal.
 */
const HELD = BOW_TILT[0];
const HELD_ROLL = (() => {
  const [s, c] = [Math.sin(HELD), Math.cos(HELD)];
  const flat = Math.sqrt((1 + s * s) / 2);
  return Math.atan2((s * c * c) / (2 * flat) + s * flat, c / Math.sqrt(1 + s * s));
})();

/**
 * De frente para quem toca, com o violino no ombro. A imagem é girada um pouco para as quatro inclinações do arco caberem numa faixa baixa.
 * Tudo em proporção de verdade: câmera longe, para o corpo não encolher atrás do arco, e braço na largura real (slim).
 */
export const BOW_VIEW = {
  eye: [1416, -1202 * Math.sin(HELD), 1202 * Math.cos(HELD)], to: [214, 0, 0], roll: HELD_ROLL - 0.3, size: 1200, pad: [2, 4, 2, 4],
  keys: BOW_REACH, marker: 0.8, focus: 214, slim: true,
};

/** A mesma coisa numa coluna de w × h: o violino mais deitado, como quem toca vê, e o arco em volta da diagonal, onde cabe maior. */
export const bowColumn = (w, h) => ({
  ...BOW_VIEW, roll: HELD_ROLL - 0.3 - Math.max(0.45, Math.min(0.95, Math.atan2(h - 24, w - 24))), size: 1000, pad: [16, 16, 16, 16],
});

const DEG = Math.PI / 180;
/** limites do ajuste da câmera: graus nos três eixos e zoom em % */
export const ORBIT = { az: [-180, 180], el: [15, 88], roll: [-180, 180], zoom: [40, 250] };
/** os três ângulos de uma câmera pronta: az (volta em torno do violino), el (altura) e roll (inclinação da imagem) */
export function orbitOf(view) {
  const d = view.eye.map((v, i) => v - view.to[i]);
  return { az: Math.atan2(d[0], -d[1]) / DEG, el: Math.asin(d[2] / Math.hypot(...d)) / DEG, roll: view.roll / DEG, zoom: 100 };
}
/** deixa um ajuste dentro dos limites; as voltas dão a volta (181° = −179°) */
export function clampOrbit(o) {
  const turn = (v) => ((((v + 180) % 360) + 360) % 360) - 180;
  const lim = (v, [a, b]) => Math.max(a, Math.min(b, v));
  return { az: turn(o.az), el: lim(o.el, ORBIT.el), roll: turn(o.roll), zoom: lim(o.zoom, ORBIT.zoom) };
}
/** a câmera do arco inteiro nos ângulos do ajuste. hold: a escala e o quadro são os da câmera pronta, senão, com o arco apontado para quem olha, ele cresceria sem fim */
export const orbitBow = (base, orbit) => (orbit ? { ...orbitView(base, orbit), hold: base } : base);
/** a câmera `view` posta nos ângulos do ajuste, à mesma distância: o violino continua enquadrado */
export function orbitView(view, orbit) {
  if (!orbit) return view;
  const o = clampOrbit(orbit);
  const dist = Math.hypot(...view.eye.map((v, i) => v - view.to[i]));
  const flat = dist * Math.cos(o.el * DEG);
  return { ...view, eye: [view.to[0] + flat * Math.sin(o.az * DEG), view.to[1] - flat * Math.cos(o.az * DEG), view.to[2] + dist * Math.sin(o.el * DEG)], roll: o.roll * DEG, zoom: o.zoom / 100 };
}

const BRIDGE = 242; // corda inteira, da pestana ao cavalete: os dedos ficam onde ficam num violino de verdade (o 4º a 1/3 da corda, antes do corpo)
const WIDE = 1.1; // quanto o espelho e as cordas são mais largos, para caberem os números
const END = 188; // fim do espelho
const HEAD = 0.52;
const BOW_X = 214;
const BOW_LEN = 486; // crina e talão; com a ponta e o parafuso (BOW_ALL) dá 1,26 vez o violino, como nos de verdade: 745 e 593 mm
const BOW_ALL = BOW_LEN * 1.098;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

const wideHalf = (x) => (15 + (8 * x) / 270) * WIDE; // meia largura do espelho
const wideZ = (x, y) => (7 * x) / 270 - (y / WIDE) ** 2 / 70; // o espelho é curvo
const strY = (i, x) => (i - 1.5) * (8.8 + (2.8 * x) / BRIDGE) * WIDE * 0.93;
/** valor de uma lista numa posição fracionária (entre uma corda e outra) */
const between = (list, i) => { const a = Math.max(0, Math.min(2, Math.floor(i))); return list[a] + (list[a + 1] - list[a]) * (i - a); };
const strZ = (i, x) => 1.2 + (14 * x) / BRIDGE + between([-3.4, -0.2, -0.2, -3.4], i) * (0.35 + (0.65 * x) / BRIDGE);
const wideString = (i, x) => [x, strY(i, x), strZ(i, x)];

/** distância da pestana ao dedo que toca `cents` acima da corda solta */
export const fingerX = (cents) => BRIDGE * stringFraction(Math.max(0, cents));

/** Medidas do desenho (mm), para conferir as proporções. */
export const violinSize = () => ({ violin: Math.max(...BODY.map((q) => q[0])) + 131 * HEAD, body: Math.max(...BODY.map((q) => q[0])) - Math.min(...BODY.map((q) => q[0])), width: 2 * Math.max(...BODY.map((q) => q[1])), bow: BOW_ALL, start: Math.min(...BODY.map((q) => q[0])) });

/** Projeção de uma câmera (com view.zoom, 1 = normal): { p(ponto) → [x, y, px por mm], box: [x, y, largura, altura] }. */
export function projector(view) {
  const f = norm(add(view.to, view.eye, -1));
  const r = norm(cross(f, [0, 0, 1]));
  const u = cross(r, f);
  const c = Math.cos(view.roll);
  const s = Math.sin(view.roll);
  const raw = (q) => {
    const d = add(q, view.eye, -1);
    const z = Math.max(60, dot(d, f)); // o arco pode passar rente à câmera
    const x = dot(d, r) / z;
    const y = -dot(d, u) / z;
    return [x * c - y * s, x * s + y * c, 1 / z];
  };
  if (view.hold) {
    const held = projector(view.hold);
    const z = view.zoom ?? 1;
    const mid = [held.box[2] / 2, held.box[3] / 2];
    const at = held.p(view.to).map((v, i) => mid[i] + (v - mid[i]) * Math.max(0, z > 1 ? 1 - 1.8 * (1 - 1 / z) : 1)); // de perto, o encontro do arco com a corda vai para o meio
    return { p: (q) => { const a = raw(q); return [a[0] * held.k * z + at[0], a[1] * held.k * z + at[1], a[2] * held.k * z]; }, box: held.box, k: held.k };
  }
  const ks = view.keys.map(raw);
  const x0 = Math.min(...ks.map((q) => q[0]));
  const y0 = Math.min(...ks.map((q) => q[1]));
  const w = Math.max(...ks.map((q) => q[0])) - x0;
  const h = Math.max(...ks.map((q) => q[1])) - y0;
  const k = view.size / Math.max(w, h);
  const [t, ri, b, l] = view.pad;
  const box = [0, 0, w * k + l + ri, h * k + t + b];
  // zoom: o quadro não muda; o violino cresce ou encolhe dentro dele. De perto, o meio do quadro vai para view.focus, perto dos dedos
  const z = view.zoom ?? 1;
  const mid = [box[2] / 2, box[3] / 2];
  const flat = (q) => { const a = raw(q); return [(a[0] - x0) * k + l, (a[1] - y0) * k + t]; };
  const go = z > 1 ? Math.min(1, 1.8 * (1 - 1 / z)) : 0;
  const aimAt = flat([view.focus, 0, 0]);
  const c0 = mid.map((v, i) => v + (aimAt[i] - v) * go);
  return { p: (q) => { const a = raw(q); return [((a[0] - x0) * k + l - c0[0]) * z + mid[0], ((a[1] - y0) * k + t - c0[1]) * z + mid[1], a[2] * k * z]; }, box, k };
}

/** Câmera no meio do caminho entre duas (t de 0 a 1): a troca de visão é um passeio em volta do mesmo violino. */
export function mixView(a, b, t) {
  const mix = (x, y) => {
    if (Array.isArray(x)) return Array.from({ length: Math.max(x.length, y.length) }, (_, i) => mix(x[i] ?? x[x.length - 1], y[i] ?? y[y.length - 1])); // as câmeras podem ter números diferentes de pontos
    return typeof x === 'number' ? x + (y - x) * t : t < 0.5 ? x : y;
  };
  return { ...Object.fromEntries(Object.keys(b).map((k) => [k, mix(a[k] ?? b[k], b[k])])), zoom: mix(a.zoom ?? 1, b.zoom ?? 1) };
}
let serial = 0;

// larguras medidas numa foto de frente: a parte de baixo tem 0,57 do comprimento do corpo
const real = ([x, y]) => [x, y * 0.6];
// Corpo tirado de um violino de frente: três curvas de cada lado, que se encontram em bicos (os cantos da cintura).
const HALF = [
  [[104, 0], [105, 34], [111, 62], [124, 86], [143, 99], [162, 98], [178, 90], [188, 88], [194, 93]],
  [[194, 93], [198, 80], [208, 74], [222, 71], [236, 73], [247, 82], [252, 96], [252, 108]],
  [[252, 108], [260, 106], [272, 112], [290, 121], [310, 124], [330, 118], [346, 98], [355, 62], [357, 28], [357, 0]],
].map((c) => c.map(real));
/** curva suave por todos os pontos de `c`, n passos por trecho */
export function smooth(c, n = 4) {
  const r = [];
  for (let i = 0; i < c.length - 1; i++) {
    const q = [c[Math.max(0, i - 1)], c[i], c[i + 1], c[Math.min(c.length - 1, i + 2)]];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      r.push([0, 1].map((d) => 0.5 * (2 * q[1][d] + (q[2][d] - q[0][d]) * t + (2 * q[0][d] - 5 * q[1][d] + 4 * q[2][d] - q[3][d]) * t * t + (3 * q[1][d] - q[0][d] - 3 * q[2][d] + q[3][d]) * t ** 3)));
    }
  }
  r.push(c[c.length - 1]);
  return r;
}
const BODY = (() => { const r = HALF.flatMap((c) => smooth(c)); return [...r, ...r.slice().reverse().map(([x, y]) => [x, -y])]; })();
/** o mesmo contorno, d mm para dentro (bordas do tampo) */
const inset = (d) => BODY.map(([x, y]) => [230 + (x - 230) * (1 - d / 127), y * (1 - d / 62)]);
// "efe": curva em S que engorda no meio, com um olho em cada ponta
const EFE = smooth([[222, 41], [215, 45], [213, 51], [219, 57], [233, 56], [248, 57], [260, 64], [264, 75], [259, 84], [251, 83]].map(real), 4);
const CHIN = smooth([[352, -4], [338, -10], [322, -16], [312, -34], [308, -62], [316, -84], [334, -92], [350, -80], [361, -52], [366, -16], [366, 22], [357, 26], [352, -4]].map(([x, y]) => real([352 + (x - 352) * 0.85, y * 0.85])), 4);
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/**
 * Cenário de uma visão ('above' | 'eye', ou uma câmera de mixView): base (parado, vai num SVG só dele) e moving (corda acesa e arco).
 * place(corda, cents) → { x, y } no desenho; setBow(golpe | null, corda, fração); showBow(liga).
 */
export function createViolinScene(which) {
  let view = typeof which === 'object' ? which : VIOLIN_VIEWS[which] ?? VIOLIN_VIEWS.above;
  let { p, box } = projector(view);
  const S = (q) => p(q).slice(0, 2).map((v) => v.toFixed(1)).join(',');
  const pts = (a) => a.map(S).join(' ');
  const poly = (a, at) => sv('polygon', { points: pts(a), ...at });
  const line = (a, at) => sv('polyline', { points: pts(a), fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at });
  const mm = (q, v) => (p(q)[2] * v).toFixed(1);
  // view.slim: braço, cordas, cavalete e cabeça na largura de verdade. Nas outras visões eles são mais largos, para caberem os números dos dedos
  const slim = (x) => (view.slim ? 0.5 + (0.18 * x) / BRIDGE : 1);
  const halfW = (x) => wideHalf(x) * slim(x);
  const boardZ = (x, y) => wideZ(x, y / slim(x));
  const onString = (i, x) => { const q = wideString(i, x); return [x, q[1] * slim(x), q[2]]; };
  const wood = `v3-wood-${++serial}`;
  const defs = sv('defs');
  const gradient = (id, tag, at, stops) => { const g = sv(tag, { id: `${wood}-${id}`, ...at }); g.append(...stops.map(([o, c, a = 1]) => sv('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }))); defs.append(g); };
  gradient('top', 'radialGradient', { cx: 0.48, cy: 0.42, r: 0.62 }, [[0, '#d9602f'], [0.5, '#bb4523'], [0.82, '#8f2c17'], [1, '#5e190d']]);
  gradient('head', 'radialGradient', { cx: 0.5, cy: 0.45, r: 0.7 }, [[0, '#cf5a30'], [0.6, '#aa3e20'], [1, '#742310']]);
  gradient('peg', 'radialGradient', { cx: 0.38, cy: 0.3, r: 0.8 }, [[0, '#b09a86'], [0.5, '#75604f'], [1, '#3b2d24']]);
  gradient('ebony', 'radialGradient', { cx: 0.4, cy: 0.3, r: 0.9 }, [[0, '#6a5a50'], [0.45, '#352b27'], [1, '#171210']]);
  const fill = (id) => `url(#${wood}-${id})`;
  /** tudo o que fica parado, na câmera de agora; devolve sempre as mesmas peças na mesma ordem */
  function draw() {
    const el = [];
    const on = (a, z) => a.map(([x, y]) => [x, y, z]);
    // ---- corpo: fundo, lateral, borda clara, filete e tampo ----
    // a lateral é um traçado só: na troca de visão ela é refeita a cada quadro
    const top0 = BODY.map(([x, y]) => p([x, y, -24]));
    const low0 = BODY.map(([x, y]) => p([x, y, -48]));
    const side = BODY.map((_, i) => {
      const n = (i + 1) % BODY.length;
      const q = [top0[i], top0[n], low0[n], low0[i]];
      const area = q.reduce((t, v, k) => { const w = q[(k + 1) % 4]; return t + v[0] * w[1] - w[0] * v[1]; }, 0);
      return `M${(area < 0 ? q.reverse() : q).map((v) => `${v[0].toFixed(1)},${v[1].toFixed(1)}`).join('L')}Z`;
    }).join('');
    const grain = [-74, -60, -48, 46, 60, 76].map((y) => `M${S([126, y * 0.6, -23])}L${S([184, y * 0.6, -23])}M${S([270, y * 0.72, -23])}L${S([340, y * 0.62, -23])}`).join('');
    el.push(
      poly(on(BODY, -48), { fill: '#35100a' }),
      sv('path', { d: side, fill: '#7a2814', stroke: '#7a2814', 'stroke-width': 0.6 }),
      poly(on(BODY, -24), { fill: '#9a5a26', stroke: '#3a1509', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
      poly(on(inset(3.4), -24), { fill: fill('top'), stroke: '#4a1409', 'stroke-width': mm([230, 0, 0], 1.6), 'stroke-linejoin': 'round' }),
      sv('path', { d: grain, stroke: '#ffb27a', 'stroke-width': mm([230, 0, 0], 3), opacity: 0.09, 'stroke-linecap': 'round', fill: 'none' }),
      // sombra do espelho e das cordas no tampo
      poly([[150, -halfW(150) * 1.12, -23], [150, halfW(150) * 1.12, -23], [280, 25 * slim(280), -23], [280, -25 * slim(280), -23]], { fill: '#3a0d06', opacity: 0.2 }),
    );
    [-1, 1].forEach((s) => {
      const c = EFE.map(([x, y]) => [x, y * s]);
      const wide = (i) => 0.6 + 1.7 * Math.sin((Math.PI * i) / (c.length - 1)) ** 1.5;
      const edge = (k) => c.map((q, i) => { const a = c[Math.max(0, i - 1)]; const b = c[Math.min(c.length - 1, i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [q[0] - (k * wide(i) * (b[1] - a[1])) / l, q[1] + (k * wide(i) * (b[0] - a[0])) / l]; });
      const eye = (q, r) => span(0, 11, 11).map((k) => [q[0] + r * Math.cos(k * 0.5236), q[1] + r * Math.sin(k * 0.5236)]);
      const ink = { fill: '#1d0905', stroke: '#1d0905', 'stroke-width': 0.8, 'stroke-linejoin': 'round' };
      el.push(poly(on([...edge(1), ...edge(-1).reverse()], -22), ink), poly(on(eye(c[0], 2.8), -22), ink), poly(on(eye(c[c.length - 1], 3.4), -22), ink));
    });
    // ---- cabeça: voluta, caixa das cravelhas (aberta, com as cordas dentro) e quatro cravelhas alternadas ----
    // desenhada no dobro do tamanho e encolhida por HEAD: da pestana à ponta da voluta, 1/6 do violino
    const P = p;
    const head = () => {
    const p = ([x, y, z]) => P([x * HEAD, y * HEAD * slim(0), z * HEAD]);
    const S = (q) => p(q).slice(0, 2).map((v) => v.toFixed(1)).join(',');
    const poly = (a, at) => sv('polygon', { points: a.map(S).join(' '), ...at });
    const line = (a, at) => sv('polyline', { points: a.map(S).join(' '), fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at });
    const mm = (q, v) => (p(q)[2] * v * HEAD).toFixed(1);
    const hz = (x) => -4 + x * 0.13; // a cabeça cai para trás
    const both = (half, dz = 0) => [...half.map(([x, y]) => [x, y, hz(x) + dz]), ...half.slice().reverse().map(([x, y]) => [x, -y, hz(x) + dz])];
    const edge = { stroke: '#3a1208', 'stroke-width': 1, 'stroke-linejoin': 'round' };
    const boxHalf = smooth([[-2, 32], [-14, 30], [-34, 27], [-56, 24], [-74, 19], [-88, 15]], 3);
    const slot = smooth([[-9, 10], [-30, 12.5], [-56, 11.5], [-76, 8], [-82, 4]], 3);
    const disc = (x, y, rx, ry, z) => span(0, 19, 19).map((k) => [x + rx * Math.cos(k * 0.3307), y + ry * Math.sin(k * 0.3307), hz(x) + z]);
    // voluta: rolos em volta de um eixo de lado a lado (x, z do centro). O grande no meio; de cada lado, a espiral sai em degraus até o olho
    const AX = [-108, -21];
    const ringAt = (y, r, dx = 0) => span(0, 35, 35).map((k) => [AX[0] + dx + r * Math.cos(k * 0.17453), y, AX[1] + r * Math.sin(k * 0.17453)]);
    const hull = (a) => { // contorno convexo na tela: a silhueta do rolo em qualquer câmera
      const q = a.map((v) => p(v)).sort((m, n) => m[0] - n[0] || m[1] - n[1]);
      const half = (list) => { const r = []; for (const c of list) { while (r.length > 1 && (r[r.length - 1][0] - r[r.length - 2][0]) * (c[1] - r[r.length - 2][1]) - (r[r.length - 1][1] - r[r.length - 2][1]) * (c[0] - r[r.length - 2][0]) <= 0) r.pop(); r.push(c); } return r.slice(0, -1); };
      return [...half(q), ...half(q.slice().reverse())].map((c) => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
    };
    const roll = (y0, y1, r, side, face, dx = 0) => [sv('polygon', { points: hull([...ringAt(y0, r, dx), ...ringAt(y1, r, dx)]), fill: side, ...edge }), poly(ringAt(y0, r, dx), { fill: face, ...edge })];
    const near = view.eye[1] > view.to[1] ? -1 : 1; // 1: a câmera está do lado da corda Sol
    // lado de lá: só a ponta dos degraus aparece atrás do rolo
    el.push(...roll(24 * near, 31 * near, 5.5, '#8c2f17', '#a63c20', 2), ...roll(14 * near, 24 * near, 13, '#8c2f17', '#a63c20', 1));
    // parede de fora da caixa, do lado da corda Sol, com altura: engrossa perto do braço e some por baixo da voluta
    const deep = (x) => hz(x) - 15 - 9 * Math.sin((Math.PI * Math.min(88, -x)) / 88);
    const flank = [...boxHalf, [-104, 13]];
    el.push(
      poly(flank.flatMap(([x, y]) => [[x, y * near, hz(x)]]).concat(flank.slice().reverse().map(([x, y]) => [x, y * near * 0.86, deep(x)])), { fill: '#6b2110', ...edge }),
      poly(flank.map(([x, y]) => [x, -y * near, hz(x)]).concat(flank.slice().reverse().map(([x, y]) => [x, -y * near * 0.86, deep(x)])), { fill: '#8f3119', ...edge }),
      line(flank.map(([x, y]) => [x, -y * near * 0.95, hz(x) - 7]), { stroke: '#d0683c', 'stroke-width': mm([-50, 0, 0], 2.4), opacity: 0.35 }),
    );
    el.push(
      poly(both(boxHalf), { fill: fill('head'), ...edge }),
      poly(both(slot, 0.5), { fill: '#1c0a06', stroke: '#5a1c0d', 'stroke-width': 1.2 }),
    );
    const PEGS = [[-22, -1], [-58, -1], [-74, 1], [-38, 1]]; // Sol, Ré, Lá, Mi
    PEGS.forEach(([x, s], i) => {
      const at = (y, z = -3) => [x, s * y, hz(x) + z];
      const w = (v) => mm([x, 0, 0], v);
      const wound = s * [5, 2.5, 2.5, 5][i];
      el.push(
        line([at(-29), at(47)], { stroke: '#4d3c30', 'stroke-width': w(6.4), 'stroke-linecap': 'butt' }),
        line([at(-28.5, -2), at(46, -2)], { stroke: '#8f7a68', 'stroke-width': w(2.2), 'stroke-linecap': 'butt' }),
        line([[x, wound - 2.6, hz(x)], [x, wound + 2.6, hz(x)]], { stroke: '#b5aca0', 'stroke-width': w(6.6), 'stroke-linecap': 'butt' }),
        line([[0, onString(i, 0)[1] / HEAD / slim(0), onString(i, 0)[2] / HEAD], [x + 2, wound, hz(x) + 1]], { stroke: '#cfcac2', 'stroke-width': 1.1 }),
      );
    });
    // paredes da caixa por cima das hastes: elas entram de um lado e saem do outro
    [-1, 1].forEach((s) => el.push(
      poly([...boxHalf.map(([x, y]) => [x, s * y, hz(x) + 1]), ...slot.slice().reverse().map(([x, y]) => [x, s * Math.max(y, 7), hz(x) + 1])], { fill: fill('head'), stroke: '#5a1c0d', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }),
    ));
    PEGS.forEach(([x, s]) => {
      const w = (v) => mm([x, 0, 0], v);
      const ring = (y, len, v, c) => line([[x, s * y, hz(x) - 3], [x, s * (y + len), hz(x) - 3]], { stroke: c, 'stroke-width': w(v), 'stroke-linecap': 'butt' });
      el.push(
        ring(35, 3, 10, '#6d5a4b'), ring(42, 5, 9, '#5c4a3d'),
        poly(disc(x, s * 59, 12.5, 14, -5), { fill: '#2c211a' }),
        poly(disc(x, s * 59, 12.5, 14, -2), { fill: fill('peg'), stroke: '#33271f', 'stroke-width': 1 }),
        poly(disc(x, s * 60, 8, 9.5, -1.5), { fill: '#fff', opacity: 0.07 }),
      );
    });
    // o rolo grande, com os dois sulcos que o contornam, e a espiral do lado de cá
    const lookAt = (q, k) => { const a = k * 0.17453; return Math.cos(a) * (view.eye[0] - q[0]) + Math.sin(a) * (view.eye[2] - q[2]) > 0; };
    const seen = (y, r) => { const a = ringAt(y, r); const v = a.map((q, k) => lookAt(q, k)); const n = v.findIndex((t, k) => t && !v[(k + 35) % 36]); const o = []; for (let k = 0; k < 36 && v[(n + k) % 36]; k++) o.push(a[(n + k) % 36]); return o; };
    const spiral = span(0, 1, 40).map((t) => { const a = 0.6 + t * 9.2; const r = 21 - 9.5 * t; return [AX[0] + r * Math.cos(a), -14.3 * near, AX[1] + r * Math.sin(a)]; });
    el.push(
      ...roll(-14 * near, 14 * near, 23, fill('head'), '#a83d20'),
      ...[-5, 5].map((y) => line(seen(y, 23), { stroke: '#5a1a0b', 'stroke-width': mm([-108, 0, 0], 1.7) })),
      ...[-9.5, 0, 9.5].map((y) => line(seen(y, 23.2).slice(3, -5), { stroke: '#f0905f', 'stroke-width': mm([-108, 0, 0], 2), opacity: 0.32 })),
      line(spiral, { stroke: '#5a1a0b', 'stroke-width': mm([-108, 0, 0], 1.8) }),
      ...roll(-21 * near, -14 * near, 12.5, '#7a2813', '#b9492a', 1),
      ...roll(-30 * near, -21 * near, 5.5, '#8c2f17', '#cf6238', 2),
    );
    };
    head();
    const e0 = boardZ(0, halfW(0));
    const e1 = boardZ(END, halfW(END));
    el.push(
      ...[-1, 1].map((s) => poly([[0, s * halfW(0), -3], [112, s * halfW(112), -2], [112, s * halfW(112) * 0.7, -26], [0, s * halfW(0) * 0.7, -20]], { fill: '#8a2f18' })),
      ...[-1, 1].map((s) => poly([[0, s * halfW(0), e0], [END, s * halfW(END), e1], [END, s * halfW(END), e1 - 7], [0, s * halfW(0), e0 - 6]], { fill: '#120d0b' })),
    );
    // ---- espelho de ébano: tiras com brilho no meio, para parecer curvo; guias onde ficam os dedos ----
    const strip = (x, k) => [x, k * halfW(x), boardZ(x, k * halfW(x))];
    for (let i = 0; i < 14; i++) {
      const a = -1 + i / 7;
      const b = a + 1 / 7;
      const l = Math.round(32 + 32 * Math.exp(-(((a + b) / 2 - 0.25) ** 2) * 3));
      const c = `rgb(${l + 5},${l - 2},${l - 6})`;
      el.push(poly([strip(0, a), strip(END, a), strip(END, b), strip(0, b)], { fill: c, stroke: c, 'stroke-width': 0.7 }));
    }
    [2, 4, 5, 7].forEach((n) => { const x = fingerX(n * 100); el.push(line(span(-1, 1, 8).map((k) => strip(x, k)), { stroke: '#a596ff', 'stroke-width': mm([x, 0, 0], 1.1), opacity: 0.55 })); });
    el.push(line(span(-1, 1, 8).map((k) => add(strip(0, k), [0, 0, 1.5])), { stroke: '#e9dcc0', 'stroke-width': mm([0, 0, 0], 3.4), 'stroke-linecap': 'butt' }));
    // ---- cavalete claro, estandarte que afina para baixo e queixeira do lado da corda Sol ----
    const top = span(-1, 1, 14).map((k) => [BRIDGE, k * 22 * slim(BRIDGE), 14 - 5 * k * k]);
    const feet = [[23, -23], [13, -23], [7, -10], [-7, -10], [-13, -23], [-23, -23]];
    const tail = [[280, 15], [284, 15.5], [296, 11], [318, 8.5], [354, 7]];
    el.push(
      poly([...top, ...feet.map(([y, z]) => [BRIDGE, y * slim(BRIDGE), z])], { fill: '#e0bd84', stroke: '#8a5a28', 'stroke-width': 1.5 }),
      poly([...top, ...top.slice().reverse().map((q) => add(q, [6, 0, 0]))], { fill: '#f7e2b0', stroke: '#8a5a28' }),
      poly([...tail.map(([x, y]) => [x, y, 2 - (x - 280) / 5]), ...tail.slice().reverse().map(([x, y]) => [x, -y, 2 - (x - 280) / 5])], { fill: fill('ebony'), stroke: '#0d0a08', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }),
      poly(on(CHIN, -8), { fill: fill('ebony'), stroke: '#0d0a08', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }),
    );
    // ---- cordas ----
    [0, 1, 2, 3].forEach((i) => {
      const a = [onString(i, 0), onString(i, BRIDGE)];
      el.push(line(a, { stroke: '#000', 'stroke-width': 3 + (3 - i) * 0.5, opacity: 0.35, transform: 'translate(1,2)' }), line([a[1], [284, (i - 1.5) * 7 * slim(BRIDGE), 3]], { stroke: '#c9c3bb', 'stroke-width': 1.6, opacity: 0.8 }), line(a, { class: 'v3-string', 'stroke-width': 1.5 + (3 - i) * 0.45 }));
    });
    return el;
  }
  const parts = draw();
  const el = sv('g', { class: 'v3' });
  el.append(defs, ...parts);

  // ---- arco: as peças são criadas uma vez; a cada quadro só mudam os pontos ----
  const bow = sv('g', { class: 'v3-bow' });
  const widths = []; // [peça, atributo, mm, mínimo]: a espessura acompanha a câmera
  const part = (tag, { mm: v, ...at }) => { const e = sv(tag, { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at }); if (v) widths.push([e, tag === 'circle' ? 'r' : 'stroke-width', v, tag === 'circle' ? 7 : 0]); bow.append(e); return e; };
  const paintWidths = () => widths.forEach(([e, k, v, min]) => e.setAttribute(k, Math.max(min, mm([BOW_X, 0, 0], v))));
  const flatEnd = { 'stroke-linecap': 'butt' };
  // crina clara com um fio escuro na borda; vareta de madeira com brilho; na ponta a cabeça; no talão o olho, o punho preto, o fio de prata e o parafuso
  const hairEdge = part('polyline', { stroke: '#9c8450', mm: 3 });
  const hair = part('polyline', { stroke: '#f3e4b8', mm: 2.3 });
  const frog = part('polygon', { fill: '#5a2e1c', stroke: '#24100a', mm: 0.7 });
  const pearl = part('polyline', { stroke: '#e9e3d6', mm: 4 });
  const ferrule = part('polyline', { stroke: '#c9ccd3', mm: 3.4, ...flatEnd });
  const stickA = part('polyline', { stroke: '#3f170b', mm: 4.4 });
  const stickB = part('polyline', { stroke: '#8f3c20', mm: 3.2 });
  const shine = part('polyline', { stroke: '#d98a5c', mm: 0.8, opacity: 0.85 });
  const marks = [0.25, 0.5, 0.75].map(() => part('polyline', { stroke: '#f0c987', mm: 3.4, ...flatEnd })); // anéis finos em ¼, ½ e ¾ do arco: ajudam a ver quanto dele já passou
  const grip = part('polyline', { stroke: '#1c1a1d', mm: 5, ...flatEnd });
  const silver = part('polyline', { stroke: '#d3d6dd', mm: 4.4, ...flatEnd });
  const button = part('polyline', { stroke: '#b9bdc6', mm: 4.6, ...flatEnd });
  const tip = part('polygon', { fill: '#8f3c20', stroke: '#3f170b', mm: 0.8 });
  const plate = part('polyline', { stroke: '#f4ecd9', mm: 1.6, ...flatEnd });
  const touch = part('circle', { class: 'v3-touch', mm: 3.6 });
  const lit = sv('path', { class: 'v3-lit', fill: 'none' }); // a corda que está tocando
  const moving = sv('g', {});
  moving.append(lit, bow);
  paintWidths();
  let on = false;
  let last = null;
  // o arco nunca some de estalo: aparece e desaparece aos poucos (dock.css)
  const paint = () => moving.classList.toggle('off', !on || !last);
  paint();
  /** pose: { down, pos, string, lift, lo, hi, dir } (bowPose), tudo contínuo */
  function setBow(pose) {
    last = pose ?? last;
    paint();
    if (!last || !on) return;
    const { down, pos, string, lift } = last;
    bow.classList.toggle('bow-down', down);
    bow.classList.toggle('bow-up', !down);
    const C = onString(string, BOW_X);
    const near = Math.round(string);
    const l = (x) => S(onString(near, x));
    lit.setAttribute('d', `M${l(0)}L${l(BRIDGE)}`);
    lit.style.opacity = touch.style.opacity = (1 - lift).toFixed(2);
    const tilt = between(view.slim ? BOW_TILT : [0.28, 0.1, -0.1, -0.28], string); // cada corda pede uma altura do braço direito
    const d = [0, Math.cos(tilt), Math.sin(tilt)];
    const up = [-0.5, -Math.sin(tilt) * 0.87, Math.cos(tilt) * 0.87]; // a vareta fica um pouco tombada para o lado do espelho
    const at = (q, h = 0) => add(add(C, d, (pos - q) * BOW_LEN), up, h + lift * 22); // q: 0 = talão (lado da corda Mi), 1 = ponta; h: altura acima da crina
    const set = (e, a) => e.setAttribute('points', pts(a));
    const rod = (q) => 16 - 8 * Math.sin(Math.PI * Math.max(0, Math.min(1, q))) ** 1.2; // a vareta se curva para a crina no meio
    const along = (a, b, n = 2, dh = 0) => span(a, b, n).map((q) => at(q, rod(q) + dh));
    set(hairEdge, [at(0), at(0.99)]); set(hair, [at(0), at(0.99)]);
    const stick = along(-0.06, 0.972, 18);
    set(stickA, stick); set(stickB, stick); set(shine, along(0.11, 0.96, 16, 0.7));
    marks.forEach((e, n) => { const q = (n + 1) / 4; set(e, along(q - 0.0025, q + 0.0025)); });
    set(grip, along(0.016, 0.05)); set(silver, along(0.05, 0.098)); set(button, along(-0.076, -0.062));
    set(frog, [at(-0.052, -1), at(0.004, -1), at(0.008, 5), at(0.001, 9), at(0.006, 15), at(-0.052, 15)]);
    set(pearl, [at(-0.026, 6.5), at(-0.0255, 6.5)]); set(ferrule, [at(0.002, 0.2), at(0.016, 0.2)]);
    set(tip, [at(0.955, 15), at(0.978, 18), at(1.0, 17.5), at(1.01, 13), at(1.008, 6), at(1.022, -1), at(0.984, -1), at(0.981, 8), at(0.972, 12), at(0.955, 13)]);
    set(plate, [at(0.983, -1.4), at(1.023, -1.4)]);
    const c = p(C);
    touch.setAttribute('cx', c[0].toFixed(1)); touch.setAttribute('cy', c[1].toFixed(1));
  }
  /** aponta outra câmera para o mesmo violino, movendo as peças que já existem (inserir peças novas a cada quadro pesa na página toda) */
  function aim(next) {
    view = next;
    ({ p, box } = projector(view));
    draw().forEach((e, i) => {
      for (const { name, value } of e.attributes) if (!/^(fill|class)$/.test(name) && parts[i].getAttribute(name) !== value) parts[i].setAttribute(name, value);
    });
    paintWidths();
    setBow(last);
  }
  return {
    base: el, moving, setBow, aim,
    get box() { return box; },
    get marker() { return view.marker * Math.min(1.25, Math.sqrt(view.zoom ?? 1)); },
    place(string, cents) { const c = p(onString(string, fingerX(cents))); return { x: c[0], y: c[1] }; },
    /** onde escrever o nome de uma nota: fora do braço, do lado da corda dela, para não cobrir os outros dedos. Direção na tela, a partir do dedo. */
    nameSpot(string, cents) {
      const x = fingerX(cents);
      const s = string > 1 ? 1 : -1;
      const a = p(onString(string, x));
      const b = p([x, s * halfW(x), boardZ(x, halfW(x))]);
      const c = p([x, s * (halfW(x) + 10), boardZ(x, halfW(x))]);
      const l = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
      return { x: b[0] - a[0], y: b[1] - a[1], ux: (c[0] - b[0]) / l, uy: (c[1] - b[1]) / l };
    },
    showBow(v) { on = !!v; setBow(last); },
  };
}
