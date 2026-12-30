// Câmera do instrumento feita pela pessoa: arrastar em cima do desenho, o zoom sempre à vista na barra e os três ângulos no quadro que abre.
// Não guarda nada: recebe o ajuste de agora em get() e devolve cada mudança em onTurn (na hora) e onSave (ao soltar).
import { h } from '../dom.js';
import { icon } from './icons.js';
import { clampOrbit, ORBIT } from './violin3d.js';

const AXES = [
  ['zoom', 'Zoom', 'Aproxima ou afasta', 5, '%'],
  ['az', 'Girar', 'Dá a volta em torno do instrumento', 1, '°'],
  ['el', 'Inclinar', 'De quase deitado até bem de cima', 1, '°'],
  ['roll', 'Rolar', 'Roda a imagem, como quem inclina a cabeça', 1, '°'],
];

/** rótulo de botão da barra: em telas estreitas fica só o ícone (o nome segue no aria-label) */
export const iconLabel = (name, text) => {
  const ic = h('span', { class: 'vb-ic' });
  ic.innerHTML = icon(name);
  return [ic, h('span', { class: 'vb-lbl', text })];
};

/** Devolve { zoom, btn } para a barra e { box }, o quadro dos ângulos. */
export function createCameraPanel({ surface, get, onTurn, onSave, onReset, onOpen = () => {}, what = 'o violino' }) {
  let open = false;
  let raf = 0;
  let next = null;
  const turn = (o) => {
    next = clampOrbit(o);
    paint(next);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; onTurn(next); }); // um desenho por quadro, por mais rápido que o dedo ande
  };
  const now = () => (raf ? next : get());
  const save = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; onTurn(next); } onSave(); };

  const makeRow = ([key, label, title, step, unit]) => {
    const out = h('output', { class: 'cam-val' });
    const input = h('input', {
      type: 'range', min: ORBIT[key][0], max: ORBIT[key][1], step, 'aria-label': `${label} a câmera. ${title}`,
      oninput: (e) => turn({ ...now(), [key]: Number(e.target.value) }), onchange: save,
    });
    const el = h('label', { class: 'cam-row', title }, h('span', { text: label }), input, out);
    return { key, unit, input, out, el };
  };
  const zoom = makeRow(AXES[0]); // na barra; o do quadro só aparece quando a barra não tem espaço para ele
  zoom.el.classList.add('cam-zoom');
  const inBox = AXES.map(makeRow);
  inBox[0].el.classList.add('cam-zoom-in');
  const rows = [zoom, ...inBox];
  const btnReset = h('button', { type: 'button', class: 'btn vb-btn', title: 'Voltar esta visão ao padrão', onclick: onReset }, iconLabel('voltar', 'Padrão'));
  const btnDone = h('button', { type: 'button', class: 'btn vb-btn vb-main', onclick: () => setOpen(false) }, iconLabel('certo', 'Pronto'));
  const btn = h('button', { type: 'button', class: 'btn vb-btn cam-open', 'aria-expanded': 'false', 'aria-label': what === 'o violino' ? 'Ajustar o ângulo' : `Ajustar o ângulo d${what}`, title: `Gire ${what} do jeito que você gosta. Você também pode arrastar o desenho.`, onclick: () => setOpen(!open) }, iconLabel('angulo', 'Ângulo'));
  // Esc fecha o quadro, sem parar a música
  const onEsc = (e) => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
  const box = h('div', { class: 'cam-box', role: 'group', 'aria-label': 'Ajustar a câmera', hidden: true, onkeydown: onEsc }, inBox.map((r) => r.el), h('div', { class: 'cam-foot' }, btnReset, btnDone));
  [btn, zoom.el].forEach((e) => e.addEventListener('keydown', onEsc));

  function paint(o = get()) {
    for (const { key, unit, input, out } of rows) {
      const v = Math.round(o[key]);
      input.value = v;
      out.textContent = `${v}${unit}`;
      input.style.setProperty('--pct', `${((v - ORBIT[key][0]) / (ORBIT[key][1] - ORBIT[key][0])) * 100}%`);
    }
  }
  function setOpen(v) {
    const back = open && !v && box.contains(document.activeElement);
    open = v;
    box.hidden = !v;
    btn.classList.toggle('vb-main', v);
    btn.setAttribute('aria-expanded', String(v));
    surface.classList.toggle('cam-touch', v);
    if (v) inBox.find((r) => r.el.offsetParent)?.input.focus({ preventScroll: true }); else if (back) btn.focus({ preventScroll: true });
    onOpen(v);
    if (v) box.scrollIntoView({ block: 'nearest' }); // no celular, sobe o que ficaria atrás do painel de baixo
  }

  // ---- arrastar: com o mouse, sempre; com o dedo, só com os ajustes abertos (senão a página não rolaria) ----
  const fingers = new Map();
  let start = null;
  const pair = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, g: Math.atan2(b.y - a.y, b.x - a.x) }; };
  const mark = () => { start = { o: now(), at: fingers.size === 1 ? { ...[...fingers.values()][0] } : pair() }; };
  const down = (e) => {
    if ((e.pointerType !== 'mouse' && !open) || (e.pointerType === 'mouse' && e.button) || fingers.size === 2) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    surface.setPointerCapture(e.pointerId);
    surface.classList.add('cam-drag');
    e.preventDefault();
    mark();
  };
  const move = (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { o, at } = start;
    if (fingers.size === 2) { // dois dedos: afastar é zoom, torcer é rolar
      const { d, g } = pair();
      turn({ ...o, zoom: (o.zoom * d) / at.d, roll: o.roll + ((g - at.g) * 180) / Math.PI });
      return;
    }
    const dx = e.clientX - at.x;
    const dy = e.clientY - at.y;
    if (Math.hypot(dx, dy) < 3 && !raf) return;
    turn(e.shiftKey ? { ...o, roll: o.roll + dx * 0.5 } : { ...o, az: o.az - dx * 0.4, el: o.el + dy * 0.4 });
  };
  const up = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) { mark(); return; }
    surface.classList.remove('cam-drag');
    save();
  };
  surface.classList.add('cam-surface');
  surface.addEventListener('pointerdown', down);
  surface.addEventListener('pointermove', move);
  surface.addEventListener('pointerup', up);
  surface.addEventListener('pointercancel', up);
  paint();
  return { zoom: zoom.el, btn, box, paint, setOpen, setCustom(v) { btnReset.disabled = !v; } };
}
