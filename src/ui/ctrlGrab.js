// Alça para recolher os controles (instrumento/área, modos e ferramentas) no celular, arrastando para cima ou para baixo.
// Fica entre os controles e a pauta; recolhidos, sobra só a alça para trazê-los de volta. Toque também alterna.
import { load, save } from '../storage.js';

const KEY = 'ui.ctrlHide';

export function initCtrlGrab() {
  const view = document.getElementById('view');
  if (!view) return;
  let hidden = !!load(KEY, false);
  const apply = () => {
    document.body.classList.toggle('ctrl-hide', hidden);
    view.querySelectorAll('.ctrl-grab').forEach((g) => g.setAttribute('aria-expanded', String(!hidden)));
  };
  let animT = 0;
  const setHidden = (v) => {
    if (v === hidden) return;
    hidden = v;
    save(KEY, v);
    document.body.classList.add('ctrl-anim'); // durante a animação o conteúdo é cortado; depois fica solto (menus dos selects abrem por fora)
    clearTimeout(animT);
    animT = setTimeout(() => document.body.classList.remove('ctrl-anim'), 380);
    apply();
  };

  function make() {
    const bar = document.createElement('span');
    bar.className = 'cg-bar';
    const g = document.createElement('div');
    g.className = 'ctrl-grab';
    g.setAttribute('role', 'button');
    g.setAttribute('tabindex', '0');
    g.setAttribute('aria-label', 'Recolher ou mostrar os controles');
    g.append(bar);
    let y0 = null;
    let moved = false;
    g.addEventListener('pointerdown', (e) => { y0 = e.clientY; moved = false; g.setPointerCapture?.(e.pointerId); });
    g.addEventListener('pointermove', (e) => {
      if (y0 == null) return;
      const dy = e.clientY - y0;
      if (dy < -18) { setHidden(true); moved = true; y0 = e.clientY; } // arrastou para cima: recolhe
      else if (dy > 18) { setHidden(false); moved = true; y0 = e.clientY; } // para baixo: mostra
    });
    const end = () => { y0 = null; };
    g.addEventListener('pointerup', () => { if (y0 != null && !moved) setHidden(!hidden); end(); });
    g.addEventListener('pointercancel', end);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setHidden(!hidden); } });
    return g;
  }

  // as telas de Praticar são montadas dinamicamente: põe a alça antes da pauta sempre que uma aparecer
  let pending = 0;
  const ensure = () => {
    pending = 0;
    const grid = view.querySelector(':scope > .inst-grid');
    const first = view.querySelector(':scope > .pbar-bar');
    if (grid && first && !view.querySelector(':scope > .ctrl-wrap')) {
      // embrulha os controles que vêm antes da pauta, para recolher tudo de uma vez com animação de altura
      const wrap = document.createElement('div');
      wrap.className = 'ctrl-wrap';
      const inner = document.createElement('div');
      inner.className = 'ctrl-wrap-in';
      wrap.append(inner);
      const items = [];
      for (const el of view.children) { if (el === grid) break; if (el.matches('.psub, .pbar-bar, .quick, .pbar-fab')) items.push(el); }
      items[0].before(wrap);
      inner.append(...items);
      grid.before(make());
    }
    apply();
  };
  new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(ensure); }).observe(view, { childList: true, subtree: true });
  ensure();
}
