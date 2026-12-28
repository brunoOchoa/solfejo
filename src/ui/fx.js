// Efeitos de recompensa: partículas, texto flutuante, tremida e combo. Só usa transform/opacity (leve, não atrapalha a escuta).
import { sfx } from './sfx.js';
import { isLite } from '../perf.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let layer = null;
function getLayer() {
  if (!layer || !layer.isConnected) {
    layer = document.createElement('div');
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);
  }
  return layer;
}

const VAR = { perfect: '--ok', good: '--ok', ok: '--ok', tune: '--brand', warn: '--warn', err: '--err', extra: '--err' };
const colorOf = (kind) => `var(${VAR[kind] || '--brand'})`;

/** Centro de um elemento em coordenadas da janela. */
function center(el) {
  if (!el || !el.isConnected) return { x: innerWidth / 2, y: innerHeight / 2 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function spawn(cls, x, y) {
  const e = document.createElement('span');
  e.className = cls;
  e.style.left = `${x}px`;
  e.style.top = `${y}px`;
  getLayer().append(e);
  return e;
}

// As partículas vivem numa tela (canvas) só, pequena e em volta do ponto: uma camada para o navegador juntar, e não uma por
// bolinha (em notas rápidas eram mais de 40 ao mesmo tempo).
let dots = null; // { el, g, size, raf }
let live = [];
function drawDots(now) {
  const { el, g, size } = dots;
  g.clearRect(0, 0, size, size);
  live = live.filter((p) => now < p.t0 + p.ms);
  for (const p of live) {
    const t = Math.max(0, (now - p.t0) / p.ms);
    const e = 1 - (1 - t) ** 3;
    g.globalAlpha = 1 - t;
    g.fillStyle = p.color;
    g.beginPath();
    g.arc(size / 2 + p.dx * e, size / 2 + p.dy * e, p.r * (1 - 0.8 * e), 0, Math.PI * 2);
    g.fill();
  }
  dots.raf = live.length ? requestAnimationFrame(drawDots) : 0;
  if (!live.length) el.style.display = 'none';
}

/** Explosão de partículas ao redor de um elemento. */
export function burst(anchor, kind = 'ok', { n = 16, spread = 70 } = {}) {
  if (reduced() || isLite()) return;
  const { x, y } = center(anchor);
  const size = Math.ceil(spread * 2.6 + 40);
  if (!dots) { const el = document.createElement('canvas'); el.className = 'fx-dots'; dots = { el, g: el.getContext('2d'), size: 0, raf: 0 }; }
  const { el, g } = dots;
  if (!live.length || size > dots.size) { el.width = el.height = size; dots.size = size; }
  if (el.parentNode !== getLayer()) getLayer().append(el);
  el.style.display = '';
  el.style.left = `${x - dots.size / 2}px`;
  el.style.top = `${y - dots.size / 2}px`;
  g.canvas.style.color = colorOf(kind);
  const { color } = getComputedStyle(el);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.6;
    const d = spread * (0.55 + Math.random() * 0.75);
    live.push({ t0, ms: 520 + Math.random() * 260, dx: Math.cos(a) * d, dy: Math.sin(a) * d + 14, r: 2 + Math.random() * 2.5, color });
  }
  if (!dots.raf) dots.raf = requestAnimationFrame(drawDots);
}

/** Texto que sobe e some ("Perfeito +10"). */
export function pop(anchor, text, kind = 'ok') {
  if (reduced() || !text) return;
  const { x, y } = center(anchor);
  const t = spawn(`fx-pop ${kind}`, x, y - 10);
  t.textContent = text;
  t.style.color = colorOf(kind);
  t.animate([
    { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%,-14px) scale(1.12)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%,-52px) scale(1)', opacity: 0 },
  ], { duration: 900, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' }).onfinish = () => t.remove();
}

let ring = null;
/**
 * Brilho de borda no painel (acerto ou erro): um aro pronto que cresce e some. Animar a sombra do próprio painel repintava a
 * tela inteira a cada nota certa.
 */
export function flash(el, kind = 'ok') {
  if (reduced() || isLite() || !el?.isConnected) return;
  const r = el.getBoundingClientRect();
  if (!ring?.isConnected) { ring = spawn('fx-ring', 0, 0); }
  ring.getAnimations().forEach((a) => a.cancel());
  Object.assign(ring.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderColor: colorOf(kind) });
  const grow = `scale(${(1 + 16 / r.width).toFixed(4)}, ${(1 + 16 / r.height).toFixed(4)})`;
  ring.animate([{ transform: 'scale(1)', opacity: 0.7 }, { transform: grow, opacity: 0 }], { duration: 520, easing: 'ease-out' });
}

// ---- combo ----
let combo = 0;
let best = 0;
export const getCombo = () => combo;
function emit() { window.dispatchEvent(new CustomEvent('combochange', { detail: { combo, best } })); }
export function resetCombo() { if (combo) { combo = 0; emit(); } }

/**
 * Reação a um resultado. kind: perfect | good | ok (acerto) · warn (quase) · err | extra (erro).
 * anchor: elemento de onde saem os efeitos (a pauta). panel: elemento que pisca (opcional).
 */
export function hit(anchor, kind, text = '', panel = null) {
  const good = kind === 'perfect' || kind === 'good' || kind === 'ok';
  sfx(kind === 'good' ? 'ok' : kind === 'tune' ? 'warn' : kind === 'extra' ? 'err' : kind);
  if (good) {
    combo += 1;
    best = Math.max(best, combo);
    emit();
    burst(anchor, kind, { n: kind === 'perfect' ? 22 : 14 });
    pop(anchor, combo >= 3 ? `${text || 'Certo'} ×${combo}` : text, kind);
    flash(panel || anchor, 'ok');
  } else if (kind === 'warn' || kind === 'tune') {
    pop(anchor, text, kind);
  } else {
    resetCombo();
    pop(anchor, text, 'err');
    flash(panel || anchor, 'err');
  }
}
