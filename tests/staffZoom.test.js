import test from 'node:test';
import assert from 'node:assert/strict';
import { fitStaff } from '../src/ui/staffZoom.js';

/** pauta de `bars` compassos em que cabem `fit` por linha sem zoom */
const song = (bars, fit) => (z) => { const rows = Math.ceil(bars / Math.max(1, Math.floor(fit / z))); return { rows, perRow: Math.ceil(bars / rows) }; };

test('pauta: com altura para mais linhas, mostra mais linhas', () => {
  const got = fitStaff({ free: 460, line: 150, layout: song(40, 5), least: 2 });
  assert.equal(got.shown, 3);
});
test('pauta: tudo à vista e com folga, as notas crescem até 50%', () => {
  assert.deepEqual(fitStaff({ free: 900, line: 150, layout: song(4, 6.5) }), { zoom: 1.5, shown: 1 });
});
test('pauta: o zoom nunca mostra menos música nem passa da altura livre', () => {
  for (const free of [150, 240, 330, 400, 520, 700]) for (const bars of [4, 12, 30, 80]) for (const fit of [4, 5.4, 6.9]) {
    const layout = song(bars, fit);
    const { zoom, shown } = fitStaff({ free, line: 150, layout });
    const seen = (z, n) => Math.min(bars, n * layout(z).perRow);
    assert.ok(seen(zoom, shown) >= seen(1, Math.max(1, Math.min(6, Math.floor(free / 150)))));
    if (zoom > 1) assert.ok(shown * 150 * zoom <= free);
  }
});
