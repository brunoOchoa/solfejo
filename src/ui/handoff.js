// Passagem de uma trilha do Separar para o Escrever (só em memória; é consumida uma vez).
let pending = null;
export const sendToWrite = (p) => { pending = p; };
export const takeForWrite = () => { const p = pending; pending = null; return p; };
