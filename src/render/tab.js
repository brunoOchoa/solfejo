// Tablatura do violão embaixo da pauta: seis linhas (Mi aguda em cima) e o número da casa em cada corda.
const NS = 'http://www.w3.org/2000/svg';
export const TAB_GAP = 9.5; // entre linhas
export const TAB_H = 5 * TAB_GAP;
const el = (tag, at, text) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(at).forEach(([k, v]) => e.setAttribute(k, typeof v === 'number' ? v.toFixed(1) : v));
  if (text != null) e.textContent = text;
  return e;
};
const yOf = (y, string) => y + (5 - string) * TAB_GAP;

/** Um compasso: x0 a x1, primeira linha em y; clef: a palavra TAB no começo; items: [{ x, string, fret, i }]. Devolve os números desenhados. */
export function drawTab(svg, { x0, x1, y, clef = false, items }) {
  let d = '';
  for (let s = 0; s < 6; s++) d += `M${x0.toFixed(1)} ${yOf(y, s).toFixed(1)}H${x1.toFixed(1)}`;
  svg.append(el('path', { d, class: 'tab-line' }), el('path', { d: `M${x1.toFixed(1)} ${y.toFixed(1)}v${TAB_H}`, class: 'tab-line' }));
  if (clef) [...'TAB'].forEach((c, k) => svg.append(el('text', { x: x0 + 13, y: y + 13.5 + k * 14, class: 'tab-clef', 'text-anchor': 'middle' }, c)));
  return items.map(({ x, string, fret }) => {
    const cy = yOf(y, string);
    const w = fret > 9 ? 15 : 9.5;
    svg.append(el('rect', { x: x - w / 2, y: cy - 5, width: w, height: 10, class: 'tab-bg' }));
    const t = el('text', { x, y: cy + 4, class: 'tab-num', 'text-anchor': 'middle' }, String(fret));
    svg.append(t);
    return t;
  });
}
