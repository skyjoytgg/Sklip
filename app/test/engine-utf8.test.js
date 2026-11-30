const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { utf8Reader, createWorker } = require('../src/main/engine-bridge');

// Sky 30/11 : « pourquoi sur certains sous-titres j'ai des losanges ? » — un « é » coupé entre deux morceaux.
test('sortie du moteur : une lettre accentuée coupée entre deux morceaux reste entière', () => {
  const bytes = Buffer.from('déjà fou ça', 'utf8');
  const read = utf8Reader();
  const cut = bytes.indexOf(0xc3) + 1;                      // au milieu du « é »
  const text = read(bytes.subarray(0, cut)) + read(bytes.subarray(cut));
  assert.strictEqual(text, 'déjà fou ça');
  assert.ok(!text.includes('�'));
});

test('moteur léger : sous-titres reçus en morceaux, sans losange', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = 0;
  child.stdin = {
    write(line) {
      const { id } = JSON.parse(line);
      const msg = Buffer.from(JSON.stringify({ type: 'result', id, data: { clips: { 1: [{ text: 'Mais il est déjà là' }] } } }) + '\n');
      for (let i = 0; i < msg.length; i += 3) child.stdout.emit('data', msg.subarray(i, i + 3));   // morceaux de 3 octets
    },
    end() {},
  };
  const w = createWorker({ packaged: false, devEngineDir: '.' }, { spawnFn: () => child, log() {} });
  const r = await w.run('transcribe', {});
  assert.strictEqual(r.clips[1][0].text, 'Mais il est déjà là');
  w.close();
});

test("moitié d'emoji retirée avant d'aller au moteur (« surrogates not allowed »)", () => {
  const { toEngine } = require('../src/main/engine-bridge');
  const half = 'Gooms' + '\u{1F525}'.slice(1) + ' carry 🔥';
  const sent = JSON.parse(toEngine({ chat: [{ text: half }] }));
  assert.strictEqual(sent.chat[0].text, 'Gooms carry 🔥');
});
