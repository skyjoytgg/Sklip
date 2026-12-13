// Montage TikTok (Sky 07/12) : clips ajoutés à leur place, rythme rapide, titre accroche, bruitages, zoom rythmé.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/renderer/editor-model');
const FX = require('../src/renderer/effects-model');

const project = (clips, extra = {}) => ({ ...M.createProject({ streamDuration: 3600, clips }), ...extra });

test('ajouter un clip : il se place dans l’ordre du live, pas à la fin', () => {
  let p = project([{ id: 'a', start: 100, end: 110 }, { id: 'b', start: 500, end: 510 }]);
  p = M.addMoment(p, { type: 'kill', t: 300 });
  assert.deepStrictEqual(p.clips.map((c) => Math.round(c.start / 100)), [1, 3, 5]);
  p = M.addMoment(p, { type: 'kill', t: 50 });
  assert.strictEqual(p.clips[0].moments[0].t, 50);
  p = M.addMoment(p, { type: 'kill', t: 2000 });
  assert.strictEqual(p.clips[p.clips.length - 1].moments[0].t, 2000);
  // Index donné (glisser-déposer) : respecté.
  p = M.addMoment(p, { type: 'raid', t: 1000 }, 0);
  assert.strictEqual(p.clips[0].moments[0].type, 'raid');
});

test('ajouter un clip : le teaser reste en tête', () => {
  const clips = [{ id: 't', start: 500, end: 501, teaser: true }, { id: 'a', start: 100, end: 110 }];
  assert.strictEqual(M.chronoIndex(clips, 50), 1);
  assert.strictEqual(M.chronoIndex(clips, 200), 2);
});

test('rythme rapide : les longs passages sans parole ni action sont coupés, on peut revenir en arrière', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [{ type: 'kill', t: 126 }] };
  const speech = [[101, 104]];
  const idle = M.idleSpans(c, speech);
  assert.deepStrictEqual(idle, [[105, 122.9]]);          // entre la phrase (+0,4) et le kill (−2,5), 0,6 s gardées
  assert.deepStrictEqual(M.idleSpans(c, null), []);       // sans piste micro : on ne sait pas, on ne touche à rien
  assert.deepStrictEqual(M.idleSpans({ ...c, teaser: true }, speech), []);
  const p = project([c]);
  const q = M.tightenProject(p, speech);
  assert.ok(M.isTight(q));
  assert.strictEqual(q.clips.length, 2);
  assert.strictEqual(q.clips[1].joined, true);            // coupe sèche, pas de bruitage « whoosh »
  assert.ok(Math.abs(M.tightSeconds(q) - 17.9) < 0.01);
  assert.ok(M.totalDuration(q) < M.totalDuration(p) - 17);
  const back = M.untighten(q);
  assert.ok(!M.isTight(back));
  assert.deepStrictEqual(back.clips.map((x) => [x.start, x.end]), [[100, 130]]);
  assert.deepStrictEqual(back.clips[0].moments, c.moments);
  // « Les remettre » garde le teaser et les retouches faites depuis (ici : mise en page changée, clip ajouté).
  let r = M.setTeaser(q);
  r = M.updateClip(r, r.clips.find((x) => !x.teaser).id, { layout: 'cam_bottom' });
  r = M.addMoment(r, { type: 'kill', t: 2000 });
  const r2 = M.untighten(r);
  assert.strictEqual(r2.clips.filter((x) => x.teaser).length, r.clips.filter((x) => x.teaser).length);
  const main = r2.clips.filter((x) => !x.teaser);
  assert.strictEqual(main.length, 2);
  assert.deepStrictEqual([main[0].start, main[0].end, main[0].layout], [100, 130, 'cam_bottom']);
  // Coupe faite à la main (« Enlever un passage ») : pas recollée.
  const hand = M.cutPassage(p, 'a', 110, 115);
  assert.ok(!M.isTight(hand));
  assert.strictEqual(M.untighten(hand), hand);
  assert.strictEqual(M.tightenProject(p, [[100, 130]]), p);   // il parle tout le temps : rien à couper
  assert.strictEqual(M.tightenProject({ ...p, youtube: true }, speech).clips, p.clips);
});

test('titre accroche : tiré du meilleur moment, modifiable, coupé ou absent sur YouTube', () => {
  const ace = { type: 'ace', t: 120, meta: { kills: [110, 112, 116] } };
  const p = project([{ id: 'a', start: 105, end: 125, moments: [{ type: 'kill', t: 108 }, ace] }]);
  assert.strictEqual(M.autoHook(p), 'Ace en 6 secondes');
  assert.strictEqual(M.hookOf(p), 'Ace en 6 secondes');
  assert.strictEqual(M.hookOf({ ...p, hook: { text: '  Regardez  ' } }), 'Regardez');
  assert.strictEqual(M.hookOf({ ...p, hook: { on: false } }), null);
  assert.strictEqual(M.hookOf({ ...p, youtube: true }), null);
  assert.strictEqual(M.autoHook(project([{ id: 'x', start: 0, end: 5, moments: [{ type: 'clutch', t: 3, meta: { situation: '1v3' } }] }])), 'Clutch 1v3');
  assert.strictEqual(M.autoHook(project([{ id: 'x', start: 0, end: 5 }])), 'Regarde ça');
});

test('titre accroche : réparti sur les premiers clips courts (teaser), 2,5 s en tout', () => {
  const p = project([{ id: 'a', start: 10, end: 11, moments: [{ type: 'kill', t: 10.5 }] },
    { id: 'b', start: 20, end: 21 }, { id: 'c', start: 30, end: 40 }, { id: 'd', start: 50, end: 60 }]);
  const h = M.hookForClips(p);
  assert.deepStrictEqual(h.map((x) => x && [x.end, x.first]), [[1, true], [1, false], [0.5, false], null]);
  const spec = M.toRenderSpec(p, {});
  assert.strictEqual(spec.clips[0].hook.text, h[0].text);
  assert.strictEqual(spec.clips[3].hook, undefined);
  assert.strictEqual(spec.texts.subStyle, 'surligne');      // style par défaut choisi par Sky
});

test('bruitages : plus de whoosh entre les clips (trop fort), impact sur le dernier kill d’un ace', () => {
  const ace = { type: 'ace', t: 120, meta: { kills: [110, 112, 116] } };
  const p = project([
    { id: 'a', start: 105, end: 125, moments: [ace] },
    { id: 'b', start: 125, end: 130, joined: true },        // suite après un temps mort coupé
    { id: 'c', start: 131, end: 140 },                       // juste après : pas de saut
    { id: 'd', start: 400, end: 410 },                       // plus loin dans le live
    { id: 'e', start: 50, end: 60 },                         // retour en arrière
  ]);
  // Sky 13/12 : plus de « boum » tout seul ; seulement si la case est cochée.
  assert.ok(M.sfxForClips(p).every((x) => !x.length));
  assert.strictEqual(M.toRenderSpec(p, {}).clips[0].sfx, undefined);
  p.sfx = true;
  const s = M.sfxForClips(p);
  assert.deepStrictEqual(s[0], [{ kind: 'impact', t: 10.97 }]);
  // Sky 07/12 (v0.1.26) : le whoosh entre deux clips était agressif et beaucoup trop fort → plus aucun.
  assert.ok(s.every((x) => !x.some((y) => y.kind === 'whoosh')));
  assert.deepStrictEqual(s.slice(1), [[], [], [], []]);
  assert.ok(M.sfxForClips({ ...p, sfx: false }).every((x) => !x.length));
  assert.ok(M.sfxForClips({ ...p, youtube: true }).every((x) => !x.length));
  const spec = M.toRenderSpec(p, {});
  assert.strictEqual(spec.clips[1].sfx, undefined);
  assert.strictEqual(spec.clips[3].sfx, undefined);
  assert.deepStrictEqual(spec.clips[0].sfx, [{ kind: 'impact', t: 10.97 }]);
});

// Sky 07/12 (v0.1.26) : zooms sans action quand quelqu'un parle → le zoom rythmé n'est plus mis tout seul.
const PUNCH = { fx: { auto: { punchin: true } } };

test('zoom rythmé : coupé par défaut (pas de zoom quand on parle sans action)', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [] };
  const speech = [[101, 103], [104, 106], [107, 107.3], [108, 110], [111, 113]];
  assert.strictEqual(FX.DEFAULT_AUTO.punchin, false);
  assert.deepStrictEqual(FX.clipEffects({}, c, speech).filter((e) => e.type === 'punchin'), []);
  assert.deepStrictEqual(FX.clipEffects({}, c, speech).filter((e) => FX.MOTION.has(e.type)), []);   // rien ne bouge
});

test('zoom rythmé coché : une phrase sur deux, pas les très courtes ni le teaser', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [] };
  const speech = [[101, 103], [104, 106], [107, 107.3], [108, 110], [111, 113]];
  const fx = FX.clipEffects(PUNCH, c, speech).filter((e) => e.type === 'punchin');
  assert.deepStrictEqual(fx.map((e) => [e.start, e.end]), [[103.95, 106.15], [107.95, 110.15]]);   // la phrase trop courte compte dans l'alternance
  assert.deepStrictEqual(FX.clipEffects(PUNCH, { ...c, teaser: true }, speech).filter((e) => e.type === 'punchin'), []);
  assert.deepStrictEqual(FX.clipEffects(PUNCH, c, null).filter((e) => e.type === 'punchin'), []);
  // Le plan se resserre pendant la phrase.
  const st = FX.fxState(fx, 105);
  assert.ok(st.zoom > 1.05);
  assert.strictEqual(FX.fxState(fx, 107).zoom, 1);
});

test('vidéo YouTube : pas de zoom rythmé, sauf coché à la main', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [] };
  const speech = [[101, 103], [104, 106]];
  assert.strictEqual(FX.clipEffects({ youtube: true }, c, speech).filter((e) => e.type === 'punchin').length, 0);
  assert.strictEqual(FX.clipEffects({ youtube: true, fx: { auto: { punchin: true } } }, c, speech).filter((e) => e.type === 'punchin').length, 1);
});

test('rires : plus d’effet tout seul (Sky 13/12) ; cri : un léger tremblement', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [{ type: 'laugh', t: 112, meta: { t_start: 110 } }] };
  assert.deepStrictEqual(FX.clipEffects({}, c), []);
  const s = { ...c, moments: [{ type: 'scream', t: 120, meta: { t_start: 119.8 } }] };
  assert.deepStrictEqual(FX.clipEffects({}, s).map((e) => [e.type, e.power]), [['shake', 1]]);
});

test('rythme rapide : habitude apprise (temps morts presque toujours remis → plus coupés d’office)', () => {
  const S = require('../src/renderer/style-model');
  const off = S.observe([], { clips: [{ id: 'a', start: 0, end: 10, moments: [] }], fastOff: true });
  const on = S.observe([], { clips: [{ id: 'a', start: 0, end: 5, moments: [] }, { id: 'b', start: 9, end: 10, tightCut: true, moments: [] }] });
  assert.strictEqual(off.fastOff, true);
  assert.strictEqual(on.fast, true);
  assert.strictEqual(S.wantsFast(null), true);
  assert.strictEqual(S.wantsFast(S.profile({ 1: off, 2: off })), true);            // pas encore 3 exemples
  assert.strictEqual(S.wantsFast(S.profile({ 1: off, 2: off, 3: off, 4: on })), false);
  assert.strictEqual(S.wantsFast(S.profile({ 1: off, 2: on, 3: off, 4: on })), true);
});

test('teaser puis rythme rapide : le teaser n’est jamais coupé', () => {
  const c = { id: 'a', start: 100, end: 140, moments: [{ type: 'multikill', t: 135, meta: { count: 3, kills: [104, 120, 135] } }] };
  const p = M.setTeaser(project([c]));
  const q = M.tightenProject(p, [[101, 102]]);
  assert.deepStrictEqual(q.clips.filter((x) => x.teaser), p.clips.filter((x) => x.teaser));
  assert.ok(M.isTight(q));
});

test('titre accroche : emojis enlevés (comme à l’export), phrases cherchées vite sur un long live', () => {
  const p = project([{ id: 'a', start: 0, end: 5 }]);
  assert.strictEqual(M.hookOf({ ...p, hook: { text: 'Ace 🔥 de  fou 😱' } }), 'Ace de fou');
  assert.strictEqual(M.hookOf({ ...p, hook: { text: '🔥🔥' } }), null);
  const speech = Array.from({ length: 5000 }, (_, i) => [i * 3, i * 3 + 2]);
  assert.strictEqual(FX.speechFrom(speech, 0), 0);
  assert.strictEqual(FX.speechFrom(speech, 2), 1);
  assert.strictEqual(FX.speechFrom(speech, 7000), 2333);   // [6999, 7001] finit après 7000
  assert.strictEqual(FX.speechFrom(speech, 1e9), 5000);
  const c = { id: 'c', start: 3000, end: 3012, moments: [] };
  assert.deepStrictEqual(FX.clipEffects(PUNCH, c, speech).filter((e) => e.type === 'punchin').map((e) => e.start), [3002.95, 3008.95]);
});

test('titre accroche : bulles du chat et répliques des mates attendent qu’il soit fini (même endroit)', () => {
  const p = project([{ id: 'a', start: 10, end: 20, moments: [{ type: 'kill', t: 12 }] }]);
  assert.strictEqual(M.hookCovers(p, 0, 1), true);
  assert.strictEqual(M.hookCovers(p, 0, 3), false);
  assert.strictEqual(M.hookCovers({ ...p, hook: { on: false } }, 0, 1), false);
  const spec = M.toRenderSpec(p, { stickers: { a: [{ file: 'b.png', start: 0.5, end: 4 }, { file: 'c.png', start: 1, end: 2.6 }, { file: 'd.png', start: 5, end: 6 }] } });
  assert.deepStrictEqual(spec.clips[0].stickers.map((s) => [s.file, s.start]), [['b.png', 2.5], ['d.png', 5]]);
  const off = M.toRenderSpec({ ...p, hook: { on: false } }, { stickers: { a: [{ file: 'b.png', start: 0.5, end: 4 }] } });
  assert.strictEqual(off.clips[0].stickers[0].start, 0.5);
});

test('effets : jamais deux mouvements en même temps ; l’effet posé à la main passe avant', () => {
  const c = { id: 'a', start: 100, end: 140, moments: [
    { type: 'ace', t: 113.6, meta: { count: 5, kills: [110, 111, 112, 113.2, 113.6] } }, { type: 'kill', t: 113.6 },
    { type: 'scream', t: 125, meta: { t_start: 124.9 } }] };
  const speech = [[100.5, 101], [110, 116], [117, 118], [119, 122]];
  const fx = FX.clipEffects(PUNCH, c, speech);
  const mv = fx.filter((e) => FX.MOTION.has(e.type));
  for (let i = 0; i + 1 < mv.length; i++) assert.ok(mv[i].end <= mv[i + 1].start + 1e-9, JSON.stringify([mv[i], mv[i + 1]]));
  assert.ok(!fx.some((e) => e.type === 'zoom' && Math.abs(e.start - 113.55) < 0.1));   // le kill qui tremble : pas de zoom en plus
  assert.ok(!fx.some((e) => e.type === 'punchin' && e.start < 116 && e.end > 110));     // phrase pendant l'action : pas de zoom rythmé
  const hand = FX.clipEffects({ fx: { added: [{ id: 'm1', type: 'zoom', start: 113.5, end: 114 }] } }, c, speech);
  assert.ok(hand.some((e) => e.id === 'm1'));
  assert.ok(!hand.some((e) => e.auto && FX.MOTION.has(e.type) && e.start < 114 && e.end > 113.5));
});

test('tremblement retiré à la main : le zoom punch revient sur le kill', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [{ type: 'ace', t: 113.6, meta: { count: 5, kills: [110, 111, 112, 113, 113.6] } }] };
  const fx = FX.clipEffects({}, c);
  const shake = fx.find((e) => e.type === 'shake');
  assert.ok(!fx.some((e) => e.type === 'zoom' && e.start > 113));
  const p = FX.removeEffect({}, shake);
  const after = FX.clipEffects(p, c);
  assert.ok(!after.some((e) => e.type === 'shake'));
  assert.ok(after.some((e) => e.type === 'zoom' && Math.abs(e.start - 113.55) < 0.01));
});

test('1. même passage deux fois : le clip existant s’agrandit au lieu d’un doublon', () => {
  let p = project([{ id: 'a', start: 100, end: 120, moments: [{ type: 'multikill', t: 115, meta: { count: 2, kills: [110, 115] } }] }]);
  p = M.addMoment(p, { type: 'kill', t: 110 });
  assert.strictEqual(p.clips.length, 1);
  assert.strictEqual(p.clips[0].moments.length, 2);
  p = M.addMoment(p, { type: 'kill', t: 124 });            // fenêtre qui déborde : le clip s'allonge
  assert.strictEqual(p.clips.length, 1);
  assert.ok(p.clips[0].end > 124);
  p = M.addMoment(p, { type: 'kill', t: 400 });
  assert.strictEqual(p.clips.length, 2);
  const again = M.addMoment(p, { type: 'kill', t: 110 });  // déjà là : rien ne change
  assert.deepStrictEqual(again.clips.map((c) => c.moments.length), p.clips.map((c) => c.moments.length));
});

test('2. bords calés sur les phrases, sans perdre les kills', () => {
  const speech = [[98, 101], [118, 121], [140, 140.6]];
  assert.deepStrictEqual(M.smoothEdges({ start: 100, end: 120, moments: [{ type: 'kill', t: 110 }] }, speech), { start: 97.85, end: 121.2 });
  // Début en pleine longue phrase (plus de 2,5 s) mais presque finie : le petit bout est enlevé.
  assert.deepStrictEqual(M.smoothEdges({ start: 100.5, end: 130, moments: [{ type: 'kill', t: 110 }] }, [[90, 101]]), { start: 101.05, end: 130 });
  // Jamais au point de couper le kill.
  assert.strictEqual(M.smoothEdges({ start: 100.5, end: 130, moments: [{ type: 'kill', t: 101.5 }] }, [[90, 101]]).start, 100.5);
  const p = project([{ id: 't', start: 50, end: 51, teaser: true }, { id: 'a', start: 100, end: 120, moments: [] }]);
  const q = M.fitEdges(p, speech);
  assert.deepStrictEqual(q.clips[0], p.clips[0]);
  assert.deepStrictEqual([q.clips[1].start, q.clips[1].end], [97.85, 121.2]);
  assert.strictEqual(M.fitEdges({ ...p, youtube: true }, speech).clips, p.clips);
});

test('3. teaser : un seul effet par coupe, pas de « boum »', () => {
  const t = { id: 't', start: 119.5, end: 120.5, teaser: true, moments: [{ type: 'ace', t: 120, meta: { kills: [110, 115, 120] } }] };
  const fx = FX.clipEffects({}, t);
  assert.deepStrictEqual(fx.map((e) => e.type), ['shake']);
  const p = { ...project([t, { id: 'a', start: 105, end: 125, moments: t.moments }]), sfx: true };
  assert.deepStrictEqual(M.sfxForClips(p)[0], []);
  assert.ok(M.sfxForClips(p)[1].some((x) => x.kind === 'impact'));
});

test('5. pas de sous-titres pendant la réplique d’un mate', () => {
  const v = { agent: 'jett', name: 'Jett', start: 104, end: 106, text: 'il est là', on: true };
  const c = { id: 'a', start: 100, end: 120, moments: [], voices: [v, { ...v, start: 110, end: 111, on: false }] };
  const mute = M.muteSubs(c);
  assert.strictEqual(mute.length, 1);
  assert.ok(mute[0][0] <= 4 && mute[0][1] >= 6);
  const spec = M.toRenderSpec(project([c]), {});
  assert.deepStrictEqual(spec.clips[0].mute_subs, mute);
  const off = M.toRenderSpec({ ...project([c]), texts: { ...project([c]).texts, subtitles: false } }, {});
  assert.strictEqual(off.clips[0].mute_subs, undefined);
});

test('6. rythme rapide : un pote qui parle sur Discord n’est pas coupé', () => {
  const c = { id: 'a', start: 100, end: 130, moments: [] };
  assert.strictEqual(M.idleSpans(c, [[101, 102]]).length, 1);
  assert.deepStrictEqual(M.idleSpans(c, [[101, 102]], [[105, 127]]), []);
  const p = project([c]);
  assert.strictEqual(M.tightenProject(p, [[101, 102]], [[105, 127]]), p);
});

test('titres accroche au choix : celui du moment, ta phrase, un classique', () => {
  const ace = { type: 'ace', t: 120, meta: { kills: [110, 114, 116] } };
  const subs = [{ start: 118, end: 120, words: [{ start: 118, end: 118.5, text: 'Non' }, { start: 118.5, end: 119, text: 'mais' }, { start: 119, end: 119.5, text: 'sérieux.' }] }];
  const p = project([{ id: 'a', start: 105, end: 125, moments: [ace], subs }]);
  assert.deepStrictEqual(M.hookIdeas(p), ['Ace en 6 secondes', '« Non mais sérieux »', 'Attends la fin']);
  const fun = project([{ id: 'a', start: 0, end: 10, moments: [{ type: 'laugh', t: 5 }] }]);
  assert.deepStrictEqual(M.hookIdeas(fun), ['Attends la fin', "Regarde jusqu'à la fin", 'Regarde ça']);
});

test('bruitages léger / normal / fort', () => {
  const ace = { type: 'ace', t: 105, meta: { kills: [101, 103, 105] } };
  const p = { ...project([{ id: 'a', start: 100, end: 110, moments: [ace] }]), sfx: true };
  assert.strictEqual(M.sfxForClips(p)[0][0].volume, undefined);
  assert.strictEqual(M.sfxForClips({ ...p, sfxLevel: 'leger' })[0][0].volume, 0.6);
  assert.strictEqual(M.sfxForClips({ ...p, sfxLevel: 'fort' })[0][0].volume, 1.5);
});

test('« Un mot à la fois » : rang du mot dans tout le clip (comme l’export)', () => {
  const subs = [{ start: 100, end: 101, words: [{ start: 100, end: 100.3, text: 'oh' }, { start: 100.3, end: 100.4, text: '!' }, { start: 100.5, end: 101, text: 'non' }] },
    { start: 102, end: 103, words: [{ start: 102, end: 102.5, text: 'vas-y' }] }];
  const c = { id: 'a', start: 99, end: 110, subs };
  assert.strictEqual(M.wordRank(c, 100.1), 0);
  assert.strictEqual(M.wordRank(c, 100.6), 1);       // « ! » ne compte pas (fusionné à l'export)
  assert.strictEqual(M.wordRank(c, 102.2), 2);
});
