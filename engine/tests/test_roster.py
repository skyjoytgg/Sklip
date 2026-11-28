import json
import os

import cv2
import numpy as np

from sklip_engine import roster
from sklip_engine.rounds import Round

U1, U2 = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"


def _portrait(seed):
    rng = np.random.default_rng(seed)
    img = np.zeros((128, 256, 4), np.uint8)
    img[..., :3] = cv2.resize(rng.integers(0, 255, (8, 16, 3), dtype=np.uint8), (256, 128), interpolation=cv2.INTER_NEAREST)
    img[..., 3] = 255
    return img


def _agents(tmp_path):
    d = str(tmp_path)
    with open(os.path.join(d, "agents.json"), "w", encoding="utf-8") as f:
        json.dump({"data": [{"uuid": U1, "displayName": "Sage"}, {"uuid": U2, "displayName": "Fade"}]}, f)
    for i, u in enumerate((U1, U2)):
        cv2.imwrite(os.path.join(d, f"killfeed_{u}.png"), _portrait(i))
    return d


def _feed_frame(portrait, name_x=1600, y=140):
    """Image 1080p : une ligne verte du fil des kills avec le portrait juste à gauche du pseudo."""
    f = np.full((1080, 1920, 3), (60, 90, 140), np.uint8)       # décor orangé
    f[y - 17:y + 17, name_x - 6:name_x + 300] = (139, 168, 120)   # barre verte (allié)
    al = portrait[..., 3:] / 255.0
    p = (portrait[..., :3] * al + 40 * (1 - al)).astype(np.uint8)
    q = cv2.resize(p, (68, 34))[:, 17:51 + 17]                    # le portrait est un peu rogné dans le jeu
    f[y - 17:y + 17, name_x - 8 - q.shape[1]:name_x - 8] = q
    return f


def test_pseudo_et_agent_lus_dans_le_fil(tmp_path):
    d = _agents(tmp_path)
    faces = roster._faces(roster.load_portraits(d), 34)
    f = _feed_frame(_portrait(0))
    word = lambda text, x: {"text": text, "x": x - 1056, "y": 140 - 54 - 6, "w": 40, "h": 12}
    read = lambda crop: [{"text": "bom", "words": [word("bom", 1600)]}]
    assert roster.names_in(f, read, faces) == [("bom", U1)]


def test_equipe_de_chaque_partie(tmp_path):
    names = {U1: "Sage", U2: "Fade"}
    seen = {0: [("bom", U1), ("bom", U1), ("Moi", U2), ("Moi", U2), ("Moi", U2), ("bruit", U2)],
            1: [("bom", U2), ("bom", U2), ("Fade", U1), ("Fade", U1), ("Erreur de tir", U1), ("Erreur de tir", U1)]}
    out = roster.build_roster(seen, names)
    assert out == [{"game": 0, "players": [{"name": "Moi", "agent": U2, "agent_name": "Fade", "votes": 3},
                                           {"name": "bom", "agent": U1, "agent_name": "Sage", "votes": 2}]},
                   {"game": 1, "players": [{"name": "bom", "agent": U2, "agent_name": "Fade", "votes": 2}]}]


def test_instants_lus_par_partie():
    rs = [Round(0, 1, 0, 100), Round(0, 2, 100, 200), Round(1, 1, 500, 600)]
    ts = roster.sample_times(rs, [50.0, 550.0])
    assert ts[0] == [50.8, 52.5, 95.0, 98.0, 195.0, 198.0] and ts[1] == [550.8, 552.5, 595.0, 598.0]


def test_sans_portraits_rien(tmp_path):
    assert roster.scan_roster("v", [Round(0, 1, 0, 100)], [], str(tmp_path)) is None
