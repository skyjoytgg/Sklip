"""Comparer des textes lus à l'écran (OCR) : bannières, fil des kills, pseudos.

Un seul endroit pour enlever les accents et comparer les pseudos (« SkyjoyTGG » / « Skyj0yTGG », « Moi »), utilisé
par ceremony.py, endgame.py, killfeed.py, roster.py et voicechat.py.
"""
from __future__ import annotations

import difflib
import unicodedata

SELF_WORDS = {"MOI", "ME", "YOU", "TOI"}     # pseudo caché par l'option de Valorant : « Moi » dans le fil des kills


def plain(s: str) -> str:
    """Majuscules sans accents, espaces simples : « ACE D’ÉQUIPE » → « ACE D'EQUIPE »."""
    s = unicodedata.normalize("NFKD", str(s).replace("’", "'")).encode("ascii", "ignore").decode()
    return " ".join(s.upper().split())


def name_key(s: str) -> str:
    """Pseudo réduit à ses lettres et chiffres : « Soumi Passion » → « SOUMIPASSION »."""
    return "".join(ch for ch in plain(s) if ch.isalnum())


def is_self(name: str | None) -> bool:
    return bool(name) and name_key(name) in SELF_WORDS


def same_player(name: str | None, player: str | None) -> bool | None:
    """Le pseudo lu est-il celui du streamer ? None si on ne peut pas le dire (rien de lu, pseudo du streamer inconnu)."""
    if not name:
        return None
    if is_self(name):
        return True
    if not player:
        return None
    if is_self(player):              # le streamer cache son pseudo : tout autre nom est celui d'un coéquipier
        return False
    a, b = name_key(name), name_key(player)
    if not a or not b:
        return None
    if a == b or (min(len(a), len(b)) >= 4 and (a in b or b in a)):
        return True
    return difflib.SequenceMatcher(None, a, b).ratio() >= 0.75
