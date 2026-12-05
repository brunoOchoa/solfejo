// Ocultar/mostrar o braço (Só pauta): no PC a troca de lugar do painel e da pauta é uma transição de tela suave (View Transitions).
// Sem suporte, em tela pequena ou com "reduzir movimento", troca direto.
export function withStaffTransition(go) {
  if (!document.startViewTransition || !matchMedia('(min-width: 961px)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) { go(); return; }
  const root = document.documentElement;
  root.classList.add('vt-staff');
  document.startViewTransition(go).finished.finally(() => root.classList.remove('vt-staff'));
}
