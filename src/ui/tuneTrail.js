// Rastro da afinação (afinador): fica logo abaixo do medidor e usa o mesmo eixo horizontal — o centro é
// "afinada", a esquerda é grave e a direita é aguda. O tempo corre para baixo: a ponta de cima é agora e o
// rastro vai sumindo em ~3 s. Sem som, não desenha nada além da faixa verde (o espaço fica reservado).
import { h } from '../dom.js';
import { advice } from '../music/tuner.js';

const WINDOW = 3000; // ms de histórico visível
const GAP = 140; // ms sem leitura que quebram a linha
const SMOOTH_MS = 140; // suavização extra só do desenho: o arco e a leitura variam alguns cents o tempo todo, o rastro mostra a tendência

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v) => cs.getPropertyValue(v).trim();
  return { ink: g('--ink'), muted: g('--muted'), line: g('--line'), ok: g('--ok') || '#3c9', near: g('--warn') || '#e9a23b', far: g('--err') || '#e5484d', font: getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif' };
}

export function createTuneTrail({ height = 96 } = {}) {
  const canvas = h('canvas', { class: 'tt-canvas', 'aria-hidden': 'true', style: `height:${height}px` });
  const msg = h('p', { class: 'hint tt-msg' });
  const el = h('div', { class: 'tn-trail' }, canvas, msg);
  const g = canvas.getContext('2d');
  let colors = readColors();
  const onScheme = () => { colors = readColors(); };
  window.addEventListener('themechange', onScheme);

  let samples = []; // { t, c (cents) | null, label }
  let ema = null; // { t, c, label } — valor suavizado do rastro
  let lastLabel = ''; // nome só aparece quando a nota muda (não a cada pausa)
  let tol = 5;
  let raf = 0;
  let alive = true;

  function draw() {
    if (!alive) return;
    raf = requestAnimationFrame(draw);
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const now = performance.now();
    const x = (c) => W * (0.5 + Math.max(-50, Math.min(50, c)) / 100);
    const y = (t) => ((now - t) / WINDOW) * H;

    // faixa de "afinada" (mesma do medidor) e o centro, bem discretos
    g.globalAlpha = 0.16;
    g.fillStyle = colors.ok;
    g.fillRect(x(-tol), 0, x(tol) - x(-tol), H);
    g.globalAlpha = 1;
    g.strokeStyle = colors.line;
    g.lineWidth = 1;
    g.setLineDash([2, 4]);
    g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
    g.setLineDash([]);

    // rastro: cor pelo quanto está fora, apagando com o tempo
    while (samples.length && samples[0].t < now - WINDOW - 300) samples.shift();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    let prev = null;
    const labels = [];
    for (const s of samples) {
      if (s.c == null) { prev = null; continue; }
      const p = { x: x(s.c), y: y(s.t), t: s.t, c: s.c, label: s.label };
      if (s.mark) labels.push(p);
      if (prev && p.t - prev.t <= GAP && prev.label === p.label) {
        const age = Math.min(1, (now - p.t) / WINDOW);
        g.globalAlpha = 1 - age * 0.85;
        g.strokeStyle = colors[advice(p.c, tol).kind];
        g.lineWidth = 4 - age * 2;
        g.beginPath(); g.moveTo(prev.x, prev.y); g.lineTo(p.x, p.y); g.stroke();
      }
      prev = p;
    }
    g.globalAlpha = 1;
    // ponta (agora): bolinha na cor do estado
    if (prev && now - prev.t < 250) {
      g.fillStyle = colors[advice(prev.c, tol).kind];
      g.beginPath(); g.arc(prev.x, Math.max(5, prev.y), 5, 0, Math.PI * 2); g.fill();
    }
    // nome da nota onde ela começou (só quando muda), ao lado do rastro
    g.font = `700 11px ${colors.font}`;
    g.textBaseline = 'middle';
    for (const l of labels) {
      if (!l.label) continue;
      const age = Math.min(1, (now - l.t) / WINDOW);
      g.globalAlpha = 0.9 - age * 0.8;
      g.fillStyle = colors.muted;
      const right = l.x < W - 60;
      g.textAlign = right ? 'left' : 'right';
      g.fillText(l.label, l.x + (right ? 10 : -10), Math.max(8, Math.min(H - 8, l.y)));
    }
    g.globalAlpha = 1;
    g.textAlign = 'start';
  }
  raf = requestAnimationFrame(draw);

  return {
    el,
    /** cents em relação à nota alvo (null = sem som); label = nome da nota alvo */
    push(t, cents, label = '') {
      if (cents == null) { ema = null; samples.push({ t, c: null, label }); return; }
      if (ema && ema.label === label && t - ema.t <= GAP) ema.c += (cents - ema.c) * (1 - Math.exp(-(t - ema.t) / SMOOTH_MS));
      else ema = { c: cents, label };
      ema.t = t;
      const mark = label !== lastLabel;
      lastLabel = label;
      samples.push({ t, c: ema.c, label, mark });
    },
    setTol(v) { tol = v; },
    setMessage(text) { msg.textContent = text || ''; },
    reset() { samples = []; ema = null; lastLabel = ''; },
    destroy() { alive = false; cancelAnimationFrame(raf); window.removeEventListener('themechange', onScheme); },
  };
}
