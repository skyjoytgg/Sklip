"""Points de sauvegarde de l'analyse (Sky 30/11 : « si la première analyse bug, qu'elle sache où ça s'est arrêté et
garde en mémoire ce qu'elle a déjà analysé »).

- `.sklip/etapes.json` : l'étape en cours et le nombre d'essais de chaque étape. Une étape commencée mais jamais
  finie (Sklip fermé, plantage, blocage) compte comme un essai raté : l'appli peut dire « arrêtée à : Vocal du jeu ».
- Filet de sécurité : une étape facultative (chat du jeu, vocal, Discord…) qui a déjà échoué MAX_TRIES fois est
  sautée à la reprise ; une étape qui lève une erreur est sautée tout de suite. L'analyse finit sans elle, et la
  session dit ce qui manque. Nouvelle version de Sklip : tout est réessayé (le bug est peut-être corrigé).
- `.sklip/transcriptions.json` : ce que Whisper a déjà entendu, passage par passage. Une étape longue (vocal du jeu,
  Discord, chat lu à voix haute) reprend là où elle en était au lieu de tout réécouter.
"""
from __future__ import annotations

import json
import os
import threading
import traceback

MAX_TRIES = 2

LABELS = {
    "image": "Analyse de l'image",
    "hud": "Lecture du score et des joueurs en vie",
    "cam": "Recherche de la webcam",
    "voice": "Écoute de ta voix, des rires et des cris",
    "endgame": "Victoires, défaites et RR",
    "ceremony": "Bannières de fin de round",
    "roster": "Qui joue quel agent",
    "gamechat": "Lecture du chat du jeu",
    "chatread": "Messages du chat lus à voix haute",
    "vocal": "Vocal du jeu : qui parle",
    "discord": "Discord : ce que disent tes potes",
    "focus": "Cadrage des clips webcam",
}


def _read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


class Checkpoint:
    def __init__(self, cache: str, version: str = "", log=None):
        self.path = os.path.join(cache, "etapes.json")
        self.log = log or (lambda msg: None)
        self.lock = threading.Lock()
        d = _read(self.path, {})
        if d.get("version") != version:           # nouvelle version : on réessaie tout
            d = {"version": version}
        self.d = {"version": version, "attempts": d.get("attempts", {}), "current": d.get("current"),
                  "skipped": {}, "errors": d.get("errors", {})}
        self.interrupted = self.d["current"]      # étape où l'analyse d'avant s'est arrêtée (ou None)
        self._save()

    def _save(self):
        with self.lock:
            _write(self.path, self.d)

    def should_skip(self, key: str) -> bool:
        return self.d["attempts"].get(key, 0) >= MAX_TRIES

    def begin(self, key: str) -> bool:
        """Note le début de l'étape. False : elle a déjà échoué trop souvent, on la saute."""
        if self.should_skip(key):
            self.skip(key, f"bloquée {self.d['attempts'][key]} fois")
            return False
        self.d["attempts"][key] = self.d["attempts"].get(key, 0) + 1
        self.d["current"] = key
        self._save()
        return True

    def mark(self, key: str):
        """Étape indispensable (image, score, kills) : jamais sautée, mais notée pour dire où ça s'est arrêté."""
        self.d["attempts"][key] = self.d["attempts"].get(key, 0) + 1
        self.d["current"] = key
        self._save()

    def end(self, key: str):
        self.d["attempts"].pop(key, None)
        self.d["errors"].pop(key, None)
        if self.d["current"] == key:
            self.d["current"] = None
        self._save()

    def skip(self, key: str, reason: str):
        self.d["skipped"][key] = reason
        if self.d["current"] == key:
            self.d["current"] = None
        self.log(f"Étape sautée : {LABELS.get(key, key)} ({reason})")
        self._save()

    def run(self, key: str, fn, default=None):
        """Étape facultative : sautée si elle a déjà bloqué, sautée (avec l'erreur notée) si elle plante."""
        if not self.begin(key):
            return default
        try:
            result = fn()
        except Exception as e:  # noqa: BLE001 — le filet de sécurité : l'analyse continue sans cette étape
            self.d["attempts"][key] = MAX_TRIES             # une erreur ne disparaîtra pas en réessayant
            self.d["errors"][key] = "".join(traceback.format_exception_only(type(e), e)).strip()[-500:]
            self.skip(key, f"erreur : {e}"[:200])
            return default
        self.end(key)
        return result

    def finish(self):
        """Analyse finie : plus d'étape en cours ; les étapes sautées restent notées pour la reprise."""
        self.d["current"] = None
        self._save()

    def skipped(self) -> list[dict]:
        return [{"step": k, "label": LABELS.get(k, k), "reason": r} for k, r in self.d["skipped"].items()]


class TranscriptCache:
    """Transcriptions déjà faites, gardées sur le disque au fur et à mesure (clé : piste + passage)."""

    def __init__(self, cache: str):
        self.path = os.path.join(cache, "transcriptions.json")
        self.data = _read(self.path, {})
        self.lock = threading.Lock()

    def wrap(self, kind: str, fn):
        def cached(a, b):
            key = f"{kind}:{a:.2f}:{b:.2f}"
            if key in self.data:
                return self.data[key]
            words = fn(a, b)
            with self.lock:
                self.data[key] = words
                _write(self.path, self.data)
            return words
        return cached
