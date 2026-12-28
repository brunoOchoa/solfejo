// Movimento padrão do app: a troca de sub-abas (Afinador/Metrônomo, Escalas/Músicas, instrumentos…) usa a mesma animação
// da troca de abas do menu: a tela atual sai deslizando para o lado de onde vem a nova, que entra do lado oposto.
import { isLite } from '../perf.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FIXED = '.drawer, .scrim, .focus-exit, .pl-dock';
/** Os elementos que ficam no fluxo dentro de `el`. Quem guarda algo fixo (gaveta, botões do celular) não se move: o transform o prenderia dentro dele. */
export function flow(el, out = []) {
  const css = getComputedStyle(el);
  if (css.position === 'fixed' || css.display === 'none') return out;
  if (!el.matches(FIXED) && el.querySelector(FIXED)) [...el.children].forEach((c) => flow(c, out));
  else out.push(el);
  return out;
}
/** Elementos de um contêiner que devem se mover na troca de sub-abas (as próprias abas ficam paradas). */
export const movers = (root) => [...root.children].flatMap((el) => flow(el)).filter((el) => !el.matches('.pl-tools, .pl-grab, .seg'));

const play = (els, frames, opts) => els.map((el) => el.animate(frames, opts));
// espera o fim das animações, mas nunca mais que `ms` (aba em segundo plano congela os relógios: a tela não pode ficar vazia)
const done = (anims, ms) => Promise.race([Promise.all(anims.map((a) => a.finished)).catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

const states = new WeakMap(); // contêiner → { gen, phase: 'out' | 'in' | null, anims, fresh, prevX }

/**
 * Troca o conteúdo de `root` com animação. dir: -1 (vem da esquerda), 1 (vem da direita) ou 0 (sobe de leve).
 * change(): faz a troca de verdade (pode ser assíncrona). getEls: quais elementos animar (padrão: os filhos de `root`).
 * Se o usuário trocar de novo no meio da animação, a troca anterior é interrompida e a nova também anima, a partir de onde estava.
 */
export async function swap(root, dir, change, getEls = () => movers(root)) {
  let st = states.get(root);
  if (!st) { st = { gen: 0, phase: null, anims: [], fresh: [], prevX: null }; states.set(root, st); }
  const my = ++st.gen;
  const stale = () => my !== st.gen;
  const lite = isLite();
  const els = getEls();
  if (reduced() || !els.length) { await change(); return; }
  if (st.prevX === null) st.prevX = root.style.overflowX;
  root.style.overflowX = 'clip';

  // 1) saída: se a anterior ainda estava saindo, só espera ela; se estava entrando, sai a partir do ponto em que estava
  let outs;
  if (st.phase === 'out') outs = st.anims;
  else {
    const from = els.map((el) => { const cs = getComputedStyle(el); return { opacity: cs.opacity, transform: cs.transform }; });
    st.anims.forEach((a) => a.cancel());
    st.fresh.forEach((el) => { el.style.opacity = ''; });
    st.fresh = [];
    outs = lite
      ? els.map((el, i) => el.animate([{ opacity: from[i].opacity }, { opacity: 0 }], { duration: 90, easing: 'linear', fill: 'forwards' }))
      : els.map((el, i) => el.animate([{ opacity: from[i].opacity, transform: from[i].transform }, { opacity: 0, transform: `translateX(${-dir * 26}px)` }], { duration: 140, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' }));
    st.anims = outs;
    st.phase = 'out';
  }
  await done(outs, 260);
  if (stale()) return;

  // 2) troca de verdade
  await change();
  if (stale()) return;
  const fresh = getEls();
  fresh.forEach((el) => { el.style.opacity = '0'; }); // a tela nova só aparece quando a animação começa
  st.fresh = fresh;
  outs.forEach((a) => a.cancel());
  // montar uma tela pesada (ex.: o afinador) ocupa os primeiros quadros: espera ela assentar para a entrada não "pular"
  await new Promise((r) => { const t = setTimeout(r, 80); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); });
  if (stale()) return;

  // 3) entrada
  const ins = lite
    ? fresh.map((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }))
    : fresh.map((el) => el.animate([{ opacity: 0, transform: dir ? `translateX(${dir * 30}px)` : 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.34, 1.4, .64, 1)', fill: 'backwards' }));
  st.anims = ins;
  st.phase = 'in';
  await done(ins, 700);
  if (stale()) return;
  ins.forEach((a) => a.cancel());
  fresh.forEach((el) => { el.style.opacity = ''; });
  st.anims = []; st.fresh = []; st.phase = null;
  root.style.overflowX = st.prevX; st.prevX = null;
}
