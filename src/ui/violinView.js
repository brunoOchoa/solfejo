// O violino em 3D das telas de prática (Músicas, Exercícios e Escalas): as duas visões, a câmera de cada pessoa e o liga/desliga do arco.
// As escolhas moram no `cfg` da prática, que é um só: o que se ajusta numa tela vale nas outras.
import { h } from '../dom.js';
import { isLite } from '../perf.js';
import { createCameraPanel, iconLabel } from './cameraPanel.js';
import { VIOLIN_STRINGS } from '../music/fingering.js';
import { BOW_VIEW, bowColumn, createViolinScene, orbitBow, orbitOf, sv, VIOLIN_VIEWS } from './violin3d.js';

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
  const column = () => window.innerWidth >= 1200; // tela larga: a faixa é uma coluna entre o violino e o painel (dock.css)
  let asColumn = column();
  const WIDE = 240; // largura da coluna (a mesma do dock.css)
  const BAR = 55; // a barra em cima da coluna
  let tall0 = 260; // altura do desenho na coluna, para a qual ele foi inclinado
  const bowScene = createViolinScene(asColumn ? bowColumn(WIDE, tall0) : BOW_VIEW);
  const bowSvg = sv('svg', { class: 'bow-strip-svg', role: 'img', 'aria-label': 'O arco inteiro, do talão à ponta, visto de frente' });
  const frame = () => bowSvg.setAttribute('viewBox', bowScene.box.map((v) => v.toFixed(1)).join(' '));
  frame();
  bowSvg.append(bowScene.base, bowScene.moving);
  bowScene.showBow(true);
  const bowDraw = h('div', { class: 'bow-draw' });
  bowDraw.append(bowSvg);
  // câmera do arco: um ajuste para a coluna e outro para a faixa deitada; sem ajuste, vale o enquadramento pronto
  const bowBase = () => (asColumn ? bowColumn(WIDE, tall0) : BOW_VIEW);
  const camKey = () => (asColumn ? 'column' : 'row');
  const bowCam = () => { const c = cfg.bowCams?.[camKey()]; return c && ['az', 'el', 'roll', 'zoom'].every((k) => Number.isFinite(c[k])) ? c : null; };
  const setBowCam = (c) => { cfg.bowCams = { ...cfg.bowCams, [camKey()]: c }; bowPanel.setCustom(!!c); };
  let backRaf = 0;
  /** volta ao enquadramento pronto girando, pelo caminho mais curto */
  function bowHome() {
    const from = bowCam();
    const to = orbitOf(bowBase());
    setBowCam(null);
    persist();
    bowPanel.paint();
    if (!from || !animate()) { aimBow(); return; }
    const gap = (a, b) => ((((b - a + 180) % 360) + 360) % 360) - 180;
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.max(0, Math.min(1, (now - t0) / 500));
      const e = t * t * (3 - 2 * t);
      const mid = { az: from.az + gap(from.az, to.az) * e, el: from.el + (to.el - from.el) * e, roll: from.roll + gap(from.roll, to.roll) * e, zoom: from.zoom + (100 - from.zoom) * e };
      aimBow(t < 1 ? mid : null);
      if (t < 1) backRaf = requestAnimationFrame(step);
    };
    backRaf = requestAnimationFrame(step);
  }
  const bowPanel = createCameraPanel({
    surface: bowDraw,
    what: 'o arco inteiro',
    get: () => bowCam() ?? orbitOf(bowBase()),
    onTurn: (c) => { cancelAnimationFrame(backRaf); setBowCam(c); aimBow(); },
    onSave: () => persist(),
    onReset: bowHome,
    onOpen: (v) => strip.classList.toggle('cam-on', v),
  });
  const strip = h('div', { class: 'bow-strip' }, h('div', { class: 'strip-bar' }, bowPanel.zoom, bowPanel.btn), bowDraw, bowPanel.box);
  function aimBow(cam = bowCam()) { bowScene.aim(orbitBow(bowBase(), cam)); frame(); if (lastPose) bowScene.setBow(lastPose); }
  new ResizeObserver(() => { const t = strip.offsetHeight - BAR; if (asColumn && t > 60 && Math.abs(t - tall0) > 4) { tall0 = t; aimBow(); if (!bowCam()) bowPanel.paint(); } }).observe(strip);
  // nomes das cordas num canto fixo: acende a que está tocando
  const tags = VIOLIN_STRINGS.names.map((name) => h('span', { text: name }));
  board.el.querySelector('.fb-stack').append(h('div', { class: 'string-tags', 'aria-hidden': 'true' }, tags));
  if (bowCam()) aimBow();
  bowPanel.setCustom(!!bowCam());
  let lit = -1;
  board.followBow((pose) => {
    if (!strip.hidden) bowScene.setBow(pose); // também enquanto a faixa se fecha
    const n = Math.round(pose.string);
    if (n !== lit) { lit = n; tags.forEach((t, i) => t.classList.toggle('on', i === n)); }
    lastPose = pose;
  });

  const viewPills = h('div', { class: 'seg mini view-pills', role: 'group', 'aria-label': 'Visão do violino' }, VIEWS.map(([id, label, title]) =>
    h('button', { type: 'button', class: 'seg-btn', 'data-view': id, title, onclick: () => setView(id) }, label)));
  const bowPills = h('div', { class: 'bow-pills', role: 'group', 'aria-label': 'Mostrar o arco' }, BOW.map(([key, label, title, short, ic]) =>
    h('button', { type: 'button', class: 'btn vb-btn bow-pill', 'data-bow': key, 'aria-label': label, title: `${label}: ${title}`, onclick: () => toggleBow(key) }, iconLabel(ic, short))));

  /** liga e desliga na hora, sem parar a música */
  function toggleBow(key) {
    const change = () => { cfg[key] = !isOn(key); persist(); onChange(); };
    if (key === 'bowStrip') slideStrip(change); else change();
  }

  let slides = []; // animações da faixa em andamento
  /**
   * A faixa abre e fecha deslizando. `change` já deixa a tela no estado final (as contas de altura não esperam a animação);
   * aqui cada peça vai da altura em que estava até a nova. Apertar de novo no meio volta de onde estiver.
   */
  function slideStrip(change) {
    const host = strip.previousElementSibling;
    if (!animate() || !host?.offsetHeight) { change(); return; }
    const phone = window.innerWidth <= 760; // no celular o violino não muda de altura e a pauta acompanha a faixa pelo CSS; só a legenda ganha ou perde uma linha
    const grow = phone ? [strip.parentNode.querySelector('.bow-legend')].filter(Boolean) : [...board.el.querySelectorAll('.fb-svg'), strip.parentNode.querySelector('.staff')].filter(Boolean);
    const tall = (e) => parseFloat(getComputedStyle(e).height) || 0;
    const from = grow.map(tall);
    const y = window.scrollY;
    let box = strip.parentNode; // quem tem a borda em volta de tudo: no computador, a grade; no celular, o cartão da pauta
    while (getComputedStyle(box).display === 'contents') box = box.parentNode;
    const w0 = strip.hidden ? 0 : parseFloat(getComputedStyle(strip).width);
    const h0 = strip.hidden ? 0 : tall(strip);
    const o0 = strip.hidden ? 0 : Number(getComputedStyle(strip).opacity);
    slides.forEach((a) => a.cancel());
    change();
    const open = isOn('bowStrip');
    strip.hidden = false;
    if (!strip.offsetHeight) { strip.hidden = !open; return; } // sem violino na tela não há faixa
    const css = getComputedStyle(box);
    const opts = { duration: 460, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'both' }; // both: segura o último quadro até `done`, senão a faixa pisca ao fechar
    const done = () => { strip.hidden = !isOn('bowStrip'); slides.forEach((a) => a.cancel()); slides = []; };
    const px = (a, b) => [`${a}px`, `${b}px`];
    const resize = () => grow.flatMap((e, i) => { const to = tall(e); return Math.abs(to - from[i]) > 1 ? e.animate({ height: px(from[i], to), maxHeight: px(from[i], to) }, opts) : []; });
    if (asColumn) { // a coluna alarga e estreita; o violino cede ou ganha a largura
      const gap = parseFloat(css.columnGap) || 0;
      const live = 216;
      const room = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - live - 2 * gap;
      const wide = WIDE;
      const cols = (w) => `${room - w}px ${w}px ${live}px`;
      const slip = (w) => `${-gap * (1 - w / wide)}px`; // fechada, o espaço entre as colunas também some
      const w1 = open ? wide : 0;
      const side = document.querySelector('.song-grid > .inst-side > .live');
      const still = { gridColumn: ['3', '3'] };
      slides = [
        strip.animate({ opacity: [o0, open ? 1 : 0] }, opts),
        box.animate({ gridTemplateColumns: [cols(w0), cols(w1)] }, opts),
        host.animate({ marginRight: [slip(w0), slip(w1)] }, opts),
        ...(side ? [side.animate(still, opts)] : []),
        ...resize(),
      ];
      slides[0].onfinish = done;
      return;
    }
    const pad = parseFloat(css.paddingBottom);
    const shut = `${Math.max(0, pad - (parseFloat(css.rowGap) || 0))}px`; // o espaço entre as molduras some junto com a faixa
    const full = tall(strip);
    const part = h0 / full;
    const mine = [
      strip.animate({ height: px(h0, open ? full : 0), opacity: [o0, open ? 1 : 0] }, opts),
      bowSvg.animate({ transform: [`translateY(${30 * (1 - part)}px)`, `translateY(${open ? 0 : 30}px)`] }, opts),
      box.animate({ paddingBottom: [part ? `${pad}px` : shut, open ? `${pad}px` : shut] }, opts),
      ...resize(),
    ];
    slides = mine;
    window.scrollTo({ top: y, behavior: 'instant' }); // medir o estado final, mais baixo, pode ter puxado a página para cima
    mine[0].onfinish = done;
    if (open) followStrip(mine[0], box, phone);
  }
  /** ao abrir, a página sobe junto para a faixa não nascer fora da tela, sem esconder a pauta */
  function followStrip(anim, box, phone) {
    if (anim.playState !== 'running') return;
    const dock = phone && document.querySelector('.live');
    const over = strip.getBoundingClientRect().bottom + 12 - (dock ? dock.getBoundingClientRect().top : window.innerHeight);
    const room = box.getBoundingClientRect().top - (phone ? 8 : 68);
    if (over > 0 && room > 0) window.scrollBy({ top: Math.min(over, room), behavior: 'instant' });
    requestAnimationFrame(() => followStrip(anim, box, phone));
  }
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
    if (asColumn !== column()) { asColumn = column(); aimBow(); bowPanel.paint(); bowPanel.setCustom(!!bowCam()); }
    if (stripOn !== isOn('bowStrip')) { stripOn = isOn('bowStrip'); strip.hidden = !stripOn; strip.classList.toggle('on', stripOn); if (!stripOn) bowPanel.setOpen(false); if (stripOn && lastPose) bowScene.setBow(lastPose); }
    bowPills.querySelectorAll('.bow-pill').forEach((b) => { const on = isOn(b.dataset.bow); b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  }
  return {
    panel: h('div', { class: 'violin-bar' }, viewPills, h('span', { class: 'vb-sep' }), camera.zoom, camera.btn, h('span', { class: 'vb-sep' }), bowPills),
    cameraBox: camera.box,
    strip,
    // 0 na coluna, que não ocupa altura; senão a altura final, mesmo no meio da animação: a do desenho, as duas bordas e o espaço entre as molduras
    stripHeight: () => (!asColumn && isOn('bowStrip') && strip.offsetHeight ? parseFloat(getComputedStyle(bowSvg).height) + 14 : 0),
    paint, view, isOn, setView, toggleBow,
    minHeight: () => (view() === 'eye' ? 195 : 180) + (isOn('bowStrip') ? 30 : 0), // altura mínima do violino no computador; `--fb-h` já sem a barra
  };
}
