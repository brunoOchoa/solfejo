import { Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Annotation, Barline } from 'vexflow';
import { drawNameRow } from './nameRow.js';
import { placeByTime } from './timeLayout.js';
import { vexKey, vexKeySignature, noteName } from '../music/theory.js';

const COLORS = { perfect: '#22c55e', good: '#65a30d', ok: '#f59e0b', miss: '#f43f5e' };
const ROW_H = 150;
const PER_MEASURE = 4; // semínimas em 4/4

/**
 * Desenha a melodia em compassos 4/4 de semínimas (clave de Sol).
 * grades: lista de 'perfect'|'good'|'ok'|'miss' (uma por nota) ou null.
 * names: escreve o nome (Dó fixo) sob cada nota.
 */
export function renderMelody(el, { notes, keyN, grades = null, names = true, active = -1 }) {
  el.innerHTML = '';
  const keySig = vexKeySignature(keyN);
  const measures = [];
  for (let i = 0; i < notes.length; i += PER_MEASURE) measures.push(notes.slice(i, i + PER_MEASURE));

  const width = Math.max(280, Math.min(el.clientWidth || 640, 900));
  const perRow = width >= 560 && measures.length > 1 ? 2 : 1;
  const rows = Math.ceil(measures.length / perRow);
  const staveW = (width - 20) / perRow;

  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(width, rows * ROW_H + 20);
  const ctx = renderer.getContext();

  let idx = 0;
  const rowNames = [];
  let pendingPitch = [];
  const xs = [];
  const rowOfNote = [];
  const boxes = [];
  measures.forEach((group, m) => {
    const row = Math.floor(m / perRow);
    const col = m % perRow;
    const x = 10 + col * staveW;
    const y = 20 + row * ROW_H;

    const stave = new Stave(x, y, staveW);
    if (col === 0) stave.addClef('treble').addKeySignature(keySig);
    if (m === 0) stave.addTimeSignature('4/4');
    if (col === 0) stave.setBegBarType(Barline.type.NONE);
    stave.setContext(ctx).draw();

    pendingPitch = [];
    const vexNotes = group.map((pitch) => {
      const n = new StaveNote({ keys: [vexKey(pitch)], duration: 'q', clef: 'treble' });
      const color = grades ? COLORS[grades[idx]] : null;
      if (color) n.setStyle({ fillStyle: color, strokeStyle: color });
      pendingPitch.push(pitch);
      idx++;
      return n;
    });
    const voice = new Voice({ numBeats: PER_MEASURE, beatValue: 4 }).setStrict(false).addTickables(vexNotes);
    Accidental.applyAccidentals([voice], keySig);
    new Formatter().joinVoices([voice]).format([voice], staveW - (stave.getNoteStartX() - x) - 14);
    // posição pelo tempo (semínimas): distância igual entre as notas, proporcional à duração
    placeByTime(vexNotes, vexNotes.map((_, k) => k), PER_MEASURE, x + staveW - stave.getNoteStartX() - 8, { minGap: names ? 31 : 21 });
    voice.draw(ctx, stave);
    vexNotes.forEach((n) => {
      let cx = null;
      try { cx = (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { /* sem posição */ }
      xs.push(cx); rowOfNote.push(row);
    });
    if (names) {
      vexNotes.forEach((n, k) => {
        let cx = null;
        try { cx = (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { /* sem posição */ }
        if (cx != null) (rowNames[row] ??= []).push({ x: cx, headY: n.getYs()[0], text: noteName(pendingPitch[k]) });
      });
    }
    boxes[row] = { top: stave.getYForLine(0) - 16, bottom: stave.getYForLine(4) + 16, end: x + staveW - 6 };
  });

  rowNames.forEach((items, r) => { if (items) drawNameRow(el.querySelector('svg'), items, boxes[r].bottom - 16); });

  el.style.removeProperty('width'); // o VexFlow grava a largura no contêiner; sem isso a pauta trava no tamanho medido e encolhe a cada redesenho
  el.style.removeProperty('height');
  const svg = el.querySelector('svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${rows * ROW_H + 20}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%'; // o VexFlow grava px inline; sem isso a partitura não encolhe no celular
  svg.style.height = 'auto';
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Melodia para solfejar');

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
  el.__playhead = (i, frac) => {
    const x0 = xs[i];
    const box = boxes[rowOfNote[i]];
    if (x0 == null || !box) { ph.style.display = 'none'; return; }
    const nx = rowOfNote[i + 1] === rowOfNote[i] ? xs[i + 1] : null;
    const x1 = nx ?? Math.min(box.end, x0 + 30);
    const x = x0 + Math.max(0, Math.min(1, frac)) * (x1 - x0);
    ph.style.display = '';
    ph.setAttribute('transform', `translate(${x.toFixed(1)},0)`);
    for (const r of [bar, glow]) { r.setAttribute('y', box.top); r.setAttribute('height', box.bottom - box.top); }
  };
  if (active >= 0) el.__playhead(active, 0);
}

/** Move a barra de posição da pauta já desenhada: nota `i` e fração (0–1) percorrida dela. */
export const movePlayhead = (el, i, frac) => el.__playhead?.(i, frac);
/** Faz a barra aparecer aos poucos (0–1), por exemplo durante a contagem. */
export const fadePlayhead = (el, p) => { const g = el.querySelector('.playhead'); if (g) g.style.opacity = String(Math.max(0, Math.min(1, p))); };
