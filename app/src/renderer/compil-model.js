// Liste des clips déposés (Medal…) avant « Faire le montage » : sans React, testé avec node --test.
const keyOf = (c) => String(c.path).replace(/\\/g, '/').toLowerCase();

/** Ajoute des clips à la liste, sans doublon ; triés par date tant que le streamer n'a rien réordonné. */
function mergeClips(list, added, reordered = false) {
  const have = new Set(list.map(keyOf));
  const fresh = (added || []).filter((c) => !have.has(keyOf(c)) && have.add(keyOf(c)));
  const all = [...list, ...fresh.sort((a, b) => a.mtime - b.mtime)];
  return reordered ? all : all.sort((a, b) => a.mtime - b.mtime);
}

/**
 * Passages en double retirés à l'assemblage (clips Medal qui se chevauchent, Sky 08/12) → {short, details} pour
 * l'éditeur, ou null s'il n'y en a pas. `overlaps` : [{name, kind: 'cut'|'dup', seconds, of}] (moteur, compil.py).
 */
function overlapNote(overlaps) {
  if (!overlaps || !overlaps.length) return null;
  const s = (x) => `${String(Math.round(x * 10) / 10).replace('.', ',')} s`;
  const details = overlaps.map((o) => (o.kind === 'dup'
    ? `« ${o.name} » laissé de côté : il est déjà en entier dans « ${o.of} »`
    : `« ${o.name} » : ses ${s(o.seconds)} du début étaient déjà dans « ${o.of} », coupées`));
  const n = overlaps.length;
  return { short: `✂️ ${n} clip${n > 1 ? 's' : ''} en double ou qui se chevauchai${n > 1 ? 'ent' : 't'} : le passage commun n'est gardé qu'une fois`,
    details: details.join('\n') };
}

module.exports = { mergeClips, overlapNote };
