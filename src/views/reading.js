// Leitura e solfejo: leitura de notas na pauta e solfejo cantado (melodia e nota única) numa aba só, como no estudo tradicional.
// Cada ferramenta guarda o próprio volume e a própria configuração; a escolha fica lembrada.
import { h } from '../dom.js';
import { toolTabs } from '../ui/stage.js';
import { load, save } from '../storage.js';
import { setAudioTab } from '../music/audio.js';
import { setSfxRoute } from '../ui/sfx.js';
import { swap, movers } from '../ui/motion.js';

const TOOLS = [['read', 'Leitura'], ['sing', 'Solfejo']];
const VIEWS = {
  read: { audioTab: 'notas', load: () => import('./notes.js').then((m) => m.mountNotes) },
  sing: { audioTab: 'cantar', load: () => import('./sing.js').then((m) => m.mountSing) },
};

/** Abre a aba já em uma das ferramentas (usado pelos endereços antigos #/notas e #/cantar). */
export const openReadingTool = (tool) => save('pref.readingTool', tool === 'sing' ? 'sing' : 'read');

export function mountReading(root) {
  let tool = load('pref.readingTool', 'read') === 'sing' ? 'sing' : 'read';
  const seg = toolTabs(TOOLS, () => tool, (id) => { tool = id; save('pref.readingTool', tool); show(); }, 'Leitura ou solfejo');
  const body = h('div', { class: 'rd-body' });
  root.append(body);
  let off = null;
  let token = 0;
  let shown = null;

  async function show() {
    const my = ++token;
    const dir = shown ? Math.sign(TOOLS.findIndex(([id]) => id === tool) - TOOLS.findIndex(([id]) => id === shown)) : 0;
    seg.paint();
    const change = async () => {
      off?.();
      off = null;
      body.replaceChildren();
      const v = VIEWS[tool];
      setAudioTab(v.audioTab); // volumes e sons de cada ferramenta continuam separados
      setSfxRoute(v.audioTab);
      const mount = await v.load();
      if (my === token) off = mount(body, seg);
    };
    const first = !shown;
    shown = tool;
    if (first) await change();
    else await swap(body, dir, change, () => movers(body));
  }
  show();
  return () => { token += 1; off?.(); };
}
