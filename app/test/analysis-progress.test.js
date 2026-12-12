const test = require('node:test');
const assert = require('node:assert');
const { percent, remaining } = require('../src/renderer/analysis-progress');

test("avancement de l'analyse : pourcentage et temps restant", () => {
  const t0 = 1_000_000;
  assert.strictEqual(percent({ fraction: 0.423 }), '42 %');
  assert.strictEqual(percent({}), '0 %');
  assert.strictEqual(remaining({ running: false }), '');
  assert.strictEqual(remaining({ running: true, fraction: 0.01, startedAt: t0 }, t0 + 60e3), 'calcul du temps restant…');
  assert.strictEqual(remaining({ running: true, fraction: 0.5, startedAt: t0 }, t0 + 10 * 60e3), 'environ 10 min');
  assert.strictEqual(remaining({ running: true, fraction: 0.9, startedAt: t0 }, t0 + 5 * 60e3), "moins d'une minute");
  assert.strictEqual(remaining({ running: true, fraction: 0.995, startedAt: t0 }, t0 + 60e3), "presque fini");
  assert.strictEqual(remaining({ running: true, fraction: 0.1, startedAt: t0 }, t0 + 20 * 60e3), 'environ 3 h');
});

test('clips déposés : assemblage puis analyse estimés chacun à part (plus de « environ 44 h »)', () => {
  const t0 = 1_000_000;
  // assemblage à moitié (5 % de la barre) en 6 min : il reste ~6 min d'assemblage, pas 2 h
  const asm = { running: true, fraction: 0.05, span: [0, 0.1], startedAt: t0, phaseStartedAt: t0 };
  assert.strictEqual(remaining(asm, t0 + 6 * 60e3), 'assemblage des clips : environ 6 min');
  assert.strictEqual(remaining({ ...asm, fraction: 0.001 }, t0 + 60e3), 'assemblage des clips…');
  // analyse : l'assemblage (30 min) ne compte pas dans l'estimation
  const an = { running: true, fraction: 0.55, span: [0.1, 1], startedAt: t0, phaseStartedAt: t0 + 30 * 60e3 };
  assert.strictEqual(remaining(an, t0 + 40 * 60e3), 'environ 10 min');
});
test('analyse bloquée : plus de temps restant', () => { assert.strictEqual(remaining({ running: true, stalled: true, fraction: 0.4, startedAt: 1 }, 1e7), '⚠️ bloquée ?'); });
