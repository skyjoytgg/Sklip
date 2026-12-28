// Montage avec mes clips (clips déposés : Medal, ShadowPlay, OBS… — Sky 07/12).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../src/main/compil');
const M = require('../src/renderer/editor-model');
const pipeline = require('../src/main/pipeline');
const { mergeClips, overlapNote } = require('../src/renderer/compil-model');

test('fichiers déposés : seulement les vidéos qui existent, sans doublon', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-compil-'));
  const a = path.join(dir, 'Valorant 2026.12.06 - Medal.mp4');
  const b = path.join(dir, 'clip.MKV');
  fs.writeFileSync(a, 'x');
  fs.writeFileSync(b, 'xx');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(dir, 'vide.mp4'), '');
  const got = C.inspect([a, b, a.toUpperCase(), path.join(dir, 'notes.txt'), path.join(dir, 'vide.mp4'), path.join(dir, 'absent.mp4'), 42]);
  assert.deepStrictEqual(got.map((c) => c.name), ['Valorant 2026.12.06 - Medal', 'clip']);
  assert.strictEqual(got[1].size, 2);
  assert.ok(C.isVideo('x.webm') && !C.isVideo('x.exe') && !C.isVideo(null));
});

test('titre et vidéo de travail dans la bibliothèque (jamais à côté des clips)', () => {
  const d = new Date(2026, 11, 7, 21, 5, 9);
  assert.strictEqual(C.compilTitle(d), 'Mes clips du 07/12');
  assert.strictEqual(C.workVideo('D:\\Sklip', d), path.join('D:\\Sklip', 'Clips déposés', 'clips-2026-12-07_21-05-09.mp4'));
});

test('liste des clips : par date, sans doublon ; l’ordre choisi à la main est gardé', () => {
  const x = { path: 'C:\\M\\b.mp4', mtime: 2 };
  const y = { path: 'C:\\M\\a.mp4', mtime: 1 };
  assert.deepStrictEqual(mergeClips([], [x, y]).map((c) => c.mtime), [1, 2]);
  assert.deepStrictEqual(mergeClips([x], [{ path: 'c:/m/B.mp4', mtime: 2 }]).length, 1);
  const hand = [x, y];                                       // réordonné à la main : b avant a
  assert.deepStrictEqual(mergeClips(hand, [{ path: 'z', mtime: 0 }], true).map((c) => c.path), ['C:\\M\\b.mp4', 'C:\\M\\a.mp4', 'z']);
});

const parts = [{ name: 'a', start: 0, end: 30 }, { name: 'b', start: 30, end: 45 }, { name: 'c', start: 45, end: 47 }];

test('un morceau ne déborde jamais sur le clip déposé d’à côté', () => {
  let p = M.createProject({ clips: [{ id: 'k', start: 20, end: 29 }, { id: 'l', start: 32, end: 40 }], streamDuration: 47 });
  p = { ...p, parts };
  assert.strictEqual(M.partAt(p, 31).name, 'b');
  p = M.trimClip(p, 'k', 'end', 10);                         // tiré vers la droite : s'arrête à la fin du clip « a »
  assert.strictEqual(p.clips[0].end, 30);
  p = M.trimClip(p, 'l', 'start', -10);
  assert.strictEqual(p.clips[1].start, 30);
  // Bords calés sur les phrases : la phrase qui déborde sur le clip suivant ne tire pas le morceau dehors.
  const q = M.fitEdges({ ...p, clips: [{ ...p.clips[0], end: 29 }] }, [[28.5, 31]]);   // fin de phrase à 31,2 s → 30
  assert.strictEqual(q.clips[0].end, 30);
  assert.deepStrictEqual(M.clampToPart(p, 46, 44, 49), { start: 45, end: 47 });   // clip plus court que 3 s : tout lui
  assert.deepStrictEqual(M.clampToPart({ clips: [] }, 5, 1, 9), { start: 1, end: 9 }); // pas de clips déposés : rien
});

test('« Clip entier » reprend tout le clip déposé et ses moments', () => {
  const k = { type: 'kill', t: 33 };
  const ace = { type: 'ace', t: 42 };
  let p = { ...M.createProject({ clips: [{ id: 'l', start: 40, end: 44, moments: [ace] }], streamDuration: 47 }), parts };
  p = M.wholeClip(p, 'l', [k, ace, { type: 'kill', t: 10 }]);
  assert.deepStrictEqual([p.clips[0].start, p.clips[0].end], [30, 45]);
  assert.deepStrictEqual(p.clips[0].moments, [k, ace]);
  assert.ok(M.isAutoLength(M.COMPIL_THEME));
});

test('ajouter un moment d’un clip déposé : reste dans ce clip', () => {
  const p = { ...M.createProject({ clips: [], streamDuration: 47 }), parts };
  const q = M.addMoment(p, { type: 'kill', t: 31 });
  assert.ok(q.clips[0].start >= 30 && q.clips[0].end <= 45, JSON.stringify(q.clips[0]));
});

test('éditeur : les clips déposés gardent leur place, sans la webcam des réglages', () => {
  const s = { title: 'Mes clips du 07/12', duration: 47, video: 'w.mp4', folder: 'f', themes: ['compil'], targets: {},
    clips: { compil: [{ start: 0, end: 30 }] }, moments: [], parts };
  const cam = { x: 0, y: 0, w: 0.2, h: 0.2, enabled: true, auto: true };
  const es = pipeline.editorSession(s, 'compil', { cam });
  assert.strictEqual(es.cam, null);
  assert.deepStrictEqual(es.parts, parts);
  assert.strictEqual(es.overlaps, null);
  const ov = [{ name: 'b', kind: 'dup', seconds: 9, of: 'a' }];
  assert.deepStrictEqual(pipeline.editorSession({ ...s, compil_overlaps: ov }, 'compil', { cam }).overlaps, ov);
  const found = pipeline.editorSession({ ...s, cam_detected: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, 'compil', { cam });
  assert.deepStrictEqual(found.cam, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });    // webcam vue dans les clips : gardée
  assert.notStrictEqual(pipeline.editorSession({ ...s, parts: undefined }, 'compil', { cam: { ...cam, auto: false } }).cam, null);   // live : webcam placée à la main
});

test('clips ajoutés à un montage retouché : à la fin, les retouches restent', () => {
  const saved = { ...M.createProject({ clips: [{ id: 'mine', start: 3, end: 20 }], streamDuration: 47 }), parts };
  const more = [...parts, { name: 'd', start: 47, end: 77, file: 'd.mp4' }];
  const clips = [{ start: 3, end: 25 }, { start: 50, end: 70 }];          // proposés par Sklip après la nouvelle analyse
  const k = { type: 'kill', t: 60 };
  const p = M.appendParts(saved, more, clips, [k, { type: 'kill', t: 10 }], 77);
  assert.deepStrictEqual(p.clips.map((c) => [c.id === 'mine' ? 'mine' : 'new', c.start, c.end]), [['mine', 3, 20], ['new', 50, 70]]);
  assert.deepStrictEqual(p.clips[1].moments, [k]);
  assert.strictEqual(p.streamDuration, 77);
  assert.deepStrictEqual(p.parts[3], { name: 'd', start: 47, end: 77 });
  assert.strictEqual(M.appendParts(p, more, clips), p);                    // rien de nouveau : inchangé
});

test('copies de clips déposés : place prise, ménage des montages exportés et des copies orphelines', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sklip-copies-'));
  const work = path.join(root, 'Clips déposés');
  const streams = path.join(root, 'Streams');
  fs.mkdirSync(work, { recursive: true });
  const mk = (name, exported) => {
    const video = path.join(work, `${name}.mp4`);
    fs.writeFileSync(video, Buffer.alloc(1000));
    const folder = path.join(streams, name);
    fs.mkdirSync(path.join(folder, 'montages'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'session.json'), JSON.stringify({ title: name, video, parts: [{ start: 0, end: 1 }] }));
    if (exported) fs.writeFileSync(path.join(folder, 'montages', 'x.mp4'), 'x');
    return video;
  };
  const a = mk('exporte', true);
  const b = mk('en-cours', false);
  const orphan = path.join(work, 'vieille.mp4');
  fs.writeFileSync(orphan, Buffer.alloc(500));
  fs.mkdirSync(path.join(streams, 'un-live'));
  fs.writeFileSync(path.join(streams, 'un-live', 'session.json'), JSON.stringify({ title: 'live', video: 'C:/obs.mkv' }));   // un vrai live : jamais compté
  const c = C.copies([streams], [work]);
  assert.strictEqual(c.total, 2500);
  assert.deepStrictEqual(c.items.map((x) => [path.basename(x.video), !!x.exported, !!x.orphan]).sort(),
    [['en-cours.mp4', false, false], ['exporte.mp4', true, false], ['vieille.mp4', false, true]]);
  const r = C.cleanup(c, [orphan]);                                         // celle en cours d'analyse : gardée
  assert.deepStrictEqual(r, { freed: 1000, count: 1 });
  assert.ok(!fs.existsSync(a) && fs.existsSync(b) && fs.existsSync(orphan));
});

test('passages en double retirés : phrase pour l’éditeur', () => {
  assert.equal(overlapNote([]), null);
  assert.equal(overlapNote(null), null);
  const n = overlapNote([{ name: 'clip 2', kind: 'cut', seconds: 8.04, of: 'clip 1' },
    { name: 'clip 3', kind: 'dup', seconds: 10, of: 'clip 1' }]);
  assert.match(n.short, /2 clips/);
  assert.match(n.details, /« clip 2 » : ses 8 s du début étaient déjà dans « clip 1 »/);
  assert.match(n.details, /« clip 3 » laissé de côté/);
  assert.match(overlapNote([{ name: 'b', kind: 'cut', seconds: 2.5, of: 'a' }]).details, /2,5 s/);
});
