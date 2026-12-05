// Barra no início de cada linha da pauta: fica depois da clave, da armadura e da fórmula de compasso, logo antes da primeira nota
// (e o número do compasso em cima dela). Desenhada à parte, porque a barra inicial do VexFlow fica antes da clave.
const NS = 'http://www.w3.org/2000/svg';

export function addStartBar(svg, stave, number = null) {
  const x = stave.getNoteStartX() - 2;
  const y0 = stave.getYForLine(0);
  const y1 = stave.getYForLine(stave.getNumLines() - 1);
  const line = document.createElementNS(NS, 'line');
  line.setAttribute('x1', x); line.setAttribute('x2', x);
  line.setAttribute('y1', y0); line.setAttribute('y2', y1);
  line.setAttribute('stroke-width', '1.6');
  line.style.stroke = 'currentColor';
  svg.appendChild(line);
  if (number != null) {
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', x); t.setAttribute('y', stave.getYForTopText(0) + 3);
    t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '10'); t.setAttribute('font-weight', '600');
    t.setAttribute('font-family', 'Sora, sans-serif');
    t.style.fill = 'currentColor'; t.style.stroke = 'none';
    t.textContent = String(number);
    svg.appendChild(t);
  }
}
