const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../src/main/updater');

function fake() {
  const u = new EventEmitter();
  u.checks = 0;
  u.installed = null;
  u.checkForUpdates = async () => { u.checks += 1; };
  u.quitAndInstall = (silent, relaunch) => { u.installed = { silent, relaunch }; };
  return u;
}
const log = { warn() {}, info() {} };

test('mise à jour : cherchée au lancement puis régulièrement, proposée une fois téléchargée', async () => {
  const u = fake();
  const states = [];
  let timer = null;
  const up = createUpdater({ autoUpdater: u, log, onChange: (s) => states.push(s), setTimer: (f, ms) => { timer = { f, ms }; } });
  up.start();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(u.checks, 1);
  assert.strictEqual(timer.ms, 2 * 60 * 60 * 1000);
  assert.strictEqual(u.autoDownload, true);
  assert.strictEqual(u.autoInstallOnAppQuit, true);           // « Plus tard » : installée à la fermeture

  assert.strictEqual(up.install(), false);                     // rien de prêt : pas de redémarrage
  u.emit('update-available', { version: '0.1.18' });
  u.emit('download-progress', { percent: 42.4 });
  assert.deepStrictEqual(up.state(), { status: 'downloading', version: '0.1.18', percent: 42 });
  timer.f();                                                    // pendant le téléchargement : pas de 2e recherche
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(u.checks, 1);

  u.emit('update-downloaded', { version: '0.1.18' });
  assert.strictEqual(up.state().status, 'ready');
  u.emit('error', new Error('hors ligne'));                    // une erreur plus tard n'efface pas « prête »
  assert.strictEqual(up.state().status, 'ready');
  assert.strictEqual(up.install(), true);
  assert.deepStrictEqual(u.installed, { silent: true, relaunch: true });
  assert.strictEqual(states.at(-1).status, 'ready');
});

test('mise à jour : hors ligne, Sklip continue sans rien afficher', async () => {
  const u = fake();
  u.checkForUpdates = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  const up = createUpdater({ autoUpdater: u, log, onChange() {}, setTimer() {} });
  up.start();
  await new Promise((r) => setImmediate(r));
  u.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.strictEqual(up.state().status, 'idle');
});

test('bouton « Rechercher une mise à jour » : dit si on est à jour, si elle arrive, ou pas d’internet', async () => {
  const u = fake();
  const up = createUpdater({ autoUpdater: u, log, onChange() {}, setTimer() {} });
  u.checkForUpdates = async () => { u.emit('update-not-available', {}); };
  assert.deepStrictEqual(await up.checkNow(), { result: 'latest' });
  u.checkForUpdates = async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); };
  assert.strictEqual((await up.checkNow()).result, 'offline');
  u.checkForUpdates = async () => { u.emit('update-available', { version: '0.1.23' }); };
  assert.deepStrictEqual(await up.checkNow(), { result: 'downloading', version: '0.1.23' });
  assert.strictEqual(u.checks || 0, 0);
  u.emit('update-downloaded', { version: '0.1.23' });
  assert.deepStrictEqual(await up.checkNow(), { result: 'ready', version: '0.1.23' });
});
