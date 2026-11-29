"""Qui joue quel agent dans chaque partie (Sky 28/11 : « reconnaître quel pseudo joue quel agent »).

Dans le fil des kills (en haut à droite), chaque ligne commence par le portrait de l'agent du tueur puis son pseudo,
sur fond vert pour un allié (rouge pour un ennemi). Sklip lit les pseudos avec la lecture de texte de Windows et
compare l'image juste à gauche de chaque pseudo aux portraits officiels du fil des kills (killfeed_<uuid>.png,
téléchargés par l'appli, app/src/main/agents.js). Vérifié sur la VOD de Goomsii (« bom » en Sage, ressemblance 0,79
contre 0,65 pour le suivant).

Sert à l'éditeur : pour une phrase entendue sur Discord, le streamer choisit « bom » et Sklip met tout seul l'agent
que bom jouait dans cette partie-là ; les répliques du vocal du jeu affichent aussi le pseudo.
"""
from __future__ import annotations

import collections
import json
import os

import numpy as np

LINE_H = 34 / 1080            # hauteur d'une ligne du fil (et du portrait) en 1080p
SIZES = (0.94, 1.03, 1.12)    # le portrait est un peu plus haut sur une ligne mise en avant (passe décisive)
MIN_SCORE = 0.68
MIN_MARGIN = 0.04             # le meilleur agent doit nettement battre le deuxième
MIN_VOTES = 2
PER_GAME = 40                 # images lues par partie au plus (~0,2 s chacune)
ZONE = (0.55, 0.05, 1.0, 0.32)


def load_portraits(agents_dir: str) -> list[dict]:
    """[{uuid, name, img}] : portraits du fil des kills (fond transparent aplati en gris foncé)."""
    import cv2
    try:
        with open(os.path.join(agents_dir, "agents.json"), encoding="utf-8") as f:
            data = json.load(f).get("data") or []
    except Exception:
        return []
    out = []
    for a in data:
        p = os.path.join(agents_dir, f"killfeed_{a['uuid']}.png")
        im = cv2.imread(p, cv2.IMREAD_UNCHANGED) if os.path.exists(p) else None
        if im is None or im.ndim != 3 or im.shape[2] != 4:
            continue
        al = im[..., 3:] / 255.0
        out.append({"uuid": a["uuid"], "name": a.get("displayName") or "?",
                    "img": (im[..., :3] * al + 40 * (1 - al)).astype(np.float32)})
    return out


def _faces(portraits: list[dict], lh: int) -> list[tuple[dict, list[np.ndarray]]]:
    """Le visage de chaque portrait (le milieu de l'image) aux tailles possibles d'une ligne de `lh` px."""
    import cv2
    out = []
    for p in portraits:
        qs = []
        for k in SIZES:
            th = max(8, int(lh * k))
            q = cv2.resize(p["img"], (2 * th, th), interpolation=cv2.INTER_AREA)
            qs.append(np.ascontiguousarray(q[int(th * 0.1):int(th * 0.9), int(0.6 * th):int(1.4 * th)]))
        out.append((p, qs))
    return out


def best_agent(region: np.ndarray, faces) -> tuple[str | None, float]:
    """Agent dont le portrait est dans `region` (image BGR à gauche d'un pseudo) : (uuid, ressemblance)."""
    import cv2
    reg = region.astype(np.float32)
    scores = []
    for p, qs in faces:
        s = 0.0
        for q in qs:
            if q.shape[0] <= reg.shape[0] and q.shape[1] <= reg.shape[1]:
                r = cv2.matchTemplate(reg, q, cv2.TM_CCOEFF_NORMED)
                s = max(s, float(np.nan_to_num(r).max()))
        scores.append((s, p["uuid"]))
    scores.sort(reverse=True)
    if not scores or scores[0][0] < MIN_SCORE or (len(scores) > 1 and scores[0][0] - scores[1][0] < MIN_MARGIN):
        return None, scores[0][0] if scores else 0.0
    return scores[0][1], scores[0][0]


def _ally_bar(frame: np.ndarray, x: int, y0: int, y1: int) -> bool:
    """Fond juste après le pseudo : vert (allié, vert plus fort que rouge) ou rouge (ennemi)."""
    strip = frame[y0:y1, x + 3:x + 18].astype(np.float32)
    if not strip.size:
        return False
    b, g, r = strip[..., 0].mean(), strip[..., 1].mean(), strip[..., 2].mean()
    return g > r + 4 and g > b - 40


def names_in(frame: np.ndarray, read, faces) -> list[tuple[str, str]]:
    """[(pseudo, uuid de l'agent)] des tueurs alliés visibles dans le fil des kills de cette image."""
    h, w = frame.shape[:2]
    x0, y0, x1, y1 = int(ZONE[0] * w), int(ZONE[1] * h), int(ZONE[2] * w), int(ZONE[3] * h)
    lh = int(LINE_H * h)
    out = []
    for ln in read(frame[y0:y1, x0:x1]):
        words = sorted(ln.get("words") or [], key=lambda wd: wd["x"])
        i = 0
        while i < len(words):
            wd = words[i]
            # Pseudo = mots collés les uns aux autres (« Soumi Passion »).
            j, end = i, wd["x"] + wd["w"]
            while j + 1 < len(words) and words[j + 1]["x"] - end < 0.4 * wd["h"] + 4:
                j += 1
                end = words[j]["x"] + words[j]["w"]
            name = " ".join(x["text"] for x in words[i:j + 1]).strip()
            i = j + 1
            if len(name) < 2:
                continue
            ax, ay = int(wd["x"]) + x0, int(wd["y"] + wd["h"] / 2) + y0
            if not _ally_bar(frame, int(end) + x0, ay - 3, ay + 3):
                continue
            region = frame[max(0, ay - lh // 2 - 4):ay + lh // 2 + 4, max(0, ax - int(2.4 * lh)):max(0, ax - 2)]
            uuid, _ = best_agent(region, faces)
            if uuid:
                out.append((name, uuid))
    return out


def _not_a_name(name: str, agent_names: dict[str, str]) -> bool:
    """Textes lus qui ne sont pas des pseudos : nom d'un agent (« ÉLIMINÉ PAR FADE »), overlay (« Erreur de tir »)."""
    from .killfeed import NAME_STOP
    from .text import name_key
    keys = [name_key(w) for w in name.split()]
    agents = {name_key(n) for n in agent_names.values()}
    return name_key(name) in agents or any(k in NAME_STOP or k in {"DE", "PAR", "ELIMINE"} for k in keys)


def build_roster(seen: dict[int, list[tuple[str, str]]], agent_names: dict[str, str]) -> list[dict]:
    """Lectures par partie → [{game, players: [{name, agent, agent_name, votes}]}] (un agent par joueur)."""
    out = []
    for game in sorted(seen):
        votes = collections.Counter(seen[game])
        by_name: dict[str, tuple[str, int]] = {}
        for (name, uuid), n in votes.most_common():
            if n >= MIN_VOTES and name not in by_name and not _not_a_name(name, agent_names):
                by_name[name] = (uuid, n)
        players, used = [], set()
        for name, (uuid, n) in sorted(by_name.items(), key=lambda kv: -kv[1][1]):
            if uuid in used:                              # un agent par joueur dans une équipe
                continue
            used.add(uuid)
            players.append({"name": name, "agent": uuid, "agent_name": agent_names.get(uuid, "?"), "votes": n})
        if players:
            out.append({"game": game, "players": players[:5]})
    return out


def sample_times(rounds, kill_times: list[float]) -> dict[int, list[float]]:
    """Instants à lire par partie : juste après les kills vus (du streamer et des mates regardés) et fins de round."""
    by_game: dict[int, list[float]] = {}
    for r in rounds:
        ts = [t + d for t in kill_times if r.start <= t < r.end for d in (0.8, 2.5)]
        ts += [max(r.start, r.end - d) for d in (2.0, 5.0)]
        by_game.setdefault(r.game, []).extend(ts)
    out = {}
    for g, ts in by_game.items():
        ts = sorted(set(round(t, 2) for t in ts))
        if len(ts) > PER_GAME:
            step = len(ts) / PER_GAME
            ts = [ts[int(i * step)] for i in range(PER_GAME)]
        out[g] = ts
    return out


def scan_roster(video: str, rounds, kill_times: list[float], agents_dir: str | None, frame=None,
                read=None) -> list[dict] | None:
    """Équipe de chaque partie ; None si les portraits ou la lecture de texte manquent."""
    portraits = load_portraits(agents_dir) if agents_dir else []
    if not portraits or not rounds:
        return None
    if read is None:
        try:
            from .gamechat import _ocr_engine, ocr_lines
            _ocr_engine()
        except Exception:
            return None
        read = ocr_lines
    if frame is None:
        from .killfeed import _frame
        frame = lambda t: _frame(video, t)
    faces = _faces(portraits, int(LINE_H * 1080))
    seen: dict[int, list[tuple[str, str]]] = {}
    # Images lues 4 à la fois (chaque lecture lance FFmpeg, ~0,4 s) puis lues une par une (optimisation du 29/11 :
    # 90 s → ~30 s sur 3 h 20). Par paquets de 16 : peu de mémoire.
    from .kill_detect import pmap

    def grab(t):
        try:
            return frame(t)
        except Exception:
            return None
    todo = [(game, t) for game, ts in sample_times(rounds, kill_times).items() for t in ts]
    for i in range(0, len(todo), 16):
        batch = todo[i:i + 16]
        for (game, _), f in zip(batch, pmap(grab, [t for _, t in batch])):
            if f is None:
                continue
            try:
                seen.setdefault(game, []).extend(names_in(f, read, faces))
            except Exception:
                continue
    return build_roster(seen, {p["uuid"]: p["name"] for p in portraits})
