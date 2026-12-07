"""Modèle des moments détectés et des thèmes de montage."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Iterable

# Découpe autour d'un moment. Au départ 4 s avant / 2 s après, mais Sky (26/11) : « 6 secondes c'est trop court,
# on n'a pas le contexte ni le temps de voir toute l'action » -> on prend large, le streamer rogne dans l'éditeur.
PRE_ROLL = 12.0
POST_ROLL = 5.0
COMBO_LEAD = 6.0                     # multi-kill / ace / clutch : s avant le premier kill
VIEWER_CLIP = (85.0, 10.0)           # clip viewer : créé APRÈS l'action, extrait choisi jusqu'à ~90 s avant
VIEWER_MAX = 100.0
MAX_CLIP = 60.0
# Fins de partie : la bannière arrive à la fin du dernier round ; l'écran du rang dure 1 à 3 s.
TYPE_ROLL = {"victory": (10.0, 8.0), "defeat": (10.0, 8.0), "rr": (3.0, 6.0),
             # Bannières de fin de round (ceremony.py), placées 1 s avant la bannière. Clutch d'un mate : depuis
             # qu'il est seul (meta.t_start) ; ace d'un mate : on ne voit pas ses kills, on prend large.
             "clutch_mate": (6.0, 6.0), "ace_mate": (14.0, 6.0),
             "team_ace": (15.0, 5.0), "flawless": (12.0, 5.0), "thrifty": (12.0, 5.0)}

# Score de base par type (plus c'est haut, plus le moment est prioritaire).
BASE_SCORES: dict[str, float] = {
    "ace": 100,
    "multikill": 70,      # meta.count = 2..4
    "clutch": 80,
    "kill": 30,
    "funny_death": 55,
    "laugh": 45,          # rire du streamer (piste micro)
    "scream": 50,         # cri / exclamation du streamer (piste micro)
    "chat_spike": 40,
    "raid": 75,
    "viewer_peak": 50,
    "viewer_clip": 60,
    "marker": 65,         # raccourci, !clip, Stream Deck
    "victory": 60,        # « VICTOIRE » en fin de partie (meta.score « 13-11 »)
    "defeat": 35,         # « DÉFAITE » en fin de partie : la réaction du streamer
    "rr": 45,             # points de rang gagnés / perdus (meta.rr : +16, -25)
    # Bannières de Valorant (ceremony.py) ; « _mate » : un coéquipier (meta.player), la réaction du streamer
    "clutch_mate": 50,
    "ace_mate": 55,
    "team_ace": 65,       # « ACE D'ÉQUIPE » : les 5 ennemis tués par 5 joueurs différents
    "flawless": 45,       # « SANS FAUTE » : round gagné sans perdre personne
    "thrifty": 40,        # « ÉCONOME » : round gagné en dépensant bien moins que l'adversaire
}

KNIFE_BONUS = 55         # kill au couteau : rare et classe, prioritaire (un kill au couteau seul passe devant un 3K)

MOMENT_TYPES = tuple(BASE_SCORES)

# Thèmes fournis. Les thèmes perso sont des listes de types cochées par le streamer.
THEMES: dict[str, dict] = {
    "kills": {"label": "Kills / Aces / Clutchs", "types": ["ace", "multikill", "clutch", "kill", "victory"]},
    # Les gros moments des coéquipiers (Sky 28/11) : la réaction du streamer devant le clutch ou l'ace de son pote.
    "reactions": {"label": "Réactions des mates", "types": ["clutch_mate", "ace_mate", "team_ace", "flawless", "thrifty"]},
    "drole": {"label": "Moments drôles", "types": ["funny_death", "laugh", "scream", "chat_spike", "marker"]},
    "communaute": {"label": "Moments communauté", "types": ["raid", "viewer_peak", "viewer_clip", "chat_spike"]},
    # Pendant les passages « discussion » (Just Chatting de début / fin de live) : rires, cris, chat qui s'emballe,
    # raids, marqueurs. Rien pendant les parties : la webcam en grand, c'est le streamer qui parle.
    "discussion": {"label": "Discussion (Just Chatting)", "scene": "discussion",
                   "types": ["laugh", "scream", "chat_spike", "raid", "marker", "viewer_clip", "viewer_peak"]},
    # Long live : 60 s des meilleurs moments de tous les types, répartis entre les parties (ajouté tout seul).
    "bestof": {"label": "Best-of du live", "target": 60.0, "spread": True,
               "types": ["ace", "clutch", "multikill", "kill", "funny_death", "laugh", "scream", "chat_spike", "raid",
                         "marker", "viewer_clip", "viewer_peak", "victory", "defeat", "rr", "team_ace",
                         "clutch_mate", "ace_mate", "flawless"]},
}

# Vidéo YouTube longue (8 à 15 min, 16:9) : tout ce qui est bien, dans l'ordre du live, Just Chatting du début en
# premier (voir youtube.py). Ajoutée toute seule aux lives assez longs, comme le best-of.
THEMES["youtube"] = {"label": "Vidéo YouTube (8–15 min)", "long": True, "types": THEMES["bestof"]["types"]}
THEMES["youtube_partie"] = {"label": "Vidéo YouTube : une partie", "long": True,
                            "types": THEMES["bestof"]["types"]}
# Tous les clips du live (Sky 30/11) : chaque moment repéré, tous thèmes confondus, dans l'ordre du live, sans
# limite de durée (« auto » : la durée visée ne compte pas). Proposé dans l'éditeur pour chaque live.
THEMES["tous"] = {"label": "Tous les clips du live", "all": True,
                  "types": sorted({t for k, th in THEMES.items() if not th.get("long") for t in th["types"]})}

# Montage fait avec des clips déposés (Medal ou autres, Sky 07/12) : un morceau par clip, dans l'ordre (compil.py).
THEMES["compil"] = {"label": "Mes clips", "all": True, "types": THEMES["tous"]["types"]}

BESTOF_MIN_DURATION = 45 * 60    # le best-of est ajouté aux lives d'au moins 45 min…
BESTOF_MIN_MOMENTS = 10          # … qui ont au moins 10 moments

# Types qui n'ont de sens qu'en jeu (pas cherchés hors Valorant).
VALORANT_ONLY = {"ace", "multikill", "clutch", "kill", "funny_death", "victory", "defeat", "rr", "clutch_mate",
                 "ace_mate", "team_ace", "flawless", "thrifty"}
MATE_TYPES = ("clutch_mate", "ace_mate")
MATE_LEAD = 8.0                   # clutch d'un mate : ses 8 dernières secondes (3 moments dans 1 min « Réactions »)
REACTIONS_MIN = 2                 # le thème « Réactions des mates » est ajouté tout seul à partir de 2 moments de mates


@dataclass
class Moment:
    type: str
    t: float                      # position dans le stream, en secondes
    score: float | None = None
    meta: dict = field(default_factory=dict)

    def __post_init__(self):
        if self.type not in BASE_SCORES:
            raise ValueError(f"Type de moment inconnu : {self.type}")
        if self.score is None:
            self.score = moment_score(self.type, self.meta)

    def to_dict(self) -> dict:
        return asdict(self)


def moment_score(mtype: str, meta: dict | None = None) -> float:
    meta = meta or {}
    s = BASE_SCORES[mtype]
    if mtype == "multikill":
        s += 10 * max(0, int(meta.get("count", 2)) - 2)  # 3K > 2K, 4K > 3K
    s += KNIFE_BONUS * len(meta.get("knives", []))
    if mtype == "raid":
        s += min(20, int(meta.get("viewers", 0)) / 10)
    if mtype == "chat_spike":
        s += min(25, float(meta.get("intensity", 0)) * 5)
    if mtype == "rr":
        s += min(20, abs(int(meta.get("rr", 0) or 0)) / 2)      # +25 / -25 : plus parlant que +8
    return float(s)


@dataclass
class Clip:
    """Segment de vidéo à monter (un ou plusieurs moments fusionnés)."""
    start: float
    end: float
    moments: list[Moment]
    layout: str = "cam_top"       # mise en page 9:16, modifiable clip par clip
    volumes: dict = field(default_factory=dict)  # surcharge par clip : {"game": 1.0, "mic": 1.0, ...}
    part: str | None = None       # vidéo YouTube : « game:3 » (partie n° 3) ou « talk » (Just Chatting)

    @property
    def duration(self) -> float:
        return self.end - self.start

    @property
    def score(self) -> float:
        # Le meilleur moment compte plein, les autres comptent un peu.
        scores = sorted((m.score for m in self.moments), reverse=True)
        if not scores:                       # passage sans moment (ex. Just Chatting du début de la vidéo YouTube)
            return 0.0
        return scores[0] + 0.25 * sum(scores[1:])

    def to_dict(self) -> dict:
        d = {"start": round(self.start, 3), "end": round(self.end, 3), "layout": self.layout,
             "volumes": self.volumes, "score": round(self.score, 1),
             "moments": [m.to_dict() for m in self.moments]}
        if self.part:
            d["part"] = self.part
        return d


def moments_to_clips(moments: Iterable[Moment], pre: float = PRE_ROLL, post: float = POST_ROLL,
                     stream_duration: float | None = None) -> list[Clip]:
    """Transforme les moments en fenêtres [t-pre, t+post] et fusionne celles qui se chevauchent
    (ex. les kills d'un même multi-kill donnent un seul clip)."""
    ms = sorted(moments, key=lambda m: m.t)
    clips: list[Clip] = []
    for m in ms:
        # Un multi-kill / ace couvre du premier kill (meta.t_start) au dernier (m.t).
        viewer = m.type == "viewer_clip" and pre == PRE_ROLL
        if viewer and m.meta.get("before") is not None:          # passage exact du clip (vod_offset Twitch)
            b, a = float(m.meta["before"]) + 5, float(m.meta.get("after") or 0) + 3
        elif viewer:
            b, a = VIEWER_CLIP
        elif m.type in TYPE_ROLL and pre == PRE_ROLL:
            b, a = TYPE_ROLL[m.type]
        else:
            b, a = pre, post
        first = float(m.meta.get("t_start", m.t))
        if m.type in MATE_TYPES and pre == PRE_ROLL:
            first = max(first, m.t - MATE_LEAD)       # la fin du clutch du mate et la réaction : ~20 s par clip
        start = max(0.0, min(m.t - b, first - (COMBO_LEAD if pre == PRE_ROLL and m.type not in TYPE_ROLL else b)))
        end = m.t + a
        start = max(start, end - (VIEWER_MAX if viewer else MAX_CLIP))
        if stream_duration is not None:
            end = min(end, stream_duration)
        if clips and start <= clips[-1].end:
            clips[-1].end = max(clips[-1].end, end)
            clips[-1].moments.append(m)
        else:
            clips.append(Clip(start, end, [m]))
    return clips
