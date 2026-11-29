"""Barre d'avancement de l'analyse qui avance au rythme du temps réel (Sky, 29/11).

Avant : l'image prenait 2 → 85 % et tout le reste (voix, rires, chat du jeu, vocal, Discord…) se tassait entre
86 et 98 %, alors que c'est un tiers du temps → « 96 % en 10 min, puis 5 min pour les 4 derniers ».

Maintenant chaque étape reçoit une part de la barre égale à sa durée habituelle (mesurée sur de vraies VOD,
proportionnelle à la longueur de la vidéo). Une étape qui ne dit pas où elle en est avance toute seule, en
douceur, d'après le temps qu'elle prend d'habitude — sans jamais dépasser sa part ni reculer.
"""
from __future__ import annotations

import math
import threading
import time


class Stages:
    """`plan` : [(clé, secondes attendues)] dans l'ordre. `report(fraction, message)` reçoit l'avancement global."""

    def __init__(self, report, plan: list[tuple[str, float]], tick: float = 1.0, clock=time.monotonic):
        self.report = report
        self.clock = clock
        self.order = [k for k, _ in plan]
        self.secs = {k: max(0.0, s) for k, s in plan}
        self.bands: dict[str, tuple[float, float, float]] = {}
        self._layout(0, 0.0)
        self.key = None
        self.msg = ""
        self.t0 = 0.0
        self.inner = 0.0           # avancement donné par l'étape elle-même (0 à 1)
        self.timed = False
        self.last = 0.0            # dernière valeur envoyée : la barre ne recule jamais
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = None
        if tick:
            self._thread = threading.Thread(target=self._run, args=(tick,), daemon=True)
            self._thread.start()

    def _layout(self, first: int, at: float):
        """Répartit ce qui reste de la barre (à partir de `at`) entre les étapes `order[first:]`."""
        rest = self.order[first:]
        total = sum(self.secs[k] for k in rest) or 1.0
        span = 1.0 - at
        for key in rest:
            share = span * self.secs[key] / total
            self.bands[key] = (at, at + share, max(1.0, self.secs[key]))
            at += share

    def replan(self, secs: dict[str, float]):
        """Nouvelle estimation des étapes à venir (ex. : on connaît enfin les clips). La barre ne recule jamais ;
        s'il reste moins à faire que prévu, la fin de l'étape en cours avance d'un coup jusqu'à la bonne place."""
        with self._lock:
            for k, s in secs.items():
                if k in self.secs:
                    self.secs[k] = max(0.0, s)
            if self.key not in self.order:
                self._layout(0, 0.0)
                return
            i = self.order.index(self.key) + 1
            done = sum(self.secs[k] for k in self.order[:i])
            rest = sum(self.secs[k] for k in self.order[i:])
            a, b, expected = self.bands[self.key]
            b = max(b, done / (done + rest) if done + rest else 1.0)
            self.bands[self.key] = (a, b, expected)
            self._layout(i, b)

    def start(self, key: str, message: str, timed: bool = True):
        """Début d'une étape. `timed` : elle n'indique pas son avancement → la barre avance avec le temps."""
        with self._lock:
            if key not in self.bands:
                return
            self.key, self.msg, self.t0, self.inner, self.timed = key, message, self.clock(), 0.0, timed
            self._emit_locked()

    def sub(self, fraction: float, message: str | None = None):
        """Avancement à l'intérieur de l'étape en cours (0 à 1)."""
        with self._lock:
            self.inner = max(self.inner, min(1.0, max(0.0, fraction)))
            if message:
                self.msg = message
            self._emit_locked()

    def value(self) -> float:
        with self._lock:
            return self._value_locked()

    def _value_locked(self) -> float:
        if self.key is None:
            return 0.0
        a, b, expected = self.bands[self.key]
        f = self.inner
        if self.timed:
            # Courbe douce : ~63 % de la part au temps habituel, ~86 % au double, jamais 100 % avant la fin.
            f = max(f, 0.97 * (1 - math.exp(-(self.clock() - self.t0) / expected)))
        return a + (b - a) * min(1.0, f)

    def _emit_locked(self):
        v = max(self.last, self._value_locked())
        if v > self.last + 1e-4 or self.last == 0.0:
            self.last = v
            self.report(min(0.999, v), self.msg)

    def _run(self, tick):
        while not self._stop.wait(tick):
            with self._lock:
                if self.key is not None:
                    self._emit_locked()

    def finish(self, message: str = "Terminé"):
        self._stop.set()
        self.last = 1.0
        self.report(1.0, message)

    def close(self):
        self._stop.set()
