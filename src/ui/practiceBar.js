// Barra de controles das telas de Praticar (escalas, acordes e músicas), em duas faixas:
//  1) contexto à esquerda (instrumento, área, modo) e ferramentas à direita (microfone, volume, foco, ajustes);
//  2) o exercício: o essencial à vista e "Mais opções" abrindo o resto.
import { h } from '../dom.js';
import { icon } from './icons.js';
import { load, save } from '../storage.js';

/** Botão só de ícone (40 × 40), com nome para leitor de tela e dica ao passar o mouse. */
export function iconButton(name, label, onclick, extra = {}) {
  const b = h('button', {
    class: 'btn icon-btn', type: 'button', title: label, 'aria-label': label, onclick, ...extra,
  });
  b.innerHTML = icon(name, '1.2rem');
  return b;
}

/**
 * Botão "Só pauta": esconde o instrumento e os nomes das notas (e volta ao normal). get(): true se já está só a pauta; set(v).
 */
export function staffOnlyButton(get, set) {
  const b = iconButton('pauta', 'Só pauta: esconde o instrumento e os nomes das notas', () => set(!get()), { 'aria-pressed': 'false' });
  b.classList.add('staff-only-btn');
  b.paint = () => { const on = get(); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on); };
  b.paint();
  return b;
}

/** No celular (sem mouse/teclado) o atalho "(Enter)" não faz sentido nos botões. */
export const kbd = (t) => (window.matchMedia?.('(hover: none), (pointer: coarse), (max-width: 760px)').matches ? t.replace(' (Enter)', '') : t);
/** Tela estreita (celular): rótulos de botão mais curtos. */
export const narrow = () => !!window.matchMedia?.('(max-width: 760px)').matches;

/** Microfone e medidor de sinal juntos, como um botão só. */
export const micGroup = (btnMic, meterEl) => h('div', { class: 'pbar-mic' }, btnMic, meterEl);

/** Faixa 1. ctx e tools são listas de elementos. */
export function createPracticeBar(ctx, tools) {
  return h('div', { class: 'inst-bar pbar-bar' }, h('div', { class: 'pbar-ctx' }, ...ctx.filter(Boolean)), h('div', { class: 'pbar-tools' }, ...tools.filter(Boolean)));
}

/**
 * Faixa 2. set(primary, extra): o primeiro campo de `primary` é "a escolha principal" (ex.: a música) e nunca some;
 * o resto de `primary` fica sempre à vista; `extra` abre com "Mais opções" (a escolha é lembrada).
 * Estados (botão `btn`): controles à vista ou ocultos (some a linha inteira, com animação). A escolha é lembrada.
 * No celular o painel inteiro abre pelo botão "Exercício" da barra e mostra tudo.
 */
const MODES = ['full', 'off'];
const MODE_TIP = {
  full: 'Ocultar os controles (instrumento, abas, modos e opções) e ganhar espaço',
  off: 'Mostrar os controles',
};
export function createExerciseRows() {
  const el = h('div', { class: 'pbar-rows collapsible' });
  const rin = h('div', { class: 'pbar-rin' });
  const main = h('div', { class: 'pbar-ex' });
  const xi = h('div', { class: 'pbar-xi' });
  const xw = h('div', { class: 'pbar-xw' }, xi);
  const moreIn = h('div', { class: 'pbar-more-in' });
  const more = h('div', { class: 'pbar-more' }, moreIn);
  const btn = h('button', { class: 'btn pbar-morebtn', type: 'button', 'aria-expanded': 'false' }, 'Mais opções ', h('span', { class: 'chev', 'aria-hidden': 'true', text: '▾' }));
  let open = load('ui.moreOpts', false) === true;
  let mode = load('ui.rowsMode', 'full');
  if (!MODES.includes(mode)) mode = 'full'; // inclui o antigo estado "só a escolha principal", que foi removido
  const paint = () => {
    more.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('on', open);
  };
  btn.addEventListener('click', () => { open = !open; save('ui.moreOpts', open); paint(); });

  // botão de ciclo (vai na barra de ferramentas)
  const cyc = h('button', { class: 'btn icon-btn pbar-cycle', type: 'button' });
  const paintMode = () => {
    el.classList.toggle('off', mode === 'off');
    cyc.innerHTML = icon(mode === 'full' ? 'recolher' : 'expandir', '1.2rem');
    cyc.title = MODE_TIP[mode];
    cyc.setAttribute('aria-label', MODE_TIP[mode]);
    cyc.classList.toggle('active', false);
    el.inert = mode === 'off'; // oculto: nada recebe foco
  };
  // quem divide a altura da tela (pauta e violino) precisa saber onde a pauta vai parar, sem esperar a animação dos controles
  let hook = null;
  let tops = null;
  let settled = 0;
  /** lê a posição como se os controles estivessem no modo m, já sem animação, e deixa tudo como estava */
  const measure = (m) => {
    const page = el.closest('#view');
    const was = el.classList.contains('off');
    const y = window.scrollY;
    page?.classList.add('measuring');
    el.classList.toggle('off', m === 'off');
    const top = hook.read();
    el.classList.toggle('off', was);
    void el.offsetHeight;
    page?.classList.remove('measuring');
    if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
    return top;
  };
  const setMode = (m) => {
    if (hook) { tops = { now: measure(m), full: measure('full') }; settled = performance.now() + 400; }
    const before = hook?.before();
    mode = m;
    save('ui.rowsMode', mode);
    paintMode();
    hook?.after(before);
  };
  cyc.addEventListener('click', () => setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]));
  // botão flutuante: com tudo oculto (instrumento, abas, modos e opções) é a única coisa que sobra; devolve os controles
  const fab = h('button', { class: 'pbar-fab', type: 'button', title: MODE_TIP.off, 'aria-label': MODE_TIP.off });
  fab.innerHTML = icon('expandir', '1rem');
  fab.addEventListener('click', () => setMode('full'));

  rin.append(main, more);
  el.append(rin);
  paint();
  paintMode();
  return {
    el,
    btn: cyc,
    fab,
    /** read(): posição da pauta na página; before() e after(o que before devolveu): em volta da troca */
    watch(fns) { hook = fns; },
    off: () => mode === 'off' && !narrow(),
    /** { now, full }: posição da pauta agora e com os controles à vista */
    tops() {
      if (performance.now() < settled) return tops;
      const now = hook.read();
      return { now, full: mode === 'off' ? measure('full') : now };
    },
    set(primary, extra = []) {
      const list = primary.filter(Boolean);
      const [first, ...rest] = list;
      first?.classList.add('keep');
      xi.replaceChildren(...rest, extra.length ? btn : null);
      main.replaceChildren(...[first, xw].filter(Boolean));
      moreIn.replaceChildren(...extra.filter(Boolean));
      more.toggleAttribute('hidden', !extra.length);
    },
  };
}
