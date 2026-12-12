const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createWorker, engineCommand } = require('../src/main/engine-bridge');

const location = { packaged: false, devEngineDir: path.join(__dirname, '..', '..', 'engine') };
// Seulement là où le moteur de développement est installé (engine, dossier .venv) : pas sur le serveur de construction.
const hasEngine = fs.existsSync(engineCommand(location).cmd);

test('moteur léger : plusieurs demandes, un seul démarrage, relancé s’il s’arrête', { skip: !hasEngine && 'moteur absent' }, async () => {
  const w = createWorker(location);
  try {
    const t0 = Date.now();
    const [v, th] = await Promise.all([w.run('version'), w.run('themes')]);
    const first = Date.now() - t0;
    assert.ok(v.version);
    assert.ok(th.themes.kills);
    const t1 = Date.now();
    for (let i = 0; i < 5; i++) await w.run('version');
    const five = Date.now() - t1;
    assert.ok(five < first, `5 commandes (${five} ms) plus rapides qu'un démarrage (${first} ms)`);
    await assert.rejects(w.run('inconnue'), /inconnue/);
    w.close();
    assert.strictEqual(w.running, false);
    assert.ok((await w.run('version')).version);       // relancé tout seul
  } finally { w.close(); }
});

test('moteur léger : se ferme tout seul quand il ne sert plus', { skip: !hasEngine && 'moteur absent' }, async () => {
  const w = createWorker(location, { idleMs: 200 });
  try {
    assert.ok((await w.run('version')).version);
    assert.strictEqual(w.running, true);
    await new Promise((r) => setTimeout(r, 400));
    assert.strictEqual(w.running, false);
  } finally { w.close(); }
});

test('moteur léger bloqué : arrêté, sa demande échoue, la suivante repart sur un moteur neuf (Sky 09/12)', async () => {
  const { EventEmitter } = require('node:events');
  const children = [];
  const make = (answer) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.pid = 0;
    c.stdin = {
      write(line) {
        const { id } = JSON.parse(line);
        if (answer) setImmediate(() => c.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'result', id, data: { ok: 1 } }) + '\n')));
      },   // sinon : ne répond jamais (miniature d'un clip abîmé)
      end() {},
    };
    children.push(c);
    return c;
  };
  const killed = [];
  const w = createWorker({ packaged: false, devEngineDir: '.' }, {
    spawnFn: () => make(children.length > 0), log() {}, stuckMs: 200,
    killFn: (c) => { killed.push(c); setImmediate(() => c.emit('close', 1)); } });
  // La surveillance du moteur ne retient pas Node (unref) : sans ce minuteur, Node 22 (GitHub) s'arrête avant la fin.
  const keepAlive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(w.run('thumb', {}), /ne répondait plus/);
    assert.strictEqual(killed.length, 1);
    assert.deepStrictEqual(await w.run('thumb', {}), { ok: 1 });         // moteur neuf
    assert.strictEqual(children.length, 2);
  } finally { clearInterval(keepAlive); w.close(); }
});
