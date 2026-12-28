// Seletores em segmentos (.seg): a pílula colorida desliza até o botão escolhido, como no menu de abas.
// Funciona sozinho: observa a página e cuida de todo seletor da lista abaixo, mesmo quando a tela os refaz.
const KINDS = [ // [caixa, opção marcada, qualquer opção, classe extra da pílula]
  ['.seg', '.seg-btn.active', '.seg-btn', ''],
  ['.tp-modes', ".tp-mode[aria-checked='true']", '.tp-mode', ''],
  ['.sel-pop', '.sel-opt.act', '.sel-opt', ' soft'],
];
const BOXES = KINDS.map((k) => k[0]).join(', ');
const ITEMS = KINDS.map((k) => k[2]).join(', ');
const last = new Map(); // chave do seletor → { x, y, w, h, seg, gone } (a pílula nova parte de onde a antiga parou)
const keyOf = (seg) => seg.getAttribute('aria-label') || seg.dataset.pill || '';

function ensure(seg, on, extra) {
  const a = seg.querySelector(`:scope > ${on}`);
  let pill = seg.querySelector(':scope > .seg-pill');
  if (!a || !a.offsetWidth) { if (pill) pill.style.opacity = '0'; return; }
  const key = keyOf(seg);
  const to = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight };
  const set = (p, r) => {
    p.style.width = `${r.w}px`;
    p.style.height = `${r.h}px`;
    p.style.transform = `translate(${r.x}px, ${r.y}px)`;
  };
  if (!pill) {
    pill = document.createElement('span');
    pill.className = `seg-pill${extra}`;
    pill.setAttribute('aria-hidden', 'true');
    seg.append(pill); // no fim: quem conta os filhos (a lista do select) não se perde
    seg.classList.add('has-pill');
    const from = last.get(key);
    pill.style.transition = 'none';
    // a mesma caixa, ou uma tela que acabou de ser refeita: desliza a partir do lugar antigo; sem histórico, já nasce no lugar
    set(pill, from && (from.seg === seg || performance.now() - from.gone < 2500) ? from : to);
    void pill.offsetWidth;
    pill.style.transition = '';
  }
  pill.style.borderRadius = getComputedStyle(a).borderRadius;
  pill.style.opacity = '1';
  set(pill, to);
  if (key) last.set(key, { ...to, seg, gone: Infinity });
}

let queued = false;
function pass() {
  queued = false;
  const now = performance.now();
  for (const r of last.values()) if (r.gone === Infinity && !r.seg.isConnected) r.gone = now;
  for (const [box, on, item, extra] of KINDS) {
    document.querySelectorAll(box).forEach((seg) => { if (seg.querySelector(`:scope > ${item}`)) ensure(seg, on, extra); });
  }
}
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(pass); } };

export function initSegPill() {
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target.matches?.(ITEMS)) { schedule(); return; } continue; }
      if ([...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && (n.matches?.(`${BOXES}, ${ITEMS}, .seg-pill`) || n.querySelector?.(ITEMS)))) { schedule(); return; }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-checked'] });
  window.addEventListener('resize', schedule);
  document.fonts?.ready.then(schedule);
  schedule();
}
