import { paintNote } from './paintNote.js';
import { createPlayhead } from './playhead.js';
import {
  Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, Beam, Fraction, Barline,
} from 'vexflow';
import { drawNameRow } from './nameRow.js';
import { placeByTime } from './timeLayout.js';
import { drawTab, TAB_H } from './tab.js';
import { vexKey, vexKeySignature, noteName } from '../music/theory.js';

const COLORS = { tune: '#a855f7', perfect: '#22c55e', good: '#65a30d', ok: '#f59e0b', wrong: '#f43f5e', none: '#f43f5e', warn: '#f59e0b' };

/** Figuras: duração em tempos (semínima = 1). w semibreve, h mínima, q semínima, 8 colcheia, 16 semicolcheia. */
export const FIGURE_BEATS = { w: 4, h: 2, q: 1, 8: 0.5, 16: 0.25 };
export const FIGURES = [
  ['w', 'Semibreve (4 tempos)'], ['h', 'Mínima (2 tempos)'], ['q', 'Semínima (1 tempo)'], ['8', 'Colcheia (½ tempo)'], ['16', 'Semicolcheia (¼ de tempo)'],
];
export const FIGURE_NAME = { w: 'semibreves', h: 'mínimas', q: 'semínimas', 8: 'colcheias', 16: 'semicolcheias' };
export const MIN_DRAW = { w: 320, h: 320, q: 320, 8: 480, 16: 800 };

// Linhas da pauta (passos diatônicos): clave de Sol E4–F5, de Fá G2–A3
const SPAN = { treble: [30, 38], bass: [18, 26] };

/** Clave: Sol, exceto teclado com a maior parte das notas abaixo do Lá3 (clave de Fá). */
export const clefFor = (notes, allowBass) => {
  if (!allowBass) return 'treble';
  const mid = notes.map((n) => n.step).sort((a, b) => a - b)[notes.length >> 1];
  return mid < 26 ? 'bass' : 'treble';
};

/** quantas linhas a escala ocupa num desenho com essa largura */
export function exerciseRows(count, figure, width, names) {
  const perMeasure = Math.round(4 / FIGURE_BEATS[figure]);
  const minBar = Math.max(96, perMeasure * (names ? 32 : 26) + 40);
  const fit = Math.max(1, Math.min(6, Math.floor((width - 20 - 84 - 26) / minBar))); // 84 + 26: clave, armadura e compasso
  return Math.ceil(Math.ceil(count / perMeasure) / fit);
}
/**
 * Desenha o exercício em compassos 4/4 (1 ou 2 notas por tempo).
 * grades: lista (uma por nota) com 'perfect'|'good'|'ok'|'wrong'|'none'|'warn' ou null; active: nota atual.
 * firstBar: número (a partir de 0) do primeiro compasso à vista, quando é só um trecho; repeat: sinais de repetição nas pontas.
 * tab: violão — { string, fret } de cada nota, na tablatura embaixo da pauta; octave: clave escrita uma oitava acima do que soa.
 * Armadura: a da tonalidade; sustenidos/bemóis extras (menor harmônica/melódica) aparecem como acidentes.
 */
export function renderExercise(el, {
  notes, keyN, clef = 'treble', figure = 'q', grades = null, active = -1, names = true, labels = null, big = false, zoom = 1, firstBar = 0, repeat = false, tab = null, octave = false,
}) {
  // durante a prática só mudam as cores, os rótulos e a posição: se a pauta é a mesma, ela é repintada sem ser desenhada de novo
  const same = JSON.stringify([notes.map(vexKey), keyN, clef, figure, names, !!labels, zoom, firstBar, repeat, tab, octave, el.clientWidth]);
  if (el.__marks?.key === same && el.__marks.svg.isConnected) { el.__marks.paint(grades, labels, active); return; }
  el.innerHTML = '';
  const keySig = vexKeySignature(keyN);
  const perMeasure = Math.round(4 / FIGURE_BEATS[figure]);
  const measures = [];
  for (let i = 0; i < notes.length; i += perMeasure) measures.push(notes.slice(i, i + perMeasure));

  const [spanLo, spanHi] = SPAN[clef];
  const steps = notes.map((n) => n.step);
  const above = Math.max(0, Math.ceil((Math.max(...steps) - spanHi) / 2));
  const below = Math.max(0, Math.ceil((spanLo - Math.min(...steps)) / 2));
  const top = 22 + 10 * above;
  const tabAt = top + 80 + (names ? Math.max(36, 10 * below + 28) + 10 : 10 * below + 14) + (labels ? (names ? 15 : 28) : 0); // a tablatura vai embaixo dos nomes e do resultado
  const rowH = tab ? tabAt + TAB_H + 14 : 104 + 10 * (above + below) + (names ? 18 : 0) + (labels ? 16 : 0);

  // largura mínima de desenho (o SVG encolhe via viewBox): 8 colcheias + armadura não cabem em menos
  // sem o instrumento (só pauta) a escala é a mesma: o espaço extra vira mais compassos por linha, não notas gigantes
  const width = Math.max(MIN_DRAW[figure], Math.round(Math.min(el.clientWidth || 640, 1400) / zoom));
  // quantos compassos cabem por linha (como nas músicas): cada nota pede uns 26 px; a clave e a armadura ocupam o início de cada linha
  const EXTRA_FIRST = 84;
  const EXTRA_TIME = 26;
  const rows = exerciseRows(notes.length, figure, width, names);
  const perRow = Math.ceil(measures.length / rows); // equilibra as linhas: sem uma última linha com um compasso só
  const height = rows * rowH + 20;

  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(width, height);
  const ctx = renderer.getContext();

  let idx = 0;
  const xs = [];
  const noteEls = [];
  const rowOfNote = [];
  const boxes = [];
  let noteStart0 = null;
  const rowItems = []; // por linha: nomes e rótulos de resultado, desenhados numa linha fixa
  let pending = [];
  measures.forEach((group, m) => {
    const row = Math.floor(m / perRow);
    const col = m % perRow;
    const inRow = Math.min(perRow, measures.length - row * perRow);
    const extra = EXTRA_FIRST + EXTRA_TIME; // mesma largura inicial em todas as linhas: compassos alinhados em colunas
    const base = (width - 20 - extra) / inRow; // compassos da linha com a mesma largura útil; o 1º ganha o espaço da clave
    const staveW = col === 0 ? base + extra : base;
    const x = 10 + (col === 0 ? 0 : extra + col * base);
    const y = row * rowH + top - 22 + 22;

    const stave = new Stave(x, y, staveW);
    if (col === 0) stave.addClef(clef, 'default', octave ? '8vb' : undefined).addKeySignature(keySig);
    if (m === 0) stave.addTimeSignature('4/4');
    if (measures.length > 1 || firstBar) stave.setMeasure(firstBar + m + 1);
    if (repeat && m === measures.length - 1) stave.setEndBarType(Barline.type.REPEAT_END);
    if (col === 0) stave.setBegBarType(repeat && m === 0 ? Barline.type.REPEAT_BEGIN : Barline.type.NONE); // sem a barra solta antes da clave
    // as notas começam no mesmo x em todas as linhas (depois dos tipos de barra, que fazem o VexFlow recalcular o início)
    if (col === 0) { if (row === 0) noteStart0 = stave.getNoteStartX() - x; else if (noteStart0 != null) stave.setNoteStartX(x + noteStart0); }
    stave.setContext(ctx).draw();

    pending = [];
    const vexNotes = group.map((pitch) => {
      const n = new StaveNote({ keys: [vexKey(pitch)], duration: figure, clef });
      pending.push({ pitch, i: idx });
      idx++;
      return n;
    });
    const voice = new Voice({ numBeats: 4, beatValue: 4 }).setStrict(false).addTickables(vexNotes);
    Accidental.applyAccidentals([voice], keySig);
    new Formatter().joinVoices([voice]).format([voice], staveW - (stave.getNoteStartX() - x) - 14);
    // posição pelo tempo: distância proporcional à duração; um último compasso incompleto não estica as notas
    placeByTime(vexNotes, vexNotes.map((_, k) => k * FIGURE_BEATS[figure]), 4, x + staveW - stave.getNoteStartX() - 8, { minGap: names ? 31 : 21 });
    const beams = figure === '8' || figure === '16' ? Beam.generateBeams(vexNotes, { groups: [new Fraction(1, 4)] }) : [];
    voice.draw(ctx, stave);
    beams.forEach((b) => b.setContext(ctx).draw());
    vexNotes.forEach((n) => {
      let cx = null;
      try { cx = (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { /* sem posição */ }
      xs.push(cx); rowOfNote.push(row); noteEls.push(n.getSVGElement?.() ?? null);
    });
    vexNotes.forEach((n, k) => {
      const p = pending[k];
      let cx = null;
      try { cx = (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { /* sem posição */ }
      if (cx != null) (rowItems[row] ??= []).push({ x: cx, headY: n.getYs()[0], pitch: p.pitch, i: p.i });
    });
    const items = tab ? vexNotes.map((n, k) => ({ x: (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2, ...tab[pending[k].i] })).filter((t) => t.string != null) : [];
    const tabY = row * rowH + tabAt;
    if (tab) drawTab(el.querySelector('svg'), { x0: x, x1: x + staveW, y: tabY, clef: col === 0, items });
    boxes[row] = { top: stave.getYForLine(0) - 16, bottom: stave.getYForLine(4) + 16, end: x + staveW - 6 };
  });

  const labelBase = [];
  rowItems.forEach((items, r) => {
    if (!items) return;
    const bottom = boxes[r].bottom - 16;
    labelBase[r] = names ? drawNameRow(el.querySelector('svg'), items.map((i) => ({ x: i.x, headY: i.headY, text: noteName(i.pitch) })), bottom) + 15 : bottom + 36;
  });

  el.style.removeProperty('width'); // o VexFlow fixa a largura do contêiner em px; o SVG escala por viewBox
  const svg = el.querySelector('svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%';
  svg.style.height = 'auto';
  svg.style.minWidth = figure === '8' || figure === '16' ? `${MIN_DRAW[figure]}px` : ''; // figuras rápidas: no celular a pauta rola para os lados
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Partitura do exercício');

  // barra de posição (no lugar do destaque colorido da nota atual)
  const ph = createPlayhead(svg, width, height);
  const easeBeat = (f) => Math.max(0, Math.min(1, f)); // movimento contínuo, sem parar sobre a nota
  el.__playhead = (i, frac, wait) => {
    const x0 = xs[i];
    const box = boxes[rowOfNote[i]];
    if (x0 == null || !box) { ph.hide(); return; }
    const nx = rowOfNote[i + 1] === rowOfNote[i] ? xs[i + 1] : null;
    const x1 = nx ?? Math.min(box.end, x0 + 30);
    const x = x0 + easeBeat(frac) * (x1 - x0);
    ph.move(x, box, { wait: !!wait });
  };
  // rótulos de resultado: a regra de CSS da pauta pinta todo texto da cor da tinta; a cor deles vem do símbolo
  const LABEL_COLOR = { '✓': COLORS.perfect, '~': COLORS.ok, '✗': COLORS.wrong, '≈': COLORS.tune };
  let written = '';
  const paint = (g, l, at) => {
    noteEls.forEach((n, i) => paintNote(n, g?.[i] ? COLORS[g[i]] : null));
    const text = JSON.stringify(l ?? []);
    if (text !== written) {
      written = text;
      svg.querySelectorAll('.res-nota').forEach((t) => t.remove());
      rowItems.forEach((items, r) => {
        const lbs = (items ?? []).filter((i) => l?.[i.i]).map((i) => ({ x: i.x, headY: i.headY, text: l[i.i] }));
        if (lbs.length) drawNameRow(svg, lbs, boxes[r].bottom - 16, { size: 10, family: 'JetBrains Mono, monospace', weight: '700', minBaseline: labelBase[r], cls: 'res-nota' });
      });
      svg.querySelectorAll('.res-nota').forEach((t) => { t.style.fill = LABEL_COLOR[t.textContent[0]] ?? ''; });
    }
    if (at >= 0) el.__playhead(at, 0); else ph.hide();
  };
  el.__marks = { key: same, svg, paint };
  paint(grades, labels, active);
}

/** Move a barra de posição da pauta já desenhada: nota `i` e fração (0–1) percorrida dela. */
/** Aparece aos poucos (0–1) durante a contagem. */
export const fadePlayhead = (el, p) => { const g = el.querySelector('.playhead'); if (g) g.style.opacity = String(Math.max(0, Math.min(1, p))); };
export const movePlayhead = (el, i, frac, wait = false) => el.__playhead?.(i, frac, wait);
