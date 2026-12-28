// Escolha do instrumento: no computador, uma fileira de símbolos; no celular, um botão que abre a lista.
import { h } from '../dom.js';

/** items: { id: { label, icon } }; desc: { id: texto pequeno na lista }. Devolve o elemento, com paint() e close(). */
export function instrumentPicker({ items, get, onPick, desc = {} }) {
  const btn = h('button', { class: 'btn pk-btn', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', title: 'Escolher o instrumento', onclick: () => open() });
  const seg = h('div', { class: 'seg pk-seg', role: 'tablist', 'aria-label': 'Instrumento' });
  const el = h('div', { class: 'pk' }, seg, btn);
  let list = null;
  const choose = (id) => { if (id !== get()) onPick(id); };

  el.paint = () => {
    const cur = items[get()] ? get() : Object.keys(items)[0];
    btn.replaceChildren(h('span', { class: 'pk-ic', text: items[cur].icon }), h('span', { class: 'chev', 'aria-hidden': 'true', text: '▾' }));
    btn.setAttribute('aria-label', `Instrumento: ${items[cur].label}. Trocar.`);
    seg.replaceChildren(...Object.entries(items).map(([id, p]) => h('button', {
      class: `seg-btn${id === cur ? ' active' : ''}`, type: 'button', role: 'tab', 'data-instr': id, title: p.label, 'aria-label': p.label, 'aria-selected': String(id === cur),
      onclick: () => choose(id),
    }, h('span', { class: 'pk-ic', text: p.icon }), h('span', { class: 'pk-lb', text: p.label }))));
  };

  function close(refocus = false) {
    if (!list) return;
    const l = list;
    list = null;
    l.classList.add('out');
    setTimeout(() => l.remove(), 120);
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onWin);
    window.removeEventListener('scroll', onWin, true);
    if (refocus) btn.focus({ preventScroll: true });
  }
  const onOutside = (e) => { if (!list?.contains(e.target) && !btn.contains(e.target)) close(); };
  const onWin = (e) => { if (!list?.contains(e?.target)) close(); };
  const onKey = (e) => {
    const opts = [...list.querySelectorAll('button')];
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(opts.length - 1, i + 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(0, i - 1)]?.focus(); }
  };
  function open() {
    if (list) { close(true); return; }
    list = h('ul', { class: 'pk-list', role: 'listbox', 'aria-label': 'Instrumento' }, Object.entries(items).map(([id, p]) => h('li', {},
      h('button', {
        class: `pk-opt${id === get() ? ' sel' : ''}`, type: 'button', role: 'option', 'aria-selected': String(id === get()), onclick: () => { close(); choose(id); },
      }, h('span', { class: 'pk-ic', text: p.icon }), h('span', { class: 'pk-txt' }, h('b', { text: p.label }), desc[id] ? h('small', { text: desc[id] }) : null), h('span', { class: 'pk-ck bi', 'aria-hidden': 'true', text: id === get() ? '✓' : '' })))));
    document.body.append(list);
    const r = btn.getBoundingClientRect();
    list.style.top = `${r.bottom + 6}px`;
    list.style.left = `${Math.max(8, Math.min(window.innerWidth - list.offsetWidth - 8, r.left))}px`;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onWin);
    window.addEventListener('scroll', onWin, true);
    (list.querySelector('.sel') || list.querySelector('button'))?.focus({ preventScroll: true });
  }
  el.close = close;
  el.paint();
  return el;
}
