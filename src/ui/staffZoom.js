// Controles ocultos: o espaço que sobra é da pauta. Primeiro mais linhas; se não couber mais uma, notas maiores.
import { isLite } from '../perf.js';

const MAX = 1.5; // notas até 50% maiores

/**
 * free: altura livre para a pauta (px); line: altura de uma linha sem zoom (px); layout(zoom) → { rows, perRow }; least: mínimo de linhas à vista.
 * Devolve { zoom, shown }: o maior zoom que não mostra menos música do que sem zoom, e quantas linhas ficam à vista.
 */
export function fitStaff({ free, line, layout, least = 1, most = 6 }) {
  const count = (z) => Math.floor(free / (line * z));
  const all = (z) => layout(z).rows * line * z + 20 * z + 8 <= free; // tudo à vista (20: folga embaixo do desenho; 8: moldura)
  const plain = layout(1);
  const shown = Math.max(least, Math.min(most, count(1)));
  for (let z = MAX; z > 1.02; z = Math.round((z - 0.02) * 100) / 100) {
    const now = layout(z);
    if (all(z)) return { zoom: z, shown: now.rows };
    if (shown < plain.rows && now.perRow === plain.perRow && count(z) >= shown) return { zoom: z, shown };
  }
  return { zoom: 1, shown };
}

/** A pauta vai da altura `from` até a de agora, junto com os controles que somem ou voltam. */
export function growStaff(staff, from) {
  const to = staff.offsetHeight;
  if (Math.abs(to - from) < 2 || isLite() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const opts = { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' };
  staff.animate({ height: [`${from}px`, `${to}px`], maxHeight: [`${from}px`, `${to}px`] }, opts);
  staff.querySelector('svg')?.animate({ opacity: [0.25, 1] }, opts);
}
