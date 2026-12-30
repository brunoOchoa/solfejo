// Pauta dos acordes do violão: cifra e grau em cima, as notas escritas na clave de Sol (uma oitava acima do que soa), a mão direita
// (batida ou dedos p i m a) e a tablatura. Durante a prática só mudam cores e posição: a pauta não é desenhada de novo.
import {
  Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Beam, Fraction, Barline, Dot,
} from 'vexflow';
import { createPlayhead } from './playhead.js';
import { drawNameRow } from './nameRow.js';
import { placeByTime } from './timeLayout.js';
import { drawTab, TAB_H } from './tab.js';
import { vexKey, vexKeySignature } from '../music/theory.js';
import { chordBar, writtenPitch } from '../music/guitar.js';

const COLORS = { perfect: '#22c55e', good: '#22c55e', ok: '#f59e0b', warn: '#f59e0b', wrong: '#f43f5e', none: '#f43f5e' };
const FIG = { 4: ['w', 0], 3: ['h', 1], 2: ['h', 0], 1.5: ['q', 1], 1: ['q', 0], 0.5: ['8', 0] };
const NS = 'http://www.w3.org/2000/svg';
const START = 112; // clave, armadura e compasso
export const MIN_CHORD_DRAW = 330;
const sv = (tag, at, text) => { const e = document.createElementNS(NS, tag); Object.entries(at).forEach(([k, v]) => e.setAttribute(k, v)); if (text != null) e.textContent = text; return e; };

/** tempos de cada compasso: três quando cada acorde dura três, senão quatro */
export const barBeats = (chordBeats) => (chordBeats === 3 ? 3 : 4);
/** acordes por compasso */
export const perBar = (chordBeats) => barBeats(chordBeats) / chordBeats;

/** quantas linhas a sequência ocupa: { rows, perRow } */
export function chordLayout(chords, { chordBeats, pick, width }) {
  const n = perBar(chordBeats);
  const bars = Math.ceil(chords.length / n);
  const hits = chordBar(chords[0].voicing, pick, chordBeats).length * n;
  const min = Math.max(104, hits * 25 + 30, n * 58);
  const fit = Math.max(1, Math.min(6, Math.floor((width - 20 - START) / min)));
  const rows = Math.ceil(bars / fit);
  return { rows, perRow: Math.ceil(bars / rows), bars };
}

/**
 * chords: acordes com voicing; grades e labels: um por acorde; active: acorde da vez; onPick(i): tocar num acorde da pauta.
 * firstBar e repeat: como em renderExercise.
 */
export function renderChords(el, {
  chords, keyN, chordBeats = 4, pick = 'block', tab = true, zoom = 1, firstBar = 0, repeat = false, grades = null, labels = null, active = -1, onPick = () => {},
}) {
  const key = JSON.stringify([chords.map((c) => c.symbol + c.voicing.text), keyN, chordBeats, pick, tab, zoom, firstBar, repeat, el.clientWidth]);
  if (el.__marks?.key === key && el.__marks.svg.isConnected) { el.__marks.paint(grades, labels, active); return; }
  el.innerHTML = '';
  const keySig = vexKeySignature(keyN);
  const beats = barBeats(chordBeats);
  const n = perBar(chordBeats);
  const plan = chords.map((c) => chordBar(c.voicing, pick, chordBeats).map((e) => ({ ...e, pitches: e.strings.map((s) => writtenPitch(c, s)) })));
  const steps = plan.flat().flatMap((e) => e.pitches.map((p) => p.step));
  // acordes: hastes para cima, e a cifra fica acima delas; dedilhado: cada nota com a sua haste, que não chega na cifra
  const up = plan.flat().some((e) => e.dur < 4 && e.pitches.length > 1);
  const above = Math.max(0, Math.ceil((Math.max(...steps) + (up ? 7 : 0) - 38) / 2));
  const below = Math.max(1, Math.ceil((30 - Math.min(...steps)) / 2));
  const hand = pick !== 'block';
  const top = 40 + 10 * above;
  const under = 40 + 10 * below + (hand ? 27 : 12); // da primeira linha da pauta até a tablatura
  const rowH = top + under + (tab ? TAB_H + 12 : 6) + 18;
  const width = Math.max(MIN_CHORD_DRAW, Math.round(Math.min(el.clientWidth || 640, 1400) / zoom));
  const { rows, perRow, bars } = chordLayout(chords, { chordBeats, pick, width });
  const height = rows * rowH + 6;

  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(width, height);
  const ctx = renderer.getContext();
  const svg = el.querySelector('svg');
  const spots = []; // por acorde: { row, x0, x1, els, tabs, points: [{ x, at }], name }
  const boxes = [];
  const back = sv('g', {}); // o fundo do acorde da vez, atrás de tudo
  svg.prepend(back);

  for (let b = 0; b < bars; b++) {
    const row = Math.floor(b / perRow);
    const col = b % perRow;
    const inRow = Math.min(perRow, bars - row * perRow);
    const base = (width - 20 - START) / Math.max(inRow, rows > 1 ? perRow : 1); // última linha incompleta: compassos do mesmo tamanho
    const w = col ? base : base + START;
    const x = 10 + (col ? START + col * base : 0);
    const y0 = row * rowH + top; // primeira linha da pauta
    const stave = new Stave(x, y0 - 40, w);
    if (!col) stave.addClef('treble', 'default', '8vb').addKeySignature(keySig);
    if (!b) stave.addTimeSignature(`${beats}/4`);
    if (repeat && b === bars - 1) stave.setEndBarType(Barline.type.REPEAT_END);
    if (!col) stave.setBegBarType(repeat && !b ? Barline.type.REPEAT_BEGIN : Barline.type.NONE);
    if (!col) stave.setNoteStartX(x + START - 6);
    stave.setContext(ctx).draw();
    svg.append(sv('text', { x: x + (col ? 3 : 13), y: y0 - 20, class: 'ch-bar' }, String(firstBar + b + 1)));

    const group = chords.slice(b * n, b * n + n);
    const events = group.flatMap((_, k) => plan[b * n + k].map((e) => ({ ...e, i: b * n + k, at: e.at + k * chordBeats, own: e.at })));
    const vex = events.map((e) => {
      const [duration, dots] = FIG[e.dur];
      const note = new StaveNote({ keys: e.pitches.map(vexKey), duration, dots, clef: 'treble', ...(up ? { stemDirection: 1 } : { autoStem: true }) });
      if (dots) Dot.buildAndAttach([note], { all: true });
      return note;
    });
    const voice = new Voice({ numBeats: beats, beatValue: 4 }).setStrict(false).addTickables(vex);
    Accidental.applyAccidentals([voice], keySig);
    const room = x + w - stave.getNoteStartX();
    new Formatter().joinVoices([voice]).format([voice], Math.max(40, room - 14));
    placeByTime(vex, events.map((e) => e.at), beats, room - 8, { minGap: 20 });
    const beams = Beam.generateBeams(vex, { groups: [new Fraction(1, 4)], ...(up ? { stemDirection: 1 } : {}) });
    voice.draw(ctx, stave);
    beams.forEach((m) => m.setContext(ctx).draw());
    vex.forEach((v, k) => {
      const e = events[k];
      const at = (v.getNoteHeadBeginX() + v.getNoteHeadEndX()) / 2;
      const spot = (spots[e.i] ??= { row, els: [], tabs: [], points: [] });
      spot.els.push(v.getSVGElement());
      spot.points.push({ x: at, at: e.own });
      if (e.stroke) svg.append(sv('path', { d: e.stroke === 'down' ? `M${at} ${y0 + under - 19}v11m-3.500-4 3.500 4 3.500-4` : `M${at} ${y0 + under - 8}v-11m-3.500 4 3.500-4 3.500 4`, class: 'ch-stroke' }));
      else if (e.finger) svg.append(sv('text', { x: at, y: y0 + under - 9, class: 'ch-hand', 'text-anchor': 'middle' }, [...e.finger].join(' ')));
    });
    if (tab) {
      const drawn = events.flatMap((e, k) => e.strings.map((string) => ({ x: spots[e.i].points.find((q) => q.at === e.own).x, string, fret: chords[e.i].voicing.frets[string], i: e.i, k })));
      drawTab(svg, { x0: x, x1: x + w, y: y0 + under, clef: !col, items: drawn }).forEach((t, k) => spots[drawn[k].i].tabs.push(t));
    }
    group.forEach((c, k) => {
      const s = spots[b * n + k];
      const slot = (x + w - 8 - (stave.getNoteStartX() + 4)) / n;
      s.x0 = k ? stave.getNoteStartX() + 4 + k * slot - 8 : (col ? x + 2 : stave.getNoteStartX() - 4);
      s.x1 = k === n - 1 ? x + w - 2 : stave.getNoteStartX() + 4 + (k + 1) * slot - 10;
      const tx = s.points[0].x - 6;
      s.name = sv('text', { x: tx, y: y0 - 13 - 10 * above, class: 'ch-name' }, c.symbol);
      s.name.append(sv('tspan', { dx: 5, class: 'ch-roman' }, c.roman));
      svg.append(s.name);
    });
    boxes[row] = { top: y0 - 12, bottom: y0 + (tab ? under + TAB_H + 8 : 52), low: row * rowH + rowH - 5, y: row * rowH + 2, h: rowH - 2 };
  }
  // áreas de toque por cima e, no fundo, o destaque do acorde da vez
  const glow = sv('rect', { class: 'ch-glow', rx: 8 });
  back.append(glow);
  spots.forEach((s, i) => {
    const hit = sv('rect', { x: s.x0, y: boxes[s.row].y, width: s.x1 - s.x0, height: boxes[s.row].h, class: 'ch-hit' });
    hit.addEventListener('click', () => onPick(i));
    hit.append(sv('title', {}, `${chords[i].name} (${chords[i].tones.join(' · ')})`));
    svg.append(hit);
  });

  el.style.removeProperty('width');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%';
  svg.style.height = 'auto';
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Partitura dos acordes: ${chords.map((c) => c.symbol).join(', ')}`);

  const ph = createPlayhead(svg, width, height);
  el.__playhead = (i, frac, wait) => {
    const s = spots[i];
    if (!s) { ph.hide(); return; }
    const t = Math.max(0, Math.min(1, frac)) * chordBeats;
    let k = s.points.length - 1;
    while (k > 0 && s.points[k].at > t) k--;
    const a = s.points[k];
    const after = s.points[k + 1] ?? { x: spots[i + 1]?.row === s.row ? spots[i + 1].points[0].x : s.x1 - 4, at: chordBeats };
    ph.move(a.x + (after.x - a.x) * Math.min(1, (t - a.at) / (after.at - a.at)), boxes[s.row], { wait: !!wait });
  };
  const LABEL = { '✓': COLORS.perfect, '~': COLORS.ok, '✗': COLORS.wrong };
  let written = '';
  const paint = (g, l, at) => {
    spots.forEach((s, i) => {
      const c = g?.[i] ? COLORS[g[i]] : '';
      s.els.forEach((note) => note?.querySelectorAll('.vf-notehead > text, .vf-flag text, :scope > rect').forEach((p) => { p.style.fill = c; if (p.tagName !== 'text') p.style.stroke = c; }));
      s.tabs.forEach((t) => { t.style.fill = c; });
      s.name.style.fill = c;
    });
    const text = JSON.stringify(l ?? []);
    if (text !== written) {
      written = text;
      svg.querySelectorAll('.res-nota').forEach((t) => t.remove());
      spots.forEach((s, i) => { if (l?.[i]) drawNameRow(svg, [{ x: s.points[0].x + 8, headY: 0, text: l[i] }], 0, { size: 10, family: 'JetBrains Mono, monospace', weight: '700', minBaseline: boxes[s.row].low, cls: 'res-nota' }); });
      svg.querySelectorAll('.res-nota').forEach((t) => { t.style.fill = LABEL[t.textContent[0]] ?? ''; });
    }
    const s = spots[at];
    glow.style.display = s ? '' : 'none';
    if (s) Object.entries({ x: s.x0, y: boxes[s.row].y, width: s.x1 - s.x0, height: boxes[s.row].h }).forEach(([k, v]) => glow.setAttribute(k, v));
  };
  el.__marks = { key, svg, paint, rows, line: rowH };
  paint(grades, labels, active);
}
