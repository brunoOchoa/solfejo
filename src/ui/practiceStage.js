// O palco das telas de Praticar (músicas, exercícios, escalas, acordes e notas soltas): a coluna comum (área, instrumento, modo, opções,
// ferramentas) e a conta da altura livre para a pauta e o instrumento. O desenho de cada bloco está em stage.css.
import { h } from '../dom.js';
import { load, save } from '../storage.js';
import { icon } from './icons.js';
import { createFocusMode } from './focusMode.js';
import { instrumentPicker } from './instrumentPicker.js';
import { createStage, toolTabs } from './stage.js';

const INSTR_DESC = { piano: 'acordes e notas', violin: 'escalas e músicas', guitar: 'acordes e escalas' };
const PHONE = '(max-width: 760px)';

/** Áreas de cada instrumento: [id, rótulo]. */
const areasFor = (instr) => (instr === 'violin' ? [['scales', 'Escalas'], ['songs', 'Músicas'], ['exercises', 'Exercícios']] : [['chords', 'Acordes'], ['notes', instr === 'guitar' ? 'Escalas' : 'Notas soltas']]);
/** Área ativa, a partir da configuração. */
const areaOf = (cfg) => (cfg.instr === 'violin' ? (['songs', 'exercises'].includes(cfg.area) ? cfg.area : 'scales') : (cfg.content === 'notes' ? 'notes' : 'chords'));

/** Tela de celular. */
export const narrow = () => !!window.matchMedia?.(PHONE).matches;

/** Botão só de ícone, com nome para leitor de tela e dica ao passar o mouse. */
export function iconButton(name, label, onclick, extra = {}) {
  const b = h('button', { class: 'btn icon-btn', type: 'button', title: label, 'aria-label': label, onclick, ...extra });
  b.innerHTML = icon(name, '1.15rem');
  return b;
}

/** Botão "Só pauta": esconde o instrumento e os nomes das notas (e volta ao normal). get(): true se já está só a pauta; set(v). */
export function staffOnlyButton(get, set) {
  const b = iconButton('pauta', 'Só pauta: esconde o instrumento e os nomes das notas', () => set(!get()), { 'aria-pressed': 'false' });
  b.classList.add('staff-only-btn');
  b.paint = () => { const on = get(); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on); };
  b.paint();
  return b;
}

/**
 * instruments, getCfg, onInstrument(id), onArea(id): instrumento e área. modes: [[id, rótulo]], getMode, onMode(id).
 * live e actions: ver createStage. mic, meter, volume, staffOnly: ferramentas. main: o palco; resultBox: vai no fim dele e, enquanto
 * tem conteúdo, toma o lugar do instrumento (a pauta corrigida fica à vista junto com a nota).
 * onRoom(): a altura livre pode ter mudado (janela, coluna, resultado) — refaça a conta com room().
 */
export function createPracticeStage({
  instruments, getCfg, onInstrument, onArea, modes, getMode, onMode, live, actions, mic, meter, volume, staffOnly = null, main, resultBox, onRoom, cls = '',
}) {
  const tabs = toolTabs(areasFor(getCfg().instr), () => areaOf(getCfg()), onArea, 'Área');
  const pick = instrumentPicker({ items: instruments, get: () => getCfg().instr, onPick: onInstrument, desc: INSTR_DESC });
  const modeTabs = toolTabs(modes, getMode, onMode, 'Modo');
  const tools = h('div', { class: 'ps-tools' });
  const closeResult = h('button', { class: 'btn icon-btn ps-close', type: 'button', title: 'Fechar o resultado', 'aria-label': 'Fechar o resultado', onclick: () => resultBox.replaceChildren() }, '✕');
  const result = h('section', { class: 'ps-result', 'aria-label': 'Resultado' }, resultBox, closeResult);
  const intro = h('p', { class: 'ps-intro' }); // o que fazer neste modo: na coluna quando a janela tem altura, e na dica das abas de modo
  const stage = createStage({
    tools: tabs, pick, live: [...live, intro], actions, ext: [h('div', { class: 'ps-ext' }, mic, volume), tools], main: [...main, result], cls: `ps ${cls}`,
  });
  let before = null; // a coluna como estava antes do modo foco
  const focus = createFocusMode({
    iconOnly: true,
    onChange: (on) => {
      if (on) { before = stage.isOff(); stage.setOff(true, { keep: false }); } else if (before !== null) { stage.setOff(before, { keep: false }); before = null; }
    },
  });

  // "Mais opções": as menos usadas ficam recolhidas no computador; no celular, todas aparecem na fileira que rola de lado
  let open = load('ui.moreOpts', false) === true;
  const more = h('div', { class: 'ps-more' });
  const btnMore = h('button', { class: 'ps-morebtn', type: 'button', onclick: () => { open = !open; save('ui.moreOpts', open); paintMore(); } });
  const paintMore = () => {
    more.classList.toggle('open', open);
    btnMore.classList.toggle('open', open);
    btnMore.setAttribute('aria-expanded', String(open));
    btnMore.replaceChildren(open ? 'Menos opções ' : 'Mais opções ', h('span', { class: 'chev', 'aria-hidden': 'true', text: '▾' }));
  };
  paintMore();

  // no celular o medidor, "só pauta" e o foco vão para o fim da fileira de opções; no computador ficam embaixo, na coluna
  const mq = window.matchMedia(PHONE);
  const place = () => {
    const extras = [meter, staffOnly, focus.btn].filter(Boolean);
    if (mq.matches) stage.fields.append(...extras); else tools.replaceChildren(...extras);
  };
  /** summary: resumo do que está ligado entre as opções recolhidas */
  function setFields(primary, extra = [], summary = null) {
    more.replaceChildren(...extra.filter(Boolean));
    stage.fields.replaceChildren(modeTabs, ...primary.filter(Boolean), ...(extra.length ? [btnMore, more] : []), ...(summary ? [summary] : []));
    place();
  }
  mq.addEventListener('change', place);

  // altura livre
  const { card } = stage;
  const liveEl = stage.el.querySelector('.pl-live');
  liveEl.classList.add('live');
  const pageTop = (e) => { let y = 0; for (let n = e; n; n = n.offsetParent) y += n.offsetTop; return y; }; // sem contar a animação de entrada da tela
  const hasResult = () => resultBox.childElementCount > 0;
  /** altura do palco (sem as bordas) menos `others` (px) e, com resultado, menos ele: o que sobra para a pauta e o instrumento */
  function room(others = 0) {
    const css = getComputedStyle(card);
    const pad = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + 2;
    let inner = card.clientHeight + 2;
    if (narrow()) {
      const dock = stage.el.querySelector('.pl-dock');
      const bar = document.body.classList.contains('focus-mode') ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h')) || 0;
      inner = window.innerHeight - pageTop(card) - dock.offsetHeight - bar - 14;
    }
    const total = inner - pad - others;
    if (!hasResult()) return total;
    return total - Math.min(result.offsetHeight || 0, narrow() ? 0 : total * 0.55) - (parseFloat(css.rowGap) || 0);
  }
  /** celular: quanto a página pode subir até o palco encostar no topo da tela */
  const scrollRoom = () => Math.max(0, pageTop(card) - 8);
  /** quanto a pauta ficou mais larga por a coluna estar recolhida */
  const railGain = () => (stage.isOff() && !narrow() ? (window.innerWidth <= 1020 ? 224 : 256) - 60 : 0);
  let seen = '';
  const obs = new ResizeObserver(() => { // refaz a conta só quando a janela ou o resultado muda, não quando o próprio conteúdo cresce
    const key = `${window.innerWidth}x${window.innerHeight}|${narrow() ? 0 : card.clientHeight}|${hasResult() ? result.offsetHeight : 0}`;
    if (key !== seen) { seen = key; onRoom(); }
  });
  [card, result].forEach((e) => obs.observe(e));
  const shown = new MutationObserver(() => {
    const on = hasResult();
    if (stage.el.classList.contains('has-result') === on) return;
    stage.el.classList.toggle('has-result', on);
    onRoom();
    if (on) { card.scrollTop = 0; if (narrow()) result.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
  shown.observe(resultBox, { childList: true });

  return {
    stage, card, live: liveEl, focus, result, setFields, room, scrollRoom, railGain, hasResult,
    setIntro(text) { intro.textContent = text; modeTabs.title = text; },
    paint() { tabs.paint(areasFor(getCfg().instr)); pick.paint(); modeTabs.paint(); staffOnly?.paint(); },
    setRunning(on) { stage.el.classList.toggle('running', on); liveEl.classList.toggle('running', on); card.classList.toggle('running', on); if (on && narrow() && document.documentElement.scrollHeight > window.innerHeight + 24) card.scrollIntoView({ block: 'start', behavior: 'smooth' }); },
    destroy() { mq.removeEventListener('change', place); obs.disconnect(); shown.disconnect(); pick.close(); focus.destroy(); },
  };
}
