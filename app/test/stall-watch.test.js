const test = require('node:test');
const assert = require('node:assert');
const { STALL_MS, checkStall, progressed } = require('../src/main/stall-watch');

test('analyse bloquée : prévenu une fois après 10 min sans avancement, jamais pendant une pause', () => {
  const t0 = 1_000_000;
  const run = {};
  assert.strictEqual(checkStall(run, t0), false);                         // 1er passage : compteur lancé
  assert.strictEqual(checkStall(run, t0 + STALL_MS - 1000), false);
  assert.strictEqual(checkStall(run, t0 + STALL_MS + 1000), true);        // bloquée : signalée…
  assert.strictEqual(run.stalled, true);
  assert.strictEqual(checkStall(run, t0 + STALL_MS + 60e3), false);       // …une seule fois
  progressed(run, t0 + STALL_MS + 90e3);                                  // ça repart
  assert.strictEqual(run.stalled, false);
  // pause pendant un enregistrement OBS : 2 h sans avancement, pas d'alerte, et le compteur repart à la reprise
  const p = { lastProgressAt: t0 };
  assert.strictEqual(checkStall(p, t0 + 2 * 3600e3, true), false);
  assert.strictEqual(checkStall(p, t0 + 2 * 3600e3 + 60e3, false), false);
  assert.strictEqual(checkStall(null, t0), false);
});
