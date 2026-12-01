const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { recoverRec } = require('../src/main/recover-live');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-recover-'));
  const start = 1795978842280;
  fs.writeFileSync(path.join(dir, 'recordings.json'), JSON.stringify([{ video: 'C:/Videos/live.mkv', start, stop: start + 3600e3 }]));
  fs.mkdirSync(path.join(dir, 'journal'));
  fs.writeFileSync(path.join(dir, 'journal', `live-${start}.json`), JSON.stringify({ start, events: [
    { kind: 'record', at: start }, { kind: 'marker', at: start + 60e3 }, { kind: 'marker', at: start + 120e3 }] }));
  // Dossier nommé 10 ms après le début, comme chez Sky.
  const cap = path.join(dir, 'captures', new Date(start + 10).toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(cap, { recursive: true });
  fs.writeFileSync(path.join(cap, 'capture.json'), JSON.stringify({ started_at: start / 1000 + 1, tracks: { mic: { path: 'mic.ogg' } } }));
  return { dir, start };
}

test('retrouve début, fin, marqueurs et pistes audio d\'un enregistrement OBS', () => {
  const { dir, start } = setup();
  const r = recoverRec('c:\\videos\\LIVE.mkv', { dataDir: dir });
  assert.strictEqual(r.start, start);
  assert.strictEqual(r.stop, start + 3600e3);
  assert.deepStrictEqual(r.markers.map((m) => m.at), [start + 60e3, start + 120e3]);
  assert.deepStrictEqual(Object.keys(r.capture.info.tracks), ['mic']);
  assert.strictEqual(r.capture.record_started_at, start / 1000);
});

test('null pour une vidéo que Sklip n\'a pas enregistrée', () => {
  const { dir } = setup();
  assert.strictEqual(recoverRec('C:/Videos/autre.mp4', { dataDir: dir }), null);
  assert.strictEqual(recoverRec('C:/Videos/autre.mp4', { dataDir: path.join(dir, 'vide') }), null);
});
