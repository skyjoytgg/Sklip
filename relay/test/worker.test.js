import test from 'node:test';
import assert from 'node:assert';
import { createHandler, memoryStore, twitchValidator, MAX_PART, TTL_MS, VOICE_TTL_MS } from '../src/relay.js';

const tokens = { 'tok-sky': 'sky', 'tok-kamel': 'kamel', 'tok-lea': 'lea' };
function setup() {
  const store = memoryStore();
  let t = 1_000_000;
  const handle = createHandler({ store, validate: async (tok) => tokens[tok] || null, now: () => t });
  const call = async (tok, method, path, body, headers = {}) => {
    const init = { method, headers: { authorization: `Bearer ${tok}`, ...headers } };
    if (body !== undefined) init.body = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
    const r = await handle(new Request(`https://relay.test${path}`, init));
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
  };
  return { store, call, tick: (ms) => { t += ms; } };
}

test('sans connexion Twitch valide : rien', async () => {
  const { call } = setup();
  assert.strictEqual((await call('faux', 'GET', '/v1/messages')).status, 401);
  assert.deepStrictEqual((await call('tok-sky', 'GET', '/v1/ping')).data, { ok: true, login: 'sky' });
});

test('chacun ne lit que ses messages, et ne peut pas se faire passer pour un autre', async () => {
  const { call } = setup();
  const r = await call('tok-sky', 'POST', '/v1/messages', { id: 'req-1', kind: 'request', to: 'kamel', from: 'lea', body: { wall_start: 1 } });
  assert.strictEqual(r.status, 200);
  const k = await call('tok-kamel', 'GET', '/v1/messages');
  assert.strictEqual(k.data.length, 1);
  assert.strictEqual(k.data[0].from, 'sky');                 // l'expéditeur vient du jeton, pas du message
  assert.deepStrictEqual(k.data[0].body, { wall_start: 1 });
  assert.strictEqual((await call('tok-lea', 'GET', '/v1/messages')).data.length, 0);
  // Léa ne peut ni écraser ni effacer le message de Sky.
  assert.strictEqual((await call('tok-lea', 'POST', '/v1/messages', { id: 'req-1', kind: 'request', to: 'lea' })).status, 409);
  assert.strictEqual((await call('tok-lea', 'DELETE', '/v1/messages/req-1')).status, 403);
  assert.strictEqual((await call('tok-kamel', 'DELETE', '/v1/messages/req-1')).status, 200);
  assert.strictEqual((await call('tok-kamel', 'GET', '/v1/messages')).data.length, 0);
});

test('messages invalides refusés', async () => {
  const { call } = setup();
  for (const m of [{ id: 'a b', kind: 'request', to: 'kamel' }, { id: 'x', kind: 'spam', to: 'kamel' },
    { id: 'x', kind: 'request', to: 'Kamel!' }, { id: 'x', kind: 'request', to: 'kamel', body: { s: 'a'.repeat(5000) } }]) {
    assert.ok([400, 413].includes((await call('tok-sky', 'POST', '/v1/messages', m)).status));
  }
});

test('fichier en morceaux : seul le destinataire peut le lire', async () => {
  const { call } = setup();
  const a = new Uint8Array(MAX_PART).fill(7);
  const b = new Uint8Array(10).fill(9);
  assert.strictEqual((await call('tok-kamel', 'PUT', '/v1/files/rep-1/0?to=sky', a)).status, 200);
  assert.strictEqual((await call('tok-kamel', 'PUT', '/v1/files/rep-1/1?to=sky', b)).status, 200);
  assert.strictEqual((await call('tok-kamel', 'PUT', '/v1/files/rep-1/2?to=sky', new Uint8Array(MAX_PART + 1))).status, 413);
  assert.strictEqual((await call('tok-lea', 'PUT', '/v1/files/rep-1/1?to=lea', b)).status, 403);   // pas le sien
  assert.strictEqual((await call('tok-lea', 'GET', '/v1/files/rep-1/0')).status, 404);
  const got = await call('tok-sky', 'GET', '/v1/files/rep-1/1');
  assert.deepStrictEqual([...got.data], [...b]);
  assert.strictEqual((await call('tok-lea', 'DELETE', '/v1/files/rep-1')).status, 403);
  assert.strictEqual((await call('tok-sky', 'DELETE', '/v1/files/rep-1')).status, 200);
  assert.strictEqual((await call('tok-sky', 'GET', '/v1/files/rep-1/0')).status, 404);
});

test('ménage : tout disparaît au bout de 7 jours', async () => {
  const { store, call, tick } = setup();
  await call('tok-sky', 'POST', '/v1/messages', { id: 'req-1', kind: 'request', to: 'kamel' });
  await call('tok-kamel', 'PUT', '/v1/files/rep-1/0?to=sky', new Uint8Array(5));
  tick(TTL_MS + 1);
  await store.purge(1_000_000 + TTL_MS + 1 - TTL_MS);
  assert.strictEqual(store.messages.size, 0);
  assert.strictEqual(store.parts.size, 0);
});

test('jeton Twitch vérifié auprès de Twitch, seulement ceux de Sklip', async () => {
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls++;
    const tok = init.headers.Authorization.slice(6);
    if (tok === 'bon') return new Response(JSON.stringify({ client_id: 'sklip', login: 'Sky' }));
    if (tok === 'autre-appli') return new Response(JSON.stringify({ client_id: 'autre', login: 'pirate' }));
    return new Response('{}', { status: 401 });
  };
  const v = twitchValidator({ TWITCH_CLIENT_ID: 'sklip' }, fetchImpl);
  assert.strictEqual(await v('bon'), 'sky');
  assert.strictEqual(await v('bon'), 'sky');
  assert.strictEqual(calls, 1);                                   // gardé en mémoire 10 min
  assert.strictEqual(await v('autre-appli'), null);
  assert.strictEqual(await v('mauvais'), null);
  assert.strictEqual(await v('dev:sky'), null);                   // jetons factices seulement en mode test local
  assert.strictEqual(await twitchValidator({ DEV_FAKE_AUTH: '1' }, fetchImpl)('dev:Kamel'), 'kamel');
});

const ROOM = 'a'.repeat(64);
const span = (id, start, end, extra = {}) => ({ id, name: `n${id}`, user: `u${id}`, start, end, ...extra });

test('vocal partagé : le bot dépose, l\'autre Sklip relit, à son heure', async () => {
  const { store, call } = setup();                                  // heure du serveur : 1 000 000 ms = 1000 s
  // Le PC de Kamel avance de 3 s : il envoie son heure (1 003 000 ms), ses prises de parole sont recalées.
  const r = await call('tok-kamel', 'POST', `/v1/voice/${ROOM}`, { sent: 1_003_000,
    spans: [span('111111111111111111', 1003, 1005), span('222222222222222222', 1010, 1012, { self: true }),
      { id: 'pas-un-id', start: 1, end: 2 }, span('333333333333333333', 5, 300)] });
  assert.deepStrictEqual(r.data, { ok: true, n: 2 });               // id invalide et parole de 5 min écartés
  // Le PC de Sky retarde de 2 s : il voit tout 2 s plus tôt que le serveur.
  const g = await call('tok-sky', 'GET', `/v1/voice/${ROOM}?from=990&to=1004&sent=998000`);
  assert.strictEqual(g.status, 200);
  assert.deepStrictEqual(g.data, [{ id: '111111111111111111', name: 'n111111111111111111', user: 'u111111111111111111',
    start: 998, end: 1000, by: 'kamel' }]);
  const all = await call('tok-sky', 'GET', `/v1/voice/${ROOM}?from=0&to=2000&sent=1000000`);
  assert.strictEqual(all.data.length, 2);
  assert.strictEqual(all.data[1].self, true);
  assert.strictEqual((await call('tok-sky', 'GET', `/v1/voice/${'b'.repeat(64)}?from=0&to=2000&sent=1000000`)).data.length, 0);
  assert.strictEqual(store.voice.length, 1);
  // Nom avec emoji coupé proprement ; dépôt plus vieux que « from » - 2 min : pas relu.
  await call('tok-kamel', 'POST', `/v1/voice/${ROOM}`, { sent: 1_000_000, spans: [span('444444444444444444', 999, 1000, { name: `${'a'.repeat(63)}🎮🎮` })] });
  const e = await call('tok-sky', 'GET', `/v1/voice/${ROOM}?from=0&to=2000&sent=1000000`);
  assert.strictEqual(e.data.find((x) => x.id === '444444444444444444').name, `${'a'.repeat(63)}🎮`);
  assert.strictEqual((await call('tok-sky', 'GET', `/v1/voice/${ROOM}?from=1200&to=2000&sent=1000000`)).data.length, 0);
});

test('vocal partagé : demandes invalides refusées, effacé au bout de 2 jours', async () => {
  const { store, call, tick } = setup();
  assert.strictEqual((await call('tok-sky', 'POST', '/v1/voice/salon', { sent: 1_000_000, spans: [] })).status, 400);
  assert.strictEqual((await call('tok-sky', 'POST', `/v1/voice/${ROOM}`, { sent: 1_000_000 + 2 * 86400e3, spans: [] })).status, 400);
  assert.strictEqual((await call('tok-sky', 'POST', `/v1/voice/${ROOM}`, { sent: 1_000_000, spans: Array(301).fill(span('111111111111111111', 1, 2)) })).status, 400);
  assert.strictEqual((await call('tok-sky', 'GET', `/v1/voice/${ROOM}?from=5&to=1`)).status, 400);
  assert.strictEqual((await call('faux', 'GET', `/v1/voice/${ROOM}?from=0&to=1&sent=1000000`)).status, 401);
  await call('tok-sky', 'POST', `/v1/voice/${ROOM}`, { sent: 1_000_000, spans: [span('111111111111111111', 990, 991)] });
  tick(VOICE_TTL_MS + 1);
  const later = 1_000_000 + VOICE_TTL_MS + 1;
  assert.strictEqual((await call('tok-lea', 'GET', `/v1/voice/${ROOM}?from=0&to=${later}&sent=${later}`)).data.length, 0);
  await store.purgeVoice(later - VOICE_TTL_MS);
  assert.strictEqual(store.voice.length, 0);
});
