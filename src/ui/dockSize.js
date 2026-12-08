// Celular: a barra de ação (Começar/Parar) fica fixa acima das abas. Aqui medimos a altura real dela e a do
// braço/gráfico e publicamos em --dock-h / --board-h, para a página reservar esse espaço (nada fica escondido
// atrás da barra) e a pauta caber junto com o braço. Ao começar, a pauta sobe para o topo da tela.
const small = window.matchMedia('(max-width: 760px)');
const root = document.documentElement;

export function initDockSize(view = document.getElementById('view')) {
  if (!view || typeof ResizeObserver === 'undefined') return;
  let dock = null, board = null, wasRunning = false, queued = false;
  const set = (name, el) => root.style.setProperty(name, el && el.isConnected ? `${Math.ceil(el.getBoundingClientRect().height)}px` : '0px');
  const ro = new ResizeObserver(() => { set('--dock-h', dock); set('--board-h', board); });

  const scan = () => {
    queued = false;
    const d = view.querySelector('.inst-side > .live');
    const b = view.querySelector('.staff-card .graph-host');
    if (d !== dock || b !== board) {
      ro.disconnect();
      dock = d; board = b;
      if (dock) ro.observe(dock);
      if (board) ro.observe(board);
      set('--dock-h', dock); set('--board-h', board);
    }
    const running = !!dock?.classList.contains('running');
    if (running && !wasRunning && small.matches) {
      const card = view.querySelector('.staff-card');
      if (card && card.getBoundingClientRect().top > 70) card.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    wasRunning = running;
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(scan); } })
    .observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  scan();
}
