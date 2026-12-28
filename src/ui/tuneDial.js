// Mostrador do afinador: arco de −50 a +50 cents com ponteiro. Zero no alto; à esquerda está grave, à direita aguda.
// As cores vêm do estado do cartão (--c em tuner.css); aqui só entram os ângulos.
const reduceMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, at = {}, text = null) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(at).forEach(([k, v]) => e.setAttribute(k, v));
  if (text != null) e.textContent = text;
  return e;
};
const [CX, CY, R] = [160, 146, 116];
const STEP = 1.36; // graus por cent
const END = 78; // onde o ponteiro para quando passa de 50

/** cents → graus do ponteiro (0 = em pé); passou de ±50, encosta no fim do arco */
export const dialAngle = (cents) => (Math.abs(cents) <= 50 ? cents * STEP : Math.sign(cents) * Math.min(END, 50 * STEP + (Math.abs(cents) - 50) * 0.5));
const at = (deg, r) => { const a = (deg * Math.PI) / 180; return [CX + r * Math.sin(a), CY - r * Math.cos(a)]; };
const xy = (deg, r) => at(deg, r).map((v) => v.toFixed(2)).join(' ');
const arc = (a, b, r = R) => `M${xy(Math.min(a, b), r)}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} 1 ${xy(Math.max(a, b), r)}`;

export function createTuneDial() {
  const zone = sv('path', { class: 'td-zone' });
  const off = sv('path', { class: 'td-off' }); // da zona afinada até o ponteiro: quanto falta
  const needle = sv('path', { class: 'td-needle', d: `M${CX - 2.6} ${CY}L${CX - 0.9} ${CY - R + 13}H${CX + 0.9}L${CX + 2.6} ${CY}Z` });
  const text = sv('text', { class: 'td-hz', x: CX, y: CY + 22, 'text-anchor': 'middle' });
  const el = sv('svg', { class: 'tn-dial', viewBox: '20 4 280 168', role: 'img', 'aria-label': 'Medidor de afinação, de −50 a +50 cents' });
  const ticks = [];
  for (let c = -50; c <= 50; c += 5) {
    const big = c % 25 === 0;
    if (!c || (!big && c % 10)) continue;
    const a = dialAngle(c);
    ticks.push(sv('path', { class: big ? 'td-tick big' : 'td-tick', d: `M${xy(a, R - (big ? 11 : 3))}L${xy(a, R + (big ? 11 : 3))}` }));
    if (big) { const [x, y] = at(a, R + 22); ticks.push(sv('text', { class: 'td-num', x: x.toFixed(1), y: (y + 4).toFixed(1), 'text-anchor': 'middle' }, c > 0 ? `+${c}` : `−${-c}`)); }
  }
  el.append(
    sv('path', { class: 'td-track', d: arc(-90, 90) }), off, zone, ...ticks,
    sv('path', { class: 'td-zero', d: `M${xy(0, R - 12)}L${xy(0, R + 12)}` }),
    sv('text', { class: 'td-num zero', x: CX, y: CY - R - 17, 'text-anchor': 'middle' }, '0'),
    sv('text', { class: 'td-side', x: CX - 60, y: CY + 2, 'text-anchor': 'middle' }, '♭ grave'),
    sv('text', { class: 'td-side', x: CX + 60, y: CY + 2, 'text-anchor': 'middle' }, 'aguda ♯'),
    needle, text, sv('circle', { class: 'td-hub', cx: CX, cy: CY, r: 6.5 }),
  );

  // ponteiro com peso: vai até a leitura sem estalo; ponteiro e faixa colorida andam juntos
  let want = 0;
  let now = 0;
  let lit = false;
  let edge = 0; // graus onde termina a zona afinada
  let raf = 0;
  let before = 0;
  function paint() {
    needle.setAttribute('transform', `rotate(${now.toFixed(2)} ${CX} ${CY})`);
    off.setAttribute('d', lit && Math.abs(now) > edge ? arc(Math.sign(now) * edge, now) : '');
  }
  function step(t) {
    const dt = Math.min(60, t - before);
    before = t;
    now += (want - now) * (1 - Math.exp(-dt / 70));
    if (Math.abs(want - now) < 0.05) now = want;
    paint();
    raf = now === want ? 0 : requestAnimationFrame(step);
  }
  paint();
  return {
    el,
    /** cents (null = sem som: o ponteiro volta ao zero e a faixa apaga) e o texto embaixo do eixo */
    set(cents, label = '') {
      want = cents == null ? 0 : dialAngle(cents);
      lit = cents != null;
      text.textContent = label;
      if (reduceMotion()) { now = want; paint(); return; }
      if (!raf) { before = performance.now(); raf = requestAnimationFrame(step); }
    },
    setTol(tol) { edge = dialAngle(tol); zone.setAttribute('d', arc(-edge, edge)); paint(); },
    destroy() { cancelAnimationFrame(raf); },
  };
}
