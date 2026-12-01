const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { stoppedAt, skippedText } = require('../src/main/analysis-steps');

test("analyse interrompue : l'étape où elle s'est arrêtée, et si elle sera sautée", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-etapes-'));
  assert.strictEqual(stoppedAt(folder), null);                       // pas de fichier : rien à dire
  fs.mkdirSync(path.join(folder, '.sklip'));
  const write = (d) => fs.writeFileSync(path.join(folder, '.sklip', 'etapes.json'), JSON.stringify(d));
  write({ current: 'vocal', attempts: { vocal: 1 } });
  assert.deepStrictEqual(stoppedAt(folder), { step: 'vocal', label: 'Vocal du jeu : qui parle', tries: 1, willSkip: false });
  write({ current: 'vocal', attempts: { vocal: 2 } });
  assert.strictEqual(stoppedAt(folder).willSkip, true);
  write({ current: 'image', attempts: { image: 3 } });
  assert.strictEqual(stoppedAt(folder).willSkip, false);             // l'image n'est jamais sautée
  write({ current: null, attempts: {} });
  assert.strictEqual(stoppedAt(folder), null);                       // analyse finie
  assert.strictEqual(skippedText([{ step: 'focus', label: 'Cadrage des clips webcam', reason: 'bloquée 2 fois' }]),
    'Cadrage des clips webcam (bloquée 2 fois)');
});
