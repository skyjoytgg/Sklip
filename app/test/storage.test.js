const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const storage = require('../src/main/storage');

const W = (s) => s.replace(/\//g, String.fromCharCode(92));   // chemins Windows écrits avec « / » ici

test('disques du PC avec leur place libre (lecteurs vides ignorés)', () => {
  const disks = { [W('C:/')]: { blocks: 1000, bsize: 4096, bavail: 100 }, [W('D:/')]: { blocks: 5000, bsize: 4096, bavail: 4000 },
    [W('E:/')]: { blocks: 0, bsize: 4096, bavail: 0 } };
  const d = storage.listDrives({ exists: (r) => r in disks, statfs: (r) => disks[r] });
  assert.deepStrictEqual(d.map((x) => x.letter), ['C', 'D']);
  assert.strictEqual(d[1].root, W('D:/'));
  assert.strictEqual(d[1].free, 4000 * 4096);
  assert.strictEqual(d[1].total, 5000 * 4096);
});

test('un disque choisi devient « D:/Sklip », un dossier reste tel quel', () => {
  assert.strictEqual(storage.rootFor(W('D:/')), W('D:/Sklip'));
  assert.strictEqual(storage.rootFor('d:'), W('d:/Sklip'));
  assert.strictEqual(storage.rootFor(W('E:/Montages')), W('E:/Montages'));
});

test('changement de disque : les anciens lives restent visibles, sans doublon', () => {
  const s = storage.switchRoot({ oldLibraryRoots: [W('D:/Sklip')] }, W('D:/sklip'), W('C:/Users/sky/Documents/Sklip'));
  assert.strictEqual(s.libraryRoot, W('D:/sklip'));
  assert.deepStrictEqual(s.oldLibraryRoots, [W('C:/Users/sky/Documents/Sklip')]);
  assert.deepStrictEqual(storage.allRoots(W('D:/Sklip'), [W('C:/A'), W('c:/a'), W('D:/Sklip')]), [W('D:/Sklip'), W('C:/A')]);
  assert.ok(storage.inside(W('C:/A/Streams/live1'), [W('D:/Sklip/Streams'), W('C:/A/Streams')]));
  assert.ok(!storage.inside(W('C:/A/Streams-x/live1'), [W('C:/A/Streams')]));
  assert.ok(!storage.inside(null, [W('C:/A')]));
});

test('Mes musiques et Mes têtes suivent, sans rien écraser ni effacer', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-disque-'));
  const from = path.join(tmp, 'old');
  const to = path.join(tmp, 'new');
  const music = (r) => path.join(r, 'Musiques');
  const faces = (r) => path.join(r, 'Têtes');
  fs.mkdirSync(music(from), { recursive: true });
  fs.writeFileSync(path.join(music(from), 'son.mp3'), 'a');
  fs.mkdirSync(music(to), { recursive: true });
  fs.writeFileSync(path.join(music(to), 'son.mp3'), 'déjà là');
  fs.writeFileSync(path.join(music(from), 'autre.mp3'), 'b');
  assert.strictEqual(storage.carryPersonal(from, to, [music, faces]), 1);   // pas de dossier Têtes : rien à copier
  assert.strictEqual(fs.readFileSync(path.join(music(to), 'son.mp3'), 'utf8'), 'déjà là');
  assert.strictEqual(fs.readFileSync(path.join(music(to), 'autre.mp3'), 'utf8'), 'b');
  assert.ok(fs.existsSync(path.join(music(from), 'son.mp3')));
  assert.ok(storage.checkWritable(path.join(tmp, 'nouveau', 'Sklip')));
});
