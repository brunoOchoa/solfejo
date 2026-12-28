// Helper mínimo para montar DOM sem framework.
import { withIcon } from './ui/icons.js';

// nestes elementos, o símbolo no começo do texto vira ícone do app
const hasIcon = (el) => el.matches('button, h2, .bi, .set-ic, .sl-ic, .pk-ic');
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  let text = null;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') text = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'value') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const put = (s) => el.append(...(hasIcon(el) ? withIcon(s) : [s]));
  if (text != null) put(text);
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    if (c.nodeType) el.append(c);
    else put(String(c));
  }
  return el;
}

export function field(label, control) {
  return h('label', { class: 'field' }, h('span', { text: label }), control);
}

export { select } from './ui/select.js';

export function checkbox(checked, onChange) {
  return h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) });
}

/** Ignora atalhos de teclado quando o foco está em campos de formulário. */
export const isFormTarget = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName || '') || !!e.target?.closest?.('[data-select]');
