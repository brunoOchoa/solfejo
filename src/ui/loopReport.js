// Relatório das voltas (repetir): junta todas elas, porque a pauta recomeça limpa a cada uma. Mostra a média, uma coluna por
// volta (tocar numa delas mostra aquela volta na pauta) e as notas que mais falharam. Um só, para músicas, exercícios e escalas.
import { h } from '../dom.js';

const HIT = new Set(['perfect', 'good']);
const CATS = [
  ['perfect', ['perfect', 'good'], '✓'], ['ok', ['ok', 'warn'], '~'], ['tune', ['tune'], '≈'], ['miss', ['wrong'], '✗'], ['none', ['none'], '—'],
];
const SHOWN = 12; // colunas à vista; sem parar, valem as últimas

/** acertos de cada nota somando as voltas: [{ idx, hits, of, grade }] */
export function noteRates(passes, notes) {
  return notes.map(({ idx }) => {
    const got = passes.map((p) => p.grades[idx]).filter(Boolean);
    const hits = got.filter((g) => HIT.has(g)).length;
    const rate = got.length ? hits / got.length : 0;
    return { idx, hits, of: got.length, grade: rate >= 0.8 ? 'perfect' : rate >= 0.5 ? 'ok' : 'wrong' };
  });
}
/** as notas que mais falharam, da pior para a melhor (só as que erraram ao menos uma vez) */
export function weakest(rates, max = 3) {
  return rates.filter((r) => r.of && r.hits < r.of).sort((a, b) => a.hits / a.of - b.hits / b.of || a.idx - b.idx).slice(0, max);
}
/** evolução em pontos: a média da segunda metade das voltas menos a da primeira */
export function trend(scores) {
  const half = Math.floor(scores.length / 2);
  const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  return half ? Math.round((avg(scores.slice(-half)) - avg(scores.slice(0, half))) * 100) : 0;
}

/**
 * passes: [{ score, grades }] (grades: índice da nota → resultado); notes: [{ idx, name, bar }] do trecho;
 * words: nome de cada tipo de resultado { perfect, ok, … }; show(volta | null, rates): pinta a pauta com uma volta, ou com o resumo.
 */
export function createLoopReport({ passes, notes, words, show, extra = [], unit = 'nota', hint = 'No resumo, o número sob cada nota diz em quantas voltas ela saiu certa. Toque numa coluna para ver aquela volta na pauta.' }) {
  const scores = passes.map((p) => p.score);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const best = Math.max(...scores);
  const pct = (s) => Math.round(s * 100);
  const same = scores.every((s) => pct(s) === pct(best));
  const rates = noteRates(passes, notes);
  const by = new Map(notes.map((n) => [n.idx, n]));
  const scoreEl = h('div', { class: 'big-score', text: '0%' });
  const from = Math.max(0, scores.length - SHOWN);

  const all = h('button', { type: 'button', class: 'btn lr-all', onclick: () => pick(null) }, 'Resumo');
  const cols = scores.slice(from).map((s, i) => {
    const k = from + i;
    return h('button', {
      type: 'button', class: `lr-col${s === best && !same ? ' best' : ''}`, title: `Volta ${k + 1}: ${pct(s)}%. Ver na pauta`, 'aria-label': `Volta ${k + 1}: ${pct(s)}%${s === best && !same ? ', a melhor' : ''}. Ver na pauta`, onclick: () => pick(k),
    }, h('span', { class: 'lr-plot' }, h('b', { text: pct(s) }), h('i', { style: `height:${Math.max(3, pct(s) * 0.46)}px` })), h('small', { text: `${k + 1}ª` }));
  });
  function pick(k) {
    all.setAttribute('aria-pressed', String(k == null));
    cols.forEach((c, i) => c.setAttribute('aria-pressed', String(from + i === k)));
    show(k, rates);
  }

  const cats = CATS.map(([cls, grades, icon]) => [notes.reduce((n, { idx }) => n + passes.filter((p) => grades.includes(p.grades[idx])).length, 0), cls, icon, words[cls]]).filter((c) => c[0] > 0);
  const up = trend(scores);
  const weak = weakest(rates);
  const el = [
    h('div', { class: 'score-row' }, scoreEl, h('p', { class: 'score-sub' },
      h('b', { text: `Média de ${scores.length} voltas` }), h('br'),
      h('span', { text: same ? 'todas com a mesma nota' : `melhor: ${pct(best)}% (${scores.indexOf(best) + 1}ª)${Math.abs(up) >= 3 ? ` · ${up > 0 ? 'melhorou' : 'caiu'} ${Math.abs(up)} pontos ao longo das voltas` : ' · resultado estável'}` }))),
    h('div', { class: 'lr-cols', role: 'group', 'aria-label': 'Nota de cada volta, em %' }, all, ...cols),
    h('div', { class: 'stack-bar', role: 'img', 'aria-label': 'Distribuição do resultado de todas as voltas' }, cats.map((c) => h('span', { class: `seg ${c[1]}`, style: `flex:${c[0]}`, title: `${c[0]} ${c[3]}` }))),
    h('div', { class: 'legend' }, cats.map((c) => h('span', { class: `lg ${c[1]}` }, h('i', { text: c[2] }), h('b', { text: c[0] }), ` ${c[3]}`))),
    weak.length
      ? h('p', { class: 'lr-weak' }, h('b', { text: 'Para treinar: ' }), ...weak.map((r) => h('span', { class: 'lr-note' }, h('b', { text: by.get(r.idx).name }), ` compasso ${by.get(r.idx).bar} · ${r.hits} de ${r.of}`)))
      : h('p', { class: 'lr-weak' }, h('b', { text: `${unit === 'nota' ? 'Nenhuma nota' : `Nenhum ${unit}`} falhou em nenhuma volta.` })),
    ...extra,
    h('p', { class: 'hint', text: hint }),
  ];
  return { el, scoreEl, pct: pct(mean), open: () => pick(null) };
}
/** o que vai para o histórico: a média, a melhor volta e quantas foram. O total é o de UMA volta: repetir não multiplica os pontos (xp.js). */
export const loopSession = (passes, total) => ({
  score: passes.reduce((a, p) => a + p.score, 0) / passes.length, best: Math.max(...passes.map((p) => p.score)), total, passes: passes.length,
});
