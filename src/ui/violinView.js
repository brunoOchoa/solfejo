// O violino em 3D das telas de prática (Músicas, Exercícios e Escalas): as duas visões, a câmera de cada pessoa e o liga/desliga do arco.
// As escolhas moram no `cfg` da prática, que é um só: o que se ajusta numa tela vale nas outras.
import { h } from '../dom.js';
import { isLite } from '../perf.js';
import { createCameraPanel } from './cameraPanel.js';
import { orbitOf, VIOLIN_VIEWS } from './violin3d.js';

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const VIEWS = [['above', 'De cima', 'O violino inteiro, visto de cima'], ['eye', 'Do violinista', 'O que você vê com o violino no queixo, olhando para a esquerda']];
export const VIEW_HINT = 'De cima: o violino inteiro. Do violinista: como você vê com o violino no queixo. Em “Ajustar câmera”, ao lado do violino, você gira cada uma do seu jeito.';
const STRING = ['bowString', 'Arco na corda', 'O arco cruzando a corda que está sendo tocada'];
const MARKS = ['bowMarks', 'Sinais coloridos', 'Um sinal ⊓ ou V em cada golpe de arco; o golpe de agora acende'];

/**
 * board: createFingerboard; root: onde ficam os botões (moldura, opções e gaveta); marks: a pauta desta tela tem sinais de arco.
 * onChange: visão ou arco mudou (a tela repinta e chama paint); onLayout: a altura do painel mudou.
 * Devolve { panel, paint, view, isOn, setView, toggleBow, options, minHeight }.
 */
export function createViolinView({ board, cfg, persist, root, marks = false, onChange, onLayout = () => {} }) {
  const BOW = marks ? [STRING, MARKS] : [STRING];
  const isOn = (key) => cfg[key] ?? true;
  const view = () => (cfg.boardView === 'eye' ? 'eye' : 'above');
  const animate = () => !reduceMotion() && !isLite();

  // câmera da pessoa: cada visão guarda o seu ajuste (três ângulos e zoom); sem ajuste, vale o padrão
  const camName = () => view() + (window.innerWidth <= 760 ? 'Near' : ''); // no celular as duas câmeras ficam mais perto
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

  const viewPills = () => h('div', { class: 'seg mini view-pills', role: 'group', 'aria-label': 'Visão do violino' }, VIEWS.map(([id, label, title]) =>
    h('button', { type: 'button', class: 'seg-btn', 'data-view': id, title, onclick: () => setView(id) }, label)));
  const bowPills = () => h('div', { class: 'bow-pills', role: 'group', 'aria-label': 'Mostrar o arco' }, BOW.map(([key, label, title]) =>
    h('button', { type: 'button', class: 'btn onoff bow-pill', 'data-bow': key, title, onclick: () => toggleBow(key) }, label)));

  /** liga e desliga na hora, sem parar a música */
  function toggleBow(key) { cfg[key] = !isOn(key); persist(); onChange(); }
  function setView(id) {
    if (id === view()) return;
    cfg.boardView = id;
    persist();
    onChange();
  }

  let camOn = null;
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
    root.querySelectorAll('.view-pills .seg-btn').forEach((b) => { const on = b.dataset.view === view(); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    if (stringOn !== isOn('bowString')) { stringOn = isOn('bowString'); board.setBowVisible(stringOn); }
    root.querySelectorAll('.bow-pill').forEach((b) => { const on = isOn(b.dataset.bow); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  }
  return {
    panel: h('div', { class: 'bow-panel' }, viewPills(), camera.el, bowPills()),
    paint, view, isOn, setView, toggleBow,
    /** os mesmos botões para as "Opções" do celular */
    options: () => h('div', { class: 'bow-opts' }, viewPills(), bowPills()),
    minHeight: () => (view() === 'eye' ? 215 : 200), // altura mínima no computador (na visão do violinista os dedos ficam longe: pede mais)
  };
}
