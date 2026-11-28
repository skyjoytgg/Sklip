import numpy as np

from sklip_engine import ceremony
from sklip_engine.moments import Moment
from sklip_engine.rounds import CLUTCH_MAX_SPAN, Hud, Round


def test_lecture_des_bannieres():
    assert ceremony.read_ceremony("CLUTCH") == "clutch"
    assert ceremony.read_ceremony("clutch bom") == "clutch"
    assert ceremony.read_ceremony("ÉCONOME") == "thrifty"
    assert ceremony.read_ceremony("ACE D’ÉQUIPE") == "team_ace"
    assert ceremony.read_ceremony("TEAM ACE") == "team_ace"
    assert ceremony.read_ceremony("ACE") == "ace"
    assert ceremony.read_ceremony("VICTOIRE Équipe ennemie éliminée") == "win"
    assert ceremony.read_ceremony("POINT GAGNANT") == "win"
    assert ceremony.read_ceremony("DÉSAMORÇAGE") is None


def _banner(text_white: bool) -> np.ndarray:
    img = np.full((160, 540, 3), 90, np.uint8)
    if text_white:
        img[40:110, 150:390] = 250                      # gros texte blanc
    return img


def test_texte_lu_seulement_sur_les_images_avec_banniere():
    calls = []

    def read(img):
        calls.append(1)
        return [{"text": "CLUTCH"}]

    frames = [(10.0, _banner(False)), (10.5, _banner(False)), (11.0, _banner(True))]
    assert ceremony.ceremony_in(iter(frames), read) == {"t": 11.0, "kind": "clutch", "text": "CLUTCH", "name": ""}
    assert len(calls) == 1


def _line(text, y):
    return {"text": text, "words": [{"text": w, "x": 0, "y": y, "w": 10, "h": 10} for w in text.split()]}


def test_pseudo_lu_sous_la_banniere():
    h = _banner(True).shape[0]
    # Le pseudo arrive une image après le gros texte.
    reads = iter([[_line("CLUTCH", 40)], [_line("CLUTCH", 40), _line("bom", 0.9 * h)], [_line("x", 0.9 * h)]])
    frames = [(5.0, _banner(True)), (5.5, _banner(True)), (6.0, _banner(True))]
    c = ceremony.ceremony_in(iter(frames), lambda img: next(reads))
    assert (c["t"], c["kind"], c["name"]) == (5.0, "clutch", "bom")
    # « VICTOIRE » : pas de pseudo à attendre.
    c = ceremony.ceremony_in(iter([(1.0, _banner(True))]), lambda img: [_line("VICTOIRE", 40), _line("Phase", 0.9 * h)])
    assert c["kind"] == "win"
    # « ACE D'ÉQUIPE » dont seul « ACE » est lu : le camp dessous (mal lu) le trahit.
    c = ceremony.ceremony_in(iter([(1.0, _banner(True))]), lambda img: [_line("ACE", 40), _line("OSFÉUSEURS", 0.9 * h)])
    assert (c["kind"], c["name"]) == ("team_ace", "")
    assert ceremony.is_team("DÉFENSEURS") and not ceremony.is_team("SkyjoyTGG") and not ceremony.is_team("bom")



def _hud(t, alive):
    return Hud(np.array(t, float), [None] * len(t), [None] * len(t),
               np.array([a for a, _ in alive]), np.array([b for _, b in alive]))


def test_bannieres_lues_seulement_aux_rounds_gagnes():
    rs = [Round(0, 1, 0, 100, won=True), Round(0, 2, 100, 200, won=False), Round(0, 3, 200, 300, won=True)]
    asked = []

    def frames(t0, t1):
        asked.append((t0, t1))
        return [(t1 - 2, _banner(True))]

    found = ceremony.find_ceremonies(rs, frames, lambda img: [{"text": "CLUTCH" if len(asked) == 1 else "VICTOIRE"}])
    assert asked == [(100 - ceremony.BEFORE, 100 + ceremony.AFTER), (300 - ceremony.BEFORE, 300 + ceremony.AFTER)]
    assert [(c["round"], c["kind"]) for c in found] == [(1, "clutch"), (3, "win")]


def test_clutchs_corriges_par_les_bannieres():
    rs = [Round(0, 1, 0, 100, won=True), Round(0, 2, 100, 200, won=True), Round(0, 3, 200, 300, won=True),
          Round(0, 4, 300, 400, won=True)]
    hud = _hud([50, 60, 70, 160, 170, 260, 270, 360],
               [(2, 3), (1, 3), (1, 2), (3, 2), (2, 1), (1, 2), (1, 1), (1, 2)])
    counted = [Moment("clutch", 75.0, meta={"game": 0, "round": 1, "vs": 3, "t_start": 60.0}),
               Moment("clutch", 180.0, meta={"game": 0, "round": 2, "vs": 2, "t_start": 165.0}),
               Moment("clutch", 380.0, meta={"game": 0, "round": 4, "vs": 2, "t_start": 360.0})]
    cer = [{"t": 98.0, "kind": "clutch", "game": 0, "round": 1},     # confirmé
           {"t": 198.0, "kind": "win", "game": 0, "round": 2},       # Valorant dit « VICTOIRE » : pas un clutch
           {"t": 298.0, "kind": "clutch", "game": 0, "round": 3}]    # raté par le comptage : ajouté
    # round 4 : pas de bannière lue → le clutch compté reste
    out = ceremony.apply_ceremonies(counted, cer, rs, hud, is_alive=lambda t: True)
    assert [(m.meta["round"], m.meta.get("banner", False)) for m in out] == [(1, True), (3, True), (4, False)]
    added = out[1]
    assert added.t == 297.0 and added.meta["t_start"] == 258.0 + 9 and added.meta["vs"] == 2
    # Clutch d'un coéquipier regardé en spectateur : pas pour le streamer.
    assert [m.meta["round"] for m in ceremony.apply_ceremonies([], cer, rs, hud, is_alive=lambda t: t < 200)] == [1]
    # Sans lecture de texte : rien ne change.
    assert ceremony.apply_ceremonies(counted, None, rs, hud, lambda t: True) == counted


def test_a_qui_est_la_banniere():
    alive = lambda t: True
    dead = lambda t: False
    c = {"t": 100.0, "kind": "clutch", "name": "bom"}
    assert not ceremony.is_mine(c, "SkyjoyTGG", alive)              # pseudo d'un mate, même si Sky est en vie
    assert ceremony.is_mine({**c, "name": "SkyjoyTGG"}, "SkyjoyTGG", dead)
    assert ceremony.is_mine({**c, "name": "Skyj0yTGG"}, "SkyjoyTGG", dead)     # lecture un peu ratée
    assert ceremony.is_mine({**c, "name": ""}, "SkyjoyTGG", alive)  # pas de pseudo lu : en vie → à lui
    assert not ceremony.is_mine({**c, "name": ""}, None, dead)
    # Streamer qui cache son pseudo (« Moi » dans le fil) : son vrai pseudo pourrait s'afficher → on regarde s'il vit.
    assert ceremony.is_mine(c, "Moi", alive) and not ceremony.is_mine(c, "Moi", dead)
    ace = {"t": 100.0, "kind": "ace", "name": ""}
    assert ceremony.is_mine(ace, None, dead, kills_in_round=4)
    assert not ceremony.is_mine(ace, None, alive, kills_in_round=1)


def test_moments_des_mates_et_des_autres_bannieres():
    rs = [Round(0, n, (n - 1) * 100, n * 100, won=True) for n in range(1, 6)]
    hud = _hud([50, 60, 70, 160, 170], [(2, 3), (1, 3), (1, 2), (3, 2), (2, 1)])
    mine = [Moment("multikill", 380.0, meta={"game": 0, "round": 4, "count": 4, "kills": [360, 365, 372, 380],
                                             "t_start": 360.0})]
    cer = [{"t": 98.0, "kind": "clutch", "name": "bom", "game": 0, "round": 1},
           {"t": 198.0, "kind": "flawless", "name": "", "game": 0, "round": 2},
           {"t": 298.0, "kind": "ace", "name": "bom", "game": 0, "round": 3},
           {"t": 398.0, "kind": "ace", "name": "SkyjoyTGG", "game": 0, "round": 4},
           {"t": 498.0, "kind": "team_ace", "name": "", "game": 0, "round": 5}]
    out = ceremony.ceremony_moments(mine, cer, rs, hud, lambda t: True, "SkyjoyTGG")
    assert [(m.type, m.meta["round"]) for m in out] == [("clutch_mate", 1), ("flawless", 2), ("ace_mate", 3),
                                                        ("ace", 4), ("team_ace", 5)]
    mate = out[0]
    assert mate.meta["player"] == "bom" and mate.meta["vs"] == 3 and mate.meta["t_start"] == 97.0 - CLUTCH_MAX_SPAN
    assert out[3].score == 100 and out[3].meta["banner"]            # le 4K confirmé en ace par Valorant
    # Le clutch d'un mate écarte le clutch compté par erreur pour le streamer.
    counted = [Moment("clutch", 75.0, meta={"game": 0, "round": 1, "vs": 3, "t_start": 60.0})]
    assert ceremony.apply_ceremonies(counted, cer, rs, hud, lambda t: True, "SkyjoyTGG") == []


def test_texte_clutch_du_mate_sur_la_video():
    from sklip_engine.overlays import overlay_events
    m = {"type": "clutch_mate", "t": 10.0, "meta": {"player": "bom", "vs": 2}}
    ev = overlay_events([m], 0.0, 20.0, {"enabled": True})
    assert any(e.endswith("CLUTCH DE BOM") for e in ev)
    assert not overlay_events([m], 0.0, 20.0, {"enabled": True, "mates": False})
