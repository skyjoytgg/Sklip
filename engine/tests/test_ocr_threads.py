"""Lecture de texte de Windows appelée par plusieurs fils à la fois (live du 06/12 : « Another RecognizeAsync
operation is already running! », étape sautée et moteur planté)."""
import threading

import numpy as np
import pytest

cv2 = pytest.importorskip("cv2")
pytest.importorskip("winrt.windows.media.ocr")
from sklip_engine import gamechat  # noqa: E402


def test_lectures_en_parallele_sans_erreur():
    img = np.zeros((120, 900, 3), np.uint8)
    cv2.putText(img, "Sage : WELL PLAYED les gars", (10, 70), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (255, 255, 255), 3)
    errors, read = [], []

    def work():
        for _ in range(6):
            try:
                read.append(" ".join(ln["text"] for ln in gamechat.ocr_lines(img)))
            except Exception as e:  # noqa: BLE001
                errors.append(e)

    threads = [threading.Thread(target=work) for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors
    assert len(read) == 36 and all("PLAYED" in r.upper() for r in read)
