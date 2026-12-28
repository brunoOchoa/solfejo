// Treino de um trecho: escolher os compassos e repetir. Usado nas músicas, nos exercícios e nas escalas.
import { h, field, select } from '../dom.js';

const LOOPS = [[1, '1 vez'], ...[2, 3, 4, 5, 8, 10].map((n) => [n, `${n} vezes`]), ['inf', 'Sem parar']];

/** quantas voltas foram pedidas (Infinity = sem parar) */
export const loopTotal = (cfg) => (cfg.loop === 'inf' ? Infinity : Math.max(1, Number(cfg.loop) || 1));
/** depois da volta `pass` (1, 2…) ainda vem outra? A conta é feita na hora: mudar a opção vale para a música que está tocando */
export const hasNext = (cfg, pass) => pass < loopTotal(cfg);
/** “volta 2 de 5”; vazio quando não há repetição */
export function passLabel(cfg, pass) {
  const n = loopTotal(cfg);
  if (n === 1 && pass === 1) return '';
  return `volta ${pass}${Number.isFinite(n) && n >= pass ? ` de ${n}` : ''}`;
}
/** ajusta [de, até] a 1…bars, na ordem; `moved` diz qual ponta mudou (a outra acompanha) */
export function clampRange(from, to, bars, moved = 'from') {
  const lim = (v, def) => Math.min(bars, Math.max(1, Math.round(Number(v)) || def));
  let a = lim(from, 1);
  let b = lim(to, bars);
  if (a > b) { if (moved === 'from') b = a; else a = b; }
  return [a, b];
}
export const rangeText = (a, b) => (a === b ? `Compasso ${a}` : `Compassos ${a} a ${b}`);

/** "Compassos [de] a [até]": onChange([de, até]); set() troca os limites sem recriar o campo */
export function createRangeField(onChange) {
  let bars = 1;
  let now = [1, 1];
  const label = h('span');
  const mk = (aria) => h('input', { type: 'number', class: 'rng-in', min: 1, inputmode: 'numeric', 'aria-label': aria });
  const from = mk('Primeiro compasso');
  const to = mk('Último compasso');
  const paint = () => { from.value = now[0]; to.value = now[1]; };
  const apply = (moved) => {
    const next = clampRange(from.value, to.value, bars, moved);
    const same = next[0] === now[0] && next[1] === now[1];
    now = next;
    paint();
    if (!same) onChange(now);
  };
  from.onchange = () => apply('from');
  to.onchange = () => apply('to');
  const el = h('div', { class: 'field rng', role: 'group', 'aria-label': 'Trecho (compassos)' }, label, h('div', { class: 'rng-row' }, from, h('i', { text: 'a' }), to));
  return {
    el,
    set(n, range) {
      bars = n;
      now = range;
      label.textContent = `Compassos (1 a ${n})`;
      from.max = n; to.max = n;
      el.hidden = n < 2; // um compasso só: não há o que escolher
      paint();
    },
  };
}

export const loopField = (cfg, onChange) => field('Repetir', select(LOOPS, cfg.loop === 'inf' ? 'inf' : loopTotal(cfg), (v) => onChange(v === 'inf' ? 'inf' : Number(v))));

/** resumo do que está ligado, à vista mesmo com "Mais opções" recolhido; o ✕ volta à peça inteira, uma vez */
export function createLoopSummary(onClear) {
  const text = h('span');
  const el = h('div', { class: 'loop-sum', hidden: true }, text, h('button', { type: 'button', 'aria-label': 'Voltar a tocar tudo, uma vez', title: 'Voltar a tocar tudo, uma vez', onclick: onClear }, '✕'));
  return {
    el,
    set(cfg, range, bars) {
      const n = loopTotal(cfg);
      const part = range && (range[0] > 1 || range[1] < bars) ? rangeText(...range).replace(' a ', '–') : null;
      const times = n > 1 ? (Number.isFinite(n) ? `${n} vezes` : 'sem parar') : null;
      text.textContent = [part, times].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase());
      el.hidden = !part && !times;
    },
  };
}

/** uma ficha por volta, com a nota dela; a melhor em destaque */
export function passesRow(scores) {
  if (scores.length < 2) return null;
  const best = Math.max(...scores);
  const first = Math.max(0, scores.length - 12); // sem parar: só as últimas
  return h('div', { class: 'passes', role: 'list', 'aria-label': 'Resultado de cada volta' }, ...scores.slice(first).map((s, i) => h('span', { role: 'listitem', class: `pass${s === best ? ' best' : ''}` }, h('small', { text: `${first + i + 1}ª` }), h('b', { text: `${Math.round(s * 100)}%` }))));
}
export const average = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
