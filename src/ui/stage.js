// O palco: a estrutura comum de todas as abas. No computador, uma coluna de controles à esquerda (ferramenta, instrumento, opções,
// botões) e o palco ocupando todo o resto da janela; no celular, os mesmos blocos viram duas linhas em cima (ferramentas e opções),
// o palco no meio e os botões de ação fixos acima das abas. A ordem dos blocos em cada tamanho está em stage.css.
import { h } from '../dom.js';
import { icon } from './icons.js';
import { load, save } from '../storage.js';
import { isLite } from '../perf.js';

const KEY = 'ui.railHide';

/** Rótulo de botão em duas partes (símbolo e texto): com a coluna recolhida sobra só o símbolo. "(Enter)" vira dica. */
export function setLabel(btn, text) {
  const clean = text.replace(' (Enter)', '');
  const cut = clean.indexOf(' ');
  btn.replaceChildren(h('span', { class: 'bi', text: clean.slice(0, cut) }), h('span', { class: 'bl', text: clean.slice(cut) }));
  btn.title = `${clean.slice(cut + 1)}${clean === text ? '' : ' (Enter)'}`;
  return btn;
}
export const labelled = (btn, text) => setLabel(btn, text);

/** Texto do botão de microfone; no celular e na coluna recolhida fica só o símbolo. */
export function setMicLabel(btn, on) {
  setLabel(btn, on ? '🎤 Mic ligado' : '🎤 Ligar mic');
  btn.setAttribute('aria-label', on ? 'Desligar o microfone' : 'Ligar o microfone');
  btn.classList.toggle('active', on);
}

/** Abas de ferramenta: items = [[id, rótulo]]. paint() marca a ativa. */
export function toolTabs(items, get, onPick, label = 'Ferramenta') {
  const el = h('div', { class: 'seg pl-tabs', role: 'tablist', 'aria-label': label });
  el.paint = (list = items) => {
    const cur = get();
    el.replaceChildren(...list.map(([id, text]) => h('button', {
      class: `seg-btn${id === cur ? ' active' : ''}`, role: 'tab', type: 'button', 'data-id': id, 'aria-selected': String(id === cur),
      onclick: () => { if (id !== get()) onPick(id); },
    }, text)));
  };
  el.paint();
  return el;
}

/**
 * tools: abas da tela, ou title: nome dela. pick: seletor de instrumento. fields: opções (com rótulo em cima).
 * live: o que muda enquanto se toca (nota, mensagem). actions: botões, o principal primeiro. ext: microfone, volume e afins.
 * main: o conteúdo do palco; strip: a faixa de respostas embaixo dele.
 * Devolve { el, card, fields, isOff, setOff, onOff }: onOff(fn) avisa depois que a coluna some ou volta.
 */
export function createStage({ tools, title, pick, fields = [], live = [], actions = [], ext = [], main = [], strip = null, cls = '' }) {
  const list = (x) => x.filter(Boolean);
  const hide = h('button', { class: 'btn icon-btn pl-hide', type: 'button', onclick: () => setOff(!off) });
  const grab = h('button', { class: 'pl-grab', type: 'button', onclick: () => setOff(!off) }, h('span'));
  const fieldsEl = h('div', { class: 'pl-fields' }, list(fields));
  const dock = h('div', { class: 'pl-dock' }, live.length ? h('div', { class: 'pl-live' }, list(live)) : null, h('div', { class: 'pl-acts' }, list(actions)));
  const card = h('section', { class: 'card pl-stage' }, list(main));
  const el = h('div', { class: `pl ${cls}` },
    h('aside', { class: 'card pl-rail', 'aria-label': 'Controles' },
      tools || title ? h('div', { class: 'pl-tools' }, tools ?? h('h2', { class: 'pl-title', text: title })) : null,
      pick ? h('div', { class: 'pl-pick' }, pick) : null,
      fieldsEl, grab, dock,
      h('div', { class: 'pl-ext' }, list(ext), hide)),
    h('div', { class: 'pl-main' }, card, strip));
  const subs = new Set();
  let off = load(KEY, false) === true;
  const paint = () => {
    el.classList.toggle('off', off);
    const tip = off ? 'Mostrar os controles' : 'Ocultar os controles e ganhar espaço';
    hide.innerHTML = icon(off ? 'abreColuna' : 'fechaColuna', '1.15rem');
    [hide, grab].forEach((b) => { b.title = tip; b.setAttribute('aria-label', tip); b.setAttribute('aria-expanded', String(!off)); });
  };
  function setOff(v, { keep = true } = {}) {
    if (v === off) return;
    const go = () => { off = v; if (keep) save(KEY, v); paint(); subs.forEach((f) => f(off)); };
    if (!document.startViewTransition || isLite() || matchMedia('(prefers-reduced-motion: reduce)').matches) { go(); return; }
    const root = document.documentElement;
    root.classList.add('vt-rail');
    document.startViewTransition(go).finished.finally(() => root.classList.remove('vt-rail'));
  }
  paint();
  // celular: a página reserva a altura real dos botões fixos
  new ResizeObserver(() => el.style.setProperty('--dock-h', `${dock.offsetHeight}px`)).observe(dock);
  return { el, card, fields: fieldsEl, isOff: () => off, setOff, onOff: (f) => subs.add(f) };
}
