// O violão em 3D das telas de prática (Acordes e Escalas): as duas visões e a câmera de cada pessoa. Mesma moldura e mesmos comandos do
// violino (violinView.js), sem arco. As escolhas moram no `cfg` da prática: o que se ajusta numa tela vale na outra.
import { h } from '../dom.js';
import { isLite } from '../perf.js';
import { createCameraPanel } from './cameraPanel.js';
import { orbitOf } from './violin3d.js';
import { guitarView } from './guitar3d.js';

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const GUITAR_VIEW_LIST = [['above', 'De cima', 'O braço visto de cima, como nos diagramas de acorde'], ['eye', 'Do violonista', 'Como você vê o braço com o violão no colo']];
export const GUITAR_VIEW_HINT = 'De cima: o braço como nos diagramas. Do violonista: como você vê com o violão no colo. Na barra do violão, “Zoom” e “Ângulo” deixam cada uma do seu jeito.';

/** Mesma interface de createViolinView; side: o que vai na ponta direita da barra. */
export function createGuitarView({ board, cfg, persist, onChange, onLayout = () => {}, side = null }) {
  const view = () => (cfg.guitarView === 'eye' ? 'eye' : 'above');
  const animate = () => !reduceMotion() && !isLite();
  const mine = () => { const c = cfg.guitarCams?.[view()]; return c && ['az', 'el', 'roll', 'zoom'].every((k) => Number.isFinite(c[k])) ? c : null; };
  const setMine = (c) => { cfg.guitarCams = { ...cfg.guitarCams, [view()]: c }; camera.setCustom(!!c); };
  const camera = createCameraPanel({
    surface: board.el.querySelector('.fb-stack'),
    what: 'o violão',
    get: () => mine() ?? orbitOf(guitarView(view())),
    onTurn: (c) => { setMine(c); board.turnView(view(), c); },
    onSave: () => persist(),
    onReset: () => { setMine(null); persist(); camera.paint(); board.setView(view(), { animate: animate() }); },
    onOpen: () => onLayout(),
  });
  const pills = h('div', { class: 'seg mini view-pills', role: 'group', 'aria-label': 'Visão do violão' }, GUITAR_VIEW_LIST.map(([id, label, title]) =>
    h('button', { type: 'button', class: 'seg-btn', 'data-view': id, title, onclick: () => setView(id) }, label)));
  function setView(id) {
    if (id === view()) return;
    cfg.guitarView = id;
    persist();
    onChange();
  }
  let on = null;
  /** moved: as casas à vista ou o capotraste mudaram */
  function paint(moved = false) {
    if (on !== view() || moved) {
      const first = !on;
      on = view();
      camera.paint();
      camera.setCustom(!!mine());
      board.setView(on, { animate: !first && animate(), orbit: mine() });
    }
    const host = board.el.parentNode;
    if (host) host.dataset.view = view();
    pills.querySelectorAll('.seg-btn').forEach((b) => { const a = b.dataset.view === view(); b.classList.toggle('active', a); b.setAttribute('aria-pressed', String(a)); });
  }
  return {
    panel: h('div', { class: 'violin-bar guitar-bar' }, pills, h('span', { class: 'vb-sep' }), camera.zoom, camera.btn, side),
    cameraBox: camera.box,
    strip: null,
    paint, view, setView,
    /** divide a altura do palco entre a pauta e o violão (ver createViolinView) */
    room(ps, { on: show0, others = 0 }) {
      const host = board.el.parentNode;
      const phone = window.innerWidth <= 760;
      const show = show0 && !ps.hasResult();
      const min = show ? (phone ? 150 : 172) : 0;
      const room = ps.room(others + (show ? host.querySelector('.violin-bar').offsetHeight + 30 : 0));
      return {
        room, min,
        violinH(free) {
          if (!show) return 0;
          const [, , w, tall] = board.scene?.box ?? [0, 0, 5, 2];
          const px = Math.round(Math.max(min, Math.min(phone ? 230 : 380, free, (host.clientWidth * tall) / w))); // mais alto que isso, o desenho não cresce: sobra moldura vazia
          host.style.setProperty('--fb-h', `${px}px`);
          return px;
        },
      };
    },
  };
}
