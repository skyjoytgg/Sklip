// Les noms des thèmes sont les mêmes partout : appli (constants.js) et moteur (moments.py, page stats.html).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('thèmes : mêmes noms dans l’appli et dans le moteur', async () => {
  const { THEMES } = await import('../src/renderer/constants.js');
  const py = fs.readFileSync(path.join(__dirname, '..', '..', 'engine', 'sklip_engine', 'moments.py'), 'utf8');
  const engine = {};
  for (const m of py.matchAll(/(?:^\s*|THEMES\[)"(\w+)"\]?\s*[:=]\s*\{"label": "([^"]+)"/gm)) engine[m[1]] = m[2];
  assert.ok(Object.keys(engine).length >= 8, JSON.stringify(engine));
  for (const t of THEMES) assert.equal(t.label, engine[t.id], t.id);
});
