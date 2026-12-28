import {
  Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, Beam, Fraction, Barline,
} from 'vexflow';
import { drawNameRow } from './nameRow.js';
import { placeByTime } from './timeLayout.js';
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
 * Armadura: a da tonalidade; sustenidos/bemóis extras (menor harmônica/melódica) aparecem como acidentes.
 */
export function renderExercise(el, {
  notes, keyN, clef = 'treble', figure = 'q', grades = null, active = -1, names = true, labels = null, big = false, zoom = 1, firstBar = 0, repeat = false,
}) {
  el.innerHTML = '';
  const keySig = vexKeySignature(keyN);
  const perMeasure = Math.round(4 / FIGURE_BEATS[figure]);
  const measures = [];
  for (let i = 0; i < notes.length; i += perMeasure) measures.push(notes.slice(i, i + perMeasure));

  const [spanLo, spanHi] = SPAN[clef];
  const steps = notes.map((n) => n.step);
  const above = Math.max(0, Math.ceil((Math.max(...steps) - spanHi) / 2));
  const below = Math.max(0, Math.ceil((spanLo - Math.min(...steps)) / 2));
  const rowH = 104 + 10 * (above + below) + (names ? 18 : 0) + (labels ? 16 : 0);
  const top = 22 + 10 * above;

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
    if (col === 0) stave.addClef(clef).addKeySignature(keySig);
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
      const color = grades && grades[idx] ? COLORS[grades[idx]] : null;
      if (color) {
        n.setStyle({ fillStyle: color, strokeStyle: color });
        n.setKeyStyle(0, { fillStyle: color, strokeStyle: color }); // cabeça da nota
      }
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
      xs.push(cx); rowOfNote.push(row);
    });
    vexNotes.forEach((n, k) => {
      const p = pending[k];
      let cx = null;
      try { cx = (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { /* sem posição */ }
      if (cx != null) (rowItems[row] ??= []).push({ x: cx, headY: n.getYs()[0], pitch: p.pitch, i: p.i });
    });
    boxes[row] = { top: stave.getYForLine(0) - 16, bottom: stave.getYForLine(4) + 16, end: x + staveW - 6 };
  });

  rowItems.forEach((items, r) => {
    if (!items) return;
    const sv = el.querySelector('svg');
    const bottom = boxes[r].bottom - 16;
    const base = names ? drawNameRow(sv, items.map((i) => ({ x: i.x, headY: i.headY, text: noteName(i.pitch) })), bottom) : bottom + 36;
    const lbs = items.filter((i) => labels?.[i.i]).map((i) => ({ x: i.x, headY: i.headY, text: labels[i.i] }));
    if (lbs.length) drawNameRow(sv, lbs, bottom, { size: 10, family: 'JetBrains Mono, monospace', weight: '700', minBaseline: names ? base + 15 : base });
  });

  // rótulos de resultado: a regra de CSS da pauta pinta todo texto da cor da tinta; aqui recolorimos pelo símbolo
  const LABEL_COLOR = {
    '✓': COLORS.perfect, '~': COLORS.ok, '✗': COLORS.wrong, '≈': COLORS.tune,
  };
  el.querySelectorAll('svg text').forEach((t) => {
    const c = LABEL_COLOR[t.textContent?.[0]];
    if (c && t.textContent.length > 1) { t.style.fill = c; t.style.fontWeight = '700'; }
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
  const NS = 'http://www.w3.org/2000/svg';
  const ph = document.createElementNS(NS, 'g');
  ph.setAttribute('class', 'playhead');
  ph.style.display = 'none';
  const glow = document.createElementNS(NS, 'rect');
  glow.setAttribute('class', 'ph-glow'); glow.setAttribute('width', '22'); glow.setAttribute('x', '-11'); glow.setAttribute('rx', '11');
  const bar = document.createElementNS(NS, 'rect');
  bar.setAttribute('class', 'ph-bar'); bar.setAttribute('width', '2.5'); bar.setAttribute('x', '-1.25'); bar.setAttribute('rx', '1.25');
  ph.append(glow, bar);
  svg.appendChild(ph);
  const easeBeat = (f) => Math.max(0, Math.min(1, f)); // movimento contínuo, sem parar sobre a nota
  el.__playhead = (i, frac, wait) => {
    const x0 = xs[i];
    const box = boxes[rowOfNote[i]];
    if (x0 == null || !box) { ph.style.display = 'none'; return; }
    const nx = rowOfNote[i + 1] === rowOfNote[i] ? xs[i + 1] : null;
    const x1 = nx ?? Math.min(box.end, x0 + 30);
    const x = x0 + easeBeat(frac) * (x1 - x0);
    ph.classList.toggle('wait', !!wait);
    ph.style.display = '';
    ph.setAttribute('transform', `translate(${x.toFixed(1)},0)`);
    for (const r of [bar, glow]) { r.setAttribute('y', box.top); r.setAttribute('height', box.bottom - box.top); }
  };
  if (active >= 0) el.__playhead(active, 0);
}

/** Move a barra de posição da pauta já desenhada: nota `i` e fração (0–1) percorrida dela. */
/** Aparece aos poucos (0–1) durante a contagem. */
export const fadePlayhead = (el, p) => { const g = el.querySelector('.playhead'); if (g) g.style.opacity = String(Math.max(0, Math.min(1, p))); };
export const movePlayhead = (el, i, frac, wait = false) => el.__playhead?.(i, frac, wait);
