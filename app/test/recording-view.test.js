const test = require('node:test');
const assert = require('node:assert');
const { trackRows, verdict, clock } = require('../src/renderer/recording-view');

const NOW = Date.UTC(2026, 10, 29, 21, 0, 0);
const track = (o) => ({ source: 'x.exe', level: 0.2, seconds: 600, heard_ago: 0.5, error: null, ...o });
const base = { obsConnected: true, recording: true, since: NOW - 3723e3, captureEnabled: true, capturing: true, captureAge: 900 };

test('tout capte : « Ça enregistre bien depuis 1 h 02 »', () => {
  const st = { ...base, capture: { tracks: { game: track(), mic: track(), discord: track(), music: track({ source: null }) } } };
  const v = verdict(st, NOW);
  assert.strictEqual(v.level, 'ok');
  assert.strictEqual(v.title, 'Ça enregistre bien depuis 1 h 02');
  const rows = trackRows(st.capture);
  assert.deepStrictEqual(rows.map((r) => r.level), ['ok', 'ok', 'ok', 'info']);   // pas de Spotify : normal
  assert.ok(rows[0].meter > 0 && rows[0].meter <= 1);
});

test('micro muet depuis longtemps : à vérifier ; jeu dans les menus : normal', () => {
  const st = { ...base, capture: { tracks: { game: track({ heard_ago: 90 }), mic: track({ heard_ago: 200 }),
    discord: track({ source: null }), music: track({ source: null }) } } };
  const rows = trackRows(st.capture);
  assert.deepStrictEqual(rows.map((r) => r.level), ['ok', 'warn', 'info', 'info']);
  assert.match(rows[1].text, /silencieux depuis 3 min/);
  assert.strictEqual(verdict(st, NOW).level, 'warn');
  const never = trackRows({ tracks: { mic: track({ heard_ago: null, seconds: 120 }) } })[1];
  assert.match(never.text, /micro est-il coupé/);
});

test('pas de micro, capture figée, OBS absent, pas d’enregistrement', () => {
  assert.strictEqual(verdict({ ...base, capture: { tracks: { mic: track({ source: null }) } } }, NOW).level, 'bad');
  assert.match(verdict({ ...base, captureAge: 15000, capture: {} }, NOW).detail, /ne répond plus/);
  assert.strictEqual(verdict({ obsConnected: false }, NOW).title, 'OBS pas connecté');
  assert.strictEqual(verdict({ obsConnected: true, recording: false }, NOW).title, "Pas d'enregistrement en cours");
  assert.strictEqual(verdict({ ...base, captureEnabled: false }, NOW).level, 'warn');
  assert.strictEqual(clock(65e3), '1 min 05');
});
