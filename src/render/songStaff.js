// Pauta de uma música inteira: vários compassos por linha, durações variadas, pausas, ligação de colcheias, dedilhado e nomes das notas.
import {
  Renderer, Stave, StaveNote, Voice, Formatter, Accidental, Beam, Fraction, Dot, Barline, GhostNote, Tuplet,
} from 'vexflow';
import { drawNameRow } from './nameRow.js';
import { placeByTime } from './timeLayout.js';
import { effectiveTheme } from '../theme.js';
import { vexKey, vexKeySignature, noteName } from '../music/theory.js';

export const GRADE_COLOR = {
  perfect: '#22c55e', good: '#65a30d', ok: '#f59e0b', wrong: '#f43f5e', none: '#f43f5e', done: '#22c55e', warn: '#f59e0b',
};
// duração em tempos → código do VexFlow
const CODE = [[4, 'w'], [3, 'hd'], [2, 'h'], [1.5, 'qd'], [1, 'q'], [0.75, '8d'], [0.5, '8'], [1 / 3, '8'], [0.25, '16']]; // 1/3 = colcheia de tercina (agrupada de 3 em 3, com o número 3)
const codeOf = (beats) => (CODE.find(([b]) => Math.abs(b - beats) < 1e-9) ?? [0, 'q'])[1];

/** largura do desenho numa pauta de `px` de largura: com zoom ele é mais estreito, e as notas aparecem maiores */
export const drawWidth = (px, zoom = 1) => Math.max(340, Math.round(Math.min(px, 1400) / zoom));
/** compassos à vista: a música toda ou só o trecho [primeiro, último] (a partir de 0) */
const shownBars = (song, bars) => bars ?? [0, song.bars - 1];
/** quantos compassos cabem por linha: cada nota pede uns 26 px (com o nome e o dedo), então compassos cheios ocupam mais espaço */
export function songRows(song, width, names, bars = null) {
  const [b0, b1] = shownBars(song, bars);
  const count = b1 - b0 + 1;
  const maxNotes = Math.max(...song.measures.slice(b0, b1 + 1).map((m) => m.items.length));
  const minBar = Math.max(96, maxNotes * (names ? 32 : 26) + 40); // com os nomes embaixo cada nota pede mais largura
  const fit = Math.max(1, Math.min(6, Math.floor((width - 20 - 84 - 26) / minBar))); // 84 + 26: clave, armadura e compasso
  const rows = Math.ceil(count / fit);
  return { rows, perRow: Math.ceil(count / rows) }; // equilibra: evita uma última linha com um compasso só
}

/** forma da ligadura entre duas notas: pontas e altura dos pontos de controle */
function slurShape(first, last) {
  const side = first.getStemDirection?.() === 1 ? 1 : -1;
  const mid = (n) => (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2;
  const y1 = first.getYs()[0] + side * 7;
  const y2 = last.getYs()[0] + side * 7;
  return { side, x1: mid(first), x2: mid(last), y1, y2, peak: (side < 0 ? Math.min(y1, y2) : Math.max(y1, y2)) + side * 9 };
}
/** altura da curva em x (os pontos de controle ficam a 20% e a 80% da largura) */
function slurYAt({ x1, x2, y1, y2, peak }, x) {
  const at = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  const want = Math.max(0, Math.min(1, (x - x1) / (x2 - x1 || 1)));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i += 1) { const m = (lo + hi) / 2; if (at(m, 0, 0.2, 0.8, 1) < want) lo = m; else hi = m; }
  return at(lo, y1, peak, peak, y2);
}

/**
 * Desenha a música em `el`. Retorna o controle: setActive(idx), setGrades(mapa idx → nota), clear(), rowOf(idx).
 * opts: bars ([primeiro, último] compasso à vista, a partir de 0; sem isso, a música toda), repeat (sinais de repetição nas pontas),
 * names (nome sob a nota), fingers (dedo sobre a nota), bowing (planBowing: um sinal ⊓ ou V por golpe de arco).
 */
export function renderSong(el, song, { names = true, fingers = true, big = false, details = false, bowing = null, zoom = 1, bars = null, repeat = false } = {}) {
  const [b0, b1] = shownBars(song, bars);
  const inView = song.events.filter((e) => e.bar >= b0 && e.bar <= b1);
  const measures = song.measures.slice(b0, b1 + 1);
  el.innerHTML = '';
  const keySig = vexKeySignature(song.keyN);
  const [num, den] = song.meter;
  const width = drawWidth(el.clientWidth || 700, zoom); // largura toda disponível: mais compassos por linha, sem aumentar o tamanho das notas (a não ser com zoom)
  const EXTRA_FIRST = 84; // clave + armadura ocupam espaço no 1º compasso de cada linha
  const EXTRA_TIME = 26;
  const { rows, perRow } = songRows(song, width, names, bars);
  const hasTrip = inView.some((e) => Math.abs(e.beats - 1 / 3) < 1e-9);
  const tripUp = hasTrip && fingers ? 14 : 0; // com tercinas o "3" fica acima da pauta: os dedos sobem para não bater nele
  // sinais do arco: um por golpe, colado no dedo da 1ª nota dele. Sem o plano das arcadas (tela Escrever), só os que estão escritos
  const markOf = new Map(); // idx → { down, i: golpe, sug: não está na partitura }
  if (bowing) bowing.strokes.forEach((s, i) => markOf.set(s.notes[0], { down: s.down, i, sug: !song.events[s.notes[0]].bow }));
  else if (fingers) song.events.forEach((e) => { if (e.bow && !e.rest) markOf.set(e.idx, { down: e.bow === 'd', i: -1, sug: false }); });
  // altura de cada linha: só o que a música usa. Os dedos sobem com as notas agudas e os nomes descem com as graves (5 px por grau)
  const degreeOf = (e) => { const [n, o] = vexKey(e.pitch).split('/'); return Number(o) * 7 + 'cdefgab'.indexOf(n[0].toLowerCase()); };
  const heads = inView.filter((e) => !e.rest && !e.hidden);
  const degrees = heads.map(degreeOf);
  const nameGap = (idx) => ((song.slurs ?? []).some(([a, z]) => idx >= a && idx <= z) ? 28 : 20); // nome sob nota grave: mais longe só se houver ligadura no meio
  const over = (Math.max(38, ...degrees) - 38) * 5; // acima da 5ª linha (Fá)
  const under = (gap) => Math.max(0, ...heads.map((e) => Math.max(0, 30 - degreeOf(e)) * 5 + gap(e.idx))); // abaixo da 1ª linha (Mi)
  const fingerUp = Math.max(26, Math.min(40, over + 20)) + tripUp;
  const headroom = Math.max(over + 8, fingers || markOf.size ? fingerUp : 0) + (fingers ? 11 : 0) + (markOf.size ? 11 : 0);
  const top = Math.max(4, headroom + 6 - 40); // o VexFlow já deixa 40 px acima da 1ª linha
  const footroom = names ? Math.max(36 + (hasTrip ? 22 : 0), under(nameGap)) + 7 : Math.max(hasTrip ? 30 : 26, under(() => 14));
  const rowH = top + 80 + footroom + (details ? 22 : 0); // details: espaço para cents/ms sob cada nota
  const height = rows * rowH + 20;

  const renderer = new Renderer(el, Renderer.Backends.SVG);
  renderer.resize(width, height);
  const ctx = renderer.getContext();
  const noteEls = new Map(); // idx do evento → elemento SVG da nota
  const rowOfIdx = new Map();
  const staveNoteOf = new Map(); // idx do evento → StaveNote (para as ligaduras)
  const xOf = new Map(); // idx do evento → x do centro da cabeça (ou da pausa)
  const rowBox = new Map(); // linha → { top, bottom, end } para a barra de posição

  let noteStart0 = null;
  const strokeEls = new Map(); // golpe → sinal e ligadura dele (acendem juntos)
  const rowNames = []; // por linha: nomes das notas para a linha fixa
  const nameY = new Map(); // idx → y da linha de nomes (os detalhes de cents/ms ficam abaixo)
  measures.forEach((m, k) => {
    const b = b0 + k; // compasso na música: o número e as notas são os de lá
    const row = Math.floor(k / perRow);
    const col = k % perRow;
    const extra = EXTRA_FIRST + EXTRA_TIME; // mesma largura inicial em todas as linhas: os compassos ficam alinhados em colunas
    const base = (width - 20 - extra) / perRow; // todos os compassos com a mesma largura: a última linha não estica os que sobram
    const w = col === 0 ? base + extra : base;
    const x = 10 + (col === 0 ? 0 : extra + col * base);
    const y = row * rowH + top;

    const stave = new Stave(x, y, w);
    if (col === 0) stave.addClef('treble').addKeySignature(keySig);
    if (k === 0) stave.addTimeSignature(song.timeSymbol || `${num}/${den}`);
    stave.setMeasure(b + 1);
    if (b === b1 && repeat) stave.setEndBarType(Barline.type.REPEAT_END);
    else if (b === song.bars - 1) stave.setEndBarType(Barline.type.END);
    if (col === 0) stave.setBegBarType(k === 0 && repeat ? Barline.type.REPEAT_BEGIN : Barline.type.NONE); // sem a barra solta antes da clave
    // as notas começam no mesmo x em todas as linhas (a 1ª linha tem a fórmula de compasso; as outras reservam o mesmo espaço).
    // Tem de vir depois dos tipos de barra: mudar a barra faz o VexFlow recalcular o início das notas.
    if (col === 0) { if (row === 0) noteStart0 = stave.getNoteStartX() - x; else if (noteStart0 != null) stave.setNoteStartX(x + noteStart0); }
    stave.setContext(ctx).draw();

    const evs = song.events.filter((e) => e.bar === b);
    const notes = evs.map((e) => {
      const rest = e.rest && !e.tiedCont; // 2ª nota de uma ligadura de união: desenhada como nota (no som é uma pausa)
      const nbeats = e.nb ?? e.beats; // duração escrita (a 1ª nota de uma ligadura de união soa as duas)
      if (e.hidden) return new GhostNote({ duration: codeOf(nbeats) }); // pausa invisível (completa a anacruse)
      const n = new StaveNote({ keys: [rest ? 'b/4' : vexKey(e.pitch)], duration: `${codeOf(nbeats)}${rest ? 'r' : ''}`, clef: 'treble' });
      if (codeOf(nbeats).endsWith('d')) Dot.buildAndAttach([n], { all: true });
      return n;
    });
    // tercinas: grupos de 3 colcheias de 1/3 de tempo seguidas ganham o colchete com o número 3
    const isTrip = (e) => Math.abs(e.beats - 1 / 3) < 1e-9;
    const tuplets = [];
    for (let i = 0; i + 2 < evs.length; i += 1) {
      if (isTrip(evs[i]) && isTrip(evs[i + 1]) && isTrip(evs[i + 2])) { tuplets.push(new Tuplet(notes.slice(i, i + 3), { ratioed: false, bracketed: false, location: Tuplet.LOCATION_BOTTOM })); i += 2; }
    }
    const voice = new Voice({ numBeats: num, beatValue: den }).setStrict(false).addTickables(notes);
    Accidental.applyAccidentals([voice], keySig);
    new Formatter().joinVoices([voice]).format([voice], w - (stave.getNoteStartX() - x) - 16);
    // posição pelo tempo (como numa partitura): a distância entre as notas é proporcional à duração
    if (notes.length) {
      let acc = 0;
      const starts = evs.map((e) => { const t = acc; acc += e.nb ?? e.beats; return t; });
      placeByTime(notes, starts, (num * 4) / den, x + w - stave.getNoteStartX() - 8, { minGap: names ? 31 : 21 });
    }
    if (song.beam) { // barras longas: a nota mais longe da linha do meio (Si4) decide o lado da haste; no empate, para baixo
      const groups = new Map();
      let t = 0;
      evs.forEach((e, i) => { const g = Math.floor(t / song.beam + 1e-9); if (!e.rest && !e.hidden) groups.set(g, [...(groups.get(g) ?? []), i]); t += e.nb ?? e.beats; });
      groups.forEach((ids) => {
        const far = ids.map((i) => degreeOf(evs[i]) - 34);
        const dir = Math.max(...far) >= -Math.min(...far) ? -1 : 1;
        ids.forEach((i) => notes[i].setStemDirection(dir));
      });
    }
    const beams = Beam.generateBeams(notes, { groups: [new Fraction(song.beam ?? 1, 4)], maintainStemDirections: !!song.beam });
    voice.draw(ctx, stave);
    beams.forEach((bm) => bm.setContext(ctx).draw());
    tuplets.forEach((t) => t.setContext(ctx).draw());
    // ligaduras por cima das notas: a altura da curva sobre cada nota, para o dedo não ficar riscado por ela
    const slurOver = new Map();
    notes.forEach((n, i) => staveNoteOf.set(evs[i].idx, n));
    (song.slurs ?? []).forEach(([a, z]) => {
      if (!evs.some((e) => e.idx === a) || !evs.some((e) => e.idx === z)) return;
      const s = slurShape(staveNoteOf.get(a), staveNoteOf.get(z));
      if (s.side > 0) return;
      for (let i = a; i <= z; i += 1) {
        const n = staveNoteOf.get(i);
        slurOver.set(i, slurYAt(s, (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2));
      }
    });
    notes.forEach((n, i) => {
      noteEls.set(evs[i].idx, n.getSVGElement?.() ?? null);
      rowOfIdx.set(evs[i].idx, row);
      let cx;
      try { cx = evs[i].rest && !evs[i].tiedCont ? n.getAbsoluteX() + 8 : (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { cx = null; }
      if (cx != null && Number.isFinite(cx)) xOf.set(evs[i].idx, cx);
      // dedo: numa altura fixa acima da pauta (não acompanha a nota, para não bater na ligadura); só sobe quando a nota é aguda, para ficar acima
      // das linhas suplementares dela em vez de ficar riscado por elas. Letra maior, em negrito, com um contorno da cor do fundo.
      const line0 = stave.getYForLine(0);
      let headY = line0;
      try { headY = n.getYs()[0]; } catch { /* sem posição: usa a altura fixa */ }
      const free = Math.max(line0 - 40, Math.min(line0 - 26, headY - 20)) - tripUp;
      const fy = Math.min(free, Math.max(line0 - fingerUp, (slurOver.get(evs[i].idx) ?? Infinity) - 4)); // sobe se a ligadura passaria por cima dele
      const hasFinger = fingers && !evs[i].rest && !evs[i].hidden && evs[i].finger != null;
      if (hasFinger && cx != null) {
        const light = effectiveTheme() === 'light';
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', cx); t.setAttribute('y', fy);
        t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'finger-num');
        t.setAttribute('style', `font:800 14px var(--font-num);fill:${light ? '#2b2622' : '#e8ecf4'};stroke:${light ? '#ffffff' : '#171b26'};stroke-width:3.5px;paint-order:stroke;stroke-linejoin:round`);
        t.textContent = String(evs[i].finger);
        el.querySelector('svg').appendChild(t);
      }
      // sinal do arco: ⊓ = para baixo, V = para cima; logo acima do dedo, como nas partituras de violino
      const mark = markOf.get(evs[i].idx);
      if (mark && cx != null) {
        const by = fy - (hasFinger ? 14 : 0); // linha de base do sinal
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', mark.down ? `M${cx - 3.5},${by} V${by - 6} H${cx + 3.5} V${by}` : `M${cx - 3},${by - 7} L${cx},${by} L${cx + 3},${by - 7}`);
        p.setAttribute('class', `bow-mark ${mark.down ? 'bow-down' : 'bow-up'}${mark.sug ? ' sug' : ''}`);
        const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        title.textContent = `arco para ${mark.down ? 'baixo' : 'cima'}${mark.sug ? ' (sugestão)' : ''}`;
        p.appendChild(title);
        el.querySelector('svg').appendChild(p);
        strokeEls.set(mark.i, [p]);
      }
      if (names && !evs[i].rest && cx != null) (rowNames[row] ??= []).push({ x: cx, headY: n.getYs()[0], text: noteName(evs[i].pitch), idx: evs[i].idx, gap: nameGap(evs[i].idx) });
    });
    rowBox.set(row, { top: stave.getYForLine(0) - 16, bottom: stave.getYForLine(4) + 16, end: x + w - 6 });
    // ligaduras (legato) que começam e terminam neste compasso; o arco fica do lado oposto às hastes
    (song.slurs ?? []).forEach(([a, z]) => {
      const first = staveNoteOf.get(a);
      const last = staveNoteOf.get(z);
      if (!first || !last || rowOfIdx.get(a) !== row || !evs.some((e) => e.idx === a) || !evs.some((e) => e.idx === z)) return;
      // arco de uma cabeça à outra, do lado oposto às hastes (haste para cima → por baixo); simétrico e fino nas pontas
      const { side, x1, x2, y1, y2, peak } = slurShape(first, last);
      const dx = x2 - x1;
      const t = 2.4; // espessura no meio
      const d = `M${x1},${y1} C${x1 + dx * 0.2},${peak} ${x2 - dx * 0.2},${peak} ${x2},${y2} C${x2 - dx * 0.2},${peak - side * t} ${x1 + dx * 0.2},${peak - side * t} ${x1},${y1}Z`;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'slur');
      const stroke = bowing?.strokeOf.get(a);
      if (stroke != null) { path.classList.add(bowing.strokes[stroke].down ? 'bow-down' : 'bow-up'); strokeEls.get(stroke)?.push(path); }
      el.querySelector('svg').appendChild(path);
    });
  });

  // ligadura de união ("~"): arco curto entre as duas cabeças (só quando as duas estão na mesma linha da pauta)
  song.events.forEach((e) => {
    if (!e.tieNext) return;
    const a = staveNoteOf.get(e.idx);
    const z = staveNoteOf.get(e.idx + 1);
    if (!a || !z || rowOfIdx.get(e.idx) !== rowOfIdx.get(e.idx + 1)) return;
    const side = a.getStemDirection?.() === 1 ? 1 : -1;
    const x1 = (a.getNoteHeadBeginX() + a.getNoteHeadEndX()) / 2 + 4;
    const x2 = (z.getNoteHeadBeginX() + z.getNoteHeadEndX()) / 2 - 4;
    const y = a.getYs()[0] + side * 6;
    const peak = y + side * 6;
    const t = 1.8;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M${x1},${y} C${x1 + (x2 - x1) * 0.25},${peak} ${x2 - (x2 - x1) * 0.25},${peak} ${x2},${y} C${x2 - (x2 - x1) * 0.25},${peak - side * t} ${x1 + (x2 - x1) * 0.25},${peak - side * t} ${x1},${y}Z`);
    path.setAttribute('class', 'slur');
    el.querySelector('svg').appendChild(path);
  });

  rowNames.forEach((items, r) => {
    if (!items) return;
    const base = drawNameRow(el.querySelector('svg'), items, rowBox.get(r).bottom - 16 + (hasTrip ? 22 : 0)); // com tercinas o "3" fica sob a barra: os nomes descem um pouco
    items.forEach((i) => nameY.set(i.idx, base));
  });

  el.style.removeProperty('width');
  const svg = el.querySelector('svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.style.width = '100%';
  svg.style.height = 'auto';
  svg.style.minWidth = '340px';
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Partitura de ${song.title}`);

  // colorir uma nota sem redesenhar a pauta (redesenhar a cada nota pesa e zera a rolagem)
  const paint = (idx, color) => {
    const g = noteEls.get(idx);
    if (!g) return;
    // no VexFlow 5 a cabeça é um glifo de texto e a haste é um retângulo; os dedos e nomes (anotações) ficam como estão
    const parts = [g.querySelector(':scope > .vf-notehead > text'), g.querySelector(':scope > rect'), ...g.querySelectorAll(':scope > .vf-flag text')];
    parts.forEach((p) => {
      if (!p) return;
      if (color) { p.style.fill = color; if (p.tagName !== 'text') p.style.stroke = color; } else { p.style.removeProperty('fill'); p.style.removeProperty('stroke'); }
    });
  };
  // destaque da nota atual: cor viva (azul, que não se confunde com as cores de acerto)
  // barra de posição: fina, com brilho suave, desliza sobre a pauta acompanhando o tempo
  const NS = 'http://www.w3.org/2000/svg';
  const ph = document.createElementNS(NS, 'g');
  ph.setAttribute('class', 'playhead');
  ph.style.display = 'none';
  const phGlow = document.createElementNS(NS, 'rect');
  phGlow.setAttribute('class', 'ph-glow');
  const phBar = document.createElementNS(NS, 'rect');
  phBar.setAttribute('class', 'ph-bar');
  phBar.setAttribute('width', '2.5'); phBar.setAttribute('x', '-1.25'); phBar.setAttribute('rx', '1.25');
  phGlow.setAttribute('width', '22'); phGlow.setAttribute('x', '-11'); phGlow.setAttribute('rx', '11');
  ph.append(phGlow, phBar);
  svg.appendChild(ph);
  const easeBeat = (f) => Math.max(0, Math.min(1, f)); // movimento contínuo, sem parar sobre a nota
  const place = (idx, frac, glide, wait) => {
    const row = rowOfIdx.get(idx);
    const x0 = xOf.get(idx);
    const box = rowBox.get(row);
    if (x0 == null || !box) return;
    const nx = rowOfIdx.get(idx + 1) === row ? xOf.get(idx + 1) : null;
    const x1 = nx ?? Math.min(box.end, x0 + 30);
    const x = x0 + (glide ? Math.max(0, Math.min(1, frac)) : easeBeat(frac)) * (x1 - x0);
    ph.classList.toggle('glide', !!glide);
    ph.classList.toggle('wait', !!wait);
    ph.style.display = '';
    ph.setAttribute('transform', `translate(${x.toFixed(1)},0)`);
    for (const r of [phBar, phGlow]) { r.setAttribute('y', box.top); r.setAttribute('height', box.bottom - box.top); }
  };
  let active = -1;
  let grades = {};
  let detailG = null;
  let strokeNow = -1;
  const colorOf = (idx) => (grades[idx] ? GRADE_COLOR[grades[idx]] : null);
  return {
    setActive(idx, wait = false) {
      const prev = active;
      active = idx;
      if (prev >= 0) paint(prev, colorOf(prev));
      if (idx >= 0) paint(idx, colorOf(idx));
      if (idx >= 0) place(idx, 0, true, wait); else ph.style.display = 'none';
    },
    /** acende o sinal (e a ligadura) do golpe atual */
    setStroke(i) {
      if (i === strokeNow) return;
      strokeEls.get(strokeNow)?.forEach((b) => b.classList.remove('on'));
      strokeEls.get(i)?.forEach((b) => b.classList.add('on'));
      strokeNow = i;
    },
    /** posição por tempo: a nota idx e a fração (0–1) já percorrida dela; a barra desliza até a próxima nota */
    /** aparece aos poucos (0–1) durante a contagem */
    fadePlayhead(p) { ph.style.opacity = String(Math.max(0, Math.min(1, p))); },
    setPlayhead(idx, frac) { if (idx >= 0) place(idx, frac, false); },
    setGrades(map) {
      const old = grades;
      grades = map || {};
      new Set([...Object.keys(old), ...Object.keys(grades)]).forEach((k) => paint(Number(k), colorOf(Number(k))));
    },
    // map idx → { cents, ms }: desvio de afinação (cents) e de tempo (ms) escrito sob cada nota
    setDetails(map) {
      detailG?.remove();
      detailG = null;
      const keys = Object.keys(map || {});
      if (!keys.length) return;
      const NS = 'http://www.w3.org/2000/svg';
      detailG = document.createElementNS(NS, 'g');
      detailG.setAttribute('class', 'sd-details');
      svg.appendChild(detailG);
      const showMs = Math.max(...measures.map((m) => m.items.length)) <= 6; // compasso cheio: só cents, para não amontoar
      const txt = (x, y, str, color) => {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', x); t.setAttribute('y', y); t.setAttribute('text-anchor', 'middle');
        t.setAttribute('font-size', '9'); t.setAttribute('font-family', 'JetBrains Mono, monospace'); t.setAttribute('font-weight', '700');
        t.style.fill = color; t.style.stroke = 'none';
        t.textContent = str;
        detailG.appendChild(t);
      };
      const sgnS = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`;
      keys.forEach((k) => {
        const g = noteEls.get(Number(k));
        const d = map[k];
        if (!g || !d) return;
        let bb; let hb;
        try { bb = g.getBBox(); hb = g.querySelector(':scope > .vf-notehead')?.getBBox() ?? bb; } catch { return; }
        const cx = hb.x + hb.width / 2;
        const headY = staveNoteOf.get(Number(k))?.getYs?.()[0] ?? (hb.y + hb.height / 2);
        const low = (nameY.has(Number(k)) ? nameY.get(Number(k)) + 4 : headY + 14); // abaixo da linha de nomes, se houver
        const y = low + 10;
        if (d.cents == null) { txt(cx, y, '—', GRADE_COLOR.none); return; }
        const a = Math.abs(d.cents);
        txt(cx, y, `${sgnS(d.cents)}¢`, a <= 15 ? GRADE_COLOR.perfect : a <= 30 ? GRADE_COLOR.ok : GRADE_COLOR.wrong);
        if (showMs && d.ms != null) txt(cx, y + 10, `${sgnS(d.ms)}ms`, effectiveTheme() === 'light' ? '#6b6560' : '#9aa3b2');
      });
    },
    clear() { this.setGrades({}); this.setActive(-1); this.setDetails({}); },
    rows, rowH, // para a tela mostrar sempre duas linhas (a atual e a próxima)
    rowOf: (idx) => rowOfIdx.get(idx) ?? 0,
    noteEl: (idx) => noteEls.get(idx) ?? null,
  };
}
