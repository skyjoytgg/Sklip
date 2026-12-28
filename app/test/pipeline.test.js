const test = require('node:test');
const assert = require('node:assert');
const p = require('../src/main/pipeline');

const T0 = Date.parse('2026-11-24T20:00:00Z');

test('marqueurs dans le temps de l\'enregistrement', () => {
  const ms = p.markerMoments([{ at: T0 + 65_000 }, { at: T0 - 5000 }, { at: T0 + 1000, source: 'streamdeck' }], T0);
  assert.deepEqual(ms, [
    { type: 'marker', t: 65, meta: { source: 'raccourci' } },
    { type: 'marker', t: 1, meta: { source: 'streamdeck' } },
  ]);
  assert.deepEqual(p.markerMoments([{ at: T0 }], null), []);
});

test('le live Twitch qui chevauche l\'enregistrement est choisi', () => {
  const pending = [
    { startedAt: T0 - 86400e3, endedAt: T0 - 80000e3 },              // la veille
    { startedAt: T0 - 60e3, endedAt: T0 + 3 * 3600e3, moments: [{ type: 'raid', t: 120 }] },
  ];
  assert.equal(p.pickTwitchData(pending, T0, T0 + 3600e3), pending[1]);
  assert.equal(p.pickTwitchData(pending, T0 + 10 * 3600e3, T0 + 11 * 3600e3), null);
});

test('moments Twitch recalés sur l\'enregistrement + stats', () => {
  const data = { startedAt: T0 - 60e3, endedAt: T0 + 3600e3, moments: [{ type: 'raid', t: 120 }, { type: 'chat_spike', t: 30 }],
    raids: [{ channel: 'Kamel', viewers: 42, at: 'x' }], viewers: [{ viewers: 80 }, { viewers: 134 }] };
  const ex = p.twitchExtras(data, T0);
  assert.deepEqual(ex.moments, [{ type: 'raid', t: 60 }]);         // le live a commencé 60 s avant l'enregistrement
  assert.deepEqual(ex.stats, { raids: [{ channel: 'Kamel', viewers: 42 }], peak_viewers: 134 });
  assert.deepEqual(p.twitchExtras(null, T0), { moments: [], stats: {}, chat: [] });
});

test("messages du chat dans le temps de l'enregistrement (sans les commandes)", () => {
  const data = { startedAt: T0 - 60e3, endedAt: T0 + 3600e3, chat: [
    { at: new Date(T0 + 30e3).toISOString(), user: 'Lila', text: 'trop fort', badges: ['vip'], color: '#FF69B4' },
    { at: T0 + 40e3, user: 'Sky', text: '!clip', badges: ['broadcaster'] },
    { at: T0 - 10e3, user: 'Avant', text: 'avant le début', badges: [] },
  ] };
  assert.deepEqual(p.twitchExtras(data, T0).chat, [{ t: 30, user: 'Lila', text: 'trop fort', color: '#FF69B4', badges: ['vip'] }]);
});

test('titre du stream', () => {
  assert.equal(p.streamTitle('  RANKED PLAT NEON '), 'RANKED PLAT NEON');
  assert.equal(p.streamTitle(null, new Date(2026, 10, 5)), 'Stream du 05/11');
});

test('session de l\'éditeur pour un thème', () => {
  const s = { title: 'T', duration: 100, video: 'v.mkv', folder: 'f', target: 30, themes: ['kills', 'drole'],
    moments: [{ type: 'kill', t: 10 }], clips: { kills: [{ start: 6, end: 12 }], drole: [] } };
  const e = p.editorSession(s, 'drole', { cam: { x: 0, y: 0, w: 0.2, h: 0.3, enabled: true, auto: false } });
  assert.equal(e.theme, 'drole');
  assert.deepEqual(e.clips, []);
  assert.deepEqual(e.cam, { x: 0, y: 0, w: 0.2, h: 0.3 });
  assert.equal(p.editorSession(s, 'inconnu').theme, 'kills');
  assert.equal(p.editorSession(s, 'kills', { cam: { enabled: false } }).cam, null);
});

test('webcam : trouvée toute seule, sinon réglage manuel', () => {
  const det = { x: 0.03, y: 0.05, w: 0.22, h: 0.22, confidence: 0.9 };
  const manual = { x: 0.7, y: 0.7, w: 0.3, h: 0.3, enabled: true };
  assert.deepEqual(p.pickCam({ ...manual, auto: true }, det), { cam: { x: 0.03, y: 0.05, w: 0.22, h: 0.22 }, source: 'auto' });
  assert.deepEqual(p.pickCam({ ...manual, auto: true }, null), { cam: null, source: 'auto_failed' });
  // Pas trouvée dans l'image mais OBS était relié : la scène de jeu montrée le plus longtemps.
  const seg = (start, end, x, type = 'jeu') => ({ start, end, type, cam: { x, y: 0.1, w: 0.2, h: 0.2 } });
  const obs = p.obsCam([seg(0, 50, 0.1), seg(50, 200, 0.7), seg(200, 240, 0.1), seg(240, 900, 0.4, 'discussion'), { start: 0, end: 9, type: 'jeu', cam: null }]);
  assert.deepEqual(p.pickCam({ ...manual, auto: true }, null, obs), { cam: { x: 0.7, y: 0.1, w: 0.2, h: 0.2 }, source: 'obs' });
  assert.equal(p.obsCam(null), null);
  // Coin choisi dans le tuto : à peu près seulement, la webcam trouvée passe devant (pote, 28/12).
  const corner = { x: 1 - 0.22, y: 0, w: 0.22, h: 0.22 * (16 / 9) * (3 / 4), enabled: true, auto: false };
  assert.equal(p.pickCam(corner, det).source, 'auto');
  assert.equal(p.pickCam(corner, null, obs).source, 'obs');
  assert.deepEqual(p.pickCam(corner, null), { cam: { x: corner.x, y: 0, w: 0.22, h: corner.h }, source: 'manual' });
  // Cadre placé dans l'éditeur (arrondi), même collé au coin : jamais remplacé.
  assert.equal(p.pickCam({ x: 0.78, y: 0, w: 0.22, h: 0.2933, enabled: true, auto: false }, det).source, 'manual');
  assert.deepEqual(p.pickCam({ ...manual, auto: false }, det), { cam: { x: 0.7, y: 0.7, w: 0.3, h: 0.3 }, source: 'manual' });
  assert.deepEqual(p.pickCam({ ...manual, enabled: false }, det), { cam: null, source: 'none' });
});

test('ancien live : mis à jour en arrière-plan (rires / cris du 07/12, piste Discord)', () => {
  const pl = require('../src/main/pipeline');
  assert.strictEqual(pl.needsVoiceRefresh({ video: 'v.mkv' }), true);
  assert.strictEqual(pl.needsVoiceRefresh({ video: 'v.mkv', voice_v: 3 }), true);              // pas encore Discord
  assert.strictEqual(pl.needsVoiceRefresh({ video: 'v.mkv', voice_v: 3, discord_speech: [] }), false);
  assert.strictEqual(pl.needsVoiceRefresh({ video: 'v.mkv', voice_v: 2, discord_speech: [] }), true);
  const es = pl.editorSession({ clips: { kills: [] }, themes: ['kills'], discord_speech: [[5, 6], [1, 2]] }, 'kills');
  assert.deepStrictEqual(es.discordSpeech, [[1, 2], [5, 6]]);
});
