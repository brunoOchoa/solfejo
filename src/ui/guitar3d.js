// Violão clássico em 3D desenhado em SVG, com as mesmas câmeras do violino (violin3d.js). Medidas em mm, nas proporções de verdade:
// corda de 650, corpo de 490 × 370, braço de 52 na pestana e 62 na 12ª casa. Eixos: x da pestana ao cavalete, y da corda Mi grave (−) à
// aguda (+), z para cima do tampo. A altura 0 é a do espelho.
import { fretX, SCALE_MM } from '../music/guitar.js';
import { projector, smooth, sv } from './violin3d.js';

const JOIN = fretX(12); // o corpo começa na 12ª casa
const FRETS = 19;
const TOP = -7; // tampo
const BACK = TOP - 95;
const HOLE = [478, 43]; // centro e raio da boca
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const halfW = (x) => 26 + (5 * Math.max(0, x)) / JOIN;
const strY = (i, x) => (i - 2.5) * (8.6 + (3.2 * x) / SCALE_MM);
const strZ = (x) => 2.6 + (6 * x) / SCALE_MM;

const HALF = smooth([
  [325, 0], [326, 58], [331, 92], [344, 119], [368, 138], [398, 146], [432, 143], [466, 133], [498, 125], [522, 124], [548, 129], [578, 143],
  [612, 163], [647, 179], [683, 185], [720, 181], [755, 167], [784, 142], [803, 107], [813, 62], [815, 0],
], 3);
const BODY = [...HALF, ...HALF.slice().reverse().map(([x, y]) => [x, -y])];
const inset = (d) => BODY.map(([x, y]) => [570 + (x - 570) * (1 - d / 245), y * (1 - d / 160)]);
const HEAD = [[0, 26], [-10, 27], [-24, 33], [-36, 36], [-160, 38], [-176, 36], [-183, 24], [-186, 12], [-182, 0]];
const headZ = (x) => -1 + 0.2 * x; // a cabeça cai para trás

/** câmeras. O trecho do braço à vista (de x0 a x1) entra depois, em guitarView */
const CAMERAS = {
  above: { eye: [4, -205, 640], roll: -0.017, pad: [26, 6, 58, 6], size: 1000 },
  eye: { eye: [120, -270, 270], roll: -0.37, pad: [22, 10, 46, 10], size: 1000 },
};
export const GUITAR_VIEWS = Object.keys(CAMERAS);
/** câmera `name` enquadrando das casas `from` a `to` (contadas da pestana; 0 mostra também as cordas soltas) */
export function guitarView(name, from = 0, to = 5) {
  const cam = CAMERAS[name] ?? CAMERAS.above;
  const x0 = from <= 1 ? -24 : fretX(from - 1) - 14;
  const x1 = fretX(to) + 5;
  const mid = (x0 + x1) / 2;
  return {
    eye: [mid + cam.eye[0], cam.eye[1], cam.eye[2]], to: [mid, 0, 0], roll: cam.roll, size: cam.size, pad: cam.pad, marker: 1, focus: mid,
    keys: [[x0, -halfW(x0), 0], [x0, halfW(x0), 0], [x1, -halfW(x1), 0], [x1, halfW(x1), 0]],
  };
}
/** onde o dedo aperta a casa f: perto do traste, como se toca */
export const pressX = (f) => fretX(f - 1) + (fretX(f) - fretX(f - 1)) * 0.56;

let serial = 0;
/**
 * Cenário: base (parado, vai num SVG só dele) e moving (cordas acesas).
 * place(corda, casa) → { x, y, k } no desenho (k: px por mm); aim(câmera); setCapo(casa); pluck(corda).
 */
export function createGuitarScene(first) {
  let view = first;
  let { p, box } = projector(view);
  let capo = 0;
  const S = (q) => p(q).slice(0, 2).map((v) => v.toFixed(1)).join(',');
  const pts = (a) => a.map(S).join(' ');
  const poly = (a, at) => sv('polygon', { points: pts(a), ...at });
  const line = (a, at) => sv('polyline', { points: pts(a), fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at });
  const mm = (q, v) => (p(q)[2] * v).toFixed(2);
  const wood = `g3-${++serial}`;
  const defs = sv('defs');
  const gradient = (id, tag, at, stops) => { const g = sv(tag, { id: `${wood}-${id}`, ...at }); g.append(...stops.map(([o, c, a = 1]) => sv('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }))); defs.append(g); };
  gradient('top', 'radialGradient', { cx: 0.45, cy: 0.45, r: 0.7 }, [[0, '#f3c985'], [0.55, '#e3ad62'], [0.85, '#c98a43'], [1, '#a5682d']]);
  gradient('head', 'linearGradient', { x1: 0, y1: 0, x2: 1, y2: 1 }, [[0, '#6b3a22'], [0.5, '#4d2716'], [1, '#33180d']]);
  gradient('hole', 'radialGradient', { cx: 0.5, cy: 0.35, r: 0.7 }, [[0, '#0d0704'], [0.75, '#23130a'], [1, '#41260f']]);
  gradient('capo', 'linearGradient', { x1: 0, y1: 0, x2: 1, y2: 0 }, [[0, '#4c5361'], [0.35, '#9aa3b2'], [0.6, '#6d7585'], [1, '#2d323c']]);
  const fill = (id) => `url(#${wood}-${id})`;
  const ring = (r, z) => span(0, 47, 47).map((k) => [HOLE[0] + r * Math.cos(k * 0.1309), r * Math.sin(k * 0.1309), z]);

  /** tudo o que fica parado, na câmera de agora; devolve sempre as mesmas peças na mesma ordem */
  function draw() {
    const el = [];
    const on = (a, z) => a.map(([x, y]) => [x, y, z]);
    // ---- corpo: fundo, faixa, filete, tampo com os veios, roseta e boca ----
    const top0 = BODY.map(([x, y]) => p([x, y, TOP]));
    const low0 = BODY.map(([x, y]) => p([x, y, BACK]));
    const side = BODY.map((_, i) => {
      const n = (i + 1) % BODY.length;
      const q = [top0[i], top0[n], low0[n], low0[i]];
      const area = q.reduce((t, v, k) => { const w = q[(k + 1) % 4]; return t + v[0] * w[1] - w[0] * v[1]; }, 0);
      return `M${(area < 0 ? q.reverse() : q).map((v) => `${v[0].toFixed(1)},${v[1].toFixed(1)}`).join('L')}Z`;
    }).join('');
    const wide = (x) => { const i = HALF.findIndex((q) => q[0] >= x); return i < 1 ? 0 : HALF[i][1]; };
    const grain = span(-168, 168, 28).map((y) => {
      const xs = span(334, 806, 40).filter((x) => wide(x) - 9 > Math.abs(y));
      const parts = []; // a cintura parte os veios de fora em dois
      xs.forEach((x, i) => { if (i && x - xs[i - 1] < 13) parts[parts.length - 1][1] = x; else parts.push([x, x]); });
      return parts.map(([a, b]) => `M${S([a, y, TOP])}L${S([b, y, TOP])}`).join('');
    }).join('');
    el.push(
      poly(on(BODY, BACK), { fill: '#2a130b' }),
      sv('path', { d: side, fill: '#4a2413', stroke: '#4a2413', 'stroke-width': 0.6 }),
      poly(on(BODY, TOP), { fill: '#3a1c0f', stroke: '#24100a', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }),
      poly(on(inset(3), TOP), { fill: '#f0dcae' }),
      poly(on(inset(5), TOP), { fill: fill('top'), stroke: '#5d3417', 'stroke-width': mm([570, 0, 0], 0.7), 'stroke-linejoin': 'round' }),
      sv('path', { d: grain, stroke: '#8a5522', 'stroke-width': mm([570, 0, 0], 0.7), opacity: 0.2, fill: 'none' }),
      ...[[62, '#6b3517'], [60, '#e9c98a'], [58, '#25503f'], [54, '#e9c98a'], [52.5, '#7c2f1b'], [48.5, '#e9c98a'], [47, '#4a2413']].map(([r, c]) => poly(ring(r, TOP), { fill: c })),
      poly(ring(HOLE[1], TOP), { fill: fill('hole'), stroke: '#2a130b', 'stroke-width': 1 }),
    );
    // ---- cavalete: asas baixas, bloco com as cordas amarradas e rastilho de osso ----
    const block = (x0, x1, y, z, at) => [
      poly([[x0, -y, TOP], [x1, -y, TOP], [x1, -y, z], [x0, -y, z]], { ...at, fill: '#2b140c' }),
      poly([[x0, -y, TOP], [x0, y, TOP], [x0, y, z], [x0, -y, z]], { ...at, fill: '#3a1c10' }),
      poly([[x0, -y, z], [x1, -y, z], [x1, y, z], [x0, y, z]], at),
    ];
    el.push(...block(637, 667, 94, TOP + 5, { fill: '#5d3019', stroke: '#26110a', 'stroke-width': 0.8 }), ...block(642, 667, 42, TOP + 10, { fill: '#6b3a20', stroke: '#26110a', 'stroke-width': 0.8 }));
    el.push(poly([[658, -40, TOP + 10.5], [667, -40, TOP + 10.5], [667, 40, TOP + 10.5], [658, 40, TOP + 10.5]], { fill: '#efe2c4', opacity: 0.9 }), line([[SCALE_MM, -37, strZ(SCALE_MM) - 1], [SCALE_MM, 37, strZ(SCALE_MM) - 1]], { stroke: '#f5ecd6', 'stroke-width': mm([SCALE_MM, 0, 0], 2.6), 'stroke-linecap': 'butt' }));
    // ---- cabeça vazada, com as cordas nos rolos e três cravelhas de cada lado ----
    const both = (half, dz = 0) => [...half.map(([x, y]) => [x, y, headZ(x) + dz]), ...half.slice().reverse().map(([x, y]) => [x, -y, headZ(x) + dz])];
    const pegs = [-62, -98, -134];
    [-1, 1].forEach((s) => pegs.forEach((x) => el.push(
      line([[x, s * 34, headZ(x) - 9], [x, s * 52, headZ(x) - 9]], { stroke: '#c9a75a', 'stroke-width': mm([x, 0, 0], 3.2), 'stroke-linecap': 'butt' }),
      poly([[x - 7, s * 51, headZ(x) - 5], [x + 7, s * 51, headZ(x) - 5], [x + 8, s * 64, headZ(x) - 5], [x, s * 67, headZ(x) - 5], [x - 8, s * 64, headZ(x) - 5]], { fill: '#f3ead6', stroke: '#a5967a', 'stroke-width': 0.8, 'stroke-linejoin': 'round' }),
    )));
    el.push(
      ...[-1, 1].map((s) => poly([...HEAD.slice(0, 7).map(([x, y]) => [x, s * y, headZ(x)]), ...HEAD.slice(0, 7).reverse().map(([x, y]) => [x, s * y, headZ(x) - 19])], { fill: '#2b140b' })),
      poly(both(HEAD), { fill: fill('head'), stroke: '#1f0d07', 'stroke-width': 1, 'stroke-linejoin': 'round' }),
      ...[-1, 1].map((s) => poly([[-44, 8.5], [-152, 8.5], [-157, 13.5], [-152, 21], [-44, 21], [-39, 14]].map(([x, y]) => [x, s * y, headZ(x) + 0.4]), { fill: '#150906', stroke: '#7a4526', 'stroke-width': 0.9, 'stroke-linejoin': 'round' })),
      ...[-1, 1].flatMap((s) => pegs.map((x) => line([[x, s * 8.8, headZ(x) - 4], [x, s * 20.6, headZ(x) - 4]], { stroke: '#efe6d0', 'stroke-width': mm([x, 0, 0], 8), 'stroke-linecap': 'butt' }))),
    );
    for (let i = 0; i < 6; i++) { // a Mi grave e a aguda vão ao rolo mais perto da pestana; as do meio, ao mais longe
      const x = pegs[i < 3 ? i : 5 - i];
      el.push(line([[0, strY(i, 0), strZ(0)], [x, (i < 3 ? -1 : 1) * [17.5, 14.5, 11.5][i < 3 ? i : 5 - i], headZ(x) + 1]], { stroke: i < 3 ? '#d8c08a' : '#efe9dc', 'stroke-width': mm([x, 0, 0], 0.9) }));
    }
    // ---- braço de cedro, espelho de ébano, trastes, marcas e pestana ----
    const end = fretX(FRETS);
    el.push(
      ...[-1, 1].map((s) => poly([[0, s * halfW(0), -6], [JOIN, s * halfW(JOIN), -6], [JOIN, s * halfW(JOIN) * 0.72, -25], [0, s * halfW(0) * 0.72, -21]], { fill: '#8a5230' })),
      ...[-1, 1].map((s) => poly([[0, s * halfW(0), 0], [end, s * halfW(end), 0], [end, s * halfW(end), -6], [0, s * halfW(0), -6]], { fill: '#110c0a' })),
    );
    for (let i = 0; i < 8; i++) { // tiras de tons vizinhos: o brilho da madeira ao longo do braço
      const [a, b] = [-1 + i / 4, -1 + (i + 1) / 4];
      const l = Math.round(37 + 15 * Math.exp(-(((a + b) / 2 - 0.3) ** 2) * 4));
      const c = `rgb(${l + 10},${l},${l - 5})`;
      el.push(poly([[0, a * halfW(0), 0], [end, a * halfW(end), 0], [end, b * halfW(end), 0], [0, b * halfW(0), 0]], { fill: c, stroke: c, 'stroke-width': 0.6 }));
    }
    for (let f = 1; f <= FRETS; f++) {
      const x = fretX(f);
      const w = halfW(x) - 0.6;
      el.push(line([[x + 1.1, -w, 0], [x + 1.1, w, 0]], { stroke: '#000', 'stroke-width': mm([x, 0, 0], 1.6), opacity: 0.45, 'stroke-linecap': 'butt' }), line([[x, -w, 1], [x, w, 1]], { stroke: '#d5cfc0', 'stroke-width': mm([x, 0, 0], 1.7), 'stroke-linecap': 'butt' }));
    }
    [[3, 0], [5, 0], [7, 0], [9, 0], [12, -13], [12, 13]].forEach(([f, y]) => {
      const x = (fretX(f - 1) + fretX(f)) / 2;
      el.push(poly(span(0, 15, 15).map((k) => [x + 3.4 * Math.cos(k * 0.3927), y + 3.4 * Math.sin(k * 0.3927), 0.2]), { fill: '#d9d2c1', opacity: 0.5 }));
    });
    el.push(line([[-2.5, -halfW(0), 1.4], [-2.5, halfW(0), 1.4]], { stroke: '#f4ead2', 'stroke-width': mm([0, 0, 0], 5), 'stroke-linecap': 'butt' }));
    // número das casas, na beira do braço; com capotraste, a conta começa nele
    for (let f = 1; f <= 12; f++) {
      const x = (fretX(f - 1) + fretX(f)) / 2;
      const c = p([x, -halfW(x) - 5.5, -4]);
      el.push(sv('text', { x: c[0].toFixed(1), y: (c[1] + 4).toFixed(1), class: 'g3-num', 'text-anchor': 'middle', opacity: f > capo ? 1 : 0 }, String(Math.max(1, f - capo))));
    }
    // ---- cordas: três bordões de metal e três de nylon ----
    for (let i = 0; i < 6; i++) {
      const a = [[0, strY(i, 0), strZ(0)], [SCALE_MM, strY(i, SCALE_MM), strZ(SCALE_MM)]];
      const w = [1.35, 1.15, 0.95, 1.1, 0.9, 0.78][i];
      const at = [fretX(3), 0, 0];
      el.push(
        line(a.map(([x, y, z]) => [x, y - 1.2, z - 2.2]), { stroke: '#000', 'stroke-width': mm(at, w * 1.1), opacity: 0.35 }),
        line(a, { stroke: i < 3 ? '#8f7440' : '#a9a294', 'stroke-width': mm(at, w * 1.25) }),
        line(a, { stroke: i < 3 ? '#ecd49a' : '#fffaf0', 'stroke-width': mm(at, w * 0.6) }),
        line([a[1], [660, strY(i, 660), TOP + 11]], { stroke: i < 3 ? '#c9ae72' : '#e9e2d3', 'stroke-width': mm(at, w) }),
      );
    }
    // ---- capotraste: barra de metal com borracha, encostada atrás do traste, e o braço da mola do lado da Mi aguda ----
    const c = Math.max(1, capo);
    const x = fretX(c) - 5.5;
    const w = halfW(x) + 3;
    const hide = { opacity: capo ? 1 : 0 };
    const bar = (z, half) => [[x - half, -w, z], [x + half, -w, z], [x + half, w, z], [x - half, w, z]];
    el.push(
      poly(bar(0, 7).map(([a, b, d]) => [a + 2, b - 2, d]), { fill: '#000', opacity: capo ? 0.35 : 0 }),
      poly([[x - 5, -w, 3], [x + 5, -w, 3], [x + 5, -w, 13], [x - 5, -w, 13]], { fill: '#1d2027', ...hide }),
      poly([[x - 6, w, 12], [x + 6, w, 12], [x + 5, w + 13, -6], [x + 3, w + 22, -30], [x - 3, w + 22, -30], [x - 5, w + 13, -6]], { fill: '#3a404c', stroke: '#1a1d23', 'stroke-width': 0.8, 'stroke-linejoin': 'round', ...hide }),
      poly(bar(4, 4.6), { fill: '#1a1c22', ...hide }),
      poly(bar(13, 5.6), { fill: fill('capo'), stroke: '#1f232b', 'stroke-width': 1, 'stroke-linejoin': 'round', ...hide }),
      line([[x - 2, -w + 3, 13.5], [x - 2, w - 3, 13.5]], { stroke: '#fff', 'stroke-width': mm([x, 0, 0], 0.9), opacity: capo ? 0.5 : 0 }),
    );
    return el;
  }
  const parts = draw();
  const el = sv('g', { class: 'g3' });
  el.append(defs, ...parts);
  const moving = sv('g', { class: 'g3-lit' });
  const lit = Array.from({ length: 6 }, () => sv('path', { fill: 'none' }));
  moving.append(...lit);
  const nutX = () => (capo ? fretX(capo) - 5 : 0);
  const paintLit = () => lit.forEach((e, i) => { e.setAttribute('d', `M${S([nutX(), strY(i, nutX()), strZ(nutX())])}L${S([SCALE_MM, strY(i, SCALE_MM), strZ(SCALE_MM)])}`); });
  paintLit();

  function redraw() {
    draw().forEach((e, i) => {
      for (const { name, value } of e.attributes) if (!/^(fill|class)$/.test(name) && parts[i].getAttribute(name) !== value) parts[i].setAttribute(name, value);
      if (e.textContent !== parts[i].textContent) parts[i].textContent = e.textContent;
    });
    paintLit();
  }
  return {
    base: el, moving,
    aim(next) { view = next; ({ p, box } = projector(view)); redraw(); },
    setCapo(f) { if (f !== capo) { capo = f; redraw(); } },
    get box() { return box; },
    get capo() { return capo; },
    get zoom() { return view.zoom ?? 1; },
    /** string: 0 (Mi grave) a 5; fret: casa contada do capotraste (0 = solta) */
    place(string, fret) {
      const x = fret > 0 ? pressX(fret + capo) : nutX() - 11;
      const c = p([x, strY(string, x), fret > 0 ? strZ(x) : strZ(x) + (capo ? 4 : 2)]);
      const n = p([x, strY(string, x) + 1, strZ(x)]);
      return { x: c[0], y: c[1], k: Math.hypot(n[0] - c[0], n[1] - c[1]) };
    },
    /** fora do braço, ao lado da Mi aguda, na altura da casa: onde vai o nome da nota, e para que lado ele fica (vetor de 1 px) */
    nameSpot(string, fret) {
      const x = fret > 0 ? pressX(fret + capo) : nutX() - 11;
      const w = fret > 0 ? halfW(x) : 34;
      const [a, b] = [p([x, w, 0]), p([x, 0, 0])];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      return { x: a[0], y: a[1], ux: (a[0] - b[0]) / d, uy: (a[1] - b[1]) / d };
    },
    /** distância (px) entre duas cordas vizinhas na casa f, contada da pestana: o maior tamanho que uma marca pode ter */
    gap(f) {
      const x = fretX(Math.max(0, f));
      const [a, b] = [p([x, strY(2, x), strZ(x)]), p([x, strY(3, x), strZ(x)])];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    },
    /** a corda acende e apaga, como se tivesse sido tocada */
    pluck(string) { lit[string]?.animate({ opacity: [0.95, 0.6, 0] }, { duration: 620, easing: 'ease-out' }); },
  };
}
