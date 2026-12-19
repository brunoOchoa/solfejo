// Imagine (John Lennon), arranjo para 4 violinos (Arthur Lauton, "Desafio Musical - Como Tocar Violino"): as quatro partes, 56 compassos em 4/4,
// transcritas das partituras em PDF. Cada parte é uma melodia no formato de songs.js ("~" no fim da nota = ligada de união à próxima, do mesmo som).
// As quatro partes têm o mesmo número de compassos: tocam juntas.
const rep = (bars, n) => Array.from({ length: n }, () => bars).flat();

// ---- Violino 1: a melodia ----
const A = 're G4e G4e G4e G4q B4e B4e'; // "Imagine there's no heaven"
const B = 'A4q rq rh';
const P1 = [A, B, A, B];
const PONTE = ['re A4e (C5e A4e) C5q E5e E5e', 'D5h rh', 'B4e B4q. B4q C5e D5e~', 'D5h (E5e G5q D5e)'];
const V1 = [
  'C4w', 'F4w', 'C4w', 'F4w',
  ...rep(P1, 2), // 5-12
  ...PONTE, // 13-16
  'C5e G4e G4e G4e G4q B4e B4e', B, A, B, // 17-20
  ...P1, // 21-24
  ...PONTE, // 25-28
  'C5q (A4e C5e) B4q (A4e B4e)', 'C5e C5q. rh', 'rq (A4e C5e) B4q G4e E4e~', 'E4q rq rh', // 29-32
  'rq (A4e C5e) B4q (A4e B4e)', 'C5e C5q. rh', 'rq (A4e C5e) D5q (C5e D5e)', 'C5q rq rh', // 33-36
  ...rep(P1, 2), // 37-44
  ...PONTE, // 45-48
  'C5q (A4e C5e) B4q (A4e B4e)', 'C5e C5q. rh', 'rq (A4e C5e) B4q G4e E4e~', 'E4q rq rh', // 49-52
  'rq (A4e C5e) B4q (A4e B4e)', 'C5e C5q. rh', 'rq (A4e C5e) D5q (C5e D5e)', 'C5h rh', // 53-56
];

// ---- Violino 2: mínimas nos graves da harmonia ----
const V2_VERSO = ['C4h E4h', 'F4h C4h', 'C4h E4h', 'F4h C4h'];
const V2_PONTE = ['F4h C4h', 'D4h F4h', 'G3h B3h', 'G3h B3h'];
const V2_FIM = ['F4h G4h', 'C4h B3h', 'A3h C4h', 'C4h E4h'];
const V2 = [
  'G3w', 'C4w', '(G3h C4h)', 'C4w',
  ...rep(V2_VERSO, 2), ...V2_PONTE, // 5-16
  ...rep(V2_VERSO, 2), ...V2_PONTE, // 17-28
  ...V2_FIM, 'F4h G4h', 'C4h B3h', '(A3h G3h)', 'C4w', // 29-36
  ...rep(V2_VERSO, 2), ...V2_PONTE, // 37-48
  ...V2_FIM, 'F4h G4h', 'C4h B3h', '(A3h G3h)', 'C4w', // 49-56
];

// ---- Violino 3: contracanto em mínimas e semínimas ligadas de duas em duas ----
const V3_VERSO = ['rh (D5q G5q)', 'F5h (E5q D5q)', 'C5h (D5q G5q)', 'C5h (A4q C5q)'];
const V3_B = ['G5h (B4q D5q)', 'C5h (A4q F5q)', 'G5h (D5q G5q)', 'A4h (C5q D5q)'];
const V3_C = ['C5h (F5q A5q)', 'F5h (A5q G5e F5e)', 'D5h (F5q G5q)', 'B5h (G5q F5q)'];
const V3_D = ['E5h (D5q G5q)', 'F5h (E5q D5q)', 'C5h (D5q G5q)', 'C5h (A4q C5q)'];
const V3_E = ['A5h (G5q D5q)', 'E4h (B4q G#4q)', '(A4q C5q) (E5q G5q)', 'C5h (B4q G4q)'];
const V3 = [
  'G4h C5h', 'C5h A4h', 'G4h C5h', 'A4h C5h', // 1-4
  ...V3_VERSO, ...V3_B, ...V3_C, // 5-16
  ...V3_D, ...V3_B, ...V3_C, // 17-28
  ...V3_E, '(A4q C5q) (G5q D5q)', 'E4h (B4q G#4q)', 'A4h (B4q D5q)', 'E5h C5h', // 29-36
  ...V3_VERSO, ...V3_B, ...V3_C, // 37-48
  ...V3_E, '(A4q C5q) (G5q D5q)', 'E4h (B4q G#4q)', 'A4h (B4q D5q)', 'E5w', // 49-56
];

// ---- Violino 4: as quatro cordas soltas (Mi, Lá, Ré, Sol) em semibreves e mínimas ----
const V4_VERSO = ['G3w', 'A4w', 'G3w', 'A4w'];
const V4_PONTE = ['A4w', 'D4w', 'D4w', 'D4w'];
const V4_FIM = ['A4h D4h', 'G3h E5h', 'A4w', 'A4h G3h'];
const V4 = [
  'E5w', 'A4w', 'E5w', 'A4w',
  ...rep(V4_VERSO, 2), ...V4_PONTE, // 5-16
  ...rep(V4_VERSO, 2), ...V4_PONTE, // 17-28
  ...V4_FIM, 'A4h D4h', 'G3h E5h', 'A4h D4h', 'G3w', // 29-36
  ...rep(V4_VERSO, 2), ...V4_PONTE, // 37-48
  ...V4_FIM, 'A4h D4h', 'G3h E5h', 'A4h D4h', 'G3w', // 49-56
];


// acordes por compasso (cifra do baixo do violino 2): só para mostrar a harmonia; o acompanhamento são os próprios violinos
const H_VERSO = ['C', 'F', 'C', 'F'];
const H_PONTE = ['F', 'Dm', 'G', 'G'];
const H_FIM = ['F', 'C', 'Am', 'C'];
export const IMAGINE_HARMONY = [
  'C', 'F', 'C', 'C', ...rep(H_VERSO, 2), ...H_PONTE,
  ...rep(H_VERSO, 2), ...H_PONTE,
  ...H_FIM, ...H_FIM,
  ...rep(H_VERSO, 2), ...H_PONTE,
  ...H_FIM, ...H_FIM,
];

// ---- arcadas (movimento do arco) lidas dos PDFs --------------------------------------------------------------
// Uma letra por nota, na ordem da partitura (as duas cabeças de uma nota ligada contam separadas): d = arco para baixo (⊓), u = para cima (V), . = sem marca.
const BOWS = {
  1: 'duduu...uudu...uudu...uudu...uudu.....dd...d.u..d....uudu...uudu...uudu...uudu.....dd...d.u..d.......u..ud.u......u....du...uudu...uudu...uudu...uudu.....dd...d.u..d.......u..ud.u......u....d',
  2: 'd.d..d.......d.......d.......d.......d.......d.......d.......d......d.......d.......d.......d.......d......',
  3: 'd.......u..u..u..u.du..u..u..u.du..u...u..u.du..u..u..u.du..u..u..u.du..u...u..u.du..u.d.u..u.d.u..u..u...u..u..u..u.du..u..u..u.du..u...u..u.du..u.d.u..u.d.u..u..u..',
  4: 'd...d...d...d...d...d...d...d......u......d...d...d...d......u......',
};
function withBows(notation, marks) {
  let j = 0;
  const out = notation.split(/(\s+)/).map((tok) => {
    const m = /^(\(?)([A-G][#b]?\d[whqest]\.?(?:\/[0-4])?)(\)?)(~?)$/.exec(tok);
    if (!m) return tok;
    const mark = marks[j++];
    return m[1] + m[2] + (mark === 'd' || mark === 'u' ? '^' + mark : '') + m[3] + m[4];
  }).join('');
  if (j !== marks.length) throw new Error(`Imagine: ${j} notas e ${marks.length} arcadas`);
  return out;
}

export const IMAGINE_VOICES = {
  1: withBows(V1.join(' | '), BOWS[1]),
  2: withBows(V2.join(' | '), BOWS[2]),
  3: withBows(V3.join(' | '), BOWS[3]),
  4: withBows(V4.join(' | '), BOWS[4]),
};
