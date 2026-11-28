"""Détourage automatique d'une tête pour les miniatures YouTube (Sky 28/11 : « sans passer par Paint »).

MODNet (détourage de portrait, licence Apache-2.0, ~25 Mo en ONNX) : téléchargé une fois depuis Hugging Face
(Xenova/modnet), dans le même cache que le modèle des sous-titres. La photo du streamer n'est jamais modifiée :
la version détourée est rangée à côté, dans « Têtes/Détourées auto ».
"""
from __future__ import annotations

import hashlib
import os

MODEL_REPO, MODEL_FILE = "Xenova/modnet", "onnx/model.onnx"
CACHE_DIR = "Détourées auto"
_session = None


def _model_path() -> str:
    from huggingface_hub import hf_hub_download
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    try:
        return hf_hub_download(MODEL_REPO, MODEL_FILE, local_files_only=True)
    except Exception:
        return hf_hub_download(MODEL_REPO, MODEL_FILE)


def _sess():
    global _session
    if _session is None:
        import onnxruntime as ort
        _session = ort.InferenceSession(_model_path(), providers=["CPUExecutionProvider"])
    return _session


def read_image(path: str):
    """Image en BGR ou BGRA (chemins avec accents compris, que cv2.imread ne sait pas lire sur Windows)."""
    import cv2
    import numpy as np
    data = np.fromfile(path, dtype=np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_UNCHANGED) if data.size else None


def write_png(path: str, img) -> None:
    import cv2
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise ValueError("PNG")
    buf.tofile(path)


def is_cut_out(img) -> bool:
    """Déjà détourée : il y a une transparence qui couvre une vraie partie de l'image."""
    if img is None or img.ndim != 3 or img.shape[2] != 4:
        return False
    return float((img[:, :, 3] < 128).mean()) > 0.03


def matte(bgr):
    """Masque 0..1 de la personne (MODNet). Petit côté ramené à 512, côtés multiples de 32."""
    import cv2
    import numpy as np
    h, w = bgr.shape[:2]
    k = 512 / min(h, w)
    nh, nw = max(32, int(round(h * k / 32)) * 32), max(32, int(round(w * k / 32)) * 32)
    x = cv2.resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), (nw, nh), interpolation=cv2.INTER_AREA)
    x = ((x.astype(np.float32) / 255.0 - 0.5) / 0.5).transpose(2, 0, 1)[None]
    out = _sess().run(None, {"input": x})[0][0, 0]
    return np.clip(cv2.resize(out, (w, h), interpolation=cv2.INTER_LINEAR), 0.0, 1.0)


def bust(a):
    """Ne garde que la personne : la tache sûre la plus grande (la tête et le haut du corps), puis une forme de
    buste autour de la tête (étroite à la tête, qui s'élargit vers les épaules). Dans une pièce sombre, MODNet
    prend parfois la chaise, une étagère ou un vêtement posé pour un bout de personne : ça les enlève."""
    import cv2
    import numpy as np
    core = (a > 0.92).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(core)
    if n < 2:
        return a
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    n2, lab2 = cv2.connectedComponents((a > 0.3).astype(np.uint8))
    m = np.isin(lab2, np.unique(lab2[(lab == k) & (lab2 > 0)])) & (lab2 > 0)
    h, w = a.shape
    rows = np.where(m.any(axis=1))[0]
    if not len(rows):
        return a
    top, bottom = int(rows[0]), int(rows[-1])
    # Centre de la tête : le sixième le plus haut de la tache sûre.
    py, px = np.where(lab == k)
    cx = float(px[np.argsort(py, kind="stable")[: max(1, len(py) // 6)]].mean())
    # Largeur de la tête : le morceau de ligne qui contient le centre, sur le haut de la personne.
    widths = []
    for y in range(top, min(bottom, top + max(8, (bottom - top) * 2 // 5)) + 1):
        xs = np.where(m[y])[0]
        if not len(xs):
            continue
        c = int(round(cx))
        if not m[y, min(max(c, 0), w - 1)]:
            continue
        l = c
        while l > 0 and m[y, l - 1]:
            l -= 1
        r = c
        while r < w - 1 and m[y, r + 1]:
            r += 1
        widths.append(r - l + 1)
    if not widths:
        return a
    hw = float(np.percentile(widths, 90))
    ys = np.arange(h)[:, None].astype(np.float32)
    neck = top + 1.25 * hw
    half = hw / 2 * 1.2 + np.clip(ys - neck, 0, None) * 1.1
    prior = (np.abs(np.arange(w)[None, :] - cx) <= half) & (ys >= top - 2)
    prior = cv2.GaussianBlur(prior.astype(np.float32), (0, 0), max(1.0, hw / 40))
    return a * m * prior


def cut(bgr, margin: float = 0.04):
    """Image BGRA détourée et recadrée autour de la personne ; None si on ne trouve personne."""
    import numpy as np
    if bgr.ndim == 3 and bgr.shape[2] == 4:
        bgr = bgr[:, :, :3]
    a = bust(matte(bgr))
    # Un peu plus net sur les bords (le halo violet de la miniature cache le reste).
    a = np.clip((a - 0.08) / 0.84, 0.0, 1.0)
    ys, xs = np.where(a > 0.5)
    if len(xs) < 0.02 * a.size:
        return None
    h, w = a.shape
    mx, my = int(w * margin), int(h * margin)
    x0, x1 = max(0, xs.min() - mx), min(w, xs.max() + 1 + mx)
    y0, y1 = max(0, ys.min() - my), min(h, ys.max() + 1 + my)
    rgba = np.dstack([bgr, (a * 255).astype(np.uint8)])
    return rgba[y0:y1, x0:x1]


def cutout_file(path: str, cache_dir: str | None = None) -> str | None:
    """Version détourée d'une photo : la photo elle-même si elle l'est déjà, sinon un PNG détouré mis en cache
    (refait si la photo change). None si ça n'a pas marché (pas de modèle, personne trouvée…)."""
    img = read_image(path)
    if img is None:
        return None
    if is_cut_out(img):
        return path
    st = os.stat(path)
    key = hashlib.sha1(f"{os.path.basename(path)}|{st.st_size}|{int(st.st_mtime)}".encode()).hexdigest()[:10]
    cache_dir = cache_dir or os.path.join(os.path.dirname(path), CACHE_DIR)
    out = os.path.join(cache_dir, f"{os.path.splitext(os.path.basename(path))[0]}-{key}.png")
    if os.path.exists(out):
        return out
    try:
        res = cut(img)
    except Exception:
        return None
    if res is None:
        return None
    os.makedirs(cache_dir, exist_ok=True)
    write_png(out, res)
    return out
