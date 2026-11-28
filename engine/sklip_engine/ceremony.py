"""Bannière de fin de round de Valorant : « VICTOIRE », « CLUTCH », « ACE », « SANS FAUTE »… (les « cérémonies »).

Sky (28/11) : les clutchs repérés en comptant les joueurs en vie (rounds.find_clutches) peuvent se tromper.
Valorant, lui, écrit « CLUTCH » en grand au milieu en haut de l'écran quand le dernier joueur en vie d'une équipe
gagne le round, avec le pseudo de ce joueur dessous. Live du 28/11 : 7 bannières « CLUTCH » (134 rounds), toutes de
coéquipiers regardés en spectateur (ex. 2:01:34 et 2:16:08, « bom ») ; et 0:53:02, compté comme clutch de Sky par
le comptage, où Valorant affiche seulement « VICTOIRE » : écarté.

Pour chaque round gagné, on relit en net (2 images / s) les quelques secondes autour du changement de score, dans la
zone de la bannière, avec la lecture de texte de Windows (seulement sur les images où il y a du gros texte blanc).
Le pseudo écrit sous la bannière dit à qui est le clutch / l'ace (comparé au pseudo du streamer lu dans le fil
des kills, killfeed.player_name) ; sans pseudo lisible : le clutch est au streamer s'il n'est pas en spectateur.
Ceux des coéquipiers deviennent des moments « (mate) » (Sky : « met bien mates derrière pour qu'on fasse la
différence ») : la réaction du streamer devant le clutch de son pote.
"""
from __future__ import annotations

import numpy as np

BOX = (0.36, 0.10, 0.64, 0.31)     # bannière « CLUTCH » + pseudo dessous (en 1920×1080 : 690–1230, 108–335)
NAME_LINE = 0.72                   # le pseudo : lignes dans le bas de la zone (lu à 0,9 de la hauteur)
BEFORE, AFTER = 6.0, 1.5           # s autour du changement de score lu sur les images clés (lu jusqu'à ~4 s après)
FPS = 2.0
WHITE_MIN = 0.02                   # part de gros pixels blancs pour lancer la lecture du texte

WORDS = {                          # mot lu → cérémonie (français et anglais)
    "CLUTCH": "clutch", "ACE": "ace", "SANS FAUTE": "flawless", "FLAWLESS": "flawless",
    "ECONOME": "thrifty", "THRIFTY": "thrifty", "TEAM ACE": "team_ace", "ACE D'EQUIPE": "team_ace",
    "CLOSER": "closer", "VICTOIRE": "win", "VICTORY": "win", "POINT GAGNANT": "win", "ROUND GAGNE": "win",
}
TEAMS = ("DEFENSEURS", "ATTAQUANTS", "DEFENDERS", "ATTACKERS")   # sous « ACE D'ÉQUIPE » : le camp, pas un pseudo
NAMED = ("clutch", "ace")          # bannières d'un seul joueur, avec son pseudo dessous
NOT_CLUTCH = ("win", "flawless", "thrifty", "team_ace", "closer")   # bannière lue : ce n'était pas un clutch


def _plain(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFKD", str(s).replace("’", "'")).encode("ascii", "ignore").decode()
    return " ".join(s.upper().split())


def read_ceremony(text: str) -> str | None:
    """Texte lu dans la bannière → « clutch », « ace », « flawless »…, « win » (bannière normale) ou None."""
    t = _plain(text)
    for word in sorted(WORDS, key=len, reverse=True):          # « TEAM ACE » avant « ACE »
        if word in t:
            return WORDS[word]
    return None


def white_text(img: np.ndarray) -> float:
    """Part de pixels blanc vif (le gros texte de la bannière)."""
    import cv2
    hsv = cv2.cvtColor(np.ascontiguousarray(img), cv2.COLOR_BGR2HSV)
    return float(((hsv[..., 1] < 50) & (hsv[..., 2] > 215)).mean())


def is_team(name: str) -> bool:
    """« DÉFENSEURS » / « ATTAQUANTS » (même mal lu : « OSFÉUSEURS ») : le camp écrit sous « ACE D'ÉQUIPE »."""
    import difflib
    k = "".join(ch for ch in _plain(name) if ch.isalpha())
    return len(k) >= 6 and any(difflib.SequenceMatcher(None, k, t).ratio() >= 0.6 for t in TEAMS)


def _split(lines: list[dict], height: int) -> tuple[str, str]:
    """(texte de la bannière, pseudo dessous) d'après la hauteur des lignes lues."""
    top, low = [], []
    for ln in lines:
        ys = [w["y"] for w in ln.get("words") or [] if "y" in w]
        (low if ys and min(ys) >= NAME_LINE * height else top).append(ln["text"])
    return " ".join(top), " ".join(low).strip()


def ceremony_in(frames, read) -> dict | None:
    """Première bannière reconnue dans `frames` [(t, image de la zone BOX)] : {"t", "kind", "text", "name"}.
    Le pseudo arrive parfois une image après le gros texte : on regarde encore 2 images."""
    found = None
    left = 0
    for t, img in frames:
        if found is not None:
            if left <= 0:
                break
            left -= 1
        if white_text(img) < WHITE_MIN:
            continue
        text, name = _split(read(img), img.shape[0])
        if found is None:
            kind = read_ceremony(text)
            if not kind:
                continue
            found, left = {"t": round(float(t), 2), "kind": kind, "text": text[:40], "name": ""}, 2
        if name and is_team(name):
            if found["kind"] == "ace":          # Sky 28/11 (Goomsii 3:16:51) : « D'ÉQUIPE » pas lu, le camp dessous
                found["kind"] = "team_ace"
            break
        if name and not read_ceremony(name):
            found["name"] = name[:24]
        if found["name"] or found["kind"] not in NAMED:
            break
    return found


def find_ceremonies(rounds, frames, read) -> list[dict]:
    """Bannière de chaque round gagné : [{"t", "kind", "name", "game", "round"}]. `frames(t0, t1)` → images."""
    out = []
    for r in rounds:
        if not r.won:
            continue
        c = ceremony_in(frames(max(0.0, r.end - BEFORE), r.end + AFTER), read)
        if c:
            out.append({**c, "game": r.game, "round": r.number})
    return out


def scan_ceremonies(video: str, rounds) -> list[dict] | None:
    """find_ceremonies sur un fichier vidéo ; None si la lecture de texte de Windows manque."""
    try:
        from .gamechat import _ocr_engine, ocr_lines
        _ocr_engine()
    except Exception:
        return None
    from .endgame import _frames
    zone = lambda t0, t1: _frames(video, t0, t1 - t0, fps=FPS, keyframes=False, box=BOX)
    return find_ceremonies(rounds, zone, ocr_lines)


def _key(c_or_m) -> tuple:
    meta = c_or_m.meta if hasattr(c_or_m, "meta") else c_or_m
    return meta.get("game"), meta.get("round")


def is_mine(c: dict, player: str | None, is_alive, kills_in_round: int = 0) -> bool:
    """La bannière « CLUTCH » / « ACE » est-elle celle du streamer ?
    Pseudo sous la bannière = celui du streamer (ou « Moi ») → oui ; autre pseudo → non (sauf si le streamer cache
    le sien : son vrai pseudo pourrait s'afficher). Sinon : clutch → streamer pas en spectateur ;
    ace → le streamer a fait au moins 4 kills dans le round."""
    from .killfeed import SELF_WORDS, _name_key, same_player
    same = same_player(c.get("name"), player)
    hidden = bool(player) and _name_key(player) in SELF_WORDS
    if same is True:
        return True
    if same is False and not hidden:
        return False
    if c["kind"] == "clutch":
        return bool(is_alive(c["t"] - 0.5))
    return kills_in_round >= 4


def _clutch_span(c: dict, rounds, hud) -> tuple[float, float, int | None]:
    """(fin, début, 1vX) du clutch d'après le bandeau : depuis qu'il ne reste qu'un joueur de l'équipe."""
    from .rounds import CLUTCH_MAX_SPAN
    r = next((x for x in rounds if (x.game, x.number) == (c["game"], c["round"])), None)
    t_end = c["t"] - 1.0
    start = t_end - CLUTCH_MAX_SPAN
    vs = None
    if r is not None and hud is not None:
        sel = (hud.t >= r.start) & (hud.t < c["t"]) & (hud.alive_left == 1)
        if sel.any():
            start = max(start, float(hud.t[sel][0]) - 2.0)
            vs = int(hud.alive_right[sel].max()) or None
    return round(t_end, 2), round(max(start, t_end - CLUTCH_MAX_SPAN), 2), vs


def apply_ceremonies(clutches: list, ceremonies: list[dict] | None, rounds, hud, is_alive, player=None) -> list:
    """Clutchs du streamer d'après les bannières. `clutches` : ceux du comptage des joueurs (Moment).
    - bannière « CLUTCH » du streamer (is_mine) → clutch (ajouté s'il manquait) ;
    - round dont la bannière a été lue et dit autre chose (« VICTOIRE », « SANS FAUTE »…) → clutch compté écarté ;
      une bannière « CLUTCH » d'un coéquipier l'écarte aussi ;
    - sans lecture de texte (None) : les clutchs comptés restent tels quels."""
    from .moments import Moment
    if ceremonies is None:
        return clutches
    seen = {_key(c): c for c in ceremonies}

    def keeps(m):
        c = seen.get(_key(m))
        if c is None:
            return True
        if c["kind"] in NOT_CLUTCH:
            return False
        return c["kind"] != "clutch" or is_mine(c, player, is_alive)

    keep = [m for m in clutches if keeps(m)]
    for c in ceremonies:
        if c["kind"] != "clutch" or not is_mine(c, player, is_alive):
            continue
        known = next((m for m in keep if _key(m) == _key(c)), None)
        if known is not None:
            known.meta["banner"] = True
            continue
        t_end, start, vs = _clutch_span(c, rounds, hud)
        meta = {"game": c["game"], "round": c["round"], "t_start": start, "banner": True}
        if vs:
            meta["vs"] = vs
        keep.append(Moment("clutch", t_end, meta=meta))
    return sorted(keep, key=lambda m: m.t)


def ceremony_moments(moments: list, ceremonies: list[dict] | None, rounds, hud, is_alive, player=None) -> list:
    """Ajoute aux moments du streamer (kills, clutchs…) ceux des autres bannières :
    - « ACE » du streamer : son multi-kill du round devient un ace (confirmé par Valorant) ;
    - « CLUTCH » / « ACE » d'un coéquipier → clutch_mate / ace_mate (avec son pseudo) ;
    - « ACE D'ÉQUIPE », « SANS FAUTE », « ÉCONOME » → team_ace, flawless, thrifty."""
    from .moments import Moment
    if not ceremonies:
        return moments
    out = list(moments)
    for c in ceremonies:
        kind, t_end = c["kind"], round(c["t"] - 1.0, 2)
        base = {"game": c["game"], "round": c["round"], "banner": True}
        if c.get("name"):
            base["player"] = c["name"]
        if kind == "ace":
            mine = next((m for m in out if m.type in ("multikill", "ace") and _key(m) == _key(c)), None)
            kills = int(mine.meta.get("count", 0)) if mine is not None else 0
            if is_mine(c, player, is_alive, kills):
                if mine is not None:
                    from .moments import moment_score
                    mine.type = "ace"
                    mine.meta["banner"] = True
                    mine.score = moment_score("ace", mine.meta)
                continue                               # sans kills lus, pas d'ace inventé
            out.append(Moment("ace_mate", t_end, meta=base))
        elif kind == "clutch":
            if is_mine(c, player, is_alive):
                continue                               # déjà dans les clutchs du streamer (apply_ceremonies)
            t_end, start, vs = _clutch_span(c, rounds, hud)
            meta = {**base, "t_start": start}
            if vs:
                meta["vs"] = vs
            out.append(Moment("clutch_mate", t_end, meta=meta))
        elif kind in ("team_ace", "flawless", "thrifty"):
            out.append(Moment(kind, t_end, meta=base))
    return sorted(out, key=lambda m: m.t)
