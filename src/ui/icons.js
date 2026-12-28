// Ícones próprios (traço de 1,8 px, 24×24). Devolvem texto SVG; a cor vem de currentColor.
const P = {
  notas: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  ritmo: '<path d="M8.5 21h7l2-16h-11z"/><path d="M12 15.5 16 6"/><circle cx="12" cy="15.5" r=".6"/>',
  cantar: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>',
  praticar: '<rect x="3" y="5" width="18" height="14" rx="2.2"/><path d="M9 5v14M15 5v14"/><path d="M7 5v7h4V5M13 5v7h4V5" fill="currentColor" stroke="none" opacity=".85"/>',
  afinar: '<path d="M4 17a8 8 0 0 1 16 0"/><path d="m12 17 4-6"/><circle cx="12" cy="17" r="1.2"/><path d="M7 9.5 8 11M17 9.5 16 11M12 6.5V8"/>',
  progresso: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  paleta: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-1-1.5-1-2.7 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.1" fill="currentColor"/><circle cx="10" cy="7.2" r="1.1" fill="currentColor"/><circle cx="14.5" cy="7.2" r="1.1" fill="currentColor"/>',
  ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  pauta: '<path d="M3 7h18M3 10.5h18M3 14h18M3 17.5h18"/><ellipse cx="14.5" cy="12.2" rx="2.3" ry="1.7" fill="currentColor" stroke="none"/>',
  recolher: '<path d="m6 11 6-6 6 6M6 18l6-6 6 6"/>',
  recolherMin: '<path d="m6 14 6-6 6 6"/><path d="M6 19h12"/>',
  fechaColuna: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15M16.5 9.5 14 12l2.5 2.5"/>',
  abreColuna: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15M14 9.5l2.5 2.5-2.5 2.5"/>',
  expandir: '<path d="m6 9 6 6 6-6"/>',
  foco: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  lua: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.7 6.7 0 0 0 20 14.5z"/>',
  auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity=".85"/>',
  somOn: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  somOff: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  separar: '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  escrever: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/><path d="M13 20h7"/>',
  chama: '<path d="M12 3c.5 3.2 4.5 5 4.5 10a4.5 4.5 0 0 1-9 0c0-2 1-3 2-4 .2 1.2.8 2 1.5 2.3C10.5 8.5 11 5.5 12 3z"/>',
  angulo: '<ellipse cx="12" cy="12" rx="9" ry="3.8"/><ellipse cx="12" cy="12" rx="3.8" ry="9"/>',
  arco: '<path d="M4 20 20 4M7 21 21 7M4 20l3 1M20 4l1 3"/>',
  arcoInteiro: '<path d="M3 9.5c6 2 12 2 18 0M3 14h18M3 9.5V14M21 9.5V14"/>',
  sinais: '<path d="M3 17V7h6v10M13 7l4 10 4-10"/>',
  voltar: '<path d="M5 12a7 7 0 1 0 2.2-5.1L5 9"/><path d="M5 4.5V9h4.5"/>',
  certo: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  // instrumentos
  teclado: '<rect x="2.5" y="5" width="19" height="14" rx="2.4"/><path d="M8.8 12.5V19M15.2 12.5V19"/><path d="M6.9 5h3.8v7.2a.8.8 0 0 1-.8.8H7.7a.8.8 0 0 1-.8-.8zM13.3 5h3.8v7.2a.8.8 0 0 1-.8.8h-2.2a.8.8 0 0 1-.8-.8z" fill="currentColor" stroke="none"/>',
  violino: '<g transform="rotate(38 12 12)"><path d="M9.6 9.4c-2.6 0-4.2 1.1-4.2 2.9 0 1.2 1 1.6 1 2.6 0 1.1-2 1.6-2 4 0 2.4 2 3.7 5.2 3.7s5.2-1.3 5.2-3.7c0-2.4-2-2.9-2-4 0-1 1-1.4 1-2.6 0-1.8-1.6-2.9-4.2-2.9z" fill="currentColor" fill-opacity=".22"/><path d="M9.6 16V.6M7.5 2.6h4.2M8.2 18.9H11"/><path d="M17.6 3v16.6" stroke-width="1.6"/></g>',
  violao: '<g transform="rotate(42 12 12)"><path d="M12 9.2c-2.7 0-4.3 1.2-4.3 3 0 1.3.5 1.8.1 2.8-.4.9-1.7 1.6-1.7 3.8 0 2.6 2.4 4.4 5.9 4.4s5.9-1.8 5.9-4.4c0-2.2-1.3-2.9-1.7-3.8-.4-1 .1-1.5.1-2.8 0-1.8-1.6-3-4.3-3z" fill="currentColor" fill-opacity=".22"/><circle cx="12" cy="15.4" r="1.9"/><path d="M12 13.4V2.8M9.6 20h4.8"/><path d="M10.2-1.2h3.6v4.2h-3.6z" fill="currentColor"/></g>',
  // transporte e ações
  tocar: '<path d="M7.5 5.2v13.6a.9.9 0 0 0 1.4.8l10-6.8a.9.9 0 0 0 0-1.6l-10-6.8a.9.9 0 0 0-1.4.8z" fill="currentColor" stroke="none"/>',
  parar: '<rect x="6" y="6" width="12" height="12" rx="2.6" fill="currentColor" stroke="none"/>',
  pausa: '<path d="M8.5 6v12M15.5 6v12" stroke-width="3.6"/>',
  gravar: '<circle cx="12" cy="12" r="6.5" fill="currentColor" stroke="none"/>',
  pular: '<path d="M5.5 6v12l8.5-6z" fill="currentColor"/><path d="M18 6v12" stroke-width="2.4"/>',
  antes: '<path d="m14.5 6-6 6 6 6"/>',
  depois: '<path d="m9.5 6 6 6-6 6"/>',
  novo: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9"/><path d="M19.5 4.2V9h-4.8"/>',
  repetir: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3M20 13v1.500a3.5 3.5 0 0 1-3.5 3.500H5M8 21l-3-3 3-3"/>',
  toque: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 3.500a8.5 8.5 0 0 1 8.5 8.500M12 20.500A8.5 8.5 0 0 1 3.5 12"/>',
  tesoura: '<circle cx="6.5" cy="6.5" r="2.5"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="M8.6 8 20 17.500M8.6 16 20 6.5"/>',
  alvo: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  relogio: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 2.500h5"/>',
  copiar: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.500V6.500A2.5 2.5 0 0 0 13 4H6.500A2.5 2.5 0 0 0 4 6.500V13a2.5 2.5 0 0 0 2.5 2.500h2"/>',
  tela: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M11 18.500h2"/>',
  olho: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  lixo: '<path d="M4.5 7h15M9.5 7V4.500h5V7M6.5 7l.8 12.500h9.400L17.5 7M10 11v5M14 11v5"/>',
  guardar: '<path d="M12 4v10.500M7.5 10.500l4.5 4.5 4.5-4.500M4.5 19.500h15"/>',
  fechar: '<path d="m6 6 12 12M18 6 6 18"/>',
  espera: '<path d="M7 3.500h10M7 20.500h10M8 3.500c0 5 8 5 8 8.500s-8 3.5-8 8.500M16 3.500c0 5-8 5-8 8.500s8 3.5 8 8.5"/>',
  raio: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
};

/** icon('notas') → '<svg …>…</svg>' */
export function icon(name, size = '1em') {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

// Símbolo escrito no texto dos botões e títulos → ícone do app. Emoji muda de desenho em cada aparelho e some em alguns temas; estes usam a cor do texto.
const SYMBOL = {
  '🎹': 'teclado', '🎻': 'violino', '🎸': 'violao', '🎤': 'cantar', '🔊': 'somOn', '🔉': 'somOn', '🔈': 'somOn', '🔇': 'somOff',
  '▶': 'tocar', '■': 'parar', '❚❚': 'pausa', '●': 'gravar', '⏭': 'pular', '◀': 'antes', '▸': 'depois', '↻': 'novo', '↺': 'voltar', '🔁': 'repetir',
  '📚': 'separar', '🎼': 'notas', '🎵': 'notas', '🥁': 'ritmo', '👆': 'toque', '✂': 'tesoura', '🎯': 'alvo', '⏱': 'relogio', '🎚': 'ajustes', '⚙': 'ajustes',
  '📋': 'copiar', '📱': 'tela', '👁': 'olho', '🗑': 'lixo', '💾': 'guardar', '⬇': 'guardar', '✏': 'escrever', '✍': 'escrever', '✕': 'fechar', '✓': 'certo', '⏳': 'espera', '⛶': 'foco',
};
const LEAD = new RegExp(`^(${Object.keys(SYMBOL).join('|')})\\uFE0F?(?=\\s|$)`, 'u');

/** 'símbolo texto' → [<span com o ícone>, ' texto']; texto sem símbolo conhecido volta como está. */
export function withIcon(text) {
  const m = LEAD.exec(text);
  if (!m) return [text];
  const el = document.createElement('span');
  el.className = 'sym';
  el.innerHTML = icon(SYMBOL[m[1]], '1.25em');
  return [el, text.slice(m[0].length)].filter(Boolean);
}
