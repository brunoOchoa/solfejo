// Braço do violino em vista horizontal: mostra a nota-alvo (ou a escala inteira) com a digitação sugerida
// e um cursor ao vivo que anda pela corda conforme a altura que você toca. Mesma interface do gráfico de
// afinação (pitchGraph), para poder trocar um pelo outro.
import { h } from '../dom.js';
import { pitchClassName } from '../music/theory.js';
import { VIOLIN_STRINGS, placeNote, stringFraction } from '../music/fingering.js';
import { sv, createViolinScene, mixView, orbitView, VIOLIN_VIEWS } from './violin3d.js';

const X0 = 60; // pestana
const X1 = 640; // fim do braço (a corda continua até o cavalete, fora do desenho)
const VX0 = 12; // o desenho começa logo antes dos nomes das cordas (sem margem vazia à esquerda)
const VY0 = 44; // ... e é cortado rente ao braço, para ficar centralizado na vertical
const VH = 226;
const K = 800; // comprimento (em px) da corda inteira: a posição de cada nota vem da razão de frequências
const NUT_Y = [190, 164, 138, 112]; // Sol, Ré, Lá, Mi na pestana (26 px entre cordas: cabem os círculos dos dedos)
const BR_Y = [232, 180, 128, 76]; // ... e no fim do braço
const xOf = (cents) => X0 + K * stringFraction(cents);
const yAt = (si, x) => NUT_Y[si] + (BR_Y[si] - NUT_Y[si]) * ((x - X0) / (X1 - X0));
const FINGER_DOTS = [2, 4, 5, 7]; // semitons onde costumam ficar os dedos na 1ª posição

/** midi (pode ser fracionário) → { x, y, string, finger } na posição pedida, ou null se estiver abaixo do Sol grave. flat: escrita com bemol. */
function spot(midi, position, flat = false) {
  const pl = placeNote(midi, position, { flat });
  if (!pl) return null;
  const cents = (midi - VIOLIN_STRINGS.midis[pl.string]) * 100;
  const x = xOf(Math.max(0, cents));
  return {
    x, y: yAt(pl.string, x), string: pl.string, finger: pl.finger,
  };
}

const COLOR = { ok: 'var(--ok)', err: 'var(--err)', warn: 'var(--warn)', muted: 'var(--muted)' };

/** O violino. Outro instrumento de corda traz o seu `kit`: cenário (scene), câmera de cada visão (view) e onde fica cada nota (place). */
const VIOLIN = {
  label: 'Braço do violino com a nota-alvo e o ponto onde você está tocando',
  scene: createViolinScene,
  view: (name) => VIOLIN_VIEWS[name] ?? VIOLIN_VIEWS.above,
  scale: (scene, k) => scene.marker * k, // tamanho das marcas
  onScene() {}, // o cenário mudou de câmera ou de tamanho
};

export function createFingerboard({ position = '1', kit = VIOLIN } = {}) {
  let cfg = { tolCents: 25, nearest: false, position };
  let targets = [];
  let markers = [];
  let nextMidi = null;
  let names = new Map(); // nome de cada nota como está na pauta (MIDI → nome); sem isso valeria sempre o nome com sustenido
  const nameOf = (m) => names.get(Math.round(m)) ?? pitchClassName(m);
  const spotOf = (m) => { // o dedo segue a grafia da pauta (Mi♭ = 4º dedo, Ré♯ = 3º)
    if (kit.place) {
      const at = scene && kit.place(m);
      return at ? { ...at, cents: at.fret, ...scene.place(at.string, at.fret) } : null;
    }
    const sp = spot(m, cfg.position, nameOf(m).includes('♭'));
    if (!sp || !scene) return sp;
    const cents = (m - VIOLIN_STRINGS.midis[sp.string]) * 100;
    return { ...sp, cents, ...scene.place(sp.string, cents) };
  };
  let scale = []; // notas da escala mostradas no braço o tempo todo (guiado e metrônomo)
  let liveAct = [];
  let scaleNow = new Set(); // notas que já têm nome desenhado (escala ou fantasmas)
  let hotNow = new Set(); // nota(s) da vez: o nome dela ganha destaque
  let liveNxt = null;
  let last = null;
  let sig = '';

  const noteEl = h('div', { class: 'pg-note', text: '—' });
  const centsEl = h('div', { class: 'pg-cents', text: 'sem som detectado' });
  const msg = h('p', { class: 'hint pg-msg' });

  const svg = sv('svg', {
    viewBox: `${VX0} ${VY0} ${520 - VX0} ${VH}`, class: 'fb-svg', role: 'img', 'aria-label': kit.label,
  });
  const base = sv('svg', { class: 'fb-base', 'aria-hidden': 'true' }); // o violino em 3D fica parado numa camada própria: só o arco e as notas são redesenhados
  base.style.display = 'none';
  const el = h('div', { class: 'pgraph fb' }, h('div', { class: 'pg-readout' }, noteEl, centsEl), h('div', { class: 'fb-stack' }, base, svg), msg);

  // ---- camada fixa: braço, cordas, marcas ----
  const flat = sv('g');
  svg.append(flat);
  flat.append(
    sv('polygon', { points: '60,92 640,50 640,258 60,208', class: 'fb-board' }),
    sv('rect', { x: 52, y: 88, width: 8, height: 124, rx: 2, class: 'fb-nut' }),
  );
  for (let s = 1; s <= 22; s++) {
    const x = xOf(s * 100);
    const dots = [0, 1, 2, 3].map((i) => {
      const big = FINGER_DOTS.includes(s);
      return sv('circle', { cx: x, cy: yAt(i, x), r: big ? 3 : 1.6, class: big ? 'fb-tick big' : 'fb-tick' });
    });
    flat.append(...dots);
  }
  VIOLIN_STRINGS.names.forEach((name, i) => {
    flat.append(
      sv('line', {
        x1: X0, y1: NUT_Y[i], x2: X1, y2: BR_Y[i], class: 'fb-string', 'stroke-width': 1 + (3 - i) * 0.25,
      }),
      sv('text', { x: 28, y: NUT_Y[i] + 4, class: 'fb-name', 'text-anchor': 'middle' }, name),
    );
  });
  flat.append(sv('text', { x: 56, y: 232, class: 'fb-cap', 'text-anchor': 'middle' }, 'pestana'));
  const capEnd = sv('text', { x: 440, y: 262, class: 'fb-cap', 'text-anchor': 'end' }, 'rumo ao cavalete →');
  flat.append(capEnd);

  let scene = null; // violino em 3D no lugar do braço plano (setView)
  let camera = null; // câmera de agora (no meio da troca, uma intermediária)
  let camRaf = 0;
  let zoom = 1; // marcas maiores quando o desenho 3D fica pequeno na tela
  let bowOn = false;
  // arco: `aimed` é onde ele deve estar; quando o pedido salta (começar, parar, repetir trecho, nota do guiado),
  // a diferença some aos poucos, para o braço ir até lá em vez de o arco reaparecer noutro lugar
  let aimed = null;
  let shown = null;
  let gap = null; // { off, t0, ms }
  let bowRaf = 0;
  let follow = null; // quem mais acompanha o arco (faixa do arco inteiro, nome da corda)
  const BOW_KEYS = ['pos', 'string', 'lo', 'hi', 'dir', 'lift'];
  function paintBow() {
    cancelAnimationFrame(bowRaf);
    if (!aimed) return;
    const t = gap ? Math.min(1, (performance.now() - gap.t0) / gap.ms) : 1;
    const left = 1 - t * t * (3 - 2 * t);
    shown = { ...aimed };
    if (t < 1) {
      BOW_KEYS.forEach((k) => { shown[k] += gap.off[k] * left; });
      shown.lift = Math.max(shown.lift, Math.min(1, Math.abs(gap.off.pos) * 2.5) * Math.sin(Math.PI * t));
      bowRaf = requestAnimationFrame(paintBow);
    } else gap = null;
    scene?.setBow?.(shown);
    follow?.(shown);
  }

  const layer = sv('g');
  const cursor = sv('g', { class: 'fb-cursor' });
  // nota ouvida: um aro em volta da nota certa (o número do dedo continua à vista) ou, fora dela, uma bola com o nome do que soou
  const heard = sv('text', { y: 3.5, class: 'fb-cname', 'text-anchor': 'middle' });
  cursor.append(
    sv('circle', { r: 18, class: 'fb-chalo-edge' }), sv('circle', { r: 18, class: 'fb-chalo' }),
    sv('circle', { r: 13, class: 'fb-cball' }), heard,
  );
  cursor.style.opacity = '0';
  svg.append(layer, cursor);

  // ---- camada dinâmica: escala fantasma, alvo, próxima, notas tocadas ----
  /** no 3D o nome fica fora do braço, alinhado com o dedo */
  const placeName = (g, sp) => {
    const n = scene.nameSpot(sp.string, sp.cents);
    const side = Math.abs(n.ux) > 0.75;
    // folga até o meio da linha do texto: depois da borda do braço e também depois do círculo, que nas cordas de fora passa da borda
    const edge = (n.x * n.ux + n.y * n.uy) / zoom;
    const far = Math.max(side ? 7 : 13, (side ? 20 : 25) - edge);
    g.outer.setAttribute('x', (n.x / zoom + n.ux * far).toFixed(1));
    g.outer.setAttribute('y', (n.y / zoom + n.uy * far + 4.5).toFixed(1));
    g.outer.setAttribute('text-anchor', side ? (n.ux > 0 ? 'start' : 'end') : 'middle');
  };
  const ghost = (midi, { cls, label = true, r = 9 }) => {
    const sp = spotOf(midi);
    if (!sp) return;
    const g = sv('g', { class: cls, transform: `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)}) scale(${zoom.toFixed(2)})` });
    g.spot = midi;
    const key = Math.round(midi);
    g.append(sv('circle', { r, class: 'fb-gc' }), sv('text', { y: 4, class: 'fb-finger', 'text-anchor': 'middle' }, sp.finger));
    // o nome aparece uma vez só: não na corda solta (o nome da corda está à esquerda) e não repetido no alvo/próxima, que ficam sobre a escala
    const dup = !cls.includes('fb-ghost') && scaleNow.has(key);
    const target = cls.includes('fb-target');
    const hot = hotNow.has(key) && (scene ? target : cls.includes('fb-ghost'));
    // no 3D as cordas ficam juntas: só a nota da vez leva nome, e por cima de tudo
    if (label && sp.finger !== 0 && (scene ? target : !dup)) {
      // o círculo do alvo pulsa (cresce ~16%) e tem contorno grosso: o nome sobe mais, para ficar acima dele e não coberto
      const gap = cls.includes('fb-target') ? Math.ceil(r * 0.2) + 9 : cls.includes('fb-next') ? 8 : 5;
      const name = sv('text', { y: -r - gap, 'text-anchor': 'middle', class: `fb-note${hot ? ' hot' : ''}` }, nameOf(midi));
      if (scene) { g.outer = name; placeName(g, sp); }
      g.append(name);
    }
    layer.append(g);
    return g;
  };

  function activeTargets(now) {
    if (cfg.nearest) return { all: [...new Set(targets.map((t) => Math.round(t.midi)))], act: [], nxt: null };
    const act = targets.filter((t) => now >= t.t0 && now < t.t1);
    const nxt = targets.filter((t) => t.t0 > now).sort((a, b) => a.t0 - b.t0)[0] || null;
    return { all: [], act, nxt };
  }

  let vbW = 520;
  function fit(midis) {
    if (scene) return; // no 3D o enquadramento é fixo
    let maxX = 0;
    midis.forEach((m) => { const sp = spotOf(m); if (sp) maxX = Math.max(maxX, sp.x); });
    const want = Math.max(520, Math.min(680, maxX + 90));
    if (want > vbW) {
      vbW = want;
      svg.setAttribute('viewBox', `${VX0} ${VY0} ${vbW - VX0} ${VH}`);
      capEnd.setAttribute('x', vbW - 20);
    }
  }

  function render() {
    const now = performance.now();
    const { all, act, nxt: timedNext } = activeTargets(now);
    const nxt = timedNext ?? (!cfg.nearest && nextMidi != null ? { midi: nextMidi, t0: Infinity } : null); // sem relógio (guiado, ouvir), quem chama diz qual é a próxima
    const scaleSet = cfg.nearest ? [] : [...new Set(scale.map((m) => Math.round(m)))];
    const key = JSON.stringify([cfg.position, cfg.nearest, all, scaleSet, act.map((t) => [t.midi, t.grade, Number.isFinite(t.t0)]), nxt?.midi, nextMidi, markers.map((m) => [m.t, m.midi, m.color, m.extra])]);
    if (key !== sig) {
      sig = key;
      scaleNow = new Set([...scaleSet, ...all]);
      hotNow = new Set(act.map((t) => Math.round(t.midi)));
      fit([...all, ...scaleSet, ...act.map((t) => t.midi), nxt?.midi, ...markers.map((m) => m.midi)].filter((m) => m != null));
      layer.replaceChildren();
      markers.forEach((mk) => {
        const sp = spotOf(mk.midi);
        if (!sp) return;
        const c = sv('circle', {
          cx: sp.x, cy: sp.y, r: mk.extra ? 3.5 : 5, class: 'fb-mark', opacity: mk.extra ? 0.6 : 0.9,
        });
        c.style.fill = COLOR[mk.color] || mk.color;
        layer.prepend(c);
      });
      all.forEach((m) => ghost(m, { cls: `fb-ghost${nextMidi != null && Math.round(nextMidi) === m ? ' next' : ''}` }));
      scaleSet.forEach((m) => ghost(m, { cls: 'fb-ghost fb-scale', r: 8.5 }));
      liveNxt = nxt && !act.some((t) => t.midi === nxt.midi) ? ghost(nxt.midi, { cls: `fb-next${Number.isFinite(nxt.t0) ? ' timed' : ''}`, r: 11.5 }) : null;
      liveAct = act.map((t) => ghost(t.midi, { cls: `fb-target${t.grade ? ' done' : ''}${Number.isFinite(t.t0) ? ' timed' : ''}`, r: 13 }));
    }
    // cor e pulso da nota conforme o tempo: a próxima esquenta até a hora de tocar; a atual vai de verde (agora!) a âmbar (atrasando)
    if (liveNxt && nxt && Number.isFinite(nxt.t0)) liveNxt.style.setProperty('--u', Math.max(0, Math.min(1, 1 - (nxt.t0 - now) / 1600)).toFixed(2));
    act.forEach((t, i) => {
      if (liveAct[i] && Number.isFinite(t.t0)) liveAct[i].style.setProperty('--p', Math.max(0, Math.min(1, (now - t.t0) / (t.t1 - t.t0))).toFixed(2));
    });

    // cursor ao vivo
    const fresh = last && last.midi != null && now - last.t < 350;
    const sp = fresh ? spotOf(last.midi) : null;
    if (sp) {
      cursor.style.opacity = '1';
      cursor.style.transform = `translate(${sp.x}px, ${sp.y}px) scale(${zoom})`;
      // cor: compara com o alvo mais próximo (alvo atual ou nota da escala)
      const pool = cfg.nearest ? all : act.map((t) => t.midi);
      let best = null;
      pool.forEach((m) => { if (best == null || Math.abs(m - last.midi) < Math.abs(best - last.midi)) best = m; });
      const midi = cfg.fold && best != null ? last.midi + 12 * Math.round((best - last.midi) / 12) : last.midi; // “qualquer oitava”: a mesma nota noutra oitava também vale
      const near = best != null && Math.abs(best - midi) <= 0.75 ? best : null;
      let state = pool.length ? 'out' : 'free';
      if (near != null) {
        const c = Math.round((midi - near) * 100);
        state = Math.abs(c) <= cfg.tolCents ? 'ok' : Math.abs(c) <= 50 ? 'warn' : 'err';
        noteEl.textContent = nameOf(near);
        centsEl.textContent = `${c > 0 ? '+' : ''}${c} cents`;
      } else {
        const n = Math.round(last.midi);
        const c = Math.round((last.midi - n) * 100);
        noteEl.textContent = nameOf(n);
        heard.textContent = nameOf(n);
        centsEl.textContent = `${c > 0 ? '+' : ''}${c} cents`;
      }
      cursor.setAttribute('data-state', state);
      el.dataset.state = state;
    } else {
      cursor.style.opacity = '0';
      noteEl.textContent = '—';
      centsEl.textContent = 'sem som detectado';
      el.dataset.state = '';
    }
  }

  /** no 3D, números e letras crescem quando o desenho está pequeno na tela (celular) */
  function measure() {
    const r = svg.getBoundingClientRect();
    const px = scene && r.width ? Math.min(r.width / scene.box[2], r.height / scene.box[3]) : 1;
    const k = Math.max(1, Math.min(1.5, 0.85 / px));
    const z = scene ? kit.scale(scene, k) : 1;
    if (Math.abs(z - zoom) > 0.01) { zoom = z; moveNotes(); }
    if (scene) kit.onScene(scene, zoom);
  }
  /** nova câmera: na primeira vez monta o cenário; depois só move o que já está lá (violino, arco e notas) */
  function useCamera(view) {
    camera = view;
    if (!view) { scene?.moving.remove(); scene = null; base.replaceChildren(); } else if (scene) scene.aim(view); else {
      scene = kit.scene(view);
      base.replaceChildren(scene.base);
      svg.insertBefore(scene.moving, layer);
      scene.showBow?.(bowOn);
      scene.setBow?.(shown);
    }
    if (scene) { const b = scene.box.map((v) => v.toFixed(1)).join(' '); base.setAttribute('viewBox', b); svg.setAttribute('viewBox', b); }
    measure();
  }
  function moveNotes() {
    for (const g of layer.children) {
      const sp = g.spot != null && spotOf(g.spot);
      if (!sp) continue;
      g.setAttribute('transform', `translate(${sp.x.toFixed(1)},${sp.y.toFixed(1)}) scale(${zoom.toFixed(2)})`);
      if (g.outer && scene) placeName(g, sp);
    }
  }
  const sizeObs = new ResizeObserver(measure);
  sizeObs.observe(svg);

  const timer = setInterval(render, 50);
  render();

  return {
    el, svg,
    get scene() { return scene; },
    push(sm) { last = sm; },
    /** next: a nota que vem depois, quando os alvos não têm hora marcada */
    setTargets(list, next = null) { targets = list; nextMidi = next; },
    setConfig(patch) { cfg = { ...cfg, ...patch }; },
    setMarkers(list) { markers = list; },
    setNext(m) { nextMidi = m; },
    setScale(list) { scale = list || []; sig = ''; },
    setNames(map) { names = map || new Map(); sig = ''; },
    setMessage(text) { msg.textContent = text || ''; },
    setHeight() {},
    freeze() {},
    unfreeze() {},
    reset() {
      last = null; markers = []; nextMidi = null; sig = '';
    },
    /** visão do braço: 'above' (inclinado de cima), 'eye' (olho do violinista) ou null (plano) */
    setView(name, { animate = false, orbit = null } = {}) {
      cancelAnimationFrame(camRaf);
      const to = name ? orbitView(kit.view(name), orbit) : null;
      flat.style.display = to ? 'none' : '';
      svg.classList.toggle('fb-3d', !!to);
      base.style.display = to ? '' : 'none';
      if (!to || !camera || !animate || !svg.getBoundingClientRect().width) { useCamera(to); this.resetView(); return; }
      const from = camera;
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.max(0, Math.min(1, (now - t0) / 700));
        useCamera(t < 1 ? mixView(from, to, t * t * (3 - 2 * t)) : to);
        moveNotes();
        if (t < 1) camRaf = requestAnimationFrame(step); else sig = ''; // no fim, os nomes vão para o lado certo
      };
      camRaf = requestAnimationFrame(step);
    },
    /** gira ou aproxima na hora, sem passeio (arrastar e controles da câmera) */
    turnView(name, orbit) {
      cancelAnimationFrame(camRaf);
      useCamera(orbitView(kit.view(name), orbit));
      moveNotes();
    },
    /** mostra ou esconde o arco sobre a corda (só nas visões em 3D) */
    setBowVisible(on) { bowOn = !!on; scene?.showBow?.(bowOn); },
    /** chama fn(gesto) a cada movimento do arco */
    followBow(fn) { follow = fn; if (shown) fn(shown); },
    /** gesto do arco (bowPose), com `beat` e `still` para saber se veio em sequência ou se é um salto */
    setBow(pose) {
      if (!pose) return;
      const d = aimed ? pose.beat - aimed.beat : 0;
      const jump = aimed && (d < -0.05 || d > 1 || ((pose.still || aimed.still) && (d !== 0 || pose.still !== aimed.still)));
      if (jump && shown && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const off = Object.fromEntries(BOW_KEYS.map((k) => [k, shown[k] - pose[k]]));
        gap = { off, t0: performance.now(), ms: 280 + 420 * Math.min(1, Math.abs(off.pos)) };
      }
      aimed = pose;
      paintBow();
    },
    resetView() {
      vbW = 520;
      svg.setAttribute('viewBox', scene ? scene.box.map((v) => v.toFixed(1)).join(' ') : `${VX0} ${VY0} ${vbW - VX0} ${VH}`);
      capEnd.setAttribute('x', 440);
      sig = '';
    },
    destroy() { clearInterval(timer); cancelAnimationFrame(bowRaf); cancelAnimationFrame(camRaf); sizeObs.disconnect(); },
  };
}
