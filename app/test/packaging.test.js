// L'installeur ne contient que les fichiers listés dans package.json (build.files). Un fichier requis mais oublié
// fait planter Sklip dès l'ouverture chez les potes, alors que tout marche avec « npm start » (cas des v0.1.32 et 0.1.33).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');

function neededFiles() {
  const seen = new Set();
  const todo = [path.join(ROOT, pkg.main), path.join(ROOT, 'src/preload.js')];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!file.endsWith('.js')) continue;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const base = path.resolve(path.dirname(file), m[1]);
      const hit = [base, `${base}.js`, `${base}.json`, path.join(base, 'index.js')]
        .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (hit) todo.push(hit);
      else if (path.basename(base) !== 'config.json') assert.fail(`${path.relative(ROOT, file)} demande ${m[1]}, introuvable`);
    }
  }
  return [...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
}

// « dossier/** » (tout), « dossier/*.js » (un seul niveau) ou un fichier précis.
const inList = (file, glob) => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*')}$`).test(file);

test('installeur : tous les fichiers demandés par l’appli sont dedans', () => {
  const missing = neededFiles().filter((f) => !pkg.build.files.some((g) => inList(f, g)));
  assert.deepStrictEqual(missing, []);
});
