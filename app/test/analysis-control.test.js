const test = require('node:test');
const assert = require('node:assert');
const { createQueue, createPauser } = require('../src/main/analysis-control');

const tick = () => new Promise((r) => setImmediate(r));

test('file : la 2e analyse attend la fin de la 1re, même si la 1re échoue', async () => {
  const order = [];
  const changes = [];
  const q = createQueue({ onChange: (t) => changes.push(t) });
  let finish1;
  const p1 = q.add('live 1', () => new Promise((_, rej) => { order.push('start 1'); finish1 = rej; }));
  const p2 = q.add('live 2', async () => { order.push('start 2'); return 'ok 2'; });
  await tick();
  assert.deepStrictEqual(order, ['start 1']);
  assert.deepStrictEqual(q.titles(), ['live 2']);
  finish1(new Error('raté'));
  await assert.rejects(p1, /raté/);
  assert.strictEqual(await p2, 'ok 2');
  assert.deepStrictEqual(order, ['start 1', 'start 2']);
  assert.deepStrictEqual(changes.at(-1), []);
});

test('pause : demandée avant le lancement, appliquée au lancement ; reprise compte le temps en pause', async () => {
  const calls = [];
  let t = 1000;
  const p = createPauser({ setPaused: async (pid, paused) => calls.push([pid, paused]), now: () => t });
  await p.want(true);                    // enregistrement lancé, pas encore de moteur
  assert.deepStrictEqual(calls, []);
  await p.attach(42);
  assert.deepStrictEqual(calls, [[42, true]]);
  assert.strictEqual(p.state().paused, true);
  await p.want(true);                    // déjà en pause : rien de plus
  t = 61000;
  await p.want(false);
  assert.deepStrictEqual(calls, [[42, true], [42, false]]);
  assert.deepStrictEqual(p.state(), { paused: false, pausedAt: null, pausedTotal: 60000 });
});

test('pause : processus déjà fini → pas d’erreur', async () => {
  const p = createPauser({ setPaused: async () => { throw new Error('plus là'); } });
  await p.attach(7);
  await p.want(true);
  assert.strictEqual(p.state().paused, false);
});
