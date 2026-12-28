/** Colore (ou, sem cor, devolve à cor da tinta) uma nota já desenhada pelo VexFlow, sem refazer a pauta. */
export function paintNote(g, color) {
  if (!g) return;
  // no VexFlow 5 a cabeça é um glifo de texto e a haste é um retângulo; os dedos e nomes (anotações) ficam como estão
  [g.querySelector(':scope > .vf-notehead > text'), g.querySelector(':scope > rect'), ...g.querySelectorAll(':scope > .vf-flag text')].forEach((p) => {
    if (!p) return;
    if (color) { p.style.fill = color; if (p.tagName !== 'text') p.style.stroke = color; } else { p.style.removeProperty('fill'); p.style.removeProperty('stroke'); }
  });
}
