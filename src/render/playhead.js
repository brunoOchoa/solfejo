// Barra de posição da pauta. Ela fica fora do desenho, numa camada própria que só se desloca: dentro do SVG, cada passo dela
// obrigava o navegador a repintar a pauta inteira, 60 vezes por segundo.
const div = (cls) => { const e = document.createElement('div'); e.className = cls; return e; };

/** width e height: medidas do viewBox do SVG (as posições são dadas nelas; na tela viram porcentagem e acompanham o tamanho sozinhas) */
export function createPlayhead(svg, width, height) {
  const sheet = div('sheet');
  svg.replaceWith(sheet);
  sheet.style.minWidth = svg.style.minWidth;
  sheet.style.setProperty('--ratio', (width / height).toFixed(4));
  const track = div('ph-track');
  track.setAttribute('aria-hidden', 'true');
  const el = div('playhead');
  const bar = div('ph-bar');
  bar.style.width = `${(22 / width) * 100}%`;
  el.append(bar);
  track.append(el);
  sheet.append(svg, track);
  el.style.display = 'none';
  let row = null;
  return {
    hide() { el.style.display = 'none'; el.style.opacity = ''; },
    /** x no desenho; box: { top, bottom } da linha; glide: desliza até lá em vez de seguir o relógio */
    move(x, box, { glide = false, wait = false } = {}) {
      if (row !== box) {
        row = box;
        el.style.top = `${(box.top / height) * 100}%`;
        el.style.height = `${((box.bottom - box.top) / height) * 100}%`;
      }
      el.classList.toggle('glide', glide);
      el.classList.toggle('wait', wait);
      el.style.display = '';
      el.style.transform = `translateX(${((x / width) * 100).toFixed(3)}%)`; // % da largura da pauta: o elemento tem a largura dela
    },
    fade(p) { el.style.opacity = String(Math.max(0, Math.min(1, p))); },
  };
}
