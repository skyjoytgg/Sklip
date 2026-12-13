// Montage avancé (Sky 12/12) : vitesse, transitions, textes libres.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/renderer/editor-model');
const A = require('../src/renderer/advanced-model');

const project = (extra = {}) => M.createProject({ streamDuration: 1000, clips: [
  { id: 'a', start: 100, end: 110 }, { id: 'b', start: 200, end: 206 }, { id: 'c', start: 300, end: 308 }], ...extra });
const spec = (p, o = {}) => M.toRenderSpec(p, { video: 'v', output: 'o', cam: null, tracks: {}, ...o });

test('vitesse : durée du montage, débuts des clips, instant du stream', () => {
  const p = A.setSpeed(A.setSpeed(project(), 'a', 2), 'b', 0.5);
  assert.equal(M.totalDuration(p), 5 + 12 + 8);
  assert.deepEqual(M.clipOffsets(p), [0, 5, 17]);
  assert.equal(M.atStream(p, 0, 104), 2);
  assert.equal(M.atStream(p, 1, 203), 11);
  assert.equal(spec(p).clips[0].speed, 2);
  assert.equal(spec(p).clips[2].speed, undefined, 'vitesse normale : rien à demander au moteur');
});

test('vitesse gardée quand on coupe, rogne ou enregistre', () => {
  let p = A.setSpeed(project(), 'a', 2);
  p = M.splitClip(p, 'a', 104);
  assert.deepEqual(p.clips.slice(0, 2).map((c) => c.speed), [2, 2]);
  assert.equal(M.totalDuration(M.createProject(JSON.parse(JSON.stringify(p)))), M.totalDuration(p));
  const bpm = M.trimClip({ ...A.setSpeed(project(), 'a', 2), bpm: 120 }, 'a', 'end', -0.3);
  assert.ok(Math.abs((A.outDur(bpm.clips[0]) / 0.5) % 1) < 0.01, 'la durée finale tombe sur le tempo');
});

test('titre accroche : 2 clips accélérés, il reste le même temps à l’écran', () => {
  const p = { ...A.setSpeed(project(), 'a', 4), hook: { on: true, text: 'REGARDE' } };
  const hooks = M.hookForClips(p);
  assert.ok(M.hookOf(p));
  const shown = hooks.reduce((s, h, i) => s + (h ? h.end / A.speedOf(p.clips[i]) : 0), 0);
  assert.ok(Math.abs(shown - M.HOOK_DUR) < 0.01);
});

test('transitions : la durée du montage ne change pas, rien après le dernier clip', () => {
  let p = project();
  const before = M.totalDuration(p);
  p = A.setAllTransitions(p, 'zoom', 0.5);
  assert.equal(M.totalDuration(p), before);
  assert.deepEqual(p.clips.map((c) => !!c.trans), [true, true, false]);
  const s = spec(p).clips;
  assert.deepEqual(s[0].trans_out, { type: 'zoom', dur: 0.25 });
  assert.deepEqual(s[1].trans_in, { type: 'zoom', dur: 0.25 });
  assert.equal(s[0].trans_in, undefined);
  assert.equal(s[2].trans_out, undefined);
  const moved = M.moveClip(p, 'a', 3);
  assert.equal(spec(moved).clips[2].trans_out, undefined, 'clip devenu le dernier : plus de transition');
  assert.ok(A.setAllTransitions(p, null).clips.every((c) => !c.trans));
});

test('transitions partout : ni dans le teaser, ni entre les deux morceaux d’un passage enlevé', () => {
  let p = project();
  p = { ...p, clips: [{ ...p.clips[0], teaser: true }, p.clips[1], { ...p.clips[2], joined: true }] };
  assert.deepEqual(A.setAllTransitions(p, 'noir').clips.map((c) => !!c.trans), [false, false, false]);
});

test('fondu enchaîné : la suite du clip d’avant, sans déborder sur le clip déposé d’à côté', () => {
  let p = A.setTransition(project(), 'a', 'fondu', 1);
  let s = spec(p).clips;
  assert.equal(s[1].trans_in.tail.end, 110);
  assert.ok(s[1].trans_in.tail.room > 100);
  assert.equal(s[0].trans_out.type, 'fondu', 'le moteur ne passe pas par le noir');
  p = { ...p, parts: [{ name: 'x', start: 90, end: 110 }, { name: 'y', start: 110, end: 400 }] };
  s = spec(p).clips;
  assert.equal(s[1].trans_in.tail.room, 0);
});

test('transition : aperçu au plus fort sur la coupe, rien au milieu du clip', () => {
  for (const type of Object.keys(A.TRANSITIONS)) {
    const p = A.setTransition(project(), 'a', type, 0.5);
    assert.deepEqual(A.transitionAt(p, 0, 5), { scale: 1, shift: 0, blur: 0, black: 0, white: 0, ghost: 0 }, type);
    const on = A.transitionAt(p, 1, 0.001);
    assert.ok(on.ghost > 0.9 || on.black > 0.9 || on.white > 0.9 || on.scale > 1.5 || on.shift > 0.9 || on.blur > 30, type);
  }
});

test('couper un clip : la transition reste à la fin, le texte à cheval continue', () => {
  let p = A.setTransition(project(), 'a', 'flash');
  const r = A.addText(p, 'a', 103, { text: 'GG' });
  p = M.splitClip(r.project, 'a', 104);
  assert.equal(p.clips[0].trans, null);
  assert.equal(p.clips[1].trans.type, 'flash');
  const [x, y] = [0, 1].map((i) => A.textSticker(p.clips[i], p.clips[i].texts[0], { w: 400, h: 100 }, 'f.png', '9x16'));
  assert.equal(x.end, 4); assert.ok(x.cont_out); assert.ok(!x.cont_in);
  assert.equal(y.start, 0); assert.ok(y.cont_in); assert.equal(y.end, 2);
});

test('texte : 3 s, dans le clip, dans l’image ; déplacé il garde sa durée', () => {
  const r = A.addText(project(), 'a', 109);
  let tx = r.project.clips[0].texts[0];
  assert.deepEqual([tx.start, tx.end], [107, 110]);
  let p = A.editText(r.project, 'a', r.id, { start: 101, x: 4, y: -1, size: 9999 });
  tx = p.clips[0].texts[0];
  assert.deepEqual([tx.start, tx.end, tx.x, tx.y, tx.size], [101, 104, 1, 0, 320]);
  p = A.editText(p, 'a', r.id, { end: 50 });
  assert.ok(p.clips[0].texts[0].end > 101);
  assert.equal(A.textState(p.clips[0], { ...tx, start: 101, end: 104 }, 100), null);
  assert.equal(A.textState(p.clips[0], { ...tx, start: 101, end: 104 }, 102).opacity, 1);
  assert.equal(A.removeText(p, 'a', r.id).clips[0].texts.length, 0);
});

test('texte libre : pas repoussé par le titre accroche, contrairement aux bulles', () => {
  const list = M.afterHook([{ free: true, start: 0, end: 2 }, { start: 0, end: 5 }], { end: 3 });
  assert.deepEqual(list.map((s) => s.start), [0, 3]);
});

test('montage refait : vitesse, transition et textes repris', () => {
  let old = A.setTransition(A.setSpeed(project(), 'a', 0.5), 'a', 'zoom');
  old = A.addText(old, 'a', 102, { text: 'ICI' }).project;
  const p = M.carryChoices(M.createProject({ clips: [{ start: 98, end: 111 }, { start: 200, end: 206 }], streamDuration: 1000 }), old);
  assert.equal(p.clips[0].speed, 0.5);
  assert.equal(p.clips[0].trans.type, 'zoom');
  assert.equal(p.clips[0].texts[0].text, 'ICI');
  assert.equal(A.hasAdvanced(p.clips[1]), false);
});
