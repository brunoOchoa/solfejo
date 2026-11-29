// Seletores em segmentos (.seg): a pílula colorida desliza até o botão escolhido, como no menu de abas.
// Funciona sozinho: observa a página e cuida de todo .seg com botões .seg-btn, mesmo quando a tela os refaz.
const last = new Map(); // chave do seletor → { x, y, w, h, t } (a pílula nova parte de onde a antiga parou)
const keyOf = (seg) => seg.getAttribute('aria-label') || seg.dataset.pill || '';

function ensure(seg) {
  const a = seg.querySelector(':scope > .seg-btn.active');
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
    pill.className = 'seg-pill';
    pill.setAttribute('aria-hidden', 'true');
    seg.prepend(pill);
    seg.classList.add('has-pill');
    const from = last.get(key);
    pill.style.transition = 'none';
    set(pill, from && performance.now() - from.t < 2500 ? from : to); // sem histórico: já nasce no lugar
    void pill.offsetWidth;
    pill.style.transition = '';
  }
  pill.style.borderRadius = getComputedStyle(a).borderRadius;
  pill.style.opacity = '1';
  set(pill, to);
  if (key) last.set(key, { ...to, t: performance.now() });
}

let queued = false;
function pass() {
  queued = false;
  document.querySelectorAll('.seg').forEach((seg) => { if (seg.querySelector(':scope > .seg-btn')) ensure(seg); });
}
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(pass); } };

export function initSegPill() {
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target.classList?.contains('seg-btn')) { schedule(); return; } continue; }
      if ([...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 && (n.matches?.('.seg, .seg-btn, .seg-pill') || n.querySelector?.('.seg-btn')))) { schedule(); return; }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', schedule);
  document.fonts?.ready.then(schedule);
  schedule();
}
