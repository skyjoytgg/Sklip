import os

import numpy as np

from sklip_engine import cutout


def _person_matte(h=240, w=420, cx=260):
    """Masque de test : une tête ronde + des épaules, et une « étagère » collée à l'épaule gauche (ce que MODNet
    prend parfois pour un bout de personne dans une pièce sombre)."""
    ys, xs = np.mgrid[0:h, 0:w]
    a = np.zeros((h, w), np.float32)
    a[((xs - cx) / 55.0) ** 2 + ((ys - 90) / 70.0) ** 2 <= 1] = 1.0           # tête
    a[(ys >= 160) & (np.abs(xs - cx) <= 40 + (ys - 160) * 1.0)] = 1.0           # cou / épaules
    a[60:240, 30:80] = 0.95                                                     # étagère à gauche
    a[200:240, 80:200] = 0.95                                                   # reliée aux épaules en bas
    return a


def test_bust_enleve_le_fond_colle_a_la_personne():
    a = _person_matte()
    b = cutout.bust(a)
    assert b[90, 260] > 0.9                 # la tête reste
    assert b[220, 260] > 0.9                # les épaules aussi
    assert b[100:180, 30:80].max() < 0.05   # l'étagère disparaît
    assert b[0:15, :].max() < 0.05          # rien au-dessus de la tête


def test_photo_deja_detouree_gardee_telle_quelle(tmp_path):
    img = np.zeros((100, 80, 4), np.uint8)
    img[20:90, 20:60] = (40, 80, 200, 255)          # la personne, le reste transparent
    p = os.path.join(tmp_path, "Têtes", "rire.png")
    os.makedirs(os.path.dirname(p))
    cutout.write_png(p, img)                          # chemin avec accent : lisible et écrit
    assert cutout.is_cut_out(cutout.read_image(p))
    assert cutout.cutout_file(p) == p
    opaque = img.copy()
    opaque[:, :, 3] = 255
    assert not cutout.is_cut_out(opaque)
    assert not cutout.is_cut_out(opaque[:, :, :3])


def test_photo_detouree_mise_en_cache(tmp_path, monkeypatch):
    calls = []

    def fake_matte(bgr):
        calls.append(1)
        return _person_matte(*bgr.shape[:2])

    monkeypatch.setattr(cutout, "matte", fake_matte)
    p = os.path.join(tmp_path, "choc.jpg")
    cutout.write_png(p, np.full((240, 420, 3), 120, np.uint8))
    out = cutout.cutout_file(p)
    assert out and out != p and os.path.dirname(out).endswith(cutout.CACHE_DIR)
    res = cutout.read_image(out)
    assert res.shape[2] == 4 and cutout.is_cut_out(res)
    assert res.shape[1] < 420                         # recadrée autour de la personne (sans l'étagère)
    assert cutout.cutout_file(p) == out and len(calls) == 1      # pas refait la deuxième fois
    assert os.path.exists(p)                          # la photo du streamer n'est pas touchée


def test_personne_trouvee_ou_pas(tmp_path, monkeypatch):
    monkeypatch.setattr(cutout, "matte", lambda bgr: np.zeros(bgr.shape[:2], np.float32))
    p = os.path.join(tmp_path, "vide.png")
    cutout.write_png(p, np.full((50, 50, 3), 10, np.uint8))
    assert cutout.cutout_file(p) is None
