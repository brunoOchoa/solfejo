// Submenus de Praticar (instrumento + área) e de Leitura e solfejo (Leitura | Solfejo): no computador só aparecem quando o mouse está
// sobre a aba do menu (ou sobre o próprio submenu), por cima da tela, sem ocupar espaço. No celular/toque ficam sempre à vista.
// O CSS (psub.css) mostra o submenu quando `body.sub-open`; aqui só se decide quando ligar e desligar essa classe.
const SUB = '.psub-pill, .rd-tool, .psub-list'; // o submenu e a lista de instrumentos (que fica solta no body)
const HOVER = '(hover: hover) and (pointer: fine) and (min-width: 761px)';

// o submenu de cada aba: só vale quando ele já está na tela (na troca de aba, a tela antiga ainda fica ali por um instante)
const OWN = { instrumento: '.psub-pill', leitura: '.rd-tool' };

export function initHoverSub(nav, view, routes = ['instrumento', 'leitura']) {
  const mq = window.matchMedia(HOVER);
  let timer = 0;
  const set = (on) => document.body.classList.toggle('sub-open', on);
  // fica aberto enquanto a lista de instrumentos está aberta ou o foco do teclado está no submenu
  const busy = () => !!document.querySelector('.psub-list:not(.out)') || !!view.querySelector('.psub-pill:has(:focus-visible), .rd-tool:has(:focus-visible)');
  const open = () => { clearTimeout(timer); if (mq.matches) set(true); };
  // o submenu abre centralizado sob a aba que o chamou (e nunca sai da tela)
  const anchor = (a) => {
    const r = a.getBoundingClientRect();
    const sub = view.querySelector('.psub-pill, .rd-tool');
    const half = (sub?.offsetWidth ?? 0) / 2 + 8;
    const x = Math.max(half, Math.min(window.innerWidth - half, r.left + r.width / 2));
    document.body.style.setProperty('--sub-x', `${Math.round(x)}px`);
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => (busy() ? later() : set(false)), 300);
  };
  // o submenu pertence à tela aberta: só a aba ATIVA o chama (passar o mouse em outra aba não mostra o submenu da tela atual)
  const links = [...nav.querySelectorAll('a')].filter((a) => routes.includes(a.dataset.route));
  const mine = (a) => a.classList.contains('active') && !!view.querySelector(OWN[a.dataset.route]);
  links.forEach((a) => {
    a.addEventListener('mouseenter', () => { if (mine(a)) { anchor(a); open(); } });
    a.addEventListener('mouseleave', later);
    a.addEventListener('focus', () => { if (mine(a) && a.matches(':focus-visible')) { anchor(a); open(); } });
    a.addEventListener('blur', later);
  });
  // clicou noutra aba com o mouse sobre ela: o submenu antigo some na hora (ele pertence à tela que está saindo) e o da tela nova
  // só aparece quando ela monta (senão apareceria o submenu errado, sob a aba nova, antes do certo)
  const refresh = () => { const a = links.find((x) => mine(x) && x.matches(':hover')); if (a) { anchor(a); open(); } };
  new MutationObserver(() => { clearTimeout(timer); set(false); refresh(); }).observe(nav, { attributes: true, attributeFilter: ['class'], subtree: true });
  new MutationObserver(refresh).observe(view, { childList: true });
  document.addEventListener('mouseover', (e) => { if (e.target.closest?.(SUB)) open(); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest?.(SUB) && !e.relatedTarget?.closest?.(SUB)) later(); });
  document.addEventListener('focusin', (e) => { if (e.target.closest?.(SUB) && e.target.matches(':focus-visible')) open(); });
  document.addEventListener('focusout', (e) => { if (e.target.closest?.(SUB)) later(); });
  mq.addEventListener?.('change', () => set(false));
}
