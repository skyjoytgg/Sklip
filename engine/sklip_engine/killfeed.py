"""Fil des kills (en haut à droite) : quelle arme a servi pour un kill du streamer.

Chaque ligne du fil : tueur sur fond vert (allié), icône de l'arme, victime sur fond rouge. Les icônes sont
dessinées en blanc et ont toujours la même forme pour une arme : le couteau est bien plus fin et allongé que
toutes les armes à feu (mesuré sur 150 kills de 2 VOD : couteau 63×12 px en 1080p, armes ≥ 17 px de haut).
Vérifié avec le kill au couteau de Sky à 83:04 de la VOD du 25/11 (« deux coups de shorty puis le couteau »).
"""
from __future__ import annotations

import subprocess

import numpy as np

from .kill_detect import KillEvent, pmap
from .text import SELF_WORDS, name_key, same_player   # noqa: F401 (same_player : utilisé par ceremony, voicechat)

FEED_X = 0.55                 # le fil occupe la droite de l'image…
FEED_Y = (0.05, 0.32)         # … sous le score (jusqu'à 5-6 lignes)
ICON_ZONE = 0.12              # l'arme est dans les derniers 12 % (de la largeur) avant la victime : après elle, de
                              # petites icônes en plus (tir à travers un mur, dans la tête… : Goomsii 28/11, 720p)
KNIFE_MAX_H = 15 / 1080       # hauteur maximale de l'icône du couteau (1080p : 12 px ; armes ≥ 17 px)
KNIFE_MIN_W = 40 / 1080
KNIFE_MIN_RATIO = 4.0         # largeur / hauteur
KNIFE_MIN_FILL = 0.5          # lame pleine (les armes à feu laissent des trous : crosse, poignée)
LOOK_AFTER = (0.5, 1.2)       # le kill arrive dans le fil en même temps que l'emblème
LOOK_BEFORE = 0.4


def weapon_icons(frame: np.ndarray) -> list[dict]:
    """Icônes d'arme des lignes « allié tue ennemi » du fil : [{y, w, h, fill, blob}] (w, h en fraction de la hauteur)."""
    import cv2
    h, w = frame.shape[:2]
    x0, y0, y1 = int(w * FEED_X), int(h * FEED_Y[0]), int(h * FEED_Y[1])
    hsv = cv2.cvtColor(np.ascontiguousarray(frame[y0:y1, x0:]), cv2.COLOR_BGR2HSV)
    H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    teal = ((H >= 72) & (H <= 92) & (S >= 60) & (V >= 110)).astype(np.uint8)
    red = (((H <= 6) | (H >= 172)) & (S >= 70) & (V >= 150)).astype(np.uint8)
    white = ((S <= 70) & (V >= 205)).astype(np.uint8)
    bars = cv2.morphologyEx(teal, cv2.MORPH_CLOSE, np.ones((1, 31), np.uint8))   # relie le vert coupé par le texte
    n, _, st, _ = cv2.connectedComponentsWithStats(bars)
    out = []
    for i in range(1, n):
        x, y, bw, bh, _ = st[i]
        if bw < 0.035 * w or not (0.018 * h <= bh <= 0.05 * h):
            continue
        xe = x + bw
        after = red[y:y + bh, xe:xe + 30]
        if not after.size or after.mean() < 0.3:        # pas de victime rouge juste après : pas une ligne de kill
            continue
        a0 = max(0, xe - int(ICON_ZONE * w))             # l'arme coupe le vert : on regarde aussi avant
        band = white[y + 2:y + bh - 2, a0:xe]
        m, lab, s2, _ = cv2.connectedComponentsWithStats(band)
        if m < 2:
            continue
        j = 1 + int(np.argmax(s2[1:, 4]))                  # l'icône = la plus grosse tache blanche (pas les lettres)
        bx, by, iw, ih, area = s2[j]
        out.append({"y": (y0 + y) / h, "w": iw / h, "h": ih / h, "fill": area / float(iw * ih),
                    "blob": (lab[by:by + ih, bx:bx + iw] == j).astype(np.uint8)})
    return out


def is_knife(icon: dict) -> bool:
    return (icon["h"] <= KNIFE_MAX_H and icon["w"] >= KNIFE_MIN_W and icon["w"] / icon["h"] >= KNIFE_MIN_RATIO
            and icon["fill"] >= KNIFE_MIN_FILL)


def knives_in(frame: np.ndarray) -> int:
    return sum(is_knife(i) for i in weapon_icons(frame))


def _frame(video: str, t: float) -> np.ndarray | None:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, t):.2f}", "-i", video, "-frames:v", "1",
                          "-vf", "scale=1920:1080", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                         capture_output=True).stdout
    if len(raw) != 1920 * 1080 * 3:
        return None
    return np.frombuffer(raw, np.uint8).reshape(1080, 1920, 3)


def knife_kills(video: str, events: list[KillEvent]) -> list[float]:
    """Temps des kills du streamer faits au couteau : une icône de couteau de plus dans le fil juste après le kill."""
    def knife(e):
        try:
            after = max((knives_in(f) for f in (_frame(video, e.t + d) for d in LOOK_AFTER) if f is not None), default=0)
            if not after:
                return False
            before = _frame(video, e.t - LOOK_BEFORE)
            return after > (knives_in(before) if before is not None else 0)
        except Exception:
            return False                # image illisible : le kill reste un kill normal

    mine = [e for e in events if not e.spectating]
    return [round(e.t, 2) for e, k in zip(mine, pmap(knife, mine)) if k]


def confirm_kills(video: str, events: list[KillEvent], frame=None) -> list[KillEvent]:
    """Garde les emblèmes « pâles » quand une ligne « allié tue ennemi » de plus apparaît dans le fil juste après."""
    frame = frame or (lambda t: _frame(video, t))

    def more_lines(e):
        try:
            before = frame(e.t - LOOK_BEFORE)
            n0 = len(weapon_icons(before)) if before is not None else 0
            n1 = max((len(weapon_icons(f)) for f in (frame(e.t + d) for d in LOOK_AFTER) if f is not None), default=0)
            return n1 > n0
        except Exception:
            return False

    return [e for e, ok in zip(events, pmap(more_lines, events)) if ok]


# Menu d'achat (Goomsii 28/11) : ouvert et refermé vite pendant la phase d'achat, ses cases de compétences au centre
# en bas ressemblent 2 à 4 s à l'emblème de kill. Le menu, c'est un grand écran gris foncé : sur 120 vrais kills
# (Sky + Goomsii) au plus 34 % de gris foncé au centre, menu d'achat 54 à 73 %.
MENU_DARK = 0.5


def _small_frame(video: str, t: float, w: int = 480, h: int = 270) -> np.ndarray | None:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, t):.2f}", "-i", video, "-frames:v", "1",
                          "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3) if len(raw) == w * h * 3 else None


def menu_share(frame: np.ndarray) -> float:
    """Part de gris foncé uni au centre-droit de l'image (le menu d'achat)."""
    import cv2
    h, w = frame.shape[:2]
    c = frame[int(0.12 * h):int(0.88 * h), int(0.32 * w):int(0.92 * w)]
    hsv = cv2.cvtColor(np.ascontiguousarray(c), cv2.COLOR_BGR2HSV)
    return float(((hsv[..., 1] < 45) & (hsv[..., 2] >= 15) & (hsv[..., 2] <= 75)).mean())


def drop_menu_kills(video: str, events: list[KillEvent], frame=None) -> list[KillEvent]:
    """Enlève les « kills » vus alors que le menu d'achat est ouvert (pas de kill possible pendant les achats)."""
    frame = frame or (lambda t: _small_frame(video, t))

    def in_menu(e):
        if e.spectating:
            return False
        try:
            f = frame(e.t + 0.3)
            return f is not None and menu_share(f) > MENU_DARK
        except Exception:
            return False

    return [e for e, menu in zip(events, pmap(in_menu, events)) if not menu]


# Pseudo du streamer : son nom est sur la ligne verte du fil juste après chacun de ses kills. Mesuré le 28/11 :
# Sky « SkyjoyTGG » lu sur 18 images sur 20 ; Goomsii cache son pseudo (option de Valorant) : « Moi » 11 sur 20.
NAME_SHARE = 0.4                  # lu sur au moins 40 % des images
NAME_SAMPLES = 20
NAME_STOP = {"ERREUR", "TIR", "PAR", "KILL", "KILLS", "SPIKE", "ROUND", "LES", "DES", "THE", "PERTE"}


def name_from_words(frames_words: list[set[str]]) -> str | None:
    """Mot lu le plus souvent dans le fil après les kills du streamer ; « Moi » s'il cache son pseudo."""
    import collections
    seen = [w for w in frames_words if w]
    if len(seen) < 4:
        return None
    cnt = collections.Counter()
    shown: dict[str, str] = {}
    for words in seen:
        keys = set()
        for w in words:
            k = name_key(w)
            if len(k) >= 2 and k not in NAME_STOP and not k.isdigit():
                keys.add(k)
                shown.setdefault(k, w.strip())
        cnt.update(keys)
    for k, n in sorted(cnt.items(), key=lambda kv: (-kv[1], -len(kv[0]), kv[0])):   # même résultat sur tout PC
        if n < NAME_SHARE * len(seen):
            return None
        if len(k) >= 3 or k in SELF_WORDS:
            return "Moi" if k in SELF_WORDS else shown[k]
    return None


def check_player(player: str | None, roster: list[dict] | None) -> str | None:
    """Pseudo lu dans le fil des kills, vérifié avec le tableau des joueurs (Sky 06/12 : « Perte » au lieu de SkyjoyTGG).

    Le streamer est dans le tableau de chacune de ses parties : un pseudo absent de tous les tableaux est une erreur de
    lecture. On prend alors le joueur présent dans le plus de parties (au moins deux, et seul à ce nombre)."""
    if not roster or player == "Moi":
        return player
    games = [{name_key(p["name"]): p["name"] for p in r.get("players") or [] if p.get("name")} for r in roster]
    games = [g for g in games if g]
    # Ressemblance, pas égalité : le tableau lit parfois « SkyjoyTG6 » ; le pseudo du fil des kills est alors gardé.
    if player and any(same_player(n, player) for g in games for n in g.values()):
        return player
    import collections
    cnt = collections.Counter(k for g in games for k in g)
    shown = {k: v for g in games for k, v in g.items()}
    best = cnt.most_common(2)
    if best and best[0][1] >= 2 and (len(best) == 1 or best[1][1] < best[0][1]):
        return shown[best[0][0]]
    return None


def player_name(video: str, kill_times: list[float], frame=None, read=None) -> str | None:
    """Pseudo du streamer lu dans le fil des kills (None si la lecture de texte manque ou rien de sûr)."""
    if read is None:
        from .gamechat import _ocr_engine, ocr_lines
        _ocr_engine()
        read = ocr_lines
    frame = frame or (lambda t: _frame(video, t))
    ts = sorted(kill_times)
    if len(ts) > NAME_SAMPLES:                       # répartis sur tout le live
        step = len(ts) / NAME_SAMPLES
        ts = [ts[int(i * step)] for i in range(NAME_SAMPLES)]
    found = []
    for t in ts:
        try:
            f = frame(t + 0.8)
            if f is None:
                continue
            h, w = f.shape[:2]
            crop = f[int(FEED_Y[0] * h):int(FEED_Y[1] * h), int(0.70 * w):]
            found.append({wd["text"] for ln in read(crop) for wd in ln.get("words", [])})
        except Exception:
            continue
    return name_from_words(found)
