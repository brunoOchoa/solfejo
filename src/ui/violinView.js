// O violino em 3D das telas de prática (Músicas, Exercícios e Escalas): as duas visões, a câmera de cada pessoa e o liga/desliga do arco.
// As escolhas moram no `cfg` da prática, que é um só: o que se ajusta numa tela vale nas outras.
import { h } from '../dom.js';
import { isLite } from '../perf.js';
import { createCameraPanel, iconLabel } from './cameraPanel.js';
import { VIOLIN_STRINGS } from '../music/fingering.js';
import { BOW_VIEW, createViolinScene, orbitOf, sv, VIOLIN_VIEWS } from './violin3d.js';

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const VIEWS = [['above', 'De cima', 'O violino inteiro, visto de cima'], ['eye', 'Do violinista', 'O que você vê com o violino no queixo, olhando para a esquerda']];
export const VIEW_HINT = 'De cima: o violino inteiro. Do violinista: como você vê com o violino no queixo. Na barra do violino, “Zoom” e “Ângulo” deixam cada uma do seu jeito.';
const STRING = ['bowString', 'Arco na corda', 'O arco cruzando a corda que está sendo tocada', 'Arco', 'arco'];
const STRIP = ['bowStrip', 'Arco inteiro', 'O arco todo, do talão à ponta, embaixo do violino', 'Arco inteiro', 'arcoInteiro'];
const MARKS = ['bowMarks', 'Sinais coloridos', 'Um sinal ⊓ ou V em cada golpe de arco; o golpe de agora acende', 'Sinais', 'sinais'];

/**
 * board: createFingerboard; marks: a pauta desta tela tem sinais de arco.
 * panel: a barra de cima do violino; cameraBox: o quadro dos ângulos (os dois vão dentro da moldura, junto com o board).
 * strip: a faixa com o arco inteiro, visto de frente (vai logo depois da moldura do violino).
 * onChange: visão ou arco mudou (a tela repinta e chama paint); onLayout: a altura do painel mudou.
 * Devolve { panel, cameraBox, strip, stripHeight, paint, view, isOn, setView, toggleBow, minHeight }.
 */
export function createViolinView({ board, cfg, persist, marks = false, onChange, onLayout = () => {} }) {
  const BOW = marks ? [STRING, STRIP, MARKS] : [STRING, STRIP];
  const isOn = (key) => cfg[key] ?? true;
  const view = () => (cfg.boardView === 'eye' ? 'eye' : 'above');
  let lastPose = null;
  const animate = () => !reduceMotion() && !isLite();

  // câmera da pessoa: cada visão guarda o seu ajuste (três ângulos e zoom); sem ajuste, vale o padrão
  const camName = () => { // no celular as duas câmeras ficam mais perto; com o arco inteiro embaixo, a de cima se aproxima do braço
    if (window.innerWidth <= 760) return `${view()}Near`;
    return view() === 'above' && isOn('bowStrip') ? 'aboveNeck' : view();
  };
  const myCam = () => { const c = cfg.boardCams?.[view()]; return c && ['az', 'el', 'roll', 'zoom'].every((k) => Number.isFinite(c[k])) ? c : null; };
  const setMyCam = (c) => { cfg.boardCams = { ...cfg.boardCams, [view()]: c }; camera.setCustom(!!c); };
  const camera = createCameraPanel({
    surface: board.el.querySelector('.fb-stack'),
    get: () => myCam() ?? orbitOf(VIOLIN_VIEWS[camName()]),
    onTurn: (c) => { setMyCam(c); board.turnView(camName(), c); },
    onSave: () => persist(),
    onReset: () => { setMyCam(null); persist(); camera.paint(); board.setView(camName(), { animate: animate() }); },
    onOpen: () => onLayout(),
  });

  // faixa do arco inteiro: o mesmo violino em outra câmera, seguindo o mesmo gesto
  const bowScene = createViolinScene(BOW_VIEW);
  const bowSvg = sv('svg', { class: 'bow-strip-svg', viewBox: bowScene.box.map((v) => v.toFixed(1)).join(' '), role: 'img', 'aria-label': 'O arco inteiro, do talão à ponta, visto de frente' });
  bowSvg.append(bowScene.base, bowScene.moving);
  bowScene.showBow(true);
  const strip = h('div', { class: 'bow-strip' });
  strip.append(bowSvg);
  // nomes das cordas num canto fixo: acende a que está tocando
  const tags = VIOLIN_STRINGS.names.map((name) => h('span', { text: name }));
  board.el.querySelector('.fb-stack').append(h('div', { class: 'string-tags', 'aria-hidden': 'true' }, tags));
  let lit = -1;
  board.followBow((pose) => {
    if (isOn('bowStrip')) bowScene.setBow(pose);
    const n = Math.round(pose.string);
    if (n !== lit) { lit = n; tags.forEach((t, i) => t.classList.toggle('on', i === n)); }
    lastPose = pose;
  });

  const viewPills = h('div', { class: 'seg mini view-pills', role: 'group', 'aria-label': 'Visão do violino' }, VIEWS.map(([id, label, title]) =>
    h('button', { type: 'button', class: 'seg-btn', 'data-view': id, title, onclick: () => setView(id) }, label)));
  const bowPills = h('div', { class: 'bow-pills', role: 'group', 'aria-label': 'Mostrar o arco' }, BOW.map(([key, label, title, short, ic]) =>
    h('button', { type: 'button', class: 'btn vb-btn bow-pill', 'data-bow': key, 'aria-label': label, title: `${label}: ${title}`, onclick: () => toggleBow(key) }, iconLabel(ic, short))));

  /** liga e desliga na hora, sem parar a música */
  function toggleBow(key) { cfg[key] = !isOn(key); persist(); onChange(); }
  function setView(id) {
    if (id === view()) return;
    cfg.boardView = id;
    persist();
    onChange();
  }

  let camOn = null;
  let stripOn = null;
  let stringOn = null;
  function paint() {
    const cam = camName();
    if (camOn !== cam) {
      const first = !camOn;
      camOn = cam;
      camera.paint();
      camera.setCustom(!!myCam());
      board.setView(cam, { animate: !first && animate(), orbit: myCam() });
    }
    const host = board.el.parentNode;
    if (host) host.dataset.view = view();
    viewPills.querySelectorAll('.seg-btn').forEach((b) => { const on = b.dataset.view === view(); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    if (stringOn !== isOn('bowString')) { stringOn = isOn('bowString'); board.setBowVisible(stringOn); }
    if (stripOn !== isOn('bowStrip')) { stripOn = isOn('bowStrip'); strip.hidden = !stripOn; if (stripOn && lastPose) bowScene.setBow(lastPose); }
    bowPills.querySelectorAll('.bow-pill').forEach((b) => { const on = isOn(b.dataset.bow); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  }
  return {
    panel: h('div', { class: 'violin-bar' }, viewPills, h('span', { class: 'vb-sep' }), camera.zoom, camera.btn, h('span', { class: 'vb-sep' }), bowPills),
    cameraBox: camera.box,
    strip,
    stripHeight: () => (strip.offsetHeight ? strip.offsetHeight + 12 : 0), // com o espaço entre as duas molduras
    paint, view, isOn, setView, toggleBow,
    minHeight: () => (view() === 'eye' ? 195 : 180) + (isOn('bowStrip') ? 30 : 0), // altura mínima do violino no computador; `--fb-h` já sem a barra
  };
}
