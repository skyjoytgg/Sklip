const test = require('node:test');
const assert = require('node:assert');
const FX = require('../src/renderer/effects-model');
const M = require('../src/renderer/editor-model');

const clip = (moments, start = 100, end = 130) => ({ id: 'c1', start, end, moments });

test('effets auto : zoom sur chaque kill, tremblement + flash sur un ace ; les « à cocher » pas par défaut', () => {
  const c = clip([{ type: 'ace', t: 120, meta: { kills: [110, 112, 114, 117, 120] } }, { type: 'kill', t: 110 }]);
  const fx = FX.clipEffects({}, c);
  // Dernier kill : le tremblement (qui zoome déjà) remplace le zoom punch (Sky 07/12 : « pour un kill j'ai deux effets »).
  assert.deepStrictEqual(fx.filter((e) => e.type === 'zoom').map((e) => e.start), [109.95, 111.95, 113.95, 116.95]);
  assert.deepStrictEqual(fx.filter((e) => e.type !== 'zoom').map((e) => [e.type, e.start, e.power]), [['shake', 120, 3], ['flash', 120, 2]]);
  const all = FX.clipEffects({ fx: { auto: { glitch: true, zoomslow: true, vignette: true, bw: true } } },
    clip([{ type: 'clutch', t: 125, meta: { kills: [121, 125] } }, { type: 'multikill', t: 105, meta: { kills: [103, 105] } }]));
  assert.ok(all.some((e) => e.type === 'zoomslow' && e.start === 122 && e.end === 125.05));
  assert.ok(all.some((e) => e.type === 'vignette' && e.start === 121));
  assert.strictEqual(all.filter((e) => e.type === 'glitch').length, 2);
  assert.deepStrictEqual(FX.clipEffects({ fx: { on: false } }, c), []);           // « ✨ Effets » décoché
});

test('effets : dans le clip seulement, retirés, ajoutés, modifiés au time code', () => {
  const c = clip([{ type: 'kill', t: 101 }, { type: 'kill', t: 140 }]);       // le 2e kill est hors du clip
  let p = { clips: [c] };
  let fx = FX.clipEffects(p, c);
  assert.strictEqual(fx.length, 1);
  assert.strictEqual(fx[0].start, 100.95);
  p = FX.removeEffect(p, fx[0]);
  assert.deepStrictEqual(FX.clipEffects(p, c), []);
  p = FX.addEffect(p, c, 'shake', 110);
  fx = FX.clipEffects(p, c);
  assert.deepStrictEqual(fx.map((e) => [e.type, e.start, e.end, e.auto]), [['shake', 110, 110.4, false]]);
  p = FX.editEffect(p, c, fx[0], { from: 12, power: 3 });
  fx = FX.clipEffects(p, c);
  assert.deepStrictEqual(fx.map((e) => [e.start, e.end, e.power]), [[112, 112.4, 3]]);
  // Un effet auto modifié devient « à la main » (l'auto est retiré)
  const c2 = clip([{ type: 'kill', t: 105 }]);
  let p2 = FX.editEffect({ clips: [c2] }, c2, FX.clipEffects({}, c2)[0], { to: 6 });
  assert.deepStrictEqual(FX.clipEffects(p2, c2).map((e) => [e.type, e.start, e.end, e.auto]), [['zoom', 104.95, 106, false]]);
});

test('effets : état image par image (aperçu) et envoi au moteur', () => {
  const effects = [{ type: 'zoom', start: 10, end: 10.5, power: 2 }, { type: 'flash', start: 11, end: 11.35, power: 3 },
    { type: 'bw', start: 12, end: 14, power: 2 }];
  assert.strictEqual(FX.fxState(effects, 9).zoom, 1);
  assert.ok(Math.abs(FX.fxState(effects, 10.08).zoom - 1.18) < 1e-9);      // pic du zoom punch
  assert.ok(FX.fxState(effects, 10.4).zoom < 1.05);                         // il retombe
  assert.ok(Math.abs(FX.fxState(effects, 11).flash - 0.8) < 1e-9);
  assert.strictEqual(FX.fxState(effects, 13).gray, true);
  const c = clip([{ type: 'kill', t: 110 }]);
  const spec = M.toRenderSpec({ clips: [c], texts: {}, volumes: {}, fmt: '9x16' }, { video: 'v.mp4', output: 'o.mp4' });
  assert.deepStrictEqual(spec.clips[0].effects, [{ type: 'zoom', start: 9.95, end: 10.45, power: 2 }]);   // temps dans le clip
});
