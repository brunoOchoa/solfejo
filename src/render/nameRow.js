// Nomes das notas numa linha fixa abaixo da pauta (mesma altura em todos os compassos de uma linha),
// em vez de colados a cada nota: com a barra das colcheias embaixo, o nome não "cai" para outra altura.
const NS = 'http://www.w3.org/2000/svg';

/** items: [{ x, headY, text, gap? }]; staveBottom: y da última linha da pauta. Devolve o y da linha de nomes. */
export function drawNameRow(svg, items, staveBottom, { size = 12, family = 'Sora, sans-serif', weight = '600', minBaseline = 0, cls = 'nome-nota' } = {}) {
  if (!items.length) return Math.max(staveBottom + 36, minBaseline);
  const baseline = Math.max(staveBottom + 36, minBaseline, ...items.map((i) => i.headY + (i.gap ?? 28))); // abaixo das hastes para baixo e das linhas suplementares
  items.forEach((i) => {
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', i.x); t.setAttribute('y', baseline);
    t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', size); t.setAttribute('font-weight', weight);
    t.setAttribute('font-family', family);
    t.setAttribute('class', cls);
    t.style.stroke = 'none';
    t.textContent = i.text;
    svg.appendChild(t);
  });
  return baseline;
}
