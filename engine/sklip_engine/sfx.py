"""Bruitages du montage (Sky 07/12 : « bruitages de transition ») : un « whoosh » sur les coupes entre deux clips et
un « impact » grave sur les gros kills (dernier kill d'un ace, d'un multi-kill, d'un clutch).

Les sons sont fabriqués ici (bruit filtré, sinus grave) : rien à télécharger, aucun droit d'auteur.
Fichiers WAV 48 kHz stéréo, gardés dans le dossier temporaire et refaits s'ils manquent.
"""
from __future__ import annotations

import os
import tempfile
import wave

import numpy as np

RATE = 48000
KINDS = ("whoosh", "impact")
GAIN = {"whoosh": 0.55, "impact": 0.4}     # impact 0.8 → 0.4 (Sky 07/12 : trop fort) ; volume dans le mix du clip (avant le réglage final à -14 LUFS)


def _lowpass(x: np.ndarray, cut: np.ndarray) -> np.ndarray:
    """Filtre passe-bas à une pôle dont la fréquence de coupure change à chaque échantillon."""
    a = 1.0 - np.exp(-2 * np.pi * cut / RATE)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += a[i] * (x[i] - acc)
        y[i] = acc
    return y


def whoosh(dur: float = 0.42, seed: int = 7) -> np.ndarray:
    """Souffle qui monte puis retombe, en passant de gauche à droite."""
    n = int(dur * RATE)
    t = np.linspace(0, 1, n)
    noise = np.random.default_rng(seed).standard_normal(n)
    cut = 300 + 5200 * np.sin(np.pi * t) ** 2                 # le son s'ouvre au milieu
    x = _lowpass(noise, cut) - 0.6 * _lowpass(noise, cut * 0.25)
    env = np.sin(np.pi * np.clip(t * 1.15, 0, 1)) ** 2 * (1 - t) ** 0.3
    x = x * env
    x /= max(1e-9, np.abs(x).max())
    pan = 0.2 + 0.6 * t
    return np.stack([x * (1 - pan) * 1.4, x * pan * 1.4], axis=1).clip(-1, 1)


def impact(dur: float = 0.7, seed: int = 3) -> np.ndarray:
    """Coup grave (« boom ») avec un petit claquement au début."""
    n = int(dur * RATE)
    t = np.arange(n) / RATE
    freq = 38 + 50 * np.exp(-t / 0.06)                        # le grave descend vite
    body = np.sin(2 * np.pi * np.cumsum(freq) / RATE) * np.exp(-t / 0.22)
    click = np.random.default_rng(seed).standard_normal(n) * np.exp(-t / 0.012) * 0.5
    x = body + _lowpass(click, np.full(n, 2500.0))
    x /= max(1e-9, np.abs(x).max())
    return np.stack([x, x], axis=1)


def _write(path: str, x: np.ndarray) -> None:
    data = (np.clip(x, -1, 1) * 32000).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(data.tobytes())


def sound_file(kind: str, folder: str | None = None) -> str:
    """Chemin du fichier WAV du bruitage `kind` (fabriqué la première fois)."""
    if kind not in KINDS:
        raise ValueError(kind)
    folder = folder or os.path.join(tempfile.gettempdir(), "sklip-sfx")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{kind}-v1.wav")
    if not os.path.exists(path):
        tmp = f"{path}.{os.getpid()}.tmp"
        _write(tmp, whoosh() if kind == "whoosh" else impact())
        os.replace(tmp, path)
    return path
