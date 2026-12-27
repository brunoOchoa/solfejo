// Músicas para praticar no violino: formato, leitor e catálogo.
// Só entram melodias de domínio público (folclore e compositores antigos), escritas aqui por nós; nada copiado de edições de livros.
import { midiOf } from './theory.js';
import { placeNote } from './fingering.js';
import { tonicFor, degreePitch } from './scales.js';
import { IMAGINE_VOICES, IMAGINE_HARMONY } from './imagine.js';

// durações em tempos (semínima = 1): w semibreve, h mínima, q semínima, e colcheia, t colcheia de tercina (3 por tempo), s semicolcheia; "." aumenta metade
const DUR = { w: 4, h: 2, q: 1, e: 0.5, t: 1 / 3, s: 0.25 };
const LETTER = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * Lê "A4e B4e C#5e D5e | E5q rq | …": nota = letra + (#|b) + oitava + duração; pausa = r + duração; "|" separa compassos.
 * "z" no lugar de "r" é uma pausa invisível (não aparece na pauta): serve para completar um compasso de anacruse (começo com poucas notas).
 * Ligadura (legato): abre com "(" na primeira nota e fecha com ")" na última: "(G3q A3q B3q)".
 * Arcada: "^d" (arco para baixo, ⊓) ou "^u" (para cima, V) no fim da nota, depois do dedo: "G4q/3^u". Aparece sobre a nota, junto do dedo.
 * Ligadura de união: "~" no fim da nota ("D5e~") a liga à nota seguinte do mesmo som (inclusive no compasso seguinte): soam como uma só.
 * Retorna os compassos [{ items: [{ pitch, beats, rest, slurStart, slurEnd }] }]. Lança erro se um compasso não fechar com o tamanho do compasso.
 */
export function parseNotation(text, meter = [4, 4]) {
  const barBeats = (meter[0] * 4) / meter[1];
  return text.split('|').map((chunk) => chunk.trim()).filter(Boolean).map((bar, b) => {
    const items = bar.split(/\s+/).map((raw) => {
      const slurStart = raw.startsWith('(');
      const slurEnd = raw.endsWith(')');
      const tie = raw.endsWith('~');
      const tok = raw.replace(/^\(/, '').replace(/\)$/, '').replace(/~$/, '');
      const m = /^(?:([A-G])([#b]?)(\d)|[rz])([wheqst])(\.?)(?:\/([0-4]))?(?:\^([du]))?$/.exec(tok); // “/4” no fim: dedo escrito na partitura; “^d”/“^u”: arco para baixo/para cima
      if (!m) throw new Error(`compasso ${b + 1}: “${raw}” não é uma nota nem uma pausa`);
      const beats = DUR[m[4]] * (m[5] ? 1.5 : 1);
      if (tok.startsWith('r') || tok.startsWith('z')) return { rest: true, hidden: tok.startsWith('z'), beats, slurStart, slurEnd };
      const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
      return { rest: false, beats, pitch: { step: Number(m[3]) * 7 + LETTER[m[1]], acc }, finger: m[6] != null ? Number(m[6]) : null, bow: m[7] ?? null, slurStart, slurEnd, tie };
    });
    const total = items.reduce((s, i) => s + i.beats, 0);
    if (Math.abs(total - barBeats) > 1e-9) throw new Error(`compasso ${b + 1}: tem ${total} tempos, o compasso pede ${barBeats}`);
    return { items };
  });
}

/**
 * Lê uma mão do acompanhamento de piano: como a melodia, mas um acorde é "C#5+E5e" (notas juntas com +).
 * Retorna os eventos [{ bar, startBeat, beats, midis }] (pausas ficam de fora). Compassos conferidos como no leitor da melodia.
 */
export function parsePianoHand(text, meter, bars) {
  const barBeats = (meter[0] * 4) / meter[1];
  const chunks = text.split('|').map((c) => c.trim()).filter(Boolean);
  if (chunks.length !== bars) throw new Error(`acompanhamento: ${chunks.length} compassos, a música tem ${bars}`);
  const out = [];
  chunks.forEach((bar, b) => {
    let t = b * barBeats;
    bar.split(/\s+/).forEach((tok) => {
      const m = /^((?:[A-G][#b]?\d)(?:\+[A-G][#b]?\d)*|r)([wheqst])(\.?)$/.exec(tok);
      if (!m) throw new Error(`acompanhamento, compasso ${b + 1}: “${tok}” não é nota, acorde nem pausa`);
      const beats = DUR[m[2]] * (m[3] ? 1.5 : 1);
      if (m[1] !== 'r') {
        const midis = m[1].split('+').map((n) => {
          const mm = /^([A-G])([#b]?)(\d)$/.exec(n);
          return midiOf({ step: Number(mm[3]) * 7 + LETTER[mm[1]], acc: mm[2] === '#' ? 1 : mm[2] === 'b' ? -1 : 0 });
        });
        out.push({ bar: b, startBeat: t, beats, midis });
      }
      t += beats;
    });
    if (Math.abs(t - (b + 1) * barBeats) > 1e-9) throw new Error(`acompanhamento, compasso ${b + 1}: não fecha o compasso`);
  });
  return out;
}

/** Acorde do acompanhamento: "A", "Am", "F#", "Bb" → { name, pcs: [fundamental, terça, quinta] }. */
export function chordOf(name) {
  const m = /^([A-G])([#b]?)(m?)$/.exec(name);
  if (!m) throw new Error(`acorde inválido: ${name}`);
  const root = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  return { name, root, pcs: [root, (root + (m[3] ? 3 : 4)) % 12, (root + 7) % 12] };
}

/**
 * Linha do tempo de uma melodia: eventos { idx, bar, startBeat, beats, rest, hidden, pitch, midi, ... } e ligaduras [início, fim].
 * decorate(item, event) acrescenta campos próprios (ex.: dedo) a cada evento.
 * Ligadura de união ("~"): a 1ª nota passa a durar as duas (beats) e guarda a duração escrita (nb); a 2ª vira uma pausa que ainda desenha a nota
 * (rest + tiedCont): todo o resto do app (som, avaliação, cursor) trata como uma só nota, e a pauta mostra as duas ligadas.
 */
export function timeline(measures, barBeats, decorate = () => ({})) {
  const events = [];
  const slurs = []; // ligaduras: [índice do evento inicial, índice do evento final]
  let openSlur = -1;
  measures.forEach((m, bar) => {
    let t = bar * barBeats;
    m.items.forEach((it) => {
      const midi = it.rest ? null : midiOf(it.pitch);
      events.push({
        idx: events.length, bar, startBeat: t, beats: it.beats, rest: it.rest, hidden: !!it.hidden, pitch: it.pitch ?? null, midi, tie: !!it.tie, bow: it.bow ?? null, ...decorate(it, midi),
      });
      if (it.slurStart) openSlur = events.length - 1;
      if (it.slurEnd && openSlur >= 0) { slurs.push([openSlur, events.length - 1]); openSlur = -1; }
      t += it.beats;
    });
  });
  // arcada: nota ligada à anterior (dentro de uma ligadura) e nota seguida por uma ligada; o áudio usa isto para diferenciar ligadura de arco novo
  slurs.forEach(([a, b]) => {
    for (let i = a + 1; i <= b; i++) events[i].legato = true;
    for (let i = a; i < b; i++) events[i].slurNext = true;
  });
  events.forEach((e, i) => {
    const nx = events[i + 1];
    if (!e.tie) return;
    if (!nx || nx.rest || nx.midi !== e.midi) throw new Error(`compasso ${e.bar + 1}: a nota ligada por "~" precisa ser seguida pela mesma nota`);
    e.nb = e.beats;
    e.beats += nx.beats;
    e.tieNext = true;
    nx.rest = true;
    nx.tiedCont = true;
  });
  return { events, slurs };
}

/** Monta a música a partir da definição: compassos, linha do tempo de eventos e acordes. */
export function buildSong(def) {
  const measures = parseNotation(def.notation, def.meter);
  const barBeats = (def.meter[0] * 4) / def.meter[1];
  const { events, slurs } = timeline(measures, barBeats, (it, midi) => {
    const place = it.rest ? null : placeNote(midi, '1', { flat: it.pitch.acc < 0, finger: it.finger }); // dedilhado automático (1ª posição): corda e dedo, conforme a grafia
    return { string: place?.string ?? null, finger: place?.finger ?? null };
  });
  // outras partes tocadas juntas (ex.: quarteto de violinos): { 1: notação, 2: … }; cada parte vira uma lista de eventos para acompanhar
  const voices = def.voices
    ? Object.fromEntries(Object.entries(def.voices).map(([n, text]) => {
      const vm = parseNotation(text, def.meter);
      if (vm.length !== measures.length) throw new Error(`${def.id}: a parte ${n} tem ${vm.length} compassos, a música tem ${measures.length}`);
      return [n, timeline(vm, barBeats).events];
    }))
    : null;
  // acompanhamento de piano escrito (mão direita e esquerda); "double" marca nota solta da direita, que dobra a melodia
  const piano = def.piano
    ? [
      ...parsePianoHand(def.piano.rh, def.meter, measures.length).map((e) => ({
        ...e, hand: 'rh', double: e.midis.length === 1 && events.some((n) => !n.rest && n.midi === e.midis[0] && n.startBeat < e.startBeat + e.beats - 1e-9 && n.startBeat + n.beats > e.startBeat + 1e-9),
      })),
      ...parsePianoHand(def.piano.lh, def.meter, measures.length).map((e) => ({ ...e, hand: 'lh', double: false })),
    ].sort((a, b) => a.startBeat - b.startBeat)
    : null;
  const harmony = (def.harmony ?? []).map(chordOf);
  if (harmony.length && harmony.length !== measures.length) throw new Error(`${def.id}: ${harmony.length} acordes para ${measures.length} compassos`);
  return {
    ...def, measures, events, barBeats, bars: measures.length, totalBeats: measures.length * barBeats, harmony, piano, slurs, voices,
    notes: events.filter((e) => !e.rest),
  };
}

// ---- acompanhamento do Allegretto (piano) ---------------------------------------------------------------------
const AL_CHORD = { D: 'D4+F#4+A4', G: 'D4+G4+B4', A: 'C#4+E4+A4' };
const AL_BASS = { D: 'D3', G: 'G2', A: 'A2' };
// compasso com um acorde por meio compasso (X | Y): direita no 2º e 4º tempo, esquerda no 1º e 3º
const alBar = (x, y) => ({ rh: `rq ${AL_CHORD[x]}q rq ${AL_CHORD[y]}q`, lh: `${AL_BASS[x]}q rq ${AL_BASS[y]}q rq` });
// arpejo de colcheias (pausa + 7 notas, em duas notas por vez para não confundir o microfone): lista dos 7 pares
const alArp = (pairs, lh) => ({ rh: `re ${pairs.map((p) => `${p}e`).join(' ')}`, lh });
const AL_A = ['A3+E4', 'C#4+E4', 'A3+E4', 'C#4+E4', 'A3+E4', 'C#4+E4', 'A3+E4'];
const AL_D = ['F#3+D4', 'A3+D4', 'F#3+D4', 'A3+D4', 'F#3+D4', 'A3+D4', 'F#3+D4'];
const AL_GA = ['G3+D4', 'B3+D4', 'G3+D4', 'A3+E4', 'C#4+E4', 'A3+E4', 'C#4+E4'];
const AL_BARS = [
  { rh: 'rw', lh: 'rw' }, // anacruse: o piano espera
  alBar('D', 'G'), alBar('D', 'D'), alBar('G', 'A'), alBar('D', 'A'),
  alBar('D', 'G'), alBar('D', 'D'), alBar('G', 'A'),
  { rh: `${AL_CHORD.D}q rh rq`, lh: 'D3q A2q D2q rq' },
  alArp(AL_A, 'A2w'), alArp(AL_D, 'D3w'), alArp(AL_GA, 'G2h A2h'), alArp(AL_A, 'A2w'),
  alBar('D', 'G'), alBar('D', 'D'), alBar('G', 'A'),
  { rh: `${AL_CHORD.D}h rh`, lh: 'D3q A2q D2q rq' },
];
const ALLEGRETTO_PIANO = { rh: AL_BARS.map((b) => b.rh).join(' | '), lh: AL_BARS.map((b) => b.lh).join(' | ') };

// ---- acompanhamento do Andantino (piano) ----------------------------------------------------------------------
const AN_CH = { D: 'D4+F#4+A4', A: 'C#4+E4+A4', G: 'D4+G4+B4' };
const anBar = (x, y, bx, by) => ({ rh: `rq ${AN_CH[x]}q rq ${AN_CH[y]}q`, lh: `${bx}q rq ${by}q rq` });
const AN_A = [anBar('D', 'A', 'D3', 'A2'), anBar('D', 'A', 'D3', 'A2'), anBar('D', 'G', 'D3', 'B2'), anBar('G', 'A', 'G2', 'A2')];
const AN_END = { rh: `rq ${AN_CH.A}q ${AN_CH.D}h`, lh: 'A2q rq D2h' };
const AN_BARS = [
  ...AN_A, ...AN_A.slice(0, 3), AN_END,
  { rh: 'rh F#4q F#4q', lh: 'rw' }, { rh: 'D4q A3q B3e C#4e D4q', lh: 'rw' },
  { rh: 'A3h E4q D4q', lh: 'rw' }, { rh: 'C#4q B3q A3q G3q', lh: 'rw' },
  ...AN_A.slice(0, 3), AN_END,
];
const ANDANTINO_PIANO = { rh: AN_BARS.map((b) => b.rh).join(' | '), lh: AN_BARS.map((b) => b.lh).join(' | ') };

// ---- catálogo ------------------------------------------------------------------------------------------------
// Hunters' Chorus (Weber): compassos reaproveitados (a 1ª parte, a parte repetida e as duas casas finais, escritas por extenso)
const HC_GABC = '(G4s A4s/0 B4s/1 C5s/2)';
const HC_BAGA = '(B4s/1 A4s/0 G4s/3 A4s/0)';
const HC_A = [
  `G4q/3^d ${HC_GABC}`, 'D5q/3 B4e/1 B4e', '(A4e/0 D5e/3) A4e D5e', '(B4s/1 C5s/2 B4s A4s/0) G4e/3^u D4e/0^u',
  `G4q/3^d ${HC_GABC}`, 'D5q/3 B4e/1 B4e', '(A4e/0 D5e/3) C#5e/2 E5e/0', 'D5q/3 re A4e/0^u',
  'B4q/1 B4e B4e', 'G4q/3 G4e G4e', 'C5q/2 C5e C5e', 'A4q/0^u re A4e^u',
  'B4q/1 B4e B4e', 'C5q/2 B4e/1 B4e', `A4q/0 ${HC_BAGA}`, 'B4q/1 G4e/3^u G4e^u',
  'B4q/1 B4e B4e', '(D5e/3 C5e/2) B4e/1 B4e', `${HC_BAGA} B4e/1^u A4e/0^u`, 'G4q/3 re D4e^u',
  'D4e/0 D4s D4s D4e/0 D4s D4s', 'D4e/0 D4s D4s D4e/0 D4s D4s',
];
const HC_A_H = ['G', 'G', 'D', 'D', 'G', 'G', 'D', 'D', 'G', 'G', 'D', 'D', 'G', 'G', 'D', 'G', 'G', 'G', 'D', 'G', 'G', 'D'];
const HC_B = [
  'G4q/3^d D4e/0 B4e/1', 'G4q/3^u D4e/0 B4e/1',
  '(D5s/3^d C5s/2) A4e/0 (D5s^d C5s) A4e', '(D5s/3^d C5s/2) A4e/0 (D5s^d C5s) A4e',
  'G4q/3 D4e/0 B4e/1', 'G4q/3 D4e/0 B4e/1',
  '(D5s/3 C5s/2) A4e/0 (D5s C5s) A4e', '(D5s/3 C5s/2) A4e/0 (D5s C5s) A4e',
  'B4e/1 G4s/3 B4s/1 D5q/3', 'B4e/1 G4s/3 B4s/1 D5q/3',
];
const HC_B_H = ['G', 'G', 'D', 'D', 'G', 'G', 'D', 'D', 'G', 'G'];
const HC_C1 = ['B4e/1 G4s/3 G4s G4e B4e/1', 'A4q./0 re'];
const HC_C2 = ['B4e/1 G4s/3 G4s G4e^u G4e^u', 'G4q/3 rq']; // a última pausa completa o compasso (com a anacruse do início somam um compasso)
const HC_NOTATION = ['zq ze D4e/0^u', ...HC_A, ...HC_B, ...HC_C1, ...HC_B, ...HC_C2].join(' | '); // a 1ª barra é a anacruse
// mão esquerda do piano, compasso a compasso (mesma ordem da melodia)
const HC_G = 'G2e D3e B2e D3e';
const HC_D = 'F#2e D3e C3e D3e';
const HC_LH_A = [
  'rh', HC_G, HC_G, HC_D, HC_G,
  HC_G, HC_G, 'A2e D3+F#3e A2e C#3+E3e', 'D3e F#3+A3e D3e re',
  'G2e B2e D3e re', 'E2e B2e E3e re', 'A2e C#3e E3e re', 'D3e F#3e A3e re',
  'G3e D3e G3e D3e', 'E3e G3e D3e G3e', 'F#3e D3e F#3e D3e', 'G3e D3e B2e D3e',
  'G3e D3e G3e D3e', 'E3e G3e D3e G3e', 'F#3e D3e F#3e D3e', 'A3+C4e D3e A3+C4e re',
  'D3e re D3e re', 'D3e re D3e re',
];
const HC_LH_B = [HC_G, HC_G, HC_D, HC_D, HC_G, HC_G, HC_D, HC_D, 'G2+B2e D3e F#2+A2e D3e', 'G2+B2e D3e F#2+A2e D3e'];
const HC_LH_UP = 'G2e B2e D3e G3e'; // as duas casas começam com o mesmo arpejo
const HC_LH = [...HC_LH_A, ...HC_LH_B, HC_LH_UP, 'B2+D3+G3q. re', ...HC_LH_B, HC_LH_UP, 'G2e B2+D3e B2+D3e re'].join(' | ');

const DEFS = [
  {
    id: 'song-of-the-wind',
    volume: 1,
    title: 'Song of the Wind',
    pt: 'Canção do Vento',
    origin: 'Canção folclórica (domínio público)',
    level: 1,
    keyN: 3, // Lá maior: 3 sustenidos
    meter: [2, 4],
    tempo: 80,
    tags: ['1ª posição', 'colcheias', 'cordas Lá e Mi'],
    notation: [
      'A4e B4e C#5e D5e | E5e E5e E5e E5e | F#5e D5e A5e F#5e | E5q rq',
      'F#5e D5e A5e F#5e | E5q rq | E5e D5e D5e D5e | D5e C#5e C#5e C#5e',
      'C#5e B4e B4e B4e | A4e C#5e E5q | E5e D5e D5e D5e | D5e C#5e C#5e C#5e',
      'C#5e B4e B4e B4e | A4q rq',
    ].join(' | '),
    harmony: ['A', 'A', 'D', 'A', 'D', 'A', 'A', 'E', 'E', 'A', 'A', 'E', 'E', 'A'],
    // acompanhamento de piano da edição (2/4, Lá maior): mão direita dobra a melodia e põe terças; esquerda faz baixo e acordes
    piano: {
      rh: [
        'A4e B4e C#5e D5e | C#5+E5e C#5+E5e C#5+E5e C#5+E5e | F#5e D5e F#5+A5e D5+F#5e | C#5+E5q rq',
        'F#5e D5e F#5+A5e D5+F#5e | C#5+E5q rq | E5e D5e D5e D5e',
        'D5e C#5e C#5e C#5e | C#5e B4e B4e B4e | A4e C#5e E5e re | E5e D5e D5e D5e | D5e C#5e C#5e C#5e | C#5e B4e B4e B4e | A4+C#5q rq',
      ].join(' | '),
      lh: [
        'A2q E3+A3q | A2q E3+A3q | D3q F#3q | A2e C#3e E3e A3e',
        'D3q F#3q | A2e C#3e E3e A3e | E3q G#3+B3q',
        'A2q E3+A3q | E3q G#3+B3q | A2e E3e C#3e E3e | E3q G#3+B3q | A2q E3+A3q | E3q G#3+B3q | A2e E3e A3e re',
      ].join(' | '),
    },
  },
  {
    id: 'may-song',
    volume: 1,
    title: 'May Song',
    pt: 'Canção de Maio',
    origin: 'Canção folclórica (domínio público)',
    level: 2,
    keyN: 3, // Lá maior: 3 sustenidos
    meter: [4, 4],
    tempo: 92,
    tags: ['1ª posição', 'ponto de aumento', 'colcheias', 'cordas Lá e Mi'],
    notation: [
      'A4q. C#5e E5q A5q | F#5q A5e F#5e E5h | D5q. E5e C#5q A4q | B4h A4h',
      'E5q E5q D5q D5q | C#5q E5e C#5e B4h | E5q E5q D5q D5q | C#5q E5e C#5e B4h',
      'A4q. C#5e E5q A5q | F#5q A5e F#5e E5h | D5q. E5e C#5q A4q | B4h A4h',
    ].join(' | '),
    harmony: ['A', 'D', 'A', 'E', 'A', 'E', 'A', 'E', 'A', 'D', 'A', 'E'],
    // acompanhamento de piano da edição (4/4, Lá maior): direita dobra a melodia; esquerda faz acordes em semínimas e, no meio, arpejos em colcheias
    piano: {
      rh: 'A4q. C#5e E5q A5q | F#5q A5e F#5e E5h | D5q. E5e C#5q A4q | B4h A4q rq | E5q E5q D5q D5q | C#5q E5e C#5e B4h | E5q E5q D5q D5q | C#5q E5e C#5e B4h | A4q. C#5e E5q A5q | F#5q A5e F#5e E5h | D5q. E5e C#5q A4q | B4h A4q rq',
      lh: 'A2+C#3+E3q A2+C#3+E3q A2+C#3+E3q A2+C#3+E3q | D3+F#3+A3q D3+F#3+A3q A2+C#3+E3q A2+C#3+E3q | G#2+D3+E3q G#2+D3+E3q A2+C#3+E3q A2+C#3+E3q | G#2+D3+E3q G#2+D3+E3q A2+C#3+E3q A2+C#3+E3q | A2e C#3e E3e C#3e D3e F#3e A3e F#3e | A2e C#3e E3e C#3e E2e G#2e B2e E3e | A2e C#3e E3e C#3e D3e F#3e A3e F#3e | A2e C#3e E3e C#3e E2e G#2e B2e E3e | A2+C#3+E3q A2+C#3+E3q A2+C#3+E3q A2+C#3+E3q | D3+F#3+A3q D3+F#3+A3q A2+C#3+E3q A2+C#3+E3q | G#2+D3+E3q G#2+D3+E3q A2+C#3+E3q A2+C#3+E3q | G#2+D3+E3q G#2+D3+E3q A2+C#3+E3q rq',
    },
  },
  {
    id: 'allegro',
    volume: 1,
    title: 'Allegro',
    pt: 'Allegro (alegre e animado)',
    origin: 'Melodia tradicional (domínio público)',
    level: 2,
    keyN: 3, // Lá maior: 3 sustenidos
    meter: [4, 4],
    tempo: 100,
    tags: ['1ª posição', 'staccato (notas curtas)', 'colcheias', 'cordas Lá e Mi'],
    notation: [
      'A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h',
      'A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h',
      'F#5q F#5q E5q A4q | F#5q F#5q E5q A4q | F#5q G#5q A5q F#5q | E5q C#5q B4h',
      'A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h',
    ].join(' | '),
    harmony: ['A', 'A', 'D', 'E', 'A', 'A', 'D', 'E', 'D', 'D', 'A', 'E', 'A', 'A', 'D', 'A'],
    // acompanhamento de piano da edição (4/4, Lá maior): direita dobra a melodia; esquerda faz acordes em colcheias (com pausa depois)
    piano: {
      rh: 'A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h | A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h | F#5q F#5q E5q A4q | F#5q F#5q E5q A4q | F#5q G#5q A5q F#5q | E5q C#5q B4h | A5q A5q E5q E5q | F#5e G#5e A5e F#5e E5q E5q | D5q D5q C#5q C#5q | B4e A4e B4e C#5e A4h',
      lh: 'A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | D3+F#3+A3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re | A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | D3+F#3+A3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re | D3+F#3+A3e re D3+F#3+A3e re A2+C#3+E3h | D3+F#3+A3e re D3+F#3+A3e re A2+C#3+E3h | D3+F#3+A3w | A2+C#3+E3h G#2+D3+E3h | A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | D3+F#3+A3e re A2+C#3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re | G#2+D3+E3e re G#2+D3+E3e re A2+C#3+E3e re A2+C#3+E3e re',
    },
  },
  {
    id: 'allegretto',
    volume: 1,
    title: 'Allegretto',
    pt: 'Allegretto (um pouco animado)',
    origin: 'Suzuki, Violin School vol. 1 (transcrição para estudo; confira os direitos antes de divulgar)',
    level: 2,
    keyN: 2, // Ré maior: 2 sustenidos
    meter: [2, 2],
    timeSymbol: 'C|', // tempo alla breve
    tempo: 100,
    tags: ['1ª posição', 'anacruse', 'colcheias', 'staccato', 'Ré maior'],
    notation: [
      'zh zq D4e E4e',
      'F#4q F#4e A4e G4q G4e B4e | A4q A4e G4e F#4q F#4e A4e | G4q G4e F#4e E4q E4e G4e | F#4q F#4e E4e D4q D4e E4e',
      'F#4q F#4e A4e G4q G4e B4e | A4q A4e G4e F#4q F#4e A4e | G4q G4e F#4e E4q F#4e E4e | D4h rq D4e F#4e',
      'E4q A3e A3e A3q E4e G4e | F#4q D4e D4e D4q F#4e A4e | G4q G4e B4e A4q C#5e D5e | A4q G4e F#4e E4q D4e E4e',
      'F#4q F#4e A4e G4q G4e B4e | A4q A4e G4e F#4q F#4e A4e | G4q G4e F#4e E4q F#4e E4e | D4h rq zq',
    ].join(' | '),
    // acompanhamento de piano escrito por nós, com a mesma textura do livro: a direita faz acordes no 2º e no 4º tempo
    // (pausa no 1º e no 3º), a esquerda faz o baixo no 1º e no 3º; no trecho do meio, arpejos de colcheias sobre baixo longo.
    harmony: ['D', 'D', 'D', 'G', 'D', 'D', 'D', 'G', 'D', 'A', 'D', 'G', 'A', 'D', 'D', 'G', 'D'],
    piano: ALLEGRETTO_PIANO,
  },
  {
    id: 'andantino',
    volume: 1,
    title: 'Andantino',
    pt: 'Andantino (um pouco mais lento que o andante)',
    origin: 'Suzuki, Violin School vol. 1 (transcrição para estudo; confira os direitos antes de divulgar)',
    level: 2,
    keyN: 2, // Ré maior: 2 sustenidos
    meter: [2, 2],
    timeSymbol: 'C|', // tempo alla breve
    tempo: 84,
    tags: ['1ª posição', 'colcheias', 'Ré maior', 'dinâmica'],
    notation: [
      'F#4e G4e A4q G4e F#4e E4q | F#4e E4e D4q E4h | F#4e G4e A4q B4e C#5e D5q | D5e C#5e B4q A4h',
      'F#4e G4e A4q G4e F#4e E4q | F#4e E4e D4q E4h | F#4e G4e A4q B4e C#5e D5q | G4e F#4e E4q D4h',
      'F#5q F#5q D5q A4q | B4e C#5e D5q A4h | E5q D5q C#5q B4q | A4q G4q F#4q E4q',
      'F#4e G4e A4q G4e F#4e E4q | F#4e E4e D4q E4h | F#4e G4e A4q B4e C#5e D5q | G4e F#4e E4q D4h',
    ].join(' | '),
    harmony: ['D', 'D', 'D', 'A', 'D', 'D', 'D', 'A', 'D', 'G', 'A', 'A', 'D', 'D', 'D', 'A'],
    piano: ANDANTINO_PIANO,
  },
  {
    id: 'beginner-scottish',
    volume: 'celtic',
    title: 'Beginner Scottish',
    pt: 'Escocesa para iniciantes',
    origin: 'Melodia tradicional escocesa (domínio público); transcrita de uma imagem de partitura, confira com ela',
    level: 1,
    keyN: 2, // Ré maior: 2 sustenidos
    meter: [2, 2],
    timeSymbol: 'C|', // tempo alla breve
    tempo: 100,
    tags: ['1ª posição', 'colcheias', 'Ré maior', 'repetição'],
    // as duas partes (A e B) têm repetição na partitura e aqui vêm desdobradas; no 2º compasso a partitura mostrava uma colcheia de Lá
    // que deixava o compasso com 7 colcheias: está como semínima para fechar o compasso
    notation: 'F#5q F#5e E5e D5e B4e A4e B4e | D5e D5e E5e D5e B4q A4q | F#5q F#5e E5e D5e B4e A4e B4e | D5e B4e A4e B4e D5q D5q | F#5q F#5e E5e D5e B4e A4e B4e | D5e D5e E5e D5e B4q A4q | F#5q F#5e E5e D5e B4e A4e B4e | D5e B4e A4e B4e D5q D5q | D5e D5e E5e F#5e G5e F#5e E5e F#5e | G5e F#5e E5e F#5e E5e D5e B4e A4e | D5e D5e E5e F#5e G5e F#5e E5e F#5e | E5e D5e B4e A4e D5q D5q | D5e D5e E5e F#5e G5e F#5e E5e F#5e | G5e F#5e E5e F#5e E5e D5e B4e A4e | D5e D5e E5e F#5e G5e F#5e E5e F#5e | E5e D5e B4e A4e D5q D5q',
    harmony: ['D', 'D', 'D', 'D', 'D', 'D', 'D', 'D', 'D', 'G', 'D', 'D', 'D', 'G', 'D', 'D'],
  },
  {
    id: 'swallowtail-jig',
    volume: 'celtic',
    title: 'Swallowtail Jig',
    pt: 'Giga Rabo-de-andorinha (tradicional)',
    origin: 'Tradicional irlandesa (domínio público); transcrita de uma imagem de partitura, confira com ela',
    level: 2,
    keyN: 2, // a partitura traz 2 sustenidos (Mi dórico)
    meter: [6, 8],
    tempo: 110,
    tags: ['1ª posição', 'compasso 6/8', 'anacruse', 'colcheias', 'Mi dórico', 'repetição'],
    // as duas partes (A e B) têm repetição na partitura e aqui vêm desdobradas; a anacruse (Mi e Fá♯) só abre a música
    notation: 'zq. E4q F#4e | G4e E4e E4e B4e E4e E4e | G4e E4e E4e B4e A4e G4e | F#4e D4e D4e A4e D4e D4e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e B4e E4e E4e | G4e E4e E4e B4q C#5e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e E4q. | G4e E4e E4e B4e E4e E4e | G4e E4e E4e B4e A4e G4e | F#4e D4e D4e A4e D4e D4e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e B4e E4e E4e | G4e E4e E4e B4q C#5e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e E4q. | B4e C#5e D5e E5q F#5e | E5q F#5e E5e D5e C#5e | B4e C#5e D5e E5q F#5e | E5e D5e C#5e D5q. | B4e C#5e D5e E5q F#5e | E5q F#5e E5e D5e C#5e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e E4q. | B4e C#5e D5e E5q F#5e | E5q F#5e E5e D5e C#5e | B4e C#5e D5e E5q F#5e | E5e D5e C#5e D5q. | B4e C#5e D5e E5q F#5e | E5q F#5e E5e D5e C#5e | D5e C#5e D5e A4e G4e F#4e | G4e E4e E4e E4q.',
    harmony: ['Em', 'Em', 'Em', 'D', 'D', 'Em', 'Em', 'G', 'Em', 'Em', 'Em', 'D', 'D', 'Em', 'Em', 'G', 'Em', 'Em', 'Em', 'Em', 'D', 'Em', 'Em', 'G', 'Em', 'Em', 'Em', 'Em', 'D', 'Em', 'Em', 'G', 'Em'],
  },
  {
    id: 'imagine-1',
    volume: 'outros',
    title: 'Imagine',
    pt: 'John Lennon',
    family: 'imagine',
    variantLabel: 'Violino',
    variant: 'Violino 1',
    origin: 'John Lennon, Imagine; arranjo para 4 violinos de Arthur Lauton (Desafio Musical - Como Tocar Violino); transcrito das partituras em PDF, confira com elas',
    level: 3,
    keyN: 0, // Dó maior
    meter: [4, 4],
    tempo: 72,
    tags: ['quarteto', 'violino 1', 'Dó maior', 'tocar junto'],
    notation: IMAGINE_VOICES[1],
    harmony: IMAGINE_HARMONY,
    voices: IMAGINE_VOICES, // as 4 partes: as outras tocam de acompanhamento
    voice: 1,
  },
  {
    id: 'imagine-2',
    volume: 'outros',
    title: 'Imagine',
    pt: 'John Lennon',
    family: 'imagine',
    variantLabel: 'Violino',
    variant: 'Violino 2',
    origin: 'John Lennon, Imagine; arranjo para 4 violinos de Arthur Lauton (Desafio Musical - Como Tocar Violino); transcrito das partituras em PDF, confira com elas',
    level: 2,
    keyN: 0, // Dó maior
    meter: [4, 4],
    tempo: 72,
    tags: ['quarteto', 'violino 2', 'Dó maior', 'tocar junto'],
    notation: IMAGINE_VOICES[2],
    harmony: IMAGINE_HARMONY,
    voices: IMAGINE_VOICES, // as 4 partes: as outras tocam de acompanhamento
    voice: 2,
  },
  {
    id: 'imagine-3',
    volume: 'outros',
    title: 'Imagine',
    pt: 'John Lennon',
    family: 'imagine',
    variantLabel: 'Violino',
    variant: 'Violino 3',
    origin: 'John Lennon, Imagine; arranjo para 4 violinos de Arthur Lauton (Desafio Musical - Como Tocar Violino); transcrito das partituras em PDF, confira com elas',
    level: 2,
    keyN: 0, // Dó maior
    meter: [4, 4],
    tempo: 72,
    tags: ['quarteto', 'violino 3', 'Dó maior', 'tocar junto'],
    notation: IMAGINE_VOICES[3],
    harmony: IMAGINE_HARMONY,
    voices: IMAGINE_VOICES, // as 4 partes: as outras tocam de acompanhamento
    voice: 3,
  },
  {
    id: 'imagine-4',
    volume: 'outros',
    title: 'Imagine',
    pt: 'John Lennon',
    family: 'imagine',
    variantLabel: 'Violino',
    variant: 'Violino 4',
    origin: 'John Lennon, Imagine; arranjo para 4 violinos de Arthur Lauton (Desafio Musical - Como Tocar Violino); transcrito das partituras em PDF, confira com elas',
    level: 1,
    keyN: 0, // Dó maior
    meter: [4, 4],
    tempo: 72,
    tags: ['quarteto', 'violino 4', 'Dó maior', 'tocar junto'],
    notation: IMAGINE_VOICES[4],
    harmony: IMAGINE_HARMONY,
    voices: IMAGINE_VOICES, // as 4 partes: as outras tocam de acompanhamento
    voice: 4,
  },
  {
    id: 'happy-farmer',
    volume: 1,
    title: 'The Happy Farmer',
    pt: 'O Lavrador Feliz (Schumann)',
    origin: 'R. Schumann, Álbum para a juventude (domínio público); melodia transcrita de uma partitura para violino, confira com ela',
    level: 2,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [4, 4],
    timeSymbol: 'C',
    tempo: 104,
    tags: ['1ª posição', 'anacruse', 'colcheias', 'legato', 'Sol maior', 'dinâmica'],
    notation: [
      'zh zq ze D4e | (G4q. B4e) (D5q. G4e) | C5e E5e G5e E5e D5q. B4e | C5e A4e D4e C5e B4e G4e D4e B4e | F#4q E4q D4q re D4e',
      '(G4q. B4e) (D5q. G4e) | C5e E5e G5e E5e D5q. B4e | C5e A4e D4e C5e B4e G4e D4e B4e | F#4q E4q D4q re D4e',
      '(C5q. B4e) A4q. D4e | C5e B4e A4e G4e A4q. D4e | (G4q. B4e) (D5q. G4e) | C5e E5e G5e E5e D5q. B4e',
      'C5e A4e D4e C5e B4e G4e D4e B4e | A4q F#4q G4q re D4e | (C5q. B4e) A4q. D4e | C5e B4e A4e G4e A4q. D4e',
      '(G4q. B4e) (D5q. G4e) | C5e E5e G5e E5e D5q. B4e | C5e A4e D4e C5e B4e G4e D4e B4e | A4q F#4q G4q re ze',
    ].join(' | '),
    harmony: ['G', 'G', 'G', 'G', 'D', 'G', 'G', 'G', 'D', 'D', 'D', 'G', 'G', 'G', 'D', 'D', 'D', 'G', 'G', 'G', 'G'],
    // acompanhamento de piano lido da partitura de violino e piano: a esquerda dobra a melodia uma oitava abaixo e a direita faz os acordes
    // nos contratempos (colcheias). Notas e acordes lidos de uma imagem: confira com a partitura
    piano: {
      rh: 'rw | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re C4+F#4+A4e re C4+F#4+A4e re B3+D4+G4e re B3+D4+G4e | re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re C4+F#4+A4e re C4+F#4+A4e re B3+D4+G4e re B3+D4+G4e | re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e | re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e | re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re C4+F#4+A4e re C4+F#4+A4e re B3+D4+G4e re B3+D4+G4e | re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e re D4+F#4+A4e | re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e | re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e re C4+F#4+A4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e re B3+D4+G4e | re C4+F#4+A4e re C4+F#4+A4e re B3+D4+G4e re B3+D4+G4e | re D4+F#4+A4e re D4+F#4+A4e re B3+D4+G4e rq',
      lh: 'rh rq re D3e | G3q. B3e D4q. G3e | C4e E4e G4e E4e D4q. B3e | C4e A3e D3e C4e B3e G3e D3e B3e | F#3q E3q D3q re D3e | G3q. B3e D4q. G3e | C4e E4e G4e E4e D4q. B3e | C4e A3e D3e C4e B3e G3e D3e B3e | F#3q E3q D3q re D3e | C4q. B3e A3q. D3e | C4e B3e A3e G3e A3q. D3e | G3q. B3e D4q. G3e | C4e E4e G4e E4e D4q. B3e | C4e A3e D3e C4e B3e G3e D3e B3e | A3q F#3q G3q re D3e | C4q. B3e A3q. D3e | C4e B3e A3e G3e A3q. D3e | G3q. B3e D4q. G3e | C4e E4e G4e E4e D4q. B3e | C4e A3e D3e C4e B3e G3e D3e B3e | A3q F#3q G3q rq',
    },
  },
  {
    id: 'gavotte',
    volume: 1,
    title: 'Gavotte',
    pt: 'Gavota (Gossec)',
    origin: 'F. J. Gossec (domínio público); melodia transcrita de uma partitura para violino, confira com ela',
    level: 2,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [2, 2],
    timeSymbol: 'C|', // tempo alla breve
    tempo: 100,
    tags: ['1ª posição', 'colcheias', 'semicolcheias', 'staccato', 'Sol maior', 'dinâmica'],
    // escrita na ordem da partitura: repetições (A, trio) e o "D.C. al Fine" não estão desdobrados; os enfeites (apojaturas) ficam de fora
    notation: [
      'D5e E5e D5e B4e C5e D5e C5e A4e | G4q G5q G4q rq | C5e D5e C5e A4e B4e C5e B4e G4e | A4q D5q D4q rq',
      'D5e E5e D5e B4e C5e D5e C5e A4e | G4q G5q G4q rq | B4q G4e E4e G4q E4e C#4e | D4q D5q D4q rq',
      'A4e C5e B4e D5e C5e B4e A4e G4e | F#4q A4q C5q rq | B4e D5e C5e E5e D5e C5e B4e A4e | G4q B4q D5q rq',
      'E5e D5e D5e C5e C5e B4e B4e A4e | A4q C5q E5q rq | D5e B4e F#4e G4e C5e A4e E4e F#4e | G4q G5q G4q rq',
      'B4q B4q C5q C5q | D5e G5e F#5e G5e D5q rq | G4q G4q A4q A4q | (B4s D5s C#5s D5s) (E5s D5s C5s B4s) A4e D4e F#4e D4e',
      'E4q G4e E4e E5q E4q | D4q G4e D4e D5q D4q | C5q D4q B4q D4q | A4q (A4s B4s C5s B4s) A4q rq',
      'C5q (C5s B4s A4s G4s) F#4q F#5q | G5q D4q G4q rq | C5q (C5s B4s A4s G4s) F#4q F#5q | G5q G4q B4q rq',
      'E4q (G4s F#4s E4s D4s) C4q E5q | D4q (D4s E4s D4s C4s) B3q D5q | C5q (E5s D5s C5s B4s) A4q F#5q | G5q G4q G3q rq',
    ].join(' | '),
    harmony: ['G', 'G', 'D', 'D', 'G', 'G', 'D', 'D', 'D', 'D', 'G', 'G', 'G', 'D', 'D', 'G', 'G', 'G', 'G', 'D', 'Em', 'G', 'D', 'D', 'D', 'G', 'D', 'G', 'C', 'G', 'D', 'G'],
    // acompanhamento de piano lido da partitura de violino e piano: baixo no 1º e 3º tempos e acordes no 2º e 4º;
    // no trio, a direita faz a figura de colcheia e acorde. Notas e acordes lidos de uma imagem: confira com a partitura
    piano: {
      rh: 'rq B3+D4+G4q rq C4+F#4+A4q | rq B3+D4+G4q rq B3+D4+G4q | rq C4+E4+A4q rq B3+D4+G4q | rq D4+F#4+A4q rq D4+F#4+A4q | rq B3+D4+G4q rq C4+F#4+A4q | rq B3+D4+G4q rq B3+D4+G4q | rq B3+E4+G4q rq C#4+E4+G4q | rq D4+F#4+A4q rq D4+F#4+A4q | rq C4+F#4+A4q rq C4+F#4+A4q | rq C4+E4+A4q rq C4+F#4+A4q | rw | rw | rq E4+G4+C5q rq E4+G4+C5q | rq C4+E4+A4q rq C4+E4+A4q | D4+F#4h D4+F#4h | rq B3+D4+G4q B4+D5+G5q rq | re D4e G4+B4+D5q re D4e F#4+A4+D5q | re D4e G4e B4e D5e B4e G4e D4e | re D4e G4+B4+D5q re D4e F#4+A4+D5q | B3+D4+G4q B3+D4+G4q A3+D4+F#4q rq | re G4e E4+G4+C5q re G4e E4+G4+C5q | re D4e G4+B4+D5q re D4e G4+B4+D5q | rq C4+F#4+A4q rq C4+F#4+A4q | rq D4+F#4+A4q rq D4+F#4+A4q | rq F#4+A4+D5q rq F#4+A4+D5q | rq G4+B4+D5q B4+D5+G5q G4+B4+D5q | rq F#4+A4+D5q rq F#4+A4+D5q | rq G4+B4+D5q B4+D5+G5q G4+B4+D5q | re G4e E4+G4+C5q re G4e E4+G4+C5q | re G4e G4+B4+D5q re G4e G4+B4+D5q | rq E4+G4+C5q rq C4+F#4+A4q | rq B3+D4+G4q B3+D4+G4q rq',
      lh: 'G2q rq D3q rq | G2q rq G2q rq | A2q rq G2q rq | D2q rq D2q rq | G2q rq A2q rq | G2q rq G2q rq | E2+E3q rq A2+A3q rq | D2+A2q rq D2+A2q rq | D3q rq F#3q rq | A2q rq D3q rq | G2q B2+D3+G3q B2q B2+D3+G3q | G2q B2+D3+G3q D3q B2+D3+G3q | C3q G3q E3q G3q | A2q E3q C3q E3q | D2+D3h D2+D3h | G2q rq G3q rq | G2+D3h D2+A2h | G2+D3h rh | G2+D3h D2+A2h | G2+D3q B2+G3q D3q rq | C3+C4q rq C3+C4q rq | B2+B3q rq G2+G3q rq | D3q rq D3q rq | D3+A3q rq D3+A3q rq | A2+D3q rq D3q rq | G3h G2q rq | A2+D3q rq D3q rq | G3h G2q rq | C2+C3q rq C2+C3q rq | B1+B2q rq B1+B2q rq | C3+C4q D3+D4q rq rq | G2+G3q rq G2+G3q rq',
    },
  },
  {
    id: 'judas-maccabaeus',
    volume: 2,
    title: 'Chorus from "Judas Maccabaeus"',
    pt: 'Coro de Judas Macabeu (Handel)',
    origin: 'G. F. Handel (domínio público); melodia transcrita de uma partitura para violino, confira com ela',
    level: 3,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [4, 4],
    timeSymbol: 'C',
    tempo: 84,
    tags: ['1ª posição', 'legato', 'Sol maior', 'maestoso', 'dinâmica'],
    notation: [
      'D5h (B4q. C5e) | D5h G4h | (A4e B4e C5e D5e) C5q B4q | A4h. rq',
      '(B4e C5e D5e E5e) D5q D5q | G5h D5h | C5q B4q (A4q. G4e) | G4h. rq',
      '(B4e A4e B4e C5e) B4q B4q | A4h G4h | C5q B4q A4q G4q | F#4h. rq',
      '(E5e D#5e E5e F#5e) E5q F#5q | G5h E5h | F#5q E5e D5e (C#5q. D5e) | D5h. rq',
      'D5h (B4q. C5e) | D5h G4h | (A4e B4e C5e D5e) C5q B4q | A4h. rq',
      '(B4e C5e D5e E5e) D5q D5q | G5h D5h | C5q B4q (A4q. G4e) | G4h. rq',
    ].join(' | '),
    harmony: ['G', 'G', 'D', 'D', 'G', 'G', 'D', 'G', 'G', 'D', 'D', 'D', 'Em', 'Em', 'D', 'D', 'G', 'G', 'D', 'D', 'G', 'G', 'D', 'G'],
  },
  {
    id: 'hunters-chorus',
    volume: 2,
    title: "Hunters' Chorus",
    pt: 'Coro dos Caçadores (Weber)',
    origin: 'C. M. von Weber, O Franco-Atirador (domínio público); melodia, dedos e arcadas transcritos de uma partitura para violino, confira com ela. A repetição está escrita por extenso (1ª e 2ª casas); acentos e staccato da partitura não aparecem',
    level: 3,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [2, 4],
    tempo: 96,
    tags: ['1ª posição', 'anacruse', 'semicolcheias', 'legato', 'Sol maior', 'arcadas', 'dinâmica'],
    notation: HC_NOTATION,
    harmony: ['D', ...HC_A_H, ...HC_B_H, 'G', 'D', ...HC_B_H, 'G', 'G'],
    // acompanhamento de piano da edição para violino e piano: a direita dobra a melodia, a esquerda faz o baixo em colcheias (Alberti) e acordes.
    // Lido de uma imagem: confira com a partitura (os acordes de 2 e 3 notas do compasso 20 e do ff são os mais difíceis de ler)
    piano: { rh: HC_NOTATION.replace(/[()]/g, '').replace(/\/[0-4]/g, '').replace(/\^[du]/g, '').replace(/\bz/g, 'r'), lh: HC_LH },
  },
  {
    id: 'andante-sol',
    volume: 'outros', // fora dos volumes do livro
    title: 'Andante',
    pt: 'Andante (melodia, Sol maior)',
    origin: 'Transcrição para estudo da melodia (confira os direitos antes de divulgar)',
    level: 2,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [3, 4],
    tempo: 72,
    tags: ['1ª posição', 'legato', 'Sol maior', 'dinâmica'],
    notation: [
      '(B4h C5q) | (B4q E5q C5q) | (B4q G4q A4q) | (B4h G4q) | (E4h C5q) | (B4q A4q G4q) | (G4q F#4q G4q) | F#4h.',
      '(B4h C5q) | (B4q E5q D5q) | (B4q G4q A4q) | (B4h G4q) | (E4h C5q) | (B4q A4q G4q) | (G4h F#4q) | E4h.',
      '(B4h F#4q) | (G4h E4q) | (C5q E5q C5q) | (B4h G4q) | (D5h A4q) | (B4h D5q) | (E5q G5q F#5q) | B4h.',
      '(B4h C5q) | (B4q E5q C5q) | (B4q G4q A4q) | (B4h G4q) | (E4h C5q) | (B4q A4q G4q) | (G4h F#4q) | E4h.',
    ].join(' | '),
    harmony: ['G', 'C', 'G', 'D', 'C', 'G', 'D', 'D', 'G', 'C', 'G', 'D', 'C', 'G', 'Em', 'G', 'G', 'C', 'C', 'G', 'D', 'G', 'Em', 'G', 'G', 'C', 'G', 'D', 'C', 'G', 'Em', 'G'],
  },
  {
    id: 'marcha-nupcial',
    volume: 'outros', // fora dos volumes do livro
    title: 'Marcha Nupcial',
    pt: 'Marcha Nupcial (Mendelssohn, violino e piano)',
    origin: 'Mendelssohn, Sonho de uma noite de verão (domínio público); transcrito de uma partitura para violino e piano, confira com ela',
    level: 3,
    keyN: 0, // Dó maior
    meter: [4, 4],
    tempo: 112,
    tags: ['posições altas', 'tercinas', 'ponto de aumento', 'colcheias', 'Dó maior', 'dinâmica'],
    // 4 compassos de introdução só do piano (tercinas e acordes crescendo) e a entrada do violino com a fanfarra
    notation: 'rw | rw | rw | rw | C6h B5q. F#5e | A5q G5q F5q D5q | C5h E5q G4e. D5s | E5q C4e E4e G4e C5e E5e G5e | C6h B5q. F#5e | A5q G5q F5q D5q | C5h E5q D5e. E5s | (D5h C5q) rq | rq C5t E5t G5t C6q rq | rq C5t E5t G5t C6q rq | rq C4t E4t G4t C5q G4t C5t E5t',
    harmony: ['C', 'C', 'C', 'C', 'C', 'G', 'C', 'C', 'C', 'G', 'C', 'G', 'C', 'C', 'C'],
    piano: {
      rh: 'C4h rq C4t C4t C4t | C4h rq C4t C4t C4t | C4+E4q C4+E4t C4+E4t C4+E4t C4+E4q C4+E4t C4+E4t C4+E4t | C4+E4+G4q C4+E4+G4t C4+E4+G4t C4+E4+G4t C4+E4+G4q C4+E4+G4t C4+E4+G4t C4+E4+G4t | E5+G5+C6h D5+G5+B5q. D5+F#5+A5e | D5+F#5+A5q B4+D5+G5q B4+D5+F5q G4+B4+D5q | C5h E5q G4e. F4+D5s | G4+E5q rq rh | E5+G5+C6h D5+G5+B5q. D5+F#5+A5e | D5+F#5+A5q B4+D5+G5q B4+D5+F5q G4+B4+D5q | C5h E5q F4+D5e. E5s | D5+F4h C5+E4q rq | rw | rw | rw',
      lh: 'rw | rw | rw | rw | C2+G2h G2+D3q. G2+D3e | D3+A3q G2+D3q G2+D3q G2+D3q | C2+G2h C4+G3q G3+B3q | C3+C4q rq rh | C2+G2h G2+D3q. G2+D3e | D3+A3q G2+D3q G2+D3q G2+D3q | C2+G2h C4+G3q G3+B3q | G2+D3h C3+G3q C4t C4t C4t | C4q rh C4t C4t C4t | C4h rq C4t C4t C4t | G3+C4+E4q G3+C4+E4t G3+C4+E4t G3+C4+E4t G3+C4+E4q G3+C4+E4t G3+C4+E4t G3+C4+E4t',
    },
  },
];

export const SONGS = DEFS.map(buildSong);
/** Volumes presentes numa lista de músicas (números, em ordem). */
const VOL_RANK = (v) => (typeof v === 'number' ? v : v === 'outros' ? Infinity : 1000); // números primeiro, depois coleções (Celtic), 'outros' por último
export const volumesOf = (list) => [...new Set(list.map((x) => x.volume ?? 1))].sort((a, b) => VOL_RANK(a) - VOL_RANK(b));
export const getSong = (id) => SONGS.find((s) => s.id === id) ?? SONGS[0];
/** Músicas com mais de uma versão (ex.: as 4 partes de um quarteto): um item na lista; a parte é escolhida à parte. */
export const songFamilies = (list = SONGS) => [...new Set(list.map((e) => e.family ?? e.id))].map((f) => list.find((e) => (e.family ?? e.id) === f));
export const songVariants = (song) => SONGS.filter((e) => (e.family ?? e.id) === (song.family ?? song.id));

// ---- exercícios técnicos (ligaduras, arcadas…) -------------------------------------------------------------------
// Mesmo formato das músicas; aparecem na área "Exercícios" do violino.
const LEGATO_BARS = [
  'G3 A3 B3', 'B3 A3 G3', 'A3 B3 C4', 'C4 B3 A3', 'B3 C4 D4', 'D4 C4 B3',
  'C4 D4 E4', 'E4 D4 C4', 'D4 E4 F#4', 'F#4 E4 D4', 'E4 F#4 G4', 'G4 F#4 E4',
  'F#4 G4 A4', 'A4 G4 F#4', 'G4 A4 B4', 'B4 A4 G4', 'A4 B4 C5', 'C5 B4 A4',
  'B4 C5 D5', 'D5 C5 B4', 'C5 D5 E5', 'E5 D5 C5', 'D5 E5 F#5', 'F#5 E5 D5',
  'E5 F#5 G5', 'G5 F#5 E5', 'F#5 G5 A5', 'A5 G5 F#5', 'G5 A5 B5', 'B5 A5 G5',
  'B5 A5 G5', 'G5 A5 B5', 'A5 G5 F#5', 'F#5 G5 A5', 'G5 F#5 E5', 'E5 F#5 G5',
  'F#5 E5 D5', 'D5 E5 F#5', 'E5 D5 C5', 'C5 D5 E5', 'D5 C5 B4', 'B4 C5 D5',
  'C5 B4 A4', 'A4 B4 C5', 'B4 A4 G4', 'G4 A4 B4', 'A4 G4 F#4', 'F#4 G4 A4',
  'G4 F#4 E4', 'E4 F#4 G4', 'F#4 E4 D4', 'D4 E4 F#4', 'E4 D4 C4', 'C4 D4 E4',
  'D4 C4 B3', 'B3 C4 D4', 'C4 B3 A3', 'A3 B3 C4', 'B3 A3 G3', 'G3 A3 B3',
];
const slurBar = (b) => { const n = b.split(' ').map((x) => `${x}q`); n[0] = `(${n[0]}`; n[2] = `${n[2]})`; return n.join(' '); };
const EX_DEFS = [
  {
    id: 'legato-1',
    title: 'Legato',
    pt: 'Ligaduras (Sol maior)',
    family: 'legato',
    variant: '3/4 · 3 notas',
    origin: 'Exercício de ligaduras (domínio público)',
    level: 2,
    keyN: 1, // Sol maior: 1 sustenido
    meter: [3, 4],
    tempo: 60,
    tags: ['legato', 'ligaduras', '1ª posição', 'Sol maior', 'três notas por arcada'],
    notation: [...LEGATO_BARS.map(slurBar), 'G3h.'].join(' | '),
  },
];
// Legato 2: duas notas por arcada, em 2/4. Cada compasso são dois graus da escala de Sol maior (0 = Sol3 … 16 = Si5).
const G_SCALE = ['G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F#4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F#5', 'G5', 'A5', 'B5'];
const LEGATO2_PAIRS = [
  ...Array.from({ length: 13 }, (_, k) => [[k, k + 1], [k + 2, k + 1]]).flat(), // sobe: 26 compassos
  [13, 14], [15, 14], [13, 14], 14, [16, 15], [14, 15], [15, 14], [13, 14], [14, 13], // topo (o 14 sozinho é a mínima)
  [12, 13], [13, 12], [11, 12], [12, 11], [10, 11], [11, 10], [9, 10], [10, 9], // desce
  [8, 9], [9, 8], [7, 8], [8, 7], [6, 7], [7, 6], [5, 6], [6, 5], [4, 5],
  [5, 4], [3, 4], [4, 3], [2, 3], [3, 2], [1, 2], [2, 1], [0, 1], 0,
];
const legato2Bar = (p) => (Array.isArray(p) ? `(${G_SCALE[p[0]]}q ${G_SCALE[p[1]]}q)` : `${G_SCALE[p]}h`);
EX_DEFS.push({
  id: 'legato-2',
  title: 'Legato',
  pt: 'Ligaduras (Sol maior)',
  family: 'legato',
  variant: '2/4 · 2 notas',
  origin: 'Exercício de ligaduras (domínio público)',
  level: 2,
  keyN: 1,
  meter: [2, 4],
  tempo: 60,
  tags: ['legato', 'ligaduras', '1ª posição', 'Sol maior', 'duas notas por arcada'],
  notation: LEGATO2_PAIRS.map(legato2Bar).join(' | '),
});
// Quiálteras (tercinas de colcheia): três notas por tempo, cada grupo numa ligadura. Escala maior de duas oitavas, sobe e desce
// (a nota do topo se repete na virada). Uma variante por tonalidade; a tônica fica na oitava mais grave que cabe a partir do Sol3.
const QUIALTERA_KEYS = [ // [armadura, nome, oitava da tônica, id]
  [1, 'Sol maior', 3, 'sol'], [2, 'Ré maior', 4, 're'], [3, 'Lá maior', 3, 'la'], [0, 'Dó maior', 4, 'do'], [-2, 'Si♭ maior', 3, 'sib'],
];
const LETTERS = 'CDEFGAB';
const pitchText = (p) => `${LETTERS[((p.step % 7) + 7) % 7]}${p.acc > 0 ? '#' : p.acc < 0 ? 'b' : ''}${Math.floor(p.step / 7)}`;
function quialteraNotation(keyN, octave) {
  const tonic = tonicFor(keyN, 'major', octave);
  const up = Array.from({ length: 15 }, (_, i) => pitchText(degreePitch(tonic, 'major', i)));
  const notes = [...up, ...[...up].reverse()];
  const groups = [];
  for (let i = 0; i < notes.length; i += 3) groups.push(`(${notes.slice(i, i + 3).map((n) => `${n}t`).join(' ')})`);
  const bars = [];
  for (let i = 0; i < groups.length; i += 4) bars.push(groups.slice(i, i + 4));
  const last = bars[bars.length - 1];
  const text = bars.map((g) => g.join(' '));
  if (last.length < 4) text[text.length - 1] += ` r${last.length === 2 ? 'h' : 'q'}`; // 10 grupos: o último compasso tem 2 e fecha com pausa de mínima
  return text.join(' | ');
}
QUIALTERA_KEYS.forEach(([keyN, name, octave, key]) => {
  EX_DEFS.push({
    id: `quialteras-${key}`,
    title: 'Quiálteras',
    pt: 'Tercinas ligadas',
    family: 'quialteras',
    variant: name,
    variantLabel: 'Tonalidade',
    origin: 'Exercício de quiálteras (domínio público)',
    level: 3,
    keyN,
    meter: [4, 4],
    tempo: 60,
    tags: ['quiálteras', 'tercinas', 'ligaduras', 'legato', name, 'duas oitavas'],
    notation: quialteraNotation(keyN, octave),
  });
});
// Laoureaux, pág. 23, nº 1 (Dó maior, 4/4): cada compasso são duas colcheias ligadas + semínima, duas vezes, subindo de dois em dois graus
// (C D E | D E F, E F G | F G A…) e depois descendo. “/4” = dedo escrito na partitura (4º dedo no lugar da corda solta).
const C_SCALE = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5']; // grau 0 = Dó4 … 13 = Si5
const LAOUREAUX_FINGER4 = new Set(['1:5', '3:5', '8:0', '10:0']); // compasso (0 = 1º) : nota do compasso (0…5; 5 = a semínima final da subida)
const laoureauxBar = (bar, start, dir) => {
  const tok = (i, k, dur) => `${C_SCALE[start + dir * k]}${dur}${LAOUREAUX_FINGER4.has(`${bar}:${i}`) ? '/4' : ''}`;
  return `(${tok(0, 0, 'e')} ${tok(1, 1, 'e')}) ${tok(2, 2, 'q')} (${tok(3, 1, 'e')} ${tok(4, 2, 'e')}) ${tok(5, 3, 'q')}`;
};
EX_DEFS.push({
  id: 'laoureaux-23-1',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 1 · 2 notas por arcada',
  origin: 'Laoureaux, Método prático de violino, pág. 23 (domínio público)',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 66,
  tags: ['colcheias', 'ligaduras', 'Dó maior', '4º dedo', 'duas notas por arcada'],
  notation: [
    ...Array.from({ length: 6 }, (_, k) => laoureauxBar(k, 2 * k, 1)),
    ...Array.from({ length: 6 }, (_, k) => laoureauxBar(6 + k, 13 - 2 * k, -1)),
    'C4h rh',
  ].join(' | '),
});
// Laoureaux, nº 2 (Dó maior, 4/4): quatro colcheias ligadas por arcada, subindo e descendo a escala em grupos que andam um grau por vez
// (C D E D | D E F E, E F G F…). Dedos escritos na partitura: “bar:nota” → dedo (4 no lugar da corda solta; 0 = corda solta).
const L2_FINGER = { '1:6': 4, '2:1': 0, '3:6': 4, '4:1': 0, '4:4': 0, '7:7': 4, '9:7': 4, '11:7': 4 };
const laoureaux2Bar = (bar, start, dir) => {
  const tok = (i, k) => `${C_SCALE[start + dir * k]}e${L2_FINGER[`${bar}:${i}`] != null ? `/${L2_FINGER[`${bar}:${i}`]}` : ''}`;
  const g = (i0, a) => `(${[0, 1, 2, 1].map((d, j) => tok(i0 + j, a + d)).join(' ')})`;
  return `${g(0, 0)} ${g(4, 1)}`;
};
EX_DEFS.push({
  id: 'laoureaux-23-2',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 2 · 4 notas por arcada',
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 66,
  tags: ['colcheias', 'ligaduras', 'Dó maior', '4º dedo', 'quatro notas por arcada'],
  notation: [
    ...Array.from({ length: 6 }, (_, k) => laoureaux2Bar(k, 2 * k, 1)),
    ...Array.from({ length: 6 }, (_, k) => laoureaux2Bar(6 + k, 13 - 2 * k, -1)),
    'C4h rh',
  ].join(' | '),
});
// Laoureaux, nº 3 (Dó maior): três colcheias ligadas por arcada, em ida e volta (C D E | E D C | D E F | F E D…): 12 colcheias por compasso
// (a imagem traz o C de 4/4, mas cada compasso tem 12 colcheias: aqui está como 6/4 para os compassos fecharem).
const L3_FINGER = { '1:8': 4, '2:1': 0, '2:6': 0, '3:8': 4, '3:9': 4, '4:1': 0, '8:0': 4, '8:5': 4, '10:0': 4, '10:5': 4 };
const laoureaux3Bar = (bar, start, dir) => {
  const tok = (i, k) => `${C_SCALE[start + dir * k]}e${L3_FINGER[`${bar}:${i}`] != null ? `/${L3_FINGER[`${bar}:${i}`]}` : ''}`;
  const g = (i0, a, up) => `(${(up ? [0, 1, 2] : [2, 1, 0]).map((d, j) => tok(i0 + j, a + d)).join(' ')})`;
  return [g(0, 0, true), g(3, 0, false), g(6, 1, true), g(9, 1, false)].join(' ');
};
EX_DEFS.push({
  id: 'laoureaux-23-3',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 3 · 3 notas por arcada',
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [6, 4],
  tempo: 66,
  tags: ['colcheias', 'ligaduras', 'Dó maior', '4º dedo', 'três notas por arcada'],
  notation: [
    ...Array.from({ length: 6 }, (_, k) => laoureaux3Bar(k, 2 * k, 1)),
    ...Array.from({ length: 6 }, (_, k) => laoureaux3Bar(6 + k, 13 - 2 * k, -1)),
    'C4h rh rh',
  ].join(' | '),
});
// Laoureaux, nº 4 (Dó maior): duas colcheias ligadas em terça (C E) e uma semínima no grau entre elas (D), duas vezes por compasso
const L4_FINGER = { '1:4': 4, '2:2': 0, '3:4': 4, '7:5': 4, '9:5': 4, '10:0': 4, '11:5': 4 };
const laoureaux4Bar = (bar, start, dir) => {
  const tok = (i, k, d) => `${C_SCALE[start + dir * k]}${d}${L4_FINGER[`${bar}:${i}`] != null ? `/${L4_FINGER[`${bar}:${i}`]}` : ''}`;
  return `(${tok(0, 0, 'e')} ${tok(1, 2, 'e')}) ${tok(2, 1, 'q')} (${tok(3, 1, 'e')} ${tok(4, 3, 'e')}) ${tok(5, 2, 'q')}`;
};
EX_DEFS.push({
  id: 'laoureaux-23-4',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 4 · saltos de terça',
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 66,
  tags: ['colcheias', 'ligaduras', 'Dó maior', '4º dedo', 'terças'],
  notation: [
    ...Array.from({ length: 6 }, (_, k) => laoureaux4Bar(k, 2 * k, 1)),
    ...Array.from({ length: 6 }, (_, k) => laoureaux4Bar(6 + k, 13 - 2 * k, -1)),
    'C4h rh',
  ].join(' | '),
});
// Laoureaux, nº 5 (Dó maior): três colcheias ligadas e uma semínima, duas vezes por compasso. A imagem não traz o "3", mas em C o compasso só
// fecha com tercinas. O "+" dela, no Si e no Fá, é o 1º dedo nas duas cordas.
EX_DEFS.push({
  id: 'laoureaux-23-5',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 5 · tercinas',
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 60,
  tags: ['tercinas', 'ligaduras', 'Dó maior', '4º dedo', 'três notas por arcada', 'terças'],
  notation: `
    (C4t D4t E4t) G4q (D4t E4t F4t) A4q/4 | (E4t F4t G4t) B4q (F4t G4t A4t/4) C5q | (G4t A4t/4 B4t) D5q (A4t/0 B4t C5t) E5q/4 |
    (B4t/1 C5t D5t) F5q/1 (C5t D5t E5t/4) G5q | (D5t E5t/0 F5t) A5q (E5t/0 F5t G5t) B5q | (B5t G5t F5t) E5q/0 (A5t F5t E5t/0) D5q |
    (G5t E5t/0 D5t) C5q (F5t/1 D5t C5t) B4q/1 | (E5t/4 C5t B4t) A4q (D5t B4t A4t) G4q | (C5t A4t G4t) F4q (B4t G4t F4t) E4q |
    (A4t/4 F4t E4t) D4q (G4t E4t D4t) C4q | C4h rh`,
});
// Laoureaux, nº 6 (Dó maior): as notas do nº 5 em colcheias iguais, quatro por arcada
EX_DEFS.push({
  id: 'laoureaux-23-6',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 6 · colcheias',
  beam: 2, // barras de 4 em 4 colcheias, como na partitura
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 60,
  tags: ['colcheias', 'ligaduras', 'Dó maior', '4º dedo', 'quatro notas por arcada', 'terças'],
  notation: `
    (C4e D4e/0 E4e G4e) (D4e E4e F4e A4e/4) | (E4e F4e G4e B4e) (F4e G4e A4e/0 C5e) | (G4e A4e/0 B4e D5e) (A4e B4e C5e E5e/4) |
    (B4e/1 C5e D5e F5e/1) (C5e D5e E5e/0 G5e) | (D5e E5e F5e A5e) (E5e F5e G5e B5e) | (B5e G5e F5e E5e) (A5e F5e E5e D5e) |
    (G5e E5e D5e C5e) (F5e/1 D5e C5e B4e/1) | (E5e/4 C5e B4e A4e) (D5e B4e A4e/0 G4e) | (C5e A4e/0 G4e F4e) (B4e G4e F4e E4e) |
    (A4e/4 F4e E4e D4e) (G4e E4e D4e C4e) | C4h rh`,
});
// Laoureaux, nº 7 (Dó maior): as notas do nº 6 com duas ligadas e duas soltas. São 6 arcadas por compasso, então todo compasso começa para baixo.
// A partitura só marca o arco nos dois primeiros compassos; o resto segue o mesmo desenho.
EX_DEFS.push({
  id: 'laoureaux-23-7',
  title: 'Laoureaux',
  pt: 'Pág. 23',
  family: 'laoureaux-23',
  variantLabel: 'Exercício',
  variant: 'Nº 7 · 2 + 1 + 1',
  beam: 2,
  origin: 'Laoureaux, Método prático de violino (domínio público); transcrito de uma imagem de partitura, confira com ela',
  level: 2,
  keyN: 0,
  meter: [4, 4],
  timeSymbol: 'C',
  tempo: 60,
  tags: ['colcheias', 'ligaduras', 'notas soltas', 'arcadas', 'Dó maior', '4º dedo', 'terças'],
  notation: `
    (C4e D4e) E4e^u G4e^d (D4e E4e) F4e^d A4e^u | (E4e F4e) G4e^u B4e^d (F4e G4e) A4e C5e | (G4e A4e/4) B4e D5e (A4e/0 B4e) C5e E5e/4 |
    (B4e/1 C5e) D5e F5e/1 (C5e D5e) E5e/0 G5e | (D5e E5e) F5e A5e (E5e/0 F5e) G5e B5e | (B5e G5e) F5e E5e (A5e F5e) E5e D5e |
    (G5e E5e) D5e C5e (F5e/1 D5e) C5e B4e/1 | (E5e/4 C5e) B4e A4e (D5e B4e) A4e G4e | (C5e A4e) G4e F4e (B4e G4e) F4e E4e |
    (A4e/4 F4e) E4e D4e (G4e E4e) D4e C4e | C4h rh`,
});
export const EXERCISES = EX_DEFS.map(buildSong);
/** Famílias de exercícios: um item na lista; as variantes (figura do tempo) são escolhidas à parte. */
export const exerciseFamilies = () => [...new Set(EXERCISES.map((e) => e.family ?? e.id))].map((f) => EXERCISES.find((e) => (e.family ?? e.id) === f));
export const variantsOf = (ex) => EXERCISES.filter((e) => (e.family ?? e.id) === (ex.family ?? ex.id));
export const getExercise = (id) => EXERCISES.find((s) => s.id === id) ?? EXERCISES[0];
