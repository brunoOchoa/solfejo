// O braço do violão em 3D. As notas soltas (alvo, próxima, escala e o que o microfone ouve) são as do fingerboard; aqui entram
// o acorde (dedos, pestana, cordas soltas e abafadas), a escala no braço inteiro e o capotraste. Tudo contado a partir do capotraste.
import { GUITAR } from '../music/chords.js';
import { placeOnNeck } from '../music/guitar.js';
import { createFingerboard } from './fingerboard.js';
import { createGuitarScene, guitarView } from './guitar3d.js';
import { sv } from './violin3d.js';

const LAST = 19; // o último traste
const R = 13; // raio de uma marca, antes da escala

export function createGuitarBoard() {
  let pos = 0; // região do braço (casa do dedo 1)
  let spots = null; // MIDI → { string, fret, finger }, quando o exercício já diz onde tocar
  let capo = 0;
  let span = [0, 5]; // casas à vista, contadas do capotraste
  let what = null; // { chord, next } ou { scale }
  let items = []; // marcas que acendem quando a nota é ouvida
  let heard = new Set();
  let size = 1;
  const layer = sv('g', { class: 'gb-chord' });

  const place = (midi) => { const m = Math.round(midi); return spots?.get(m) ?? placeOnNeck(m, pos, LAST - capo); };
  const window_ = () => [capo && span[0] <= 1 ? capo : span[0] + capo, Math.min(LAST, span[1] + capo)];
  const board = createFingerboard({ kit: {
    label: 'Braço do violão com as notas do exercício',
    scene(view) { const s = createGuitarScene(view); s.setCapo(capo); return s; },
    view: (name) => guitarView(name, ...window_()),
    place,
    scale: (scene, k) => Math.max(0.3, Math.min(k * (what ? 1 : 1.35), (scene.gap(window_()[0]) * (what ? 0.47 : 0.62)) / R)), // cordas vizinhas na mesma casa: uma marca não cobre a outra
    onScene(scene, z) {
      size = z;
      const r = board.svg.getBoundingClientRect();
      const px = r.width ? Math.min(r.width / scene.box[2], r.height / scene.box[3]) : 1;
      scene.base.style.setProperty('--k', Math.max(1, 0.95 / px).toFixed(2)); // número das casas do mesmo tamanho na tela, com o desenho grande ou pequeno
      paint();
    },
  } });
  board.svg.append(layer);

  const at = (string, fret) => { const q = board.scene.place(string, fret); return `translate(${q.x.toFixed(1)},${q.y.toFixed(1)}) scale(${size.toFixed(2)})`; };
  const mark = (cls, string, fret, text, r = R) => {
    const g = sv('g', { class: `gb-note ${cls}`, transform: at(string, fret), 'data-pc': (GUITAR.midis[string] + Math.max(0, fret)) % 12 });
    g.append(sv('circle', { r }));
    if (text !== '') g.append(sv('text', { y: 4.6, 'text-anchor': 'middle' }, String(text)));
    return g;
  };
  function chordMarks({ chord, next }) {
    const v = chord.voicing;
    const out = [];
    if (next?.voicing) { // o próximo acorde: só o contorno das casas que mudam
      next.voicing.frets.forEach((f, s) => { if (f > 0 && f !== v.frets[s]) out.push(mark('next', s, f, next.voicing.fingers[s] || '', R * 0.86)); });
    }
    if (v.barre) {
      const [a, b] = [board.scene.place(v.barre.from, v.barre.fret), board.scene.place(v.barre.to, v.barre.fret)];
      out.push(sv('line', { class: 'gb-barre', x1: a.x, y1: a.y, x2: b.x, y2: b.y, 'stroke-width': (R * 2 * size).toFixed(1) }));
    }
    v.frets.forEach((f, s) => {
      if (f < 0) {
        const g = sv('g', { class: 'gb-mute', transform: at(s, 0) });
        g.append(sv('path', { d: 'M-6-6 6 6M6-6-6 6' }));
        out.push(g);
        return;
      }
      const root = (GUITAR.midis[s] + f) % 12 === chord.rootPc ? ' root' : '';
      const g = f ? mark(`now${root}`, s, f, v.fingers[s] || '') : mark(`open${root}`, s, 0, '', 9);
      items.push(g);
      out.push(g);
    });
    return out;
  }
  function scaleMarks({ pcs, names, tonicPc }) {
    const out = [];
    GUITAR.midis.forEach((open, s) => {
      for (let f = 0; f <= Math.min(12, LAST - capo); f++) {
        const pc = (open + f) % 12;
        if (!pcs.includes(pc)) continue;
        const g = mark(`${f ? 'scale' : 'open'}${pc === tonicPc ? ' root' : ''}`, s, f, f ? names[pc] ?? '' : '', f ? R : 9);
        items.push(g);
        out.push(g);
      }
    });
    return out;
  }
  function paint() {
    items = [];
    if (!board.scene || !what) { layer.replaceChildren(); return; }
    layer.replaceChildren(...(what.scale ? scaleMarks(what.scale) : chordMarks(what)));
    light();
  }
  const light = () => items.forEach((g) => g.classList.toggle('heard', heard.has(Number(g.getAttribute('data-pc')))));
  /** casas à vista; devolve true se mudou (a câmera precisa ser refeita) */
  function look(from, to) {
    const next = [from <= 1 ? 0 : from, Math.max(to, (from <= 1 ? 0 : from) + 4)];
    if (next[0] === span[0] && next[1] === span[1]) return false;
    span = next;
    return true;
  }

  return Object.assign(board, {
    look,
    /** capotraste na casa n (0 = sem); true se mudou */
    setCapo(n) { if (n === capo) return false; capo = n; board.scene?.setCapo(n); return true; },
    /** região do braço e, nos aquecimentos, a casa de cada nota */
    setPlaces(p, map = null) { pos = p; spots = map; board.setScale([]); },
    place,
    /** acorde na mão esquerda e, se houver, o contorno do próximo */
    setChord(chord, next = null) { what = chord ? { chord, next } : null; paint(); },
    /** a escala inteira no braço: { pcs, names, tonicPc } */
    setAll(scale) { what = scale ? { scale } : null; paint(); },
    setHeard(pcs) {
      const now = new Set(pcs);
      if (now.size === heard.size && [...now].every((p) => heard.has(p))) return;
      heard = now;
      light();
    },
    pluck(strings) { strings.forEach((s) => board.scene?.pluck(s)); },
  });
}
