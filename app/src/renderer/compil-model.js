// Liste des clips déposés (Medal…) avant « Faire le montage » : sans React, testé avec node --test.
const keyOf = (c) => String(c.path).replace(/\\/g, '/').toLowerCase();

/** Ajoute des clips à la liste, sans doublon ; triés par date tant que le streamer n'a rien réordonné. */
function mergeClips(list, added, reordered = false) {
  const have = new Set(list.map(keyOf));
  const fresh = (added || []).filter((c) => !have.has(keyOf(c)) && have.add(keyOf(c)));
  const all = [...list, ...fresh.sort((a, b) => a.mtime - b.mtime)];
  return reordered ? all : all.sort((a, b) => a.mtime - b.mtime);
}

module.exports = { mergeClips };
