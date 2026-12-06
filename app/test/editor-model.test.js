const test = require('node:test');
const assert = require('node:assert');
const m = require('../src/renderer/editor-model');

const base = () => m.createProject({
  streamDuration: 3600,
  clips: [
    { id: 'a', start: 96, end: 102 },
    { id: 'b', start: 296, end: 305 },
    { id: 'c', start: 1196, end: 1202 },
  ],
});

test('durée totale et positions', () => {
  const p = base();
  assert.strictEqual(m.totalDuration(p), 21);
  assert.deepStrictEqual(m.clipOffsets(p), [0, 6, 15]);
});

test('glisser-déposer : déplacer un clip', () => {
  const ids = (p) => p.clips.map((c) => c.id).join('');
  assert.strictEqual(ids(m.moveClip(base(), 'c', 0)), 'cab');
  assert.strictEqual(ids(m.moveClip(base(), 'a', 3)), 'bca');
  assert.strictEqual(ids(m.moveClip(base(), 'a', 2)), 'bac');
  assert.strictEqual(ids(m.moveClip(base(), 'b', 1)), 'abc');
});

test('rognage : bornes et durée minimale', () => {
  let p = m.trimClip(base(), 'a', 'start', -200);
  assert.strictEqual(p.clips[0].start, 0);
  p = m.trimClip(base(), 'a', 'start', 50);
  assert.strictEqual(p.clips[0].start, 101);  // 1 s minimum
  p = m.trimClip(base(), 'c', 'end', 9999);
  assert.strictEqual(p.clips[2].end, 3600);   // fin du stream
});

test('rognage calé sur le BPM', () => {
  let p = { ...base(), bpm: 120 };
  p = m.trimClip(p, 'a', 'end', 0.7);
  const d = p.clips[0].end - p.clips[0].start;
  assert.ok(Math.abs(d / 0.5 - Math.round(d / 0.5)) < 1e-6, String(d));
});

test('ajouter un moment, retirer un clip', () => {
  let p = m.addMoment(base(), { type: 'raid', t: 2000 }, 1);
  assert.strictEqual(p.clips.length, 4);
  assert.deepStrictEqual([p.clips[1].start, p.clips[1].end], [1970, 2008]);
  assert.ok(m.isMomentUsed(p, { t: 2000 }));
  p = m.removeClip(p, p.clips[1].id);
  assert.ok(!m.isMomentUsed(p, { t: 2000 }));
});

test('volumes : global, par clip, musique coupée par défaut', () => {
  let p = base();
  assert.strictEqual(p.volumes.music, 0);
  assert.strictEqual(p.volumes.discord, 1);
  p = m.setGlobalVolume(p, 'mic', 0.5);
  p = m.setClipVolume(p, 'b', 'mic', 1.5);
  assert.strictEqual(m.effectiveVolume(p, p.clips[0], 'mic'), 0.5);
  assert.strictEqual(m.effectiveVolume(p, p.clips[1], 'mic'), 1.5);
  p = m.setClipVolume(p, 'b', 'mic', null);
  assert.strictEqual(m.effectiveVolume(p, p.clips[1], 'mic'), 0.5);
});

test('spécification de rendu', () => {
  const p = m.updateClip(base(), 'b', { layout: 'game_only' });
  const spec = m.toRenderSpec(p, { video: 'rec.mkv', output: 'out.mp4' });
  assert.strictEqual(spec.clips.length, 3);
  assert.strictEqual(spec.clips[1].layout, 'game_only');
  assert.strictEqual(spec.fmt, '9x16');
});

test('format du temps', () => {
  assert.strictEqual(m.fmtTime(65), '1:05');
  assert.strictEqual(m.fmtTime(3725), '1:02:05');
});

test('garder la musique du live sur un seul clip', () => {
  let p = m.createProject({ clips: [{ start: 10, end: 20 }, { start: 40, end: 50 }], streamDuration: 100 });
  const [a, b] = p.clips;
  assert.equal(m.hasLiveMusic(p, a), false);                 // musique coupée par défaut
  p = m.setLiveMusic(p, a.id, true);
  assert.equal(m.hasLiveMusic(p, p.clips[0]), true);
  assert.equal(m.hasLiveMusic(p, p.clips[1]), false);
  assert.equal(m.toRenderSpec(p, { video: 'v', output: 'o' }).clips[0].volumes.music, 1);
  p = m.setLiveMusic(p, a.id, false);
  assert.equal(m.hasLiveMusic(p, p.clips[0]), false);
  assert.equal('music' in p.clips[0].volumes, false);        // retour au réglage global
  // Musique montée dans le mixeur global : décocher la coupe pour ce clip seulement.
  p = m.setGlobalVolume(p, 'music', 0.6);
  p = m.setLiveMusic(p, b.id, false);
  assert.equal(m.hasLiveMusic(p, p.clips[1]), false);
  assert.equal(m.hasLiveMusic(p, p.clips[0]), true);
});

test('texte proposé pour poster la vidéo', () => {
  let p = m.createProject({ clips: [{ start: 10, end: 20, moments: [{ type: 'multikill', t: 15, meta: { count: 3 } }] }], streamDuration: 100 });
  let post = m.suggestPost(p, { streamTitle: 'RANKED PLAT NEON', channel: 'sky' });
  assert.equal(post.title, '3K 😤');
  assert.ok(post.hashtags.includes('#shorts'));
  assert.match(post.description, /RANKED PLAT NEON.*twitch\.tv\/sky/);
  p = m.createProject({ clips: [{ start: 10, end: 20, moments: [{ type: 'clutch', t: 15, meta: { vs: 3 } }] }], streamDuration: 100, fmt: '16x9' });
  post = m.suggestPost(p);
  assert.equal(post.title, 'Clutch 1v3 🧠');
  assert.ok(!post.hashtags.includes('#shorts'));
  assert.equal(m.toRenderSpec(p, { video: 'v', output: 'o', post }).post.title, 'Clutch 1v3 🧠');
  p = m.createProject({ clips: [{ start: 10, end: 20, moments: [{ type: 'multikill', t: 15, meta: { count: 3, knives: [15] } }] }], streamDuration: 100 });
  post = m.suggestPost(p);
  assert.equal(post.title, 'Kill au couteau 🔪');
  assert.ok(post.hashtags.includes('#knife'));
});

test('messages du chat sur la vidéo : proposés, ajoutés, placés, exportés', () => {
  const chat = [{ t: 50, user: 'Lila', text: 'trop fort le kill', color: '#FF69B4', badges: ['vip'] },
    { t: 95, user: 'Kamel', text: 'gg', badges: [] }, { t: 300, user: 'Plus tard', text: 'x', badges: [] }];
  let p = m.createProject({ clips: [{ id: 'a', start: 90, end: 110 }], streamDuration: 400 });
  const c = p.clips[0];
  assert.deepEqual(m.chatNear(chat, c).map((x) => x.user), ['Kamel', 'Lila']);     // 3 min avant → fin du clip
  p = m.toggleChat(p, 'a', chat[0]);                                                // posté avant le clip : au début
  let b = p.clips[0].chat[0];
  assert.equal(b.start, 90.2); assert.equal(b.auto, false);
  assert.ok(b.end - b.start >= 2.5 && b.end <= 110);
  assert.ok(m.isChatShown(p.clips[0], chat[0]));
  assert.equal(m.chatAt(p.clips[0], 91).length, 1); assert.equal(m.chatAt(p.clips[0], 100).length, 0);
  p = m.moveChat(p, 'a', chat[0], 108);                                             // ne sort pas du clip
  b = p.clips[0].chat[0];
  assert.ok(b.end <= 110 && b.start < 108);
  p = m.toggleChat(p, 'a', chat[1]);
  assert.equal(p.clips[0].chat.find((x) => x.user === 'Kamel').start, 95.2);        // posté pendant le clip : à ce moment
  p = m.toggleChat(p, 'a', chat[0]);
  assert.deepEqual(p.clips[0].chat.map((x) => x.user), ['Kamel']);
  assert.deepEqual(m.chatPlacement('9x16', 'cam_top', 200), { x: 80, y: 520, w: 920 });  // à cheval cam / jeu
  assert.equal(m.chatPlacement('9x16', 'game_only', 200).y, 260);
  assert.equal(m.chatReadTime('gg'), 2.5); assert.equal(m.chatReadTime('a '.repeat(40)), 7);
  const st = { a: [{ file: 'b.png', start: 0.3, end: 3, x: 80, y: 520, w: 920, anim: 'fade' }] };
  const spec = m.toRenderSpec(p, { video: 'v', output: 'o', stickers: st });
  assert.equal(spec.clips[0].stickers[0].file, 'b.png');
  assert.equal(m.toRenderSpec(p, { video: 'v', output: 'o' }).clips[0].stickers, undefined);
});

test('sous-titres : lignes, correction, blague, rendu', () => {
  const words = [
    { start: 30.14, end: 30.56, text: 'Tu' }, { start: 30.56, end: 30.66, text: 'mets' }, { start: 30.66, end: 31.02, text: 'ton...' },
    { start: 31.02, end: 32.04, text: 'Oulah!' }, { start: 40.84, end: 41.48, text: '50' }, { start: 41.48, end: 42.12, text: 'Renault!' },
  ];
  let p = m.createProject({ clips: [{ id: 'k', start: 28, end: 44 }], streamDuration: 100 });
  p = m.setClipWords(p, 'k', words);
  const lines = p.clips[0].subs;
  assert.deepEqual(lines.map(m.lineText), ['Tu mets ton...', 'Oulah!', '50 Renault!']);
  // Faute corrigée : même nombre de mots → chaque mot garde son timing.
  p = m.setLineText(p, 'k', 2, '50 Raze!');
  assert.deepEqual(p.clips[0].subs[2].words.map((w) => [w.start, w.text]), [[40.84, '50'], [41.48, 'Raze!']]);
  // Blague : phrase réécrite → les mots se partagent la durée de la ligne.
  p = m.setLineText(p, 'k', 1, 'il a eu peur du noir');
  const l = p.clips[0].subs[1];
  assert.equal(l.words.length, 6);
  assert.equal(l.words[0].start, 31.02);
  assert.ok(Math.abs(l.words[5].end - 32.04) < 0.01);
  // Ligne vidée = supprimée ; ligne ajoutée à la tête de lecture.
  p = m.setLineText(p, 'k', 0, '   ');
  p = m.addLine(p, 'k', 35, 'GG');
  assert.deepEqual(p.clips[0].subs.map(m.lineText), ['il a eu peur du noir', 'GG', '50 Raze!']);
  // Rendu : temps relatifs au clip, seulement si les sous-titres sont activés.
  const spec = m.toRenderSpec(p, { video: 'v', output: 'o' });
  assert.deepEqual(spec.clips[0].words[6], { start: 7, end: 8.5, text: 'GG' });
  assert.equal(m.toRenderSpec({ ...p, texts: { ...p.texts, subtitles: false } }, { video: 'v', output: 'o' }).clips[0].words, undefined);
  // Rognage : le texte reste au même endroit du stream, ce qui sort du clip n'est plus rendu.
  p = m.updateClip(p, 'k', { start: 37 });
  assert.deepEqual(m.clipWordsForRender(p.clips[0]).map((w) => w.text), ['50', 'Raze!']);
  // Aperçu : la ligne et le mot prononcé.
  assert.deepEqual(m.subtitleAt(p.clips[0], 41.6), { words: ['50', 'Raze!'], current: 1 });
  assert.equal(m.subtitleAt(p.clips[0], 38), null);
  // Jamais générés : le moteur s'en charge.
  assert.equal(m.clipWordsForRender(m.createProject({ clips: [{ start: 0, end: 5 }] }).clips[0]), undefined);
});

test('marge : allonger au-delà du découpage de départ, aimant sur les phrases', () => {
  const speech = [[90, 95.5], [101, 104], [290, 310]];
  let p = m.trimClip(base(), 'a', 'start', -10);                  // la vidéo continue avant le clip
  assert.strictEqual(p.clips[0].start, 86);
  p = m.trimClip(base(), 'a', 'end', 2.1, speech);               // 104.1 : collé à la fin de phrase (104.2)
  assert.strictEqual(p.clips[0].end, 104.2);
  p = m.trimClip(base(), 'a', 'start', -0.5, speech);            // 95.5 : rien d'assez près → pas d'aimant
  assert.strictEqual(p.clips[0].start, 95.5);
  p = m.trimClip(base(), 'a', 'start', 0.5, speech);             // sans BPM seulement : avec BPM, la grille gagne
  assert.strictEqual(p.clips[0].start, 96.5);
});

test('ajuster aux phrases', () => {
  const speech = [[90, 95.5], [101, 104], [280, 320]];
  const p = base();
  assert.deepStrictEqual(m.cutsSentence(p.clips[0], speech), { start: false, end: true });
  const q = m.fitToSentences(p, 'a', speech);
  assert.deepStrictEqual([q.clips[0].start, q.clips[0].end], [96, 104.2]);
  const r = m.fitToSentences(p, 'b', speech);                     // phrase de 40 s : on ne bouge pas de 16 s
  assert.deepStrictEqual([r.clips[1].start, r.clips[1].end], [296, 305]);
  assert.deepStrictEqual(m.cutsSentence(p.clips[0], null), { start: false, end: false });
});

test("répliques des coéquipiers : affichées, modifiées, ajoutées, placées", () => {
  let p = m.createProject({ streamDuration: 3600, clips: [{ id: 'a', start: 100, end: 120,
    voices: [{ agent: 'v1', name: 'Viper', start: 105, end: 106, text: 'oui oui', on: false, auto: true }] }] });
  let c = p.clips[0];
  assert.equal(m.voiceAt(c, 105.5), null);                          // pas cochée : rien à l'écran
  p = m.setVoice(p, 'a', 0, { on: true });
  c = p.clips[0];
  assert.deepEqual(m.voiceShown(c, c.voices[0]), { start: 104.8, end: 107.3 }); // au moins 2,5 s
  assert.equal(m.voiceAt(c, 105.5).name, 'Viper');
  assert.equal(m.voiceAt(c, 108), null);
  p = m.setVoice(p, 'a', 0, { text: '   ' });
  assert.equal(m.voiceAt(p.clips[0], 105.5), null);                 // texte vide : rien
  p = m.addVoice(p, 'a', 119.5, { uuid: 'r1', name: 'Reyna' });      // ne sort pas du clip
  const v = p.clips[0].voices[1];
  assert.deepEqual([v.agent, v.start, v.end, v.on, v.auto], ['r1', 119, 120, true, false]);
  p = m.removeVoice(p, 'a', 0);
  assert.deepEqual(p.clips[0].voices.map((x) => x.name), ['Reyna']);
  const pl = m.voicePlacement('9x16', 'cam_top', 2);
  assert.equal(pl.agent.y + Math.round(pl.agent.w * 2), 1920);       // collé en bas de l'image
  assert.ok(pl.text.y >= 640);                                       // texte sous la cam
  assert.ok(m.voicePlacement('16x9', 'cam_top').agent.x > 960);      // 16:9 : agent à droite
});

test("aperçu d'un moment sans l'ajouter : même découpe, mise en page du clip qui le contient", () => {
  const p = base();
  const m = { type: 'laugh', t: 543, meta: {} };
  const m_peek = require('../src/renderer/editor-model').peekProject;
  const peek = m_peek(p, m, [{ start: 540, end: 550, layout: 'cam_full', focus: { x: 0.4, y: 0.5 } }]);
  assert.strictEqual(peek.clips.length, 1);
  assert.deepStrictEqual([peek.clips[0].start, peek.clips[0].end, peek.clips[0].layout], [513, 551, 'cam_full']);
  assert.strictEqual(p.clips.length, 3);                       // le montage n'a pas bougé
});

test('moments retirés de la liste : retirés, gardés dans le projet, remis', () => {
  const mm = require('../src/renderer/editor-model');
  const k = { type: 'laugh', t: 543.04 };
  let p = mm.hideMoment(base(), k);
  assert.ok(mm.isMomentHidden(p, k));
  assert.ok(!mm.isMomentHidden(p, { type: 'kill', t: 543.04 }));
  assert.ok(mm.isMomentHidden(JSON.parse(JSON.stringify(p)), { type: 'laugh', t: 543.0 }));   // relu depuis le fichier
  p = mm.hideMoment(p, k, false);
  assert.ok(!mm.isMomentHidden(p, k));
  assert.strictEqual(p.clips.length, 3);
});

test('contexte autour des moments : 30 s avant, multi-kill depuis le 1er kill, clip viewer avant sa création', () => {
  const w = (mo) => { const x = m.momentWindow(mo); return [x.start, x.end]; };
  assert.deepStrictEqual(w({ type: 'laugh', t: 600 }), [570, 608]);
  // live du 26/11 : kills à 19:44, 20:03 et 20:09 (multi-kill ×3)
  assert.deepStrictEqual(w({ type: 'multikill', t: 1208.75, meta: { t_start: 1183.75 } }), [1173.75, 1216.75]);
  assert.deepStrictEqual(w({ type: 'viewer_clip', t: 1318 }), [1233, 1328]);              // ~1 min 25 avant
  assert.deepStrictEqual(w({ type: 'viewer_clip', t: 1021, meta: { before: 21, after: 9 } }), [995, 1033]);   // passage exact
});

test('couper un clip en deux à la tête de lecture', () => {
  let p = m.createProject({ clips: [{ start: 100, end: 130, layout: 'cam_full', moments: [{ type: 'kill', t: 105 }, { type: 'laugh', t: 125 }],
    voices: [{ start: 110, end: 112, text: 'go' }], chat: [{ t: 120, user: 'a', text: 'lol' }] }] });
  const id = p.clips[0].id;
  assert.strictEqual(m.splitClip(p, id, 100.5), p);              // morceau trop court : rien
  p = m.splitClip(p, id, 115);
  assert.strictEqual(p.clips.length, 2);
  const [a, b] = p.clips;
  assert.deepStrictEqual([a.start, a.end, b.start, b.end], [100, 115, 115, 130]);
  assert.notStrictEqual(a.id, b.id);
  assert.strictEqual(b.layout, 'cam_full');
  assert.deepStrictEqual([a.moments.map((x) => x.type), b.moments.map((x) => x.type)], [['kill'], ['laugh']]);
  assert.deepStrictEqual([a.voices.length, b.voices.length, a.chat.length, b.chat.length], [1, 0, 0, 1]);
  assert.strictEqual(m.totalDuration(p), 30);
});

test('sous-titres : décocher une ligne la cache (aperçu et export), le texte est gardé', () => {
  const w = (s, e, text) => ({ start: s, end: e, text });
  let p = m.createProject({ clips: [{ start: 100, end: 110,
    subs: [{ start: 101, end: 102, words: [w(101, 102, 'salut')] }, { start: 105, end: 106, words: [w(105, 106, 'oups')] }] }] });
  const id = p.clips[0].id;
  p = m.setLineOn(p, id, 1, false);
  assert.deepStrictEqual(m.clipWordsForRender(p.clips[0]).map((x) => x.text), ['salut']);
  assert.strictEqual(m.subtitleAt(p.clips[0], 105.5), null);
  assert.strictEqual(p.clips[0].subs[1].words[0].text, 'oups');
  p = m.setLineOn(p, id, null, false);
  assert.deepStrictEqual(m.clipWordsForRender(p.clips[0]), []);      // [] et pas undefined : le moteur ne les refait pas
  p = m.setLineOn(p, id, null, true);
  assert.strictEqual(m.clipWordsForRender(p.clips[0]).length, 2);
});

test('chat du jeu : proposé comme le chat Twitch, couleur de l’équipe, coupé avec le clip', () => {
  let p = m.createProject({ clips: [{ start: 100, end: 130 }] });
  assert.strictEqual(p.clips[0].gameChat, null);                                   // pas encore lu
  p = m.updateClip(p, p.clips[0].id, { gameChat: [
    { t: 85, user: 'loin', text: 'trop tôt', team: 'enemy' },
    { t: 105, user: 'tuffboy', text: 'pd', team: 'enemy' }, { t: 120, user: 'MaxTesLa', text: 'gg', team: 'ally' }] });
  const near = m.gameChatNear(p.clips[0]);
  assert.deepStrictEqual(near.map((x) => [x.user, x.color]), [['MaxTesLa', '#5ECBEF'], ['tuffboy', '#FF4655']]);
  p = m.toggleChat(p, p.clips[0].id, near[1]);                                     // bulle comme un message Twitch
  assert.strictEqual(p.clips[0].chat[0].color, '#FF4655');
  assert.strictEqual(p.clips[0].chat[0].end - p.clips[0].chat[0].start, 3);          // affiché 3 s
  p = m.splitClip(p, p.clips[0].id, 115);
  assert.deepStrictEqual(p.clips.map((c) => c.gameChat.map((x) => x.user)), [['loin', 'tuffboy'], ['MaxTesLa']]);
});

test('chat du jeu : un montage enregistré avant (clips sans gameChat) n’a rien de lu', () => {
  const old = { start: 100, end: 120 };                         // clip d'un ancien montage-*.json
  assert.ok(old.gameChat == null);
  assert.deepStrictEqual(m.gameChatNear(old), []);
});

test('teaser : les 3 kills du meilleur multi-kill en coupes rapides au début, le clip entier reste à sa place', () => {
  const mk = { type: 'multikill', t: 1208.75, score: 80, meta: { count: 3, kills: [1183.75, 1202.75, 1208.75] } };
  const p = m.createProject({ clips: [
    { start: 100, end: 130, moments: [{ type: 'kill', t: 120, score: 40 }] },
    { start: 1170, end: 1216, layout: 'cam_full', moments: [mk] },
  ] });
  const q = m.setTeaser(p);
  assert.strictEqual(q.clips.length, 5);
  const t = q.clips.slice(0, 3);
  assert.ok(t.every((c) => c.teaser && c.layout === 'cam_full' && c.subs.length === 0));
  assert.deepStrictEqual(t.map((c) => [c.start, c.end]), [[1183.05, 1184.05], [1202.05, 1203.05], [1208.05, 1209.05]]);
  assert.ok(t.reduce((s, c) => s + c.end - c.start, 0) <= m.TEASER_MAX + 0.01);
  assert.deepStrictEqual(q.clips.slice(3).map((c) => c.start), [100, 1170]);       // le montage d'avant, intact
  assert.ok(m.hasTeaser(q));
  // Export : coupes franches pour le teaser (un fondu au noir ferait une pause entre les kills), fondu normal après.
  assert.deepStrictEqual(m.toRenderSpec(q, { video: 'v', output: 'o' }).clips.map((c) => c.fade), [0, 0, 0, undefined, undefined]);
  const r = m.setTeaser(q, false);
  assert.strictEqual(r.clips.length, 2);
  assert.strictEqual(r.teaserOff, true);
  // Un seul instant fort (un rire) : 3 s autour.
  const s = m.setTeaser(m.createProject({ clips: [{ start: 50, end: 90, moments: [{ type: 'laugh', t: 70, score: 50 }] }] }));
  assert.deepStrictEqual([s.clips[0].start, s.clips[0].end], [68, 71]);
});

test('fins de partie : fenêtre courte pour les RR, titre avec la victoire', () => {
  assert.deepStrictEqual(m.momentWindow({ type: 'rr', t: 5255, meta: { rr: -25 } }), { start: 5253.5, end: 5258.5 });
  assert.deepStrictEqual(m.momentWindow({ type: 'victory', t: 7627 }), { start: 7626.8, end: 7628.8 });     // « win » : 2 s
  const p = m.createProject({ clips: [{ start: 7597, end: 7652, moments: [
    { type: 'victory', t: 7627, meta: { score: '13-11' } }, { type: 'rr', t: 7646, meta: { rr: 16 } }] }] });
  const post = m.suggestPost(p, { theme: 'kills' });
  assert.strictEqual(post.title, 'VICTOIRE 13-11 🏆 (+16 RR)');
  assert.ok(post.hashtags.includes('#ranked'));
});

test('chat du jeu lu pendant l\'analyse : repris pour les clips couverts, relu pour les autres', () => {
  const gc = { spans: [[90, 150]], messages: [{ t: 95, user: 'tuffboy', text: 'pd', team: 'enemy' }, { t: 200, user: 'x', text: 'y', team: 'ally' }] };
  assert.deepStrictEqual(m.gameChatFromSession(gc, { start: 100, end: 140 }).map((x) => x.text), ['pd']);
  assert.strictEqual(m.gameChatFromSession(gc, { start: 100, end: 160 }), null);    // rallongé : pas tout lu
  assert.strictEqual(m.gameChatFromSession(null, { start: 100, end: 140 }), null);
});

test('montage refait (durée, réanalyse) : les bulles cochées et les réglages de l\'ancien montage sont repris', () => {
  const old = m.createProject({ clips: [{ start: 1179, end: 1216, moments: [{ type: 'multikill', t: 1200, score: 80 }] }] });
  let o = m.toggleChat(old, old.clips[0].id, { t: 1188.84, user: 'tuffboy', text: 'pd', game: true, team: 'enemy' });
  o = { ...o, texts: { ...o.texts, subtitles: false }, volumes: { ...o.volumes, discord: 0.4 }, fmt: '16x9', teaserOff: true };
  const fresh = m.setTeaser(m.createProject({ clips: [
    { start: 1176.8, end: 1216.6, moments: [{ type: 'multikill', t: 1200, score: 80, meta: { count: 3, kills: [1183.7, 1202.7, 1208.7] } }] },
    { start: 5253.5, end: 5258.5, moments: [{ type: 'rr', t: 5255, score: 50 }] },
  ] }));
  const q = m.carryChoices(fresh, o);
  const c = q.clips.find((x) => x.start === 1176.8);
  assert.deepStrictEqual(c.chat.map((b) => b.text), ['pd']);
  assert.strictEqual(q.texts.subtitles, false);
  assert.strictEqual(q.volumes.discord, 0.4);
  assert.strictEqual(q.fmt, '16x9');
  assert.ok(!m.hasTeaser(q));                                   // teaser enlevé dans l'ancien : reste enlevé
  assert.strictEqual(m.carryChoices(fresh, null), fresh);
});

test('qui parle : les coéquipiers de la partie du clip, avec leur agent', () => {
  const M = require('../src/renderer/editor-model.js');
  const roster = [{ game: 1, players: [{ name: 'Moi', agent: 'n', agent_name: 'Neon' }, { name: 'bom', agent: 's', agent_name: 'Sage' }] },
    { game: 2, players: [{ name: 'bom', agent: 'r', agent_name: 'Reyna' }] }];
  const clip = { moments: [{ type: 'kill', t: 5, meta: { game: 1, round: 3 } }] };
  assert.equal(M.clipGame(clip), 1);
  assert.equal(M.clipGame({ part: 'game:2', moments: [] }), 2);
  assert.equal(M.clipGame({ moments: [{ type: 'laugh', t: 1, meta: {} }] }), null);
  const team = M.teamOf(roster, clip, 'Moi');
  assert.deepEqual(team, [{ name: 'bom', agent: 's', agentName: 'Sage' }]);           // sans le streamer
  assert.deepEqual(M.teamOf(roster, { part: 'game:2' }, 'Moi').map((p) => p.agentName), ['Reyna']);  // autre partie, autre agent
  assert.equal(M.whoSays(team, { agent: 's' }), 'bom');                                // vocal du jeu : pseudo retrouvé
  assert.equal(M.whoSays(team, { agent: 'x', who: 'roxo' }), 'roxo');
  assert.deepEqual(M.teamOf(undefined, clip), []);
});

test('Discord : les potes souvent choisis passent en premier et sont proposés', () => {
  const M = require('../src/renderer/editor-model.js');
  const team = [{ name: 'roxo', agent: 'r' }, { name: 'bom', agent: 's' }];
  assert.deepEqual(M.rankTeam(team, { bom: 3 }).map((p) => p.name), ['bom', 'roxo']);
  assert.equal(M.discordGuess(team, { bom: 3, roxo: 1 }).name, 'bom');
  assert.equal(M.discordGuess(team, {}), null);                        // jamais choisi : pas de proposition
  assert.equal(M.discordGuess(team, { m8tof: 9 }), null);              // pote pas dans cette partie
});

test('réplique d\'un coéquipier : time code réglé à la main, au dixième', () => {
  const c = { id: 'c1', start: 100, end: 120, voices: [{ agent: 'v1', name: 'Viper', start: 105, end: 106, text: 'oui', on: true, auto: true }] };
  let p = { clips: [c] };
  p = m.setVoiceTimes(p, 'c1', 0, { from: 3.4 });
  let v = p.clips[0].voices[0];
  assert.deepEqual(m.voiceShown(p.clips[0], v), { start: 103.4, end: 107.3 });   // fin gardée
  p = m.setVoiceTimes(p, 'c1', 0, { to: 5.2 });
  v = p.clips[0].voices[0];
  assert.deepEqual(m.voiceShown(p.clips[0], v), { start: 103.4, end: 105.2 });   // exactement, sans marge ajoutée
  assert.equal(m.voiceAt(p.clips[0], 105.3), null);
  p = m.setVoiceTimes(p, 'c1', 0, { from: 6 });                                   // début après la fin : même durée
  assert.deepEqual(m.voiceShown(p.clips[0], p.clips[0].voices[0]), { start: 106, end: 107.8 });
  p = m.setVoiceTimes(p, 'c1', 0, { to: 99 });                                    // bornée au clip
  assert.equal(m.voiceShown(p.clips[0], p.clips[0].voices[0]).end, 120);
  assert.equal(m.parseClock('3,4'), 3.4);
  assert.equal(m.parseClock('1:05.2'), 65.2);
  assert.equal(m.parseClock(' 12 s'), 12);
  assert.equal(m.parseClock('1:75'), null);
  assert.equal(m.parseClock('abc'), null);
  assert.equal(m.fmtClock(3.44), '0:03.4');
  assert.equal(m.fmtClock(65.2), '1:05.2');
});

test('« Tous les clips du live » : durée auto, titre proposé', () => {
  const M = require('../src/renderer/editor-model');
  assert.strictEqual(M.isAutoLength('tous'), true);
  assert.strictEqual(M.isAutoLength('youtube'), true);
  assert.strictEqual(M.isAutoLength('kills'), false);
  assert.strictEqual(M.isLongTheme('tous'), false);          // pas traité comme une vidéo YouTube
  const p = { clips: [{ start: 0, end: 10, moments: [{ type: 'ace', t: 5, meta: {} }] }], fmt: '9x16' };
  assert.match(M.suggestPost(p, { theme: 'tous' }).title, /Tous les moments du live/);
});

test('sans webcam, le jeu prend tout l\'écran (pas de case CAM vide)', () => {
  const cam = { x: 0, y: 0, w: 0.3, h: 0.3 };
  assert.strictEqual(m.shownLayout({ layout: 'cam_top' }, null), 'game_only');
  assert.strictEqual(m.shownLayout({ layout: 'cam_full', cam }, null), 'game_only');
  assert.strictEqual(m.shownLayout({ layout: 'cam_bottom' }, cam), 'cam_bottom');
  assert.strictEqual(m.shownLayout({ layout: 'game_only' }, cam), 'game_only');
});

test('sous-titres aux accents cassés (ancien moteur) : regénérés', () => {
  const bad = { id: 'a', subs: [{ start: 0, end: 1, words: [{ start: 0, end: 1, text: 'REP�R�' }] }] };
  const ok = { id: 'b', subs: [{ start: 0, end: 1, words: [{ start: 0, end: 1, text: 'repéré' }] }] };
  const p = m.dropBrokenSubs({ clips: [bad, ok] });
  assert.strictEqual(p.clips[0].subs, null);
  assert.strictEqual(p.clips[1].subs, ok.subs);
});

test('cases à cocher : décocher sort le clip de la timeline, recocher le remet à sa place avec ses réglages', () => {
  const a = { type: 'kill', t: 100 }, b = { type: 'ace', t: 300 }, c = { type: 'clutch', t: 500 };
  let p = m.createProject({ streamDuration: 1000 });
  for (const x of [a, b, c]) p = m.addMoment(p, x);
  const idB = m.clipOfMoment(p, b).id;
  p = m.updateClip(p, idB, { layout: 'cam_bottom' });
  p = m.toggleMoment(p, b, false);
  assert.strictEqual(p.clips.length, 2);
  assert.strictEqual(m.clipOfMoment(p, b), null);
  p = m.toggleMoment(p, b, true);
  assert.deepStrictEqual(p.clips.map((x) => x.moments[0].type), ['kill', 'ace', 'clutch']);
  assert.strictEqual(p.clips[1].id, idB);
  assert.strictEqual(p.clips[1].layout, 'cam_bottom');
  assert.strictEqual(p.parked.length, 0);
  // Jamais dans le montage : ajouté à la fin.
  const d = { type: 'raid', t: 800 };
  p = m.toggleMoment(p, d, true);
  assert.strictEqual(p.clips[p.clips.length - 1].moments[0].type, 'raid');
});

test('« Mates » : affiche ou cache toutes les répliques des coéquipiers, et le choix suit au montage suivant', () => {
  let p = m.createProject({ streamDuration: 1000 });
  p = m.addMoment(p, { type: 'kill', t: 100 });
  p = m.addMoment(p, { type: 'ace', t: 300 });
  const v = (t, text) => ({ agent: 'jett', name: 'Jett', start: t, end: t + 2, text, on: false, auto: true });
  p = m.updateClip(p, p.clips[0].id, { voices: [v(98, 'il est là'), v(101, '')] });
  p = m.updateClip(p, p.clips[1].id, { voices: [v(299, 'bien joué')] });
  assert.deepStrictEqual(m.voicesCount(p), { total: 2, on: 0 });
  p = m.setAllVoices(p, true);
  assert.deepStrictEqual(m.voicesCount(p), { total: 2, on: 2 });
  assert.strictEqual(p.clips[0].voices[1].on, false);   // réplique sans texte : laissée
  const next = m.carryChoices(m.setAllVoices(p, false), p);
  assert.deepStrictEqual(m.voicesCount(next), { total: 2, on: 2 });
});

test('« Mes potes » : pseudo Valorant relié au pseudo Discord, proposé pour les phrases Discord', () => {
  assert.strictEqual(m.normName('Noëllindra#EUW'), 'noellindra');
  const potes = [{ discord: 'Goomsi', valorant: 'goomsii#1234' }, { discord: 'Bom', valorant: 'BOM' }];
  const roster = [{ game: 1, players: [{ name: 'SkyjoyTGG', agent: 'n', agent_name: 'Neon' },
    { name: 'Huzuha', agent: 'k', agent_name: 'Killjoy' }, { name: 'Goomsii', agent: 'j', agent_name: 'Jett' }] }];
  const clip = { start: 0, end: 10, moments: [{ type: 'kill', t: 5, meta: { game: 1 } }] };
  const team = m.teamOf(roster, clip, 'SkyjoyTGG', potes);
  assert.deepStrictEqual(team.map((p) => [p.name, p.discord]), [['Huzuha', undefined], ['Goomsii', 'Goomsi']]);
  assert.strictEqual(m.rankTeam(team)[0].name, 'Goomsii');                 // les potes listés en premier
  assert.strictEqual(m.discordGuess(team, {}).name, 'Goomsii');            // seul pote listé de la partie : proposé
  assert.strictEqual(m.discordGuess(m.teamOf(roster, clip, 'SkyjoyTGG', []), {}), null);   // sans liste : rien
});

test('bot Discord : la phrase dont on sait qui parle reçoit tout seule l\'agent du pote', () => {
  const potes = [{ discord: 'Goomsi', valorant: 'goomsii' }];
  const roster = [{ game: 1, players: [{ name: 'SkyjoyTGG', agent: 'n', agent_name: 'Neon' },
    { name: 'Huzuha', agent: 'k', agent_name: 'Killjoy' }, { name: 'Goomsii', agent: 'j', agent_name: 'Jett' }] }];
  const mk = (voices) => ({ ...base(), clips: [{ id: 'c1', start: 0, end: 10, moments: [{ type: 'kill', t: 5, meta: { game: 1 } }], voices }] });
  const d = (extra) => ({ src: 'discord', agent: null, name: 'Discord', start: 1, end: 2, text: 'go go', on: false, ...extra });
  const p = mk([
    d({ speaker: 'Goomsi 🌸', speaker_user: 'goomsi' }),          // pseudo serveur différent : nom d'utilisateur
    d({ speaker: 'Huzuha' }),                                      // pas dans la liste, mais même pseudo qu'en jeu
    d({ speaker: 'Inconnu' }),                                     // pas dans la partie : rien
    d({ speaker: 'Goomsi', agent: 'x', name: 'Sage', who: 'autre' }),   // déjà choisi par le streamer : gardé
    d({}),                                                         // bot absent : rien
  ]);
  const q = m.applySpeakers(p, roster, 'SkyjoyTGG', potes);
  const v = q.clips[0].voices;
  assert.deepStrictEqual(v.map((x) => x.who || null), ['Goomsii', 'Huzuha', null, 'autre', null]);
  assert.deepStrictEqual([v[0].agent, v[0].name], ['j', 'Jett']);
  assert.strictEqual(v[0].on, true);                               // sûr de qui parle : affichée d'office
  assert.strictEqual(v[2].on, false);                              // inconnu : reste à cocher
  const off = m.applySpeakers({ ...p, voicesAll: false }, roster, 'SkyjoyTGG', potes);
  assert.strictEqual(off.clips[0].voices[0].on, false);            // « Mates » coupé pour tout le montage : respecté
  assert.strictEqual(m.applySpeakers(q, roster, 'SkyjoyTGG', potes), q);   // plus rien à faire : même projet
  const none = mk([d({})]);
  assert.strictEqual(m.applySpeakers(none, roster, 'SkyjoyTGG', potes), none);
});

test('bot Discord : Sklip retient tout seul quel compte Discord joue sous quel pseudo', () => {
  const potes = [{ discord: 'Goomsi', valorant: '' }];
  const a = m.learnPote(potes, { id: '42', discord: 'Goomsi', valorant: 'Goomsii' });
  assert.deepStrictEqual(a, [{ discord: 'Goomsi', valorant: 'Goomsii', id: '42' }]);         // ligne à la main complétée
  assert.strictEqual(m.learnPote(a, { id: '42', discord: 'Goomsi', valorant: 'goomsii' }), a); // déjà connu
  const b = m.learnPote(a, { id: '42', discord: 'Goomsi', valorant: 'GoomsiSmurf' });       // deuxième compte Valorant
  assert.strictEqual(b.length, 2);
  assert.strictEqual(m.learnPote(b, { id: '', valorant: 'x' }), b);
  // Le pseudo serveur change (« Goomsi 🌸 ») : l'ID suffit à la retrouver.
  const roster = [{ game: 1, players: [{ name: 'GoomsiSmurf', agent: 'j', agent_name: 'Jett' }] }];
  const team = m.teamOf(roster, { moments: [{ type: 'kill', t: 1, meta: { game: 1 } }] }, 'Sky', b);
  assert.strictEqual(team[0].discordId, '42');
  assert.strictEqual(m.speakerMate(team, { src: 'discord', speaker: 'Goomsi 🌸', speaker_id: '42' }).name, 'GoomsiSmurf');
});

test('bot Discord : pote connu qui ne joue pas dans la partie', () => {
  const potes = [{ discord: 'Goomsi', valorant: 'goomsii', id: '42' }];
  assert.strictEqual(m.poteOfSpeaker(potes, { speaker: 'Autre pseudo', speaker_id: '42' }).valorant, 'goomsii');
  assert.strictEqual(m.poteOfSpeaker(potes, { speaker: 'goomsi' }).id, '42');
  assert.strictEqual(m.poteOfSpeaker(potes, { speaker: 'Inconnu', speaker_id: '7' }), null);
  assert.strictEqual(m.poteOfSpeaker(potes, { text: 'sans bot' }), null);
});
