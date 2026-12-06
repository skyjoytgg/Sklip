"""Vocal du jeu : quel agent parle, et ce qu'il dit → réplique affichée en grand sur la vidéo (agent + texte BD).

Quand un joueur parle dans le vocal de Valorant, le jeu affiche en bas à gauche une ligne par personne qui parle :
l'icône de son agent, son pseudo et « Dans <endroit> - Équipe ». Les lignes s'empilent vers le haut (en 1080p :
icône de 34 px à x = 20, lignes à y = 685, 647, 609…). Sklip reconnaît l'icône (comparaison avec les icônes
officielles des agents), ce qui donne qui parle et quand ; la transcription de la piste du jeu donne ce qu'il dit.
Vérifié sur la VOD du 01/11 (20:06 → 20:42 : bom en Viper, Reyna, Sky en Neon).
"""
from __future__ import annotations

import json
import os
import subprocess

import numpy as np

ICON = 34 / 1080            # taille de l'icône de l'agent (fraction de la hauteur de l'image)
ZONE_X = (0, 90 / 1080)     # zone lue (fractions de la hauteur : l'interface est ancrée à gauche)
ZONE_Y = (520 / 1080, 860 / 1080)
ICON_X = (14 / 1080, 26 / 1080)   # l'icône est toujours à x ≈ 20 px : ailleurs, c'est le décor
MIN_SCORE = 0.72            # ressemblance minimale (les mauvais agents restent sous 0,71)
SCAN_FPS = 2.0
GAP = 1.0                   # deux détections à moins d'1 s : la même prise de parole
WORD_MARGIN = 0.4           # un mot est attribué à l'agent qui parle à ce moment (± 0,4 s)
PHRASE_GAP = 0.9            # silence qui coupe deux répliques
MIN_WORDS = 2
TALK_PAD = 1.0              # transcription : 1 s avant / après chaque prise de parole (début et fin des mots)
TALK_JOIN = 3.0             # deux prises de parole à moins de 3 s : transcrites d'un coup (Whisper aime le contexte)


def load_agents(agents_dir: str) -> list[dict]:
    """Agents téléchargés par l'appli : agents.json + icon_<uuid>.png. [] si absent."""
    try:
        with open(os.path.join(agents_dir, "agents.json"), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    data = data.get("data", data) if isinstance(data, dict) else data
    return [{"uuid": a["uuid"], "name": a["displayName"], "icon": os.path.join(agents_dir, f"icon_{a['uuid']}.png")}
            for a in data if os.path.exists(os.path.join(agents_dir, f"icon_{a['uuid']}.png"))]


def templates(agents: list[dict], size: int) -> list[tuple[dict, np.ndarray, np.ndarray]]:
    import cv2
    out = []
    for a in agents:
        im = cv2.imread(a["icon"], cv2.IMREAD_UNCHANGED)
        if im is None or im.ndim != 3 or im.shape[2] != 4:
            continue
        im = cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA)
        m = (im[..., 3] > 128).astype(np.float32)
        out.append((a, im[..., :3].astype(np.float32), np.dstack([m] * 3)))
    return out


def speakers_in(roi: np.ndarray, tpls, scale: float = 1.0) -> list[tuple[str, float, float]]:
    """Agents qui parlent dans la zone lue (image BGR, en 1080p) : [(uuid, score, y)]."""
    import cv2
    zone = roi.astype(np.float32)
    found = []
    x0, x1 = int(ICON_X[0] * 1080 * scale), int(ICON_X[1] * 1080 * scale) + 1
    for a, t, m in tpls:
        # Seules les positions x0 ≤ x < x1 comptent : on ne compare que la bande utile (même résultat, ~4× plus vite).
        band = zone[:, x0:x1 + t.shape[1] - 1]
        if band.shape[1] < t.shape[1] or band.shape[0] < t.shape[0]:
            continue
        col = np.nan_to_num(cv2.matchTemplate(band, t, cv2.TM_CCOEFF_NORMED, mask=m), nan=0.0, posinf=0.0, neginf=0.0)
        if not col.size:
            continue
        y, x = np.unravel_index(np.argmax(col), col.shape)
        if col[y, x] >= MIN_SCORE:
            found.append((a["uuid"], float(col[y, x]), float(y)))
    # Une ligne = un seul agent (le plus ressemblant).
    found.sort(key=lambda f: -f[1])
    kept: list[tuple[str, float, float]] = []
    for f in found:
        if all(abs(f[2] - k[2]) > 15 * scale for k in kept):
            kept.append(f)
    return kept


def scan_speakers(video: str, start: float, end: float, tpls, fps: float = SCAN_FPS) -> list[tuple[float, str]]:
    """[(temps, uuid)] : qui parle dans le vocal du jeu entre start et end (temps de la vidéo)."""
    H = 1080
    x0, x1 = int(ZONE_X[0] * H), int(ZONE_X[1] * H)
    y0, y1 = int(ZONE_Y[0] * H), int(ZONE_Y[1] * H)
    w, h = x1 - x0, y1 - y0
    # « noref » : les images que rien n'utilise ne sont pas décodées (2 images/s suffisent), ~25 % plus rapide.
    cmd = ["ffmpeg", "-v", "error", "-skip_frame", "noref", "-ss", f"{max(0.0, start):.3f}", "-i", video,
           "-t", f"{end - start:.3f}", "-an",
           "-vf", f"fps={fps},scale=-2:{H},crop={w}:{h}:{x0}:{y0}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    raw = subprocess.run(cmd, capture_output=True).stdout
    n = len(raw) // (w * h * 3)
    frames = np.frombuffer(raw[:n * w * h * 3], np.uint8).reshape(n, h, w, 3)
    # Les images sont comparées en parallèle (OpenCV libère le processeur aux autres fils) : même résultat, plus vite.
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=max(1, min(8, (os.cpu_count() or 2) // 2))) as pool:
        found = list(pool.map(lambda f: speakers_in(f, tpls), frames))
    return [(round(start + i / fps, 2), uuid) for i, f in enumerate(found) for uuid, _, _ in f]


def speaking_spans(dets: list[tuple[float, str]], fps: float = SCAN_FPS) -> list[dict]:
    """Détections → prises de parole [{agent, start, end}] (une détection couvre 1/fps seconde)."""
    spans: dict[str, list[list[float]]] = {}
    for t, a in sorted(dets):
        s = spans.setdefault(a, [])
        if s and t - s[-1][1] <= GAP:
            s[-1][1] = t + 1 / fps
        else:
            s.append([t, t + 1 / fps])
    return sorted(({"agent": a, "start": round(x, 2), "end": round(y, 2)} for a, ss in spans.items() for x, y in ss),
                  key=lambda s: s["start"])


def drop_streamer(spans: list[dict], speech: list[tuple[float, float]], share: float = 0.6) -> list[dict]:
    """Le streamer apparaît aussi dans la liste quand il parle : son agent est celui dont les prises de parole
    tombent surtout pendant sa voix (piste micro). On l'enlève : on ne fait parler que les coéquipiers."""
    if not speech:
        return spans
    def overlap(s):
        return sum(max(0.0, min(s["end"], b) - max(s["start"], a)) for a, b in speech)
    by_agent: dict[str, list[float]] = {}
    for s in spans:
        v = by_agent.setdefault(s["agent"], [0.0, 0.0])
        v[0] += overlap(s)
        v[1] += s["end"] - s["start"]
    me = {a for a, (o, d) in by_agent.items() if d > 0 and o / d >= share}
    return [s for s in spans if s["agent"] not in me]


def own_agents(roster: list[dict] | None, player: str | None) -> dict[int, str]:
    """Agent du streamer dans chaque partie {partie: uuid}, d'après le fil des kills (roster.py) : son pseudo ou
    « Moi » à côté du portrait."""
    from .text import same_player
    out = {}
    for entry in roster or []:
        for p in entry.get("players") or []:
            if same_player(p.get("name"), player):
                out[int(entry["game"])] = p["agent"]
                break
    return out


def clip_game(c: dict) -> int | None:
    """Partie d'un clip : « game:3 » ou meta.game de ses moments."""
    part = str(c.get("part") or "")
    if part.startswith("game:") and part[5:].isdigit():
        return int(part[5:])
    return next((int(m["meta"]["game"]) for m in c.get("moments") or []
                 if isinstance((m.get("meta") or {}).get("game"), int)), None)


def voice_lines(words: list[dict], spans: list[dict]) -> list[dict]:
    """Mots (temps de la vidéo) + prises de parole → répliques [{agent, start, end, text}]."""
    lines: list[dict] = []
    for w in sorted(words, key=lambda w: w["start"]):
        mid = (w["start"] + w["end"]) / 2
        cands = [s for s in spans if s["start"] - WORD_MARGIN <= mid <= s["end"] + WORD_MARGIN]
        if not cands:
            continue
        agent = max(cands, key=lambda s: s["start"])["agent"]     # plusieurs à la fois : le dernier à avoir parlé
        last = lines[-1] if lines else None
        if last and last["agent"] == agent and w["start"] - last["end"] <= PHRASE_GAP:
            last["end"] = round(w["end"], 2)
            last["text"] += " " + w["text"].strip()
        else:
            lines.append({"agent": agent, "start": round(w["start"], 2), "end": round(w["end"], 2), "text": w["text"].strip()})
    return [ln for ln in lines if len(ln["text"].split()) >= MIN_WORDS]


def attach_voices(clips: list[dict], video: str, agents_dir: str | None, transcribe_clip,
                  speech: list | None = None, progress=None, own: dict[int, str] | None = None) -> None:
    """Ajoute clip["voices"] (répliques proposées, pas affichées par défaut) aux clips de jeu.
    transcribe_clip(start, end) → mots de la piste du jeu (temps de la vidéo).
    `own` : agent du streamer par partie (own_agents) : sa voix n'est jamais proposée, même sans piste micro."""
    agents = load_agents(agents_dir) if agents_dir else []
    if not agents:
        return
    tpls = templates(agents, round(ICON * 1080))
    names = {a["uuid"]: a["name"] for a in agents}
    game = [c for c in clips if c.get("layout") != "cam_full"]      # passage discussion : pas de vocal du jeu
    # Optimisation du 29/11 (12 min → quelques minutes sur 3 h 20) : les thèmes reprennent souvent les mêmes passages
    # (Kills, best-of, vidéos YouTube) → chaque passage n'est lu qu'une fois ; et on ne transcrit que les moments où
    # l'icône d'un coéquipier est allumée (avant : le clip entier).
    parts = merge_spans([(c["start"], c["end"]) for c in game], gap=1.0)
    spans: list[dict] = []
    words: list[dict] = []
    for n, (a, b) in enumerate(parts):
        if progress:
            progress(n / max(1, len(parts)))
        try:
            found = speaking_spans(scan_speakers(video, a, b, tpls))
        except Exception:
            found = []
        spans += found
    spans = drop_streamer(spans, speech or [])
    windows = merge_spans([(s["start"] - TALK_PAD, s["end"] + TALK_PAD) for s in spans], gap=TALK_JOIN)
    for a, b in windows:
        try:
            words += transcribe_clip(max(0.0, a), b)
        except Exception:
            pass
    for c in game:
        me = (own or {}).get(clip_game(c))
        mine = [s for s in spans if s["agent"] != me and s["end"] > c["start"] and s["start"] < c["end"]]
        inside = [w for w in words if c["start"] <= (w["start"] + w["end"]) / 2 <= c["end"]]
        lines = voice_lines(inside, mine) if mine else []
        if lines:
            c["voices"] = [{**ln, "name": names.get(ln["agent"], "?"), "on": False, "auto": True} for ln in lines]


def merge_spans(spans: list[tuple[float, float]], gap: float = 0.0) -> list[tuple[float, float]]:
    """Passages qui se touchent (à moins de `gap` s) réunis : [(début, fin)] triés, sans doublon."""
    out: list[list[float]] = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1] + gap:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(round(a, 2), round(b, 2)) for a, b in out]


# ---------- Discord : Sklip propose les phrases, le streamer choisit l'agent ----------
def discord_lines(words: list[dict], speakers: list[dict] | None = None) -> list[dict]:
    """Mots de la piste Discord (temps de la vidéo) → phrases [{start, end, text}] (coupées sur les silences).
    speakers (bot Discord) : la phrase est aussi coupée quand la personne qui parle change (« T'es où ? » / « B site »
    dits par deux potes sans silence entre les deux)."""
    lines: list[dict] = []
    keys: list = []
    for w in sorted(words, key=lambda w: w["start"]):
        t = w["text"].strip()
        if not t:
            continue
        sp = speaker_of(w, speakers) if speakers else None
        k = (sp["id"] or sp["name"]) if sp else None
        last = lines[-1] if lines else None
        other = bool(last) and k is not None and keys[-1] is not None and k != keys[-1]
        if last and w["start"] - last["end"] <= PHRASE_GAP and not other:
            if keys[-1] is None:
                keys[-1] = k
            last["end"] = round(w["end"], 2)
            last["text"] += " " + t
        else:
            lines.append({"start": round(w["start"], 2), "end": round(w["end"], 2), "text": t})
            keys.append(k)
    return [ln for ln in lines if len(ln["text"].split()) >= MIN_WORDS]


SPEAKER_PAD = 0.4           # le bot Discord voit « parle / se tait » avec un peu de retard sur le son
SPEAKER_SHARE = 0.3         # part minimale de la phrase couverte par la personne pour la lui donner


def load_speakers(track: dict | None) -> list[dict]:
    """Qui parle sur Discord (noté par le bot Sklip, speakers.json à côté des pistes) → temps de la vidéo.

    speakers.json : {"spans": [{"id", "name", "user", "start", "end"}]} en heure du PC (s). La piste Discord vérifie
    vidéo(t) = piste(t - offset) et piste(0) = capture.json « started_at » : vidéo = heure - started_at + offset."""
    if not track or not track.get("path"):
        return []
    folder = os.path.dirname(track["path"])
    try:
        with open(os.path.join(folder, "speakers.json"), encoding="utf-8") as f:
            spans = json.load(f).get("spans") or []
        with open(os.path.join(folder, "capture.json"), encoding="utf-8") as f:
            t0 = float(json.load(f)["started_at"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []
    off = float(track.get("offset", 0.0))
    out = []
    for sp in spans:
        try:
            a, b = float(sp["start"]) - t0 + off, float(sp["end"]) - t0 + off
        except (KeyError, TypeError, ValueError):
            continue
        if b > a and sp.get("name"):
            out.append({"start": round(a, 2), "end": round(b, 2), "name": str(sp["name"]), "id": str(sp.get("id") or ""),
                        **({"user": str(sp["user"])} if sp.get("user") else {})})
    return out


def speaker_of(line: dict, speakers: list[dict]) -> dict | None:
    """La personne qui parle le plus pendant la phrase (au moins 30 % de sa durée), ou None."""
    a, b = line["start"], line["end"]
    dur = max(0.3, b - a)
    share: dict[str, float] = {}
    who: dict[str, dict] = {}
    for sp in speakers:
        o = min(b, sp["end"] + SPEAKER_PAD) - max(a, sp["start"] - SPEAKER_PAD)
        if o > 0:
            k = sp["id"] or sp["name"]
            share[k] = share.get(k, 0.0) + o
            who[k] = sp
    if not share:
        return None
    k = max(share, key=share.get)
    return who[k] if share[k] / dur >= SPEAKER_SHARE else None


def attach_discord(clips: list[dict], transcribe_clip, progress=None, speakers: list[dict] | None = None) -> None:
    """Ajoute aux clip["voices"] ce que disent les potes sur Discord (agent à choisir dans l'éditeur).
    transcribe_clip(start, end) → mots de la piste Discord (temps de la vidéo).
    speakers : qui parle quand (bot Discord Sklip, load_speakers) → « speaker » sur chaque phrase, pour que
    l'éditeur retrouve le pote (« Mes potes ») et son agent."""
    # Chaque passage n'est transcrit qu'une fois, même s'il est dans plusieurs thèmes (optimisation du 29/11).
    parts = merge_spans([(c["start"], c["end"]) for c in clips], gap=1.0)
    words: list[dict] = []
    for n, (a, b) in enumerate(parts):
        if progress:
            progress(n / max(1, len(parts)))
        try:
            words += transcribe_clip(a, b)
        except Exception:
            pass
    for c in clips:
        inside = [w for w in words if c["start"] <= (w["start"] + w["end"]) / 2 <= c["end"]]
        lines = discord_lines(inside, speakers)
        for ln in lines:
            sp = speaker_of(ln, speakers or [])
            if sp:
                ln["speaker"] = sp["name"]
                if sp["id"]:
                    ln["speaker_id"] = sp["id"]
                if sp.get("user"):
                    ln["speaker_user"] = sp["user"]
        if lines:
            c["voices"] = sorted((c.get("voices") or []) + [{**ln, "agent": None, "name": "Discord", "src": "discord",
                                                             "on": False, "auto": True} for ln in lines],
                                 key=lambda v: v["start"])
