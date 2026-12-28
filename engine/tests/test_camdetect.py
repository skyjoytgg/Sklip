import os

import numpy as np
import pytest

from sklip_engine.camdetect import H, W, change_map, edge_maps, find_cam_rect, _iou


def _frames(cam=None, n=24, seed=1, hud=True):
    """Images factices : jeu qui change complètement à chaque image, HUD fixe, webcam (pièce fixe + streamer qui bouge)."""
    rng = np.random.default_rng(seed)
    room = rng.integers(40, 200, (H, W)).astype(np.uint8)
    room = np.repeat(np.repeat(room[::6, ::6], 6, 0), 6, 1)[:H, :W]        # pièce : gros motifs fixes
    out = []
    for i in range(n):
        g = rng.integers(0, 255, (H // 9 + 2, W // 9 + 2)).astype(np.uint8)
        f = np.repeat(np.repeat(g, 9, 0), 9, 1)
        dy, dx = (int(v) for v in rng.integers(0, 9, 2))
        f = f[dy:dy + H, dx:dx + W].copy()                                # le jeu : change tout le temps
        if hud:
            f[2:10, 150:330] = 230                                       # bandeau du score (fixe)
            f[250:262, 180:300] = 200                                     # barre de sorts (fixe)
        if cam:
            x, y, w, h = (int(v) for v in (cam[0] * W, cam[1] * H, cam[2] * W, cam[3] * H))
            f[y:y + h, x:x + w] = room[y:y + h, x:x + w]
            f[y:y + h, x + w // 3] = 255                                  # bord d'étagère DANS la webcam
            px = x + w // 2 + int(rng.integers(-w // 6, w // 6))          # le streamer bouge
            f[y + h // 4:y + h, px - w // 6:px + w // 6] = rng.integers(60, 120)
        out.append(f)
    return np.stack(out)


@pytest.mark.parametrize("cam", [(0.026, 0.056, 0.224, 0.222), (0.75, 0.70, 0.22, 0.28), (0.70, 0.05, 0.28, 0.30),
                                 (0.0, 0.62, 0.25, 0.38)])
def test_webcam_trouvee(cam):
    fr = _frames(cam)
    gx, gy = edge_maps(fr)
    r = find_cam_rect(change_map(fr), gx, gy)
    assert r is not None
    for k, v in zip("xywh", cam):
        assert r[k] == pytest.approx(v, abs=0.02), (k, r)


def test_pas_de_webcam():
    fr = _frames(None)
    gx, gy = edge_maps(fr)
    assert find_cam_rect(change_map(fr), gx, gy) is None


def test_autres_scenes_ignorees():
    from sklip_engine.camdetect import pick_times
    # 1 h de stream, partie entre 20 et 50 min : on ne regarde que la partie
    times = pick_times(3600, in_game=list(range(1200, 3000, 2)))
    assert len(times) == 24 and min(times) >= 1200 and max(times) <= 3000
    # trop peu de temps de jeu connu (autre jeu que Valorant) : tout le stream
    times = pick_times(3600, in_game=[100, 200])
    assert min(times) == pytest.approx(180) and max(times) == pytest.approx(3420)



def test_webcam_collee_a_la_mini_carte():
    """Goomsii (28/11) : la mini-carte (calme elle aussi) juste au-dessus de la webcam ; on veut la webcam seule."""
    cam = (0.0, 0.37, 0.31, 0.32)
    fr = _frames(cam)
    rng = np.random.default_rng(7)
    maps = [np.repeat(np.repeat(rng.integers(20, 160, (H // 5, W // 5)).astype(np.uint8), 5, 0), 5, 1)
            for _ in range(5)]                                            # une carte par partie (Lotus, Bind…)
    y0, y1, x1 = int(0.08 * H), int(0.37 * H), int(0.31 * W)
    for i, f in enumerate(fr):
        f[y0:y1, :x1] = maps[i % 5][y0:y1, :x1]                          # la carte de la partie…
        px, py = int(rng.integers(5, x1 - 5)), int(rng.integers(y0 + 5, y1 - 5))
        f[py - 2:py + 2, px - 2:px + 2] = 250                            # … avec un joueur qui bouge
    gx, gy = edge_maps(fr)
    r = find_cam_rect(change_map(fr), gx, gy)
    assert r is not None
    for k, v in zip("xywh", cam):
        assert r[k] == pytest.approx(v, abs=0.02), (k, r)



def test_webcam_avec_cadre_pres_du_coin():
    """VOD du 01/11 (cartes « ce qui change » et bords, gardées dans tests/data) : webcam encadrée à 2,7 % / 5,6 %
    du coin, Sky qui bouge jusqu'en bas de la cam. Avant : rectangle collé au coin de l'image (0 ; 0 ; 25 % ; 27 %)."""
    import os
    d = np.load(os.path.join(os.path.dirname(__file__), "data", "cam-vod-0111.npz"))
    r = find_cam_rect(d["change"].astype(np.float32), d["gx"].astype(np.float32) * 4, d["gy"].astype(np.float32) * 4)
    assert r is not None
    for k, v in zip("xywh", (0.027, 0.056, 0.223, 0.219)):
        assert r[k] == pytest.approx(v, abs=0.006), (k, r)


@pytest.mark.parametrize("case", [44, 50, 80, 112])
def test_webcam_ailleurs_ou_autre_forme(case):
    """Potes (28/12) : vraie webcam recollée ailleurs sur de vraies images de jeu (en haut à droite et en bas à droite
    en hauteur, à gauche au milieu, très grande). L'ancienne recherche se trompait sur les quatre."""
    d = np.load(os.path.join(os.path.dirname(__file__), "data", "cam-places.npz"))
    r = find_cam_rect(d[f"c{case}"].astype(np.float32), d[f"x{case}"].astype(np.float32) * 4,
                      d[f"y{case}"].astype(np.float32) * 4)
    assert r is not None
    true = dict(zip("xywh", (float(v) for v in d[f"t{case}"])))
    assert _iou(r, true) >= 0.85, (r, true)              # ancienne recherche : 0,32 à 0,57


def test_scene_qui_change():
    """La webcam n'est là que pendant les deux premiers tiers du stream : trouvée quand même, jamais inventée."""
    from sklip_engine.camdetect import find_cam
    cam = (0.75, 0.70, 0.22, 0.28)
    fr = np.concatenate([_frames(cam, n=24), _frames(None, n=8, seed=5)])
    r = find_cam(fr)
    assert r is not None and r["x"] == pytest.approx(0.75, abs=0.02) and r["y"] == pytest.approx(0.70, abs=0.02)
    assert find_cam(_frames(None, n=32, seed=6)) is None


def test_chercher_de_nouveau(tmp_path, monkeypatch):
    """« Trouver ma webcam » : l'ancien cache est ignoré ; si rien n'est trouvé, l'ancienne position reste."""
    import json

    from sklip_engine import analyze, camdetect
    (tmp_path / ".sklip").mkdir()
    old, new = {"x": 0.0, "y": 0.0, "w": 0.2, "h": 0.2}, {"x": 0.7, "y": 0.7, "w": 0.2, "h": 0.2}
    (tmp_path / ".sklip" / "cam.json").write_text(json.dumps({"cam": old}))
    f = tmp_path / "session.json"
    f.write_text(json.dumps({"video": "v.mkv", "duration": 100, "cam_detected": old}))
    monkeypatch.setattr(camdetect, "detect_cam", lambda *a: None)
    assert analyze.find_cam_again(str(tmp_path)) is None
    assert json.loads(f.read_text())["cam_detected"] == old
    monkeypatch.setattr(camdetect, "detect_cam", lambda *a: new)
    assert analyze.find_cam_again(str(tmp_path)) == new
    assert json.loads(f.read_text())["cam_detected"] == new
