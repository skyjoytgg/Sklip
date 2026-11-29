// Analyses : une à la fois, les suivantes attendent leur tour ; et pause pendant que le streamer enregistre
// (Sky, 29/11 : « je peux relancer un stream pendant que ça analyse ? » → « les deux »).

/**
 * File d'attente. `run()` d'un travail renvoie une promesse ; le suivant démarre quand elle se termine.
 * `onChange(titles)` : titres des analyses qui attendent (pour l'affichage).
 */
function createQueue({ onChange = () => {} } = {}) {
  const waiting = [];
  let busy = false;
  const titles = () => waiting.map((j) => j.title);
  function pump() {
    if (busy || !waiting.length) return;
    const job = waiting.shift();
    busy = true;
    onChange(titles());
    let p;
    try { p = Promise.resolve(job.run()); } catch (e) { p = Promise.reject(e); }
    p.then(job.resolve, job.reject).finally(() => { busy = false; pump(); });
  }
  return {
    /** Ajoute une analyse ; la promesse se termine avec elle (pas quand elle entre dans la file). */
    add(title, run) {
      return new Promise((resolve, reject) => {
        waiting.push({ title, run, resolve, reject });
        if (busy) onChange(titles());
        pump();
      });
    },
    titles,
    get busy() { return busy; },
  };
}

/**
 * Pause du processus d'analyse. `setPaused(pid, paused)` gèle / dégèle le moteur (commande « pause »).
 * `want(true)` peut arriver avant que le moteur soit lancé : il est gelé dès son lancement (`attach`).
 */
function createPauser({ setPaused, now = Date.now, onChange = () => {} }) {
  let pid = null;
  let wanted = false;
  let pausedAt = null;     // moteur réellement gelé depuis
  let pausedTotal = 0;     // temps passé en pause (pour le temps restant affiché)
  let chain = Promise.resolve();
  const apply = () => {
    chain = chain.then(async () => {
      if (!pid) return;
      if (wanted && pausedAt == null) {
        await setPaused(pid, true);
        pausedAt = now();
        onChange(state());
      } else if (!wanted && pausedAt != null) {
        await setPaused(pid, false);
        pausedTotal += now() - pausedAt;
        pausedAt = null;
        onChange(state());
      }
    }).catch(() => { /* processus déjà fini : rien à faire */ });
    return chain;
  };
  function state() { return { paused: pausedAt != null, pausedAt, pausedTotal }; }
  return {
    attach(newPid) { pid = newPid; pausedAt = null; pausedTotal = 0; return apply(); },
    detach() { pid = null; pausedAt = null; pausedTotal = 0; },
    want(paused) { wanted = !!paused; return apply(); },
    state,
    get wanted() { return wanted; },
    get pid() { return pid; },
  };
}

module.exports = { createQueue, createPauser };
