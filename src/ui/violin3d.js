// Violino em 3D desenhado em SVG: a mesma peça vista por câmeras diferentes. Medidas em mm, com licenças para caber na tela:
// as cordas são mais separadas e o corpo começa antes do real (o braço acaba logo depois da 1ª posição).
// Eixos: x da pestana ao cavalete, y da corda Sol (−) à Mi (+), z para cima do tampo.
import { stringFraction, VIOLIN_STRINGS } from '../music/fingering.js';
import { bowAt } from '../music/bowing.js';

const NS = 'http://www.w3.org/2000/svg';
export const sv = (tag, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  if (text != null) e.textContent = text;
  return e;
};

/** Câmeras. eye/to: de onde e para onde olha; roll: inclinação da cabeça; keys: pontos que têm de aparecer; size: escala do desenho. */
export const VIOLIN_VIEWS = {
  above: { // um pouco acima do ombro: braço grande, deitado
    eye: [235, -270, 470], to: [125, 0, 0], roll: -0.09, size: 560, pad: [16, 6, 4, 22],
    keys: [[-20, -30, 0], [0, 32, 0], [246, -40, 0], [246, 40, 14]], nameX: -14, nameSpread: 1.15, marker: 1.1, nameSide: false,
  },
  eye: { // o que se vê com o violino no queixo, olhando para a esquerda
    eye: [400, -70, 330], to: [90, 14, 0], roll: -0.2, size: 330, pad: [20, 60, 8, 60],
    keys: [[-16, -26, 0], [-10, 30, 0], [250, -40, -10], [250, 40, 14]], nameX: -15, nameSpread: 1.8, marker: 0.95, nameSide: true,
  },
};

const SCALE = 328; // corda inteira: dá a distância real entre os dedos
const WIDE = 1.75; // quanto as larguras são exageradas
const END = 188; // fim do espelho
const BOW_X = 214;
const BRIDGE = 242;
const BOW_LEN = 330;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

const halfW = (x) => (17 + (5 * x) / 270) * WIDE; // meia largura do espelho
const boardZ = (x, y) => (7 * x) / 270 - (y / WIDE) ** 2 / 70; // o espelho é curvo
const strY = (i, x) => (i - 1.5) * (8.8 + (2.8 * x) / BRIDGE) * WIDE * 0.93;
const strZ = (i, x) => 1.2 + (14 * x) / BRIDGE + [-3.4, -0.2, -0.2, -3.4][i] * (0.35 + (0.65 * x) / BRIDGE);
const onString = (i, x) => [x, strY(i, x), strZ(i, x)];

/** Projeção de uma câmera: { p(ponto) → [x, y, px por mm], box: [x, y, largura, altura] }. */
export function projector(view) {
  const f = norm(add(view.to, view.eye, -1));
  const r = norm(cross(f, [0, 0, 1]));
  const u = cross(r, f);
  const c = Math.cos(view.roll);
  const s = Math.sin(view.roll);
  const raw = (q) => {
    const d = add(q, view.eye, -1);
    const z = dot(d, f);
    const x = dot(d, r) / z;
    const y = -dot(d, u) / z;
    return [x * c - y * s, x * s + y * c, 1 / z];
  };
  const ks = view.keys.map(raw);
  const x0 = Math.min(...ks.map((q) => q[0]));
  const y0 = Math.min(...ks.map((q) => q[1]));
  const w = Math.max(...ks.map((q) => q[0])) - x0;
  const h = Math.max(...ks.map((q) => q[1])) - y0;
  const k = view.size / Math.max(w, h);
  const [t, ri, b, l] = view.pad;
  return { p: (q) => { const a = raw(q); return [(a[0] - x0) * k + l, (a[1] - y0) * k + t, a[2] * k]; }, box: [0, 0, w * k + l + ri, h * k + t + b] };
}

// contorno do corpo (metade), suavizado
const HALF = [[104, 0], [106, 34], [116, 58], [134, 70], [156, 70], [174, 62], [186, 50], [204, 43], [232, 42], [254, 47], [266, 60], [284, 80], [312, 92], [342, 90], [366, 72], [380, 40], [384, 0]].map(([x, y]) => [x, y * 1.35]);
function outline() {
  const r = [];
  for (let i = 0; i < HALF.length - 1; i++) {
    const q = [HALF[Math.max(0, i - 1)], HALF[i], HALF[i + 1], HALF[Math.min(HALF.length - 1, i + 2)]];
    for (let t = 0; t < 1; t += 0.25) {
      r.push([0, 1].map((d) => 0.5 * (2 * q[1][d] + (q[2][d] - q[0][d]) * t + (2 * q[0][d] - 5 * q[1][d] + 4 * q[2][d] - q[3][d]) * t * t + (3 * q[1][d] - q[0][d] - 3 * q[2][d] + q[3][d]) * t ** 3)));
    }
  }
  r.push(HALF[HALF.length - 1]);
  return [...r, ...r.slice().reverse().map(([x, y]) => [x, -y])];
}
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/**
 * Cenário de uma visão ('above' | 'eye'): base (parado, vai num SVG só dele) e moving (corda acesa e arco).
 * place(corda, cents) → { x, y } no desenho; setBow(golpe | null, corda, fração); showBow(liga); setZoom(k): tamanho das letras.
 */
export function createViolinScene(name) {
  const view = VIOLIN_VIEWS[name] ?? VIOLIN_VIEWS.above;
  const { p, box } = projector(view);
  const S = (q) => p(q).slice(0, 2).map((v) => v.toFixed(1)).join(',');
  const pts = (a) => a.map(S).join(' ');
  const poly = (a, at) => sv('polygon', { points: pts(a), ...at });
  const line = (a, at) => sv('polyline', { points: pts(a), fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at });
  const mm = (q, v) => (p(q)[2] * v).toFixed(1);
  const el = sv('g', { class: `v3 v3-${name}` });

  // ---- corpo ----
  const grad = sv('radialGradient', { id: `v3-wood-${name}`, cx: 0.45, cy: 0.35, r: 0.8 });
  grad.append(...[[0, '#d9782f'], [0.6, '#a64d1a'], [1, '#6b2b0d']].map(([o, c]) => sv('stop', { offset: o, 'stop-color': c })));
  const out = outline();
  el.append(grad, poly(out.map(([x, y]) => [x, y, -54]), { fill: '#3c1808' }));
  out.forEach((a, i) => { const b = out[(i + 1) % out.length]; el.append(poly([[...a, -24], [...b, -24], [...b, -54], [...a, -54]], { fill: '#6b2f12', stroke: '#6b2f12', 'stroke-width': 0.6 })); });
  el.append(
    poly(out.map(([x, y]) => [x, y, -24]), { fill: `url(#v3-wood-${name})`, stroke: '#4a1f0b', 'stroke-width': 2.5 }),
    poly(out.map(([x, y]) => [244 + (x - 244) * 0.95, y * 0.93, -23]), { fill: 'none', stroke: '#5a2a10', opacity: 0.7 }),
    ...[-1, 1].map((s) => line(span(0, 1, 16).map((t) => [212 + 62 * t, s * (33 + 13 * t + 4 * Math.sin(t * 6.28)) * 1.3, -21]), { stroke: '#1c0a03', 'stroke-width': mm([244, 0, 0], 3.4) })),
  );
  // ---- cravelhal, voluta e braço ----
  el.append(
    poly([[-6, -halfW(0) * 0.9, -4], [-6, halfW(0) * 0.9, -4], [-78, 14, -16], [-78, -14, -16]], { fill: '#7a3a17', stroke: '#4a1f0b' }),
    poly([[-10, -halfW(0) * 0.45, -3], [-10, halfW(0) * 0.45, -3], [-66, 7, -13], [-66, -7, -13]], { fill: '#2a1207' }),
  );
  [[-22, 1], [-34, -1], [-46, 1], [-58, -1]].forEach(([x, s]) => {
    const c = p([x, s * 44, -10]);
    el.append(line([[x, 0, -10], [x, s * 40, -10]], { stroke: '#2b2733', 'stroke-width': mm([x, 0, 0], 4) }), sv('ellipse', { cx: c[0], cy: c[1], rx: c[2] * 7, ry: c[2] * 5, fill: '#363141' }));
  });
  const vol = p([-90, 0, -14]);
  el.append(
    sv('circle', { cx: vol[0], cy: vol[1], r: vol[2] * 14, fill: '#8a4419', stroke: '#4a1f0b', 'stroke-width': 2 }),
    sv('circle', { cx: vol[0], cy: vol[1], r: vol[2] * 6, fill: 'none', stroke: '#4a1f0b', 'stroke-width': 2 }),
    ...[-1, 1].map((s) => poly([[0, s * halfW(0), -3], [112, s * halfW(112), -2], [112, s * halfW(112) * 0.7, -26], [0, s * halfW(0) * 0.7, -20]], { fill: '#8a4419' })),
    ...[-1, 1].map((s) => { const a = boardZ(0, halfW(0)); const b = boardZ(END, halfW(END)); return poly([[0, s * halfW(0), a], [END, s * halfW(END), b], [END, s * halfW(END), b - 7], [0, s * halfW(0), a - 6]], { fill: '#0c0b12' }); }),
  );
  // ---- espelho: tiras com brilho no meio, para parecer curvo; guias onde ficam os dedos ----
  const strip = (x, k) => [x, k * halfW(x), boardZ(x, k * halfW(x))];
  for (let i = 0; i < 14; i++) {
    const a = -1 + i / 7;
    const b = a + 1 / 7;
    const l = Math.round(30 + 34 * Math.exp(-(((a + b) / 2 - 0.25) ** 2) * 3));
    const c = `rgb(${l},${l - 3},${l + 14})`;
    el.append(poly([strip(0, a), strip(END, a), strip(END, b), strip(0, b)], { fill: c, stroke: c, 'stroke-width': 0.7 }));
  }
  [2, 4, 5, 7].forEach((n) => { const x = SCALE * stringFraction(n * 100); el.append(line(span(-1, 1, 8).map((k) => strip(x, k)), { stroke: '#8f7dff', 'stroke-width': mm([x, 0, 0], 1.1), opacity: 0.55 })); });
  el.append(line(span(-1, 1, 8).map((k) => add(strip(0, k), [0, 0, 1.5])), { stroke: '#e9dcc0', 'stroke-width': mm([0, 0, 0], 4.5), 'stroke-linecap': 'butt' }));
  // ---- cavalete e estandarte ----
  const top = span(-1, 1, 14).map((k) => [BRIDGE, k * 36, 14 - 5 * k * k]);
  const feet = [[40, -23], [22, -23], [12, -10], [-12, -10], [-22, -23], [-40, -23]];
  el.append(
    poly([...top, ...feet.map(([y, z]) => [BRIDGE, y, z])], { fill: '#d9a865', stroke: '#8a5a28', 'stroke-width': 1.5 }),
    poly([...top, ...top.slice().reverse().map((q) => add(q, [8, 0, 0]))], { fill: '#f0c98c', stroke: '#8a5a28' }),
    poly([[290, -26, 2], [290, 26, 2], [372, 13, -14], [372, -13, -14]], { fill: '#15131c', stroke: '#000' }),
  );
  // ---- cordas ----
  [0, 1, 2, 3].forEach((i) => {
    const a = [onString(i, 0), onString(i, BRIDGE)];
    const s = line(a, { class: 'v3-string', 'stroke-width': 1.5 + (3 - i) * 0.45 });
    el.append(line(a, { stroke: '#000', 'stroke-width': 3 + (3 - i) * 0.5, opacity: 0.35, transform: 'translate(1,2)' }), line([a[1], [292, (i - 1.5) * 13, 3]], { stroke: '#b9bccb', 'stroke-width': 1.6, opacity: 0.7 }), s);
  });
  const names = VIOLIN_STRINGS.names.map((t, i) => { const c = p([view.nameX, strY(i, 0) * view.nameSpread, 2]); const g = sv('g', {}); g.append(sv('text', { y: 4, class: 'fb-name v3-name', 'text-anchor': 'middle' }, t)); g.at = c; el.append(g); return g; });
  const setZoom = (k) => names.forEach((g) => g.setAttribute('transform', `translate(${g.at[0].toFixed(1)},${g.at[1].toFixed(1)}) scale(${k.toFixed(2)})`));
  setZoom(1);

  // ---- arco: as peças são criadas uma vez; a cada quadro só mudam os pontos ----
  const bow = sv('g', { class: 'v3-bow' });
  const w = (v) => mm([BOW_X, 0, 0], v);
  const part = (tag, at) => { const e = sv(tag, { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...at }); bow.append(e); return e; };
  const shade = part('polyline', { stroke: '#000', 'stroke-width': w(6), opacity: 0.35, transform: 'translate(5,9)' });
  const hair = part('polyline', { stroke: '#efe6d2', 'stroke-width': w(3) });
  const seg = part('polyline', { class: 'v3-seg', 'stroke-width': w(5) });
  const stickA = part('polyline', { stroke: '#5a260c', 'stroke-width': w(5) });
  const stickB = part('polyline', { stroke: '#b8622c', 'stroke-width': w(2.6) });
  const tip = part('polygon', { fill: '#efe6d2', stroke: '#5a260c' });
  const frog = part('polygon', { fill: '#17151d', stroke: '#8c8fa3', 'stroke-width': 1.2 });
  const touch = part('circle', { class: 'v3-touch', r: Math.max(7, w(4.4)) });
  const arrowA = part('path', { stroke: '#0b0d1a', 'stroke-width': 8, opacity: 0.6 });
  const arrowB = part('path', { class: 'v3-arrow', 'stroke-width': 4 });
  bow.style.display = 'none';
  const lit = sv('polyline', { class: 'v3-lit', fill: 'none' }); // a corda que está tocando
  const moving = sv('g', {});
  moving.append(lit, bow);
  let on = false;
  let has = false;
  const paint = () => { bow.style.display = on && has ? '' : 'none'; lit.style.display = bow.style.display; };
  paint();
  function setBow(s, string, u) {
    has = !!s;
    paint();
    if (!s || !on) return;
    bow.classList.toggle('bow-down', s.down);
    bow.classList.toggle('bow-up', !s.down);
    const C = onString(string, BOW_X);
    lit.setAttribute('points', pts([onString(string, 0), onString(string, BRIDGE)]));
    const tilt = [0.34, 0.12, -0.12, -0.34][string]; // cada corda pede uma altura do braço direito
    const d = [0, Math.cos(tilt), Math.sin(tilt)];
    const up = [-0.35, -Math.sin(tilt) * 0.93, Math.cos(tilt) * 0.93];
    const pos = bowAt(s, u);
    const at = (q, h = 0) => add(add(C, d, (pos - q) * BOW_LEN), up, h); // q: 0 = talão (lado da corda Mi), 1 = ponta
    const set = (e, a) => e.setAttribute('points', pts(a));
    set(shade, [at(0), at(1)]); set(hair, [at(0), at(1)]); set(seg, [at(s.from), at(s.to)]);
    const stick = span(-0.06, 1, 14).map((q) => at(q, 17 - 9 * Math.sin(Math.PI * Math.max(0, q))));
    set(stickA, stick); set(stickB, stick);
    set(tip, [at(1, 17), at(1.015, -1), at(0.985, -1), at(0.965, 15)]);
    set(frog, [at(-0.045, -2), at(0.045, -2), at(0.03, 15), at(-0.04, 17)]);
    const c = p(C);
    touch.setAttribute('cx', c[0].toFixed(1)); touch.setAttribute('cy', c[1].toFixed(1));
    const base = add(C, [30, 0, 8]); // seta do sentido, sobre o cavalete
    const k = s.down ? 26 : -26;
    const a = p(add(base, d, -k));
    const b = p(add(base, d, k));
    const g = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const wing = (x) => `${(b[0] - 13 * Math.cos(g + x)).toFixed(1)},${(b[1] - 13 * Math.sin(g + x)).toFixed(1)}`;
    const path = `M${a[0].toFixed(1)},${a[1].toFixed(1)} L${b[0].toFixed(1)},${b[1].toFixed(1)} M${wing(-0.55)} L${b[0].toFixed(1)},${b[1].toFixed(1)} L${wing(0.55)}`;
    arrowA.setAttribute('d', path); arrowB.setAttribute('d', path);
  }
  return {
    base: el, moving, box, setBow, setZoom,
    marker: view.marker,
    nameSide: view.nameSide,
    place(string, cents) { const c = p(onString(string, Math.min(BRIDGE, SCALE * stringFraction(Math.max(0, cents))))); return { x: c[0], y: c[1] }; },
    showBow(v) { on = !!v; paint(); },
  };
}
