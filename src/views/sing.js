import { h } from '../dom.js';
import { setMicLabel, toolTabs } from '../ui/stage.js';
import { Mic } from '../music/mic.js';
import { PitchSmoother, SMOOTHING } from '../music/smooth.js';
import { createPitchGraph } from '../ui/pitchGraph.js';
import { load, save } from '../storage.js';
import { SING_DEFAULTS } from './singShared.js';
import { mountMelodyMode } from './singMelody.js';
import { mountNoteMode } from './singNote.js';

const MODES = {
  melody: { label: 'Melodia', mount: mountMelodyMode },
  note: { label: 'Nota única', mount: mountNoteMode },
};

export function mountSing(root, tools) {
  const cfg = load('cfg.sing', SING_DEFAULTS);
  const persist = () => save('cfg.sing', cfg);
  const graph = createPitchGraph({ height: 150 });
  const smoother = new PitchSmoother(SMOOTHING[cfg.smooth] || SMOOTHING.soft);
  const listeners = new Set();
  let unmountMode = null;

  const mic = new Mic((frame) => {
    const sm = smoother.update(frame);
    graph.push(sm);
    listeners.forEach((fn) => fn(frame, sm));
  });

  async function ensureMic() {
    if (!mic.active) {
      try {
        await mic.start();
        graph.setMessage('');
      } catch (err) {
        graph.setMessage(err.name === 'NotSupportedError'
          ? 'Este navegador não permite microfone (use HTTPS ou localhost).'
          : 'Microfone bloqueado. Permita o acesso no ícone de cadeado da barra de endereço e tente de novo.');
        drawMicButton();
        return false;
      }
    }
    drawMicButton();
    return true;
  }

  const btnMic = h('button', { class: 'btn', onclick: async () => {
    if (mic.active) {
      mic.stop();
      smoother.reset();
      graph.reset();
      graph.setMessage('');
      drawMicButton();
    } else {
      await ensureMic();
    }
  } });
  function drawMicButton() {
    setMicLabel(btnMic, mic.active);
  }

  // as abas do solfejo (Melodia ou Nota única) são a primeira opção da coluna; cada modo monta o próprio palco com elas
  const tabs = toolTabs(Object.entries(MODES).map(([id, m]) => [id, m.label]), () => cfg.mode, (id) => setMode(id), 'Exercício de solfejo');

  const ctx = {
    cfg, persist, graph, ensureMic, tools, tabs, btnMic,
    setSmoothing(level) {
      cfg.smooth = level;
      persist();
      smoother.configure(SMOOTHING[level]);
    },
    resetPitch() {
      smoother.reset();
      graph.reset();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  function setMode(id) {
    if (unmountMode) unmountMode();
    root.replaceChildren();
    cfg.mode = id;
    persist();
    tabs.paint();
    graph.reset();
    unmountMode = MODES[id].mount(root, ctx);
  }

  drawMicButton();
  graph.setMessage('Use fones de ouvido para a nota de referência e o metrônomo não entrarem no microfone.');
  setMode(MODES[cfg.mode] ? cfg.mode : 'melody');

  return () => {
    if (unmountMode) unmountMode();
    mic.stop();
    graph.destroy();
  };
}
