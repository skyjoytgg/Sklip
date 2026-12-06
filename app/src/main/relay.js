// Client du mini-serveur Sklip (dossier relay/ du dépôt) : la boîte aux lettres entre amis de confiance.
// Identité = le jeton Twitch que Sklip a déjà : le streamer n'a rien à créer ni à régler.

const fs = require('node:fs');

const PART = 1_000_000;   // taille des morceaux envoyés (voir MAX_PART du serveur)

const RETRY_DELAYS = [1000, 4000];
const inviteId = (from, to) => `inv-${from}-${to}`;   // internet qui coupe, serveur surchargé : on réessaie 2 fois

class RelayBox {
  constructor({ url, getToken, fetchImpl = globalThis.fetch, retryDelays = RETRY_DELAYS }) {
    this.url = url.replace(/\/+$/, '');
    this.getToken = getToken;
    this.fetch = fetchImpl;
    this.retryDelays = retryDelays;
  }

  // Toutes les requêtes peuvent être refaites sans risque (le serveur remplace ce qui existe déjà).
  async _call(method, path, body, raw = false) {
    for (let attempt = 0; ; attempt++) {
      let r;
      try {
        r = await this._once(method, path, body);
      } catch (e) {
        if (attempt >= this.retryDelays.length) throw new Error(`Serveur Sklip injoignable (${e.message || e})`);
        await new Promise((ok) => setTimeout(ok, this.retryDelays[attempt]));
        continue;
      }
      if (r.ok) return raw ? new Uint8Array(await r.arrayBuffer()) : r.json();
      if ((r.status >= 500 || r.status === 429) && attempt < this.retryDelays.length) {
        await new Promise((ok) => setTimeout(ok, this.retryDelays[attempt]));
        continue;
      }
      let msg = '';
      try { msg = (await r.json()).error; } catch { /* pas de JSON */ }
      const err = new Error(`Serveur Sklip : ${msg || r.status}`);
      err.status = r.status;
      throw err;
    }
  }

  async _once(method, path, body) {
    const headers = { authorization: `Bearer ${await this.getToken()}` };
    let payload;
    if (body instanceof Uint8Array) { payload = body; headers['content-type'] = 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
    return this.fetch(`${this.url}${path}`, { method, headers, body: payload });
  }

  /** Tous les messages qui me sont adressés (demandes et réponses). */
  async inbox() {
    return (await this._call('GET', '/v1/messages')).map((m) => ({ ...m.body, kind: m.kind, from: m.from, to: m.to, sentAt: m.created }));
  }

  async sendRequest(req) {
    const { local, from, to, id, ...body } = req;   // rien de local n'est envoyé
    await this._call('POST', '/v1/messages', { id: `req-${id}`, kind: 'request', to, body: { id, ...body } });
  }

  /** Réponse, avec l'extrait de webcam envoyé en morceaux. */
  async reply(meta, file) {
    let parts = 0;
    if (file) {
      const buf = fs.readFileSync(file);
      for (let off = 0; off < buf.length; off += PART, parts++) {
        await this._call('PUT', `/v1/files/${encodeURIComponent(meta.id)}/${parts}?to=${encodeURIComponent(meta.to)}`,
          new Uint8Array(buf.subarray(off, off + PART)));
      }
    }
    const { to, from, ...body } = meta;
    await this._call('POST', '/v1/messages', { id: `rep-${meta.id}`, kind: 'reply', to, body: { ...body, parts } });
  }

  async download(id, parts, dest) {
    const chunks = [];
    for (let n = 0; n < parts; n++) chunks.push(await this._call('GET', `/v1/files/${encodeURIComponent(id)}/${n}`, undefined, true));
    fs.writeFileSync(dest, Buffer.concat(chunks.map((c) => Buffer.from(c))));
  }

  /** « Je t'ai ajouté dans mes amis Sklip ». Passe comme une réponse (le serveur ne connaît que demandes et réponses) :
   * les Sklip d'avant l'ignorent, rien à changer sur le serveur. */
  async sendInvite(from, to) {
    const id = inviteId(from, to);
    await this._call('POST', '/v1/messages', { id, kind: 'reply', to, body: { id, type: 'invite' } });
  }

  async dropInvite(from, to) {
    await this._call('DELETE', `/v1/messages/${encodeURIComponent(inviteId(from, to))}`);
  }

  /**
   * Rapport de bug envoyé à Sky (Sky 30/11 : « un bouton rapport de bug pour que tu le reçoives »). Le fichier part
   * compressé en morceaux, puis un message « réponse » de type « bug » (comme les invitations : rien à changer sur le
   * serveur, et les Sklip d'avant l'ignorent). Effacé du serveur dès que Sky l'a récupéré, 7 jours au plus tard.
   */
  async sendBugReport({ from, to, file, note = '', version = '' }) {
    const id = `bug-${from}-${Date.now()}`;
    const buf = require('node:zlib').gzipSync(fs.readFileSync(file));
    if (buf.length > PART * 16) throw new Error('Rapport trop gros');
    let parts = 0;
    for (let off = 0; off < buf.length; off += PART, parts++) {
      await this._call('PUT', `/v1/files/${encodeURIComponent(id)}/${parts}?to=${encodeURIComponent(to)}`,
        new Uint8Array(buf.subarray(off, off + PART)));
    }
    const short = Array.from(String(note || '')).slice(0, 1000).join('');      // pas de moitié d'emoji
    await this._call('POST', '/v1/messages', { id, kind: 'reply', to, body: { id, type: 'bug', parts, note: short, version } });
    return id;
  }

  /** Rapport reçu : écrit (décompressé) dans `dest`, puis effacé du serveur. */
  async receiveBugReport(m, dest) {
    const chunks = [];
    for (let n = 0; n < (m.parts || 0); n++) chunks.push(Buffer.from(await this._call('GET', `/v1/files/${encodeURIComponent(m.id)}/${n}`, undefined, true)));
    fs.writeFileSync(dest, require('node:zlib').gunzipSync(Buffer.concat(chunks)));
    await this._call('DELETE', `/v1/files/${encodeURIComponent(m.id)}`);
    await this._call('DELETE', `/v1/messages/${encodeURIComponent(m.id)}`);
  }

  /** Vocal partagé : prises de parole notées par mon bot (heure du PC, s), déposées sur le tableau du salon. */
  async voicePost(room, spans) {
    if (!spans.length) return;
    await this._call('POST', `/v1/voice/${room}`, { sent: Date.now(), spans });
  }

  /** Vocal partagé : ce que le bot d'un autre streamer a noté dans ce salon entre from et to (heure de mon PC, s). */
  async voiceGet(room, from, to) {
    return this._call('GET', `/v1/voice/${room}?from=${from}&to=${to}&sent=${Date.now()}`);
  }

  /** Une fois la réaction récupérée : tout est effacé du serveur. */
  async cleanup(id) {
    await this._call('DELETE', `/v1/messages/req-${encodeURIComponent(id)}`);
    await this._call('DELETE', `/v1/messages/rep-${encodeURIComponent(id)}`);
    await this._call('DELETE', `/v1/files/${encodeURIComponent(id)}`);
  }
}

module.exports = { RelayBox, PART, RETRY_DELAYS, inviteId };
