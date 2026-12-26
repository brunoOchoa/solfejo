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

/**
 * Desenha a música em `el`. Retorna o controle: setActive(idx), setGrades(mapa idx → nota), clear(), rowOf(idx).
 * opts: names (nome sob a nota), fingers (dedo sobre a nota), bowing (planBowing: faixa colorida sob cada arcada).
 */
export function renderSong(el, song, { names = true, fingers = true, big = false, details = false, bowing = null } = {}) {
  el.innerHTML = '';
  const keySig = vexKeySignature(song.keyN);
  const [num, den] = song.meter;
  const width = Math.max(340, Math.round(Math.min(el.clientWidth || 700, 1400))); // largura toda disponível: mais compassos por linha, sem aumentar o tamanho das notas
  const EXTRA_FIRST = 84; // clave + armadura ocupam espaço no 1º compasso de cada linha
  const EXTRA_TIME = 26;
  // quantos compassos cabem por linha: cada nota pede uns 26 px (com o nome e o dedo), então compassos cheios ocupam mais espaço
  const maxNotes = Math.max(...song.measures.map((m) => m.items.length));
  const minBar = Math.max(96, maxNotes * (names ? 32 : 26) + 40); // com os nomes embaixo cada nota pede mais largura
  const fit = Math.max(1, Math.min(6, Math.floor((width - 20 - EXTRA_FIRST - EXTRA_TIME) / minBar)));
  const rows = Math.ceil(song.bars / fit);
  const perRow = Math.ceil(song.bars / rows); // equilibra: evita uma última linha com um compasso só
  const hasTrip = song.events.some((e) => Math.abs(e.beats - 1 / 3) < 1e-9);
  const tripUp = hasTrip && fingers ? 14 : 0; // com tercinas o "3" fica acima da pauta: os dedos sobem para não bater nele
  const hasBow = fingers && song.events.some((e) => e.bow);
  const bowUp = hasBow ? 14 : 0; // as arcadas (⊓ e V) ficam acima dos dedos, como nas partituras
  const top = 12 + (fingers ? tripUp + bowUp : 8); // margem acima da pauta; os dedos ficam a ~24 px da 1ª linha, então o espaço branco acima é pequeno
  // altura de cada linha: tudo o que pertence a ela (dedos, pauta, nomes, detalhes) cabe dentro, para a janela de duas linhas cortar exatamente entre elas
  const rowH = top + 84 + (names ? 46 + (hasTrip ? 24 : 0) : hasTrip ? 26 : 14) + (bowing ? (names ? 6 : 22) : 0) + (details ? 22 : 0); // bowing: faixa das arcadas; details: espaço para cents/ms sob cada nota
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
  const rowNames = []; // por linha: nomes das notas para a linha fixa
  const lowY = []; // por linha: cabeça de nota mais baixa (a faixa das arcadas fica abaixo dela quando não há nomes)
  const nameY = new Map(); // idx → y da linha de nomes (os detalhes de cents/ms ficam abaixo)
  song.measures.forEach((m, b) => {
    const row = Math.floor(b / perRow);
    const col = b % perRow;
    const extra = EXTRA_FIRST + EXTRA_TIME; // mesma largura inicial em todas as linhas: os compassos ficam alinhados em colunas
    const base = (width - 20 - extra) / perRow; // todos os compassos com a mesma largura: a última linha não estica os que sobram
    const w = col === 0 ? base + extra : base;
    const x = 10 + (col === 0 ? 0 : extra + col * base);
    const y = row * rowH + top;

    const stave = new Stave(x, y, w);
    if (col === 0) stave.addClef('treble').addKeySignature(keySig);
    if (b === 0) stave.addTimeSignature(song.timeSymbol || `${num}/${den}`);
    stave.setMeasure(b + 1);
    if (b === song.bars - 1) stave.setEndBarType(Barline.type.END);
    if (col === 0) stave.setBegBarType(Barline.type.NONE); // sem a barra solta antes da clave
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
    const beams = Beam.generateBeams(notes, { groups: [new Fraction(1, 4)] });
    voice.draw(ctx, stave);
    beams.forEach((bm) => bm.setContext(ctx).draw());
    tuplets.forEach((t) => t.setContext(ctx).draw());
    notes.forEach((n, i) => {
      noteEls.set(evs[i].idx, n.getSVGElement?.() ?? null);
      rowOfIdx.set(evs[i].idx, row);
      staveNoteOf.set(evs[i].idx, n);
      let cx;
      try { cx = evs[i].rest && !evs[i].tiedCont ? n.getAbsoluteX() + 8 : (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { cx = null; }
      if (cx != null && Number.isFinite(cx)) xOf.set(evs[i].idx, cx);
      // dedo: numa altura fixa acima da pauta (não acompanha a nota, para não bater na ligadura); só sobe quando a nota é aguda, para ficar acima
      // das linhas suplementares dela em vez de ficar riscado por elas. Letra maior, em negrito, com um contorno da cor do fundo.
      if (fingers && !evs[i].rest && !evs[i].hidden && cx != null && evs[i].finger != null) {
        const line0 = stave.getYForLine(0);
        let headY = line0;
        try { headY = n.getYs()[0]; } catch { /* sem posição: usa a altura fixa */ }
        const fy = Math.max(line0 - 40, Math.min(line0 - 26, headY - 20)) - tripUp;
        const light = effectiveTheme() === 'light';
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', cx); t.setAttribute('y', fy);
        t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'finger-num');
        t.setAttribute('style', `font:800 14px var(--font-num);fill:${light ? '#2b2622' : '#e8ecf4'};stroke:${light ? '#ffffff' : '#171b26'};stroke-width:3.5px;paint-order:stroke;stroke-linejoin:round`);
        t.textContent = String(evs[i].finger);
        el.querySelector('svg').appendChild(t);
      }
      // arcada: ⊓ = arco para baixo, V = para cima; acima da nota (e do dedo), como nas partituras de violino
      if (fingers && evs[i].bow && !evs[i].rest && cx != null) {
        const by = stave.getYForLine(0) - 54 - tripUp; // linha de base do símbolo
        const light = effectiveTheme() === 'light';
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', evs[i].bow === 'd' ? `M${cx - 4.5},${by} V${by - 8} H${cx + 4.5} V${by}` : `M${cx - 4},${by - 10} L${cx},${by} L${cx + 4},${by - 10}`);
        p.setAttribute('class', 'bow-mark');
        p.setAttribute('style', `fill:none;stroke:${light ? '#2b2622' : '#e8ecf4'};stroke-width:2px;stroke-linecap:round;stroke-linejoin:round`);
        const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        title.textContent = evs[i].bow === 'd' ? 'arco para baixo' : 'arco para cima';
        p.appendChild(title);
        el.querySelector('svg').appendChild(p);
      }
      if (!evs[i].rest) lowY[row] = Math.max(lowY[row] ?? 0, n.getYs()[0]);
      if (names && !evs[i].rest && cx != null) (rowNames[row] ??= []).push({ x: cx, headY: n.getYs()[0], text: noteName(evs[i].pitch), idx: evs[i].idx });
    });
    rowBox.set(row, { top: stave.getYForLine(0) - 16, bottom: stave.getYForLine(4) + 16, end: x + w - 6 });
    // ligaduras (legato) que começam e terminam neste compasso; o arco fica do lado oposto às hastes
    (song.slurs ?? []).forEach(([a, z]) => {
      const first = staveNoteOf.get(a);
      const last = staveNoteOf.get(z);
      if (!first || !last || rowOfIdx.get(a) !== row || !evs.some((e) => e.idx === a) || !evs.some((e) => e.idx === z)) return;
      // arco de uma cabeça à outra, do lado oposto às hastes (haste para cima → por baixo); simétrico e fino nas pontas
      const side = first.getStemDirection?.() === 1 ? 1 : -1;
      const x1 = (first.getNoteHeadBeginX() + first.getNoteHeadEndX()) / 2;
      const x2 = (last.getNoteHeadBeginX() + last.getNoteHeadEndX()) / 2;
      const y1 = first.getYs()[0] + side * 7;
      const y2 = last.getYs()[0] + side * 7;
      const peak = (side < 0 ? Math.min(y1, y2) : Math.max(y1, y2)) + side * 9;
      const dx = x2 - x1;
      const t = 2.4; // espessura no meio
      const d = `M${x1},${y1} C${x1 + dx * 0.2},${peak} ${x2 - dx * 0.2},${peak} ${x2},${y2} C${x2 - dx * 0.2},${peak - side * t} ${x1 + dx * 0.2},${peak - side * t} ${x1},${y1}Z`;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'slur');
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

  // faixa das arcadas: uma barra por golpe, do começo ao fim da ligadura. Para baixo é cheia; para cima, vazada (não depende só da cor)
  const strokeEls = new Map();
  const ribbonY = (r) => (names && rowNames[r]?.length ? nameY.get(rowNames[r][0].idx) + 6 : Math.max(rowBox.get(r).bottom + 8, (lowY[r] ?? 0) + 14));
  if (bowing) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'bow-ribbon');
    bowing.strokes.forEach((s, i) => {
      const byRow = new Map(); // a ligadura pode passar de uma linha para a outra
      s.notes.forEach((idx) => { const r = rowOfIdx.get(idx); const x = xOf.get(idx); if (x != null) byRow.set(r, [...(byRow.get(r) ?? []), x]); });
      strokeEls.set(i, [...byRow].map(([r, xs]) => {
        const b = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        const x0 = Math.min(...xs) - 9;
        b.setAttribute('x', x0); b.setAttribute('y', ribbonY(r)); b.setAttribute('width', Math.max(...xs) + 9 - x0); b.setAttribute('height', 4.5); b.setAttribute('rx', 2.25);
        b.setAttribute('class', s.down ? 'bow-down' : 'bow-up');
        g.appendChild(b);
        return b;
      }));
    });
    el.querySelector('svg').appendChild(g);
  }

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
    /** acende a arcada atual na faixa */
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
      const showMs = maxNotes <= 6; // compasso cheio: só cents, para não amontoar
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
        const low = (bowing ? 8 : 0) + (nameY.has(Number(k)) ? nameY.get(Number(k)) + 4 : bowing ? ribbonY(rowOfIdx.get(Number(k))) : headY + 14); // abaixo da linha de nomes, se houver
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
