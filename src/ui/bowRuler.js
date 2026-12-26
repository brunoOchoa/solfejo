// Régua do arco: o arco deitado, do talão (esquerda) à ponta (direita), com o trecho do golpe atual, a posição agora e o próximo golpe.
import { h } from '../dom.js';
import { bowAt, describeStroke } from '../music/bowing.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  if (text != null) e.textContent = text;
  return e;
};
const X = (p) => 44 + p * 380;
const HAIR = 34;

export function createBowRuler() {
  const next = sv('line', { y1: 50, y2: 50, class: 'bw-next' });
  const seg = sv('line', { y1: HAIR, y2: HAIR, class: 'bw-seg' });
  const head = sv('path', { class: 'bw-head' });
  const dot = sv('circle', { cy: HAIR, r: 8, class: 'bw-dot' });
  const live = sv('g', {}); live.append(next, seg, head, dot);
  const svg = sv('svg', { viewBox: '0 0 460 78', class: 'bw-svg', role: 'img', 'aria-label': 'Arco: trecho a usar e posição, do talão à ponta' });
  svg.append(
    sv('path', { d: `M26,${HAIR - 18} Q234,${HAIR - 2} 428,${HAIR - 20} L436,${HAIR - 3}`, class: 'bw-stick' }),
    sv('rect', { x: 18, y: HAIR - 18, width: 26, height: 21, rx: 4, class: 'bw-frog' }),
    sv('line', { x1: 44, y1: HAIR, x2: 434, y2: HAIR, class: 'bw-hair' }),
    ...[['talão', 0], ['meio', 0.5], ['ponta', 1]].flatMap(([t, p]) => [
      sv('line', { x1: X(p), y1: 42, x2: X(p), y2: 55, class: 'bw-tick' }), sv('text', { x: X(p), y: 72, class: 'bw-cap', 'text-anchor': 'middle' }, t),
    ]),
    live,
  );
  const dirEl = h('b', { class: 'bw-dir' });
  const amtEl = h('span', { class: 'bw-amt' });
  const text = h('div', { class: 'bw-text' }, dirEl, amtEl);
  let shown = null;
  return {
    svg,
    text,
    /** s: golpe atual (planBowing) ou null; nx: o próximo; u: fração percorrida (0–1). */
    set(s, nx, u, suggested) {
      live.style.display = s ? '' : 'none';
      if (!s) { dirEl.textContent = ''; amtEl.textContent = ''; shown = null; return; }
      if (s !== shown) {
        shown = s;
        live.setAttribute('class', s.down ? 'bow-down' : 'bow-up');
        const b = X(s.to); const k = s.down ? 1 : -1;
        seg.setAttribute('x1', X(s.from)); seg.setAttribute('x2', b);
        head.setAttribute('d', `M${b - 9 * k},${HAIR - 9} L${b + 2 * k},${HAIR} L${b - 9 * k},${HAIR + 9}`);
        next.style.display = nx ? '' : 'none';
        if (nx) { next.setAttribute('x1', X(nx.from)); next.setAttribute('x2', X(nx.to)); next.setAttribute('class', `bw-next ${nx.down ? 'bow-down' : 'bow-up'}`); }
        const d = describeStroke(s);
        text.className = `bw-text ${s.down ? 'bow-down' : 'bow-up'}`;
        dirEl.textContent = `${s.down ? '⊓' : 'V'} ${d.dir}`;
        amtEl.textContent = `${d.amount}, ${d.zone}${suggested ? ' · sugestão' : ''}`;
      }
      dot.setAttribute('cx', X(bowAt(s, u)).toFixed(1));
    },
  };
}
