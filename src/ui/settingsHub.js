// Ponte entre o botão "Ajustes" do cabeçalho (ao lado do tema) e a gaveta de ajustes da tela aberta.
// Cada tela registra seu botão de ajustes ao montar; ele é escondido na tela e passa a ser acionado pelo cabeçalho.
let opener = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(!!opener));

/** A tela registra seu botão de ajustes: ele some da tela e o cabeçalho passa a abri-lo. */
export function useHeaderSettings(btn) {
  btn.style.display = 'none';
  opener = () => btn.click();
  emit();
}
/** Chamado ao trocar de tela. */
export function clearHeaderSettings() { opener = null; emit(); }
export function openHeaderSettings() { opener?.(); }
export function onHeaderSettings(f) { subs.add(f); f(!!opener); }
