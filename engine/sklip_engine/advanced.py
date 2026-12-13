"""« Montage avancé » (Sky 12/12) : vitesse d'un clip, transitions entre deux clips, textes libres,
zooms et cadrages à la main avec des images clés (Sky 13/12).

Le clip est d'abord fabriqué normalement (temps du live), puis accéléré ou ralenti d'un bloc : sous-titres, bulles,
effets et bruitages restent calés sans rien recalculer. Les transitions passent en dernier, en temps de la vidéo
finale, et ne changent pas la durée du montage : la moitié sur la fin d'un clip, la moitié sur le début du suivant.
Le fondu enchaîné, lui, pose la suite du clip d'avant sur le début du suivant et l'efface.

Mêmes formules que l'aperçu de l'éditeur (app/src/renderer/advanced-model.js, transitionAt et textState).
"""
from __future__ import annotations

SPEED_MIN, SPEED_MAX = 0.25, 4.0
TRANS_MAX = 2.0
ZOOM_AMOUNT = 0.6
BLUR_STEPS = (8, 20, 40)             # flou en trois paliers (le flou de FFmpeg ne varie pas d'une image à l'autre)
TAIL_BACK = 0.05                     # s : le fondu enchaîné reprend le clip d'avant juste avant sa fin

TEXT_IN, TEXT_OUT, TEXT_MOVE = 0.2, 0.2, 120      # textes libres : apparition, disparition, course (px)


def speed_of(clip) -> float:
    try:
        s = float(getattr(clip, "speed", None) or 1.0)
    except (TypeError, ValueError):
        return 1.0
    return min(SPEED_MAX, max(SPEED_MIN, s))


def out_duration(clip) -> float:
    """Durée du clip dans la vidéo finale (la moitié en x2)."""
    return (clip.end - clip.start) / speed_of(clip)


def tempo_filter(speed: float) -> str:
    """Change la vitesse du son sans changer la voix (atempo ne descend pas sous 0,5 d'un coup)."""
    out = []
    while speed < 0.5:
        out.append("atempo=0.5")
        speed /= 0.5
    out.append(f"atempo={speed:.5f}")
    return ",".join(out)


def _trans(tr, dur: float) -> tuple[str | None, float]:
    if not tr or not tr.get("type"):
        return None, 0.0
    d = min(TRANS_MAX, max(0.0, float(tr.get("dur") or 0)), dur)
    return (tr["type"], d) if d >= 0.05 else (None, 0.0)


def finish_video(inp: str, out: str, dur: float, speed: float, fps: int, w: int, h: int,
                 trans_in: dict | None, trans_out: dict | None, tail: str | None = None) -> str:
    """Graphe qui suit le clip monté [inp] : vitesse, puis transitions. `dur` : durée finale du clip.
    `tail` : étiquette de la suite du clip d'avant (fondu enchaîné), déjà au bon format et au bon rythme."""
    ti, di = _trans(trans_in, dur)
    to, do = _trans(trans_out, dur)
    graph, last, n = [], inp, 0

    def step(filters: str) -> None:
        nonlocal last, n
        graph.append(f"{last}{filters}[adv{n}]")
        last, n = f"[adv{n}]", n + 1

    if abs(speed - 1) > 1e-3:
        step(f"setpts=(PTS-STARTPTS)/{speed:.5f},fps={fps}")
    if ti == "fondu" and tail:
        graph.append(f"{tail}format=yuva420p,fade=t=out:st=0:d={di:.3f}:alpha=1[advt]")
        graph.append(f"{last}[advt]overlay=0:0:eof_action=pass:enable='lt(t,{di:.3f})'[adv{n}]")
        last, n = f"[adv{n}]", n + 1
    s = dur - do                                     # début de la transition de sortie
    u_in, u_out = f"(1-t/{di:.3f})" if di else "0", f"((t-{s:.3f})/{do:.3f})" if do else "0"
    on_in, on_out = f"lt(t,{di:.3f})", f"gte(t,{s:.3f})"

    zoom = [f"{on}*{ZOOM_AMOUNT}*pow({u},2)" for t, on, u in ((ti, on_in, u_in), (to, on_out, u_out)) if t == "zoom"]
    if zoom:
        z = f"(1+{'+'.join(zoom)})"
        step(f"scale=w='2*trunc({w}*{z}/2)':h='2*trunc({h}*{z}/2)':eval=frame,crop={w}:{h}:(iw-{w})/2:(ih-{h})/2")
    # Glissé : l'image file vers la gauche en accélérant, la suivante arrive en freinant. Deux copies côte à côte
    # pour ne jamais montrer de noir ; flou de mouvement au plus fort.
    slide = []
    if ti == "glisse":
        slide.append(f"{on_in}*(1-pow({u_in},2))")
    if to == "glisse":
        slide.append(f"{on_out}*pow({u_out},2)")
    if slide:
        graph.append(f"{last}split=2[advl][advr];[advl][advr]hstack=inputs=2,"
                     f"crop={w}:{h}:x='{w}*min(1,{'+'.join(slide)})':y=0[adv{n}]")
        last, n = f"[adv{n}]", n + 1
    fx = []
    for typ, d, is_in in ((ti, di, True), (to, do, False)):
        if typ == "glisse":
            on = f"lt(t,{d * 0.6:.3f})" if is_in else f"gte(t,{dur - d * 0.6:.3f})"
            fx.append(f"gblur=sigma=24:sigmaV=0.1:enable='{on}'")
        elif typ == "flou":
            for k, sigma in enumerate(BLUR_STEPS):   # de net à très flou en allant vers la coupe
                a, b = d * k / len(BLUR_STEPS), d * (k + 1) / len(BLUR_STEPS)
                a, b = (d - b, d - a) if is_in else (dur - d + a, dur - d + b + (1 if k == 2 else 0))
                fx.append(f"gblur=sigma={sigma}:enable='gte(t,{a:.3f})*lt(t,{b:.3f})'")
        elif typ in ("noir", "flash"):
            color = "black" if typ == "noir" else "white"
            fx.append(f"fade=t={'in' if is_in else 'out'}:st={0 if is_in else dur - d:.3f}:d={d:.3f}:color={color}")
    if fx:
        step(",".join(fx))
    graph.append(f"{last}format=yuv420p{out}")
    return ";".join(graph)


KEY_ZOOM_MAX = 3.0
_DEFAULT_VIEW = (1.0, 0.5, 0.5)


def _ease(kind: str | None, u: str) -> str | None:
    """Arrivée sur une image clé : douce (accélère puis freine), régulière, ou instantanée (None : saut)."""
    if kind == "net":
        return None
    if kind == "lineaire":
        return u
    return f"({u})*({u})*(3-2*({u}))"


def _clean_keys(keys) -> list[dict]:
    out = []
    for k in keys or []:
        try:
            out.append({"t": float(k["t"]), "zoom": min(KEY_ZOOM_MAX, max(1.0, float(k.get("zoom") or 1))),
                        "x": min(1.0, max(0.0, float(k.get("x", 0.5)))), "y": min(1.0, max(0.0, float(k.get("y", 0.5)))),
                        "ease": k.get("ease") or "doux"})
        except (KeyError, TypeError, ValueError):
            continue
    return sorted(out, key=lambda k: k["t"])


def _piecewise(keys: list[dict], attr: str) -> str:
    """Valeur de `attr` au temps t : tenue avant la 1re image clé et après la dernière, interpolée entre deux."""
    expr = f"{keys[-1][attr]:.5f}"
    for a, b in reversed(list(zip(keys, keys[1:]))):
        span = max(1e-3, b["t"] - a["t"])
        e = _ease(b["ease"], f"(t-{a['t']:.4f})/{span:.4f}")
        seg = f"{a[attr]:.5f}" if e is None else f"{a[attr]:.5f}+({b[attr] - a[attr]:.5f})*{e}"
        expr = f"if(lt(t,{b['t']:.4f}),{seg},{expr})"
    return f"if(lt(t,{keys[0]['t']:.4f}),{keys[0][attr]:.5f},{expr})"


def keyframe_filter(keys, w: int, h: int) -> str:
    """Zoom et cadrage animés d'une image w × h : `keys` = [{t, zoom, x, y, ease}] (t en temps du clip, x / y = centre
    de ce qu'on voit, de 0 à 1). L'image est agrandie puis recadrée autour du centre (jamais de bord noir)."""
    ks = _clean_keys(keys)
    if not ks or all((k["zoom"], k["x"], k["y"]) == _DEFAULT_VIEW for k in ks):
        return ""
    z, cx, cy = (_piecewise(ks, a) for a in ("zoom", "x", "y"))
    if len({k["zoom"] for k in ks}) == 1:
        z = f"{ks[0]['zoom']:.5f}"
    return (f"scale=w='2*trunc({w}*({z})/2)':h='2*trunc({h}*({z})/2)':eval=frame,"
            f"crop={w}:{h}:x='clip(({cx})*iw-{w}/2,0,iw-{w})':y='clip(({cy})*ih-{h}/2,0,ih-{h})'")


def held_keys(keys, at: float) -> list[dict]:
    """Cadrage tenu à partir de l'instant `at` (suite d'un clip pour le fondu enchaîné) : une seule image clé."""
    ks = _clean_keys(keys)
    if not ks:
        return []
    last = [k for k in ks if k["t"] <= at]
    k = last[-1] if last else ks[0]
    return [{**k, "t": 0.0}]


def free_text_filter(inp: str, s: dict, k: int, last: str) -> tuple[str, str]:
    """Texte libre (image dessinée par l'éditeur) : apparition fondu, « pop », monte, glisse ou sec.
    `cont_in` / `cont_out` : le texte continue sur le morceau d'à côté (clip coupé en deux), pas d'animation ici."""
    a, b = float(s["start"]), float(s["end"])
    x, y, w = int(s["x"]), int(s["y"]), max(2, int(round(float(s["w"]) / 2)) * 2)
    anim = s.get("anim") or "fondu"
    ti = 0.0 if s.get("cont_in") or anim == "sec" else min(TEXT_IN, (b - a) / 3)
    to = 0.0 if s.get("cont_out") or anim == "sec" else min(TEXT_OUT, (b - a) / 3)
    chain = f"{inp}format=rgba,scale={w}:-1"
    u = f"clip((t-{a:.3f})/{ti:.3f},0,1)" if ti else "1"
    xe, ye = str(x), str(y)
    if ti:
        chain += f",fade=t=in:st={a:.3f}:d={ti * (0.5 if anim == 'pop' else 1):.3f}:alpha=1"
    if to:
        chain += f",fade=t=out:st={b - to:.3f}:d={to:.3f}:alpha=1"
    if ti and anim == "pop":                         # grossit en dépassant un peu, puis se pose
        z = f"(1+2.7*pow({u}-1,3)+1.7*pow({u}-1,2))"
        chain += f",scale=w='max(2,2*trunc({w}*{z}/2))':h=-1:eval=frame"
        xe, ye = f"'{x}+({w}-overlay_w)/2'", f"'{y}+({float(s.get('h') or 0):.1f}-overlay_h)/2'"
    elif ti and anim == "monte":
        ye = f"'{y}+{TEXT_MOVE}*pow(1-{u},3)'"
    elif ti and anim == "glisse":
        xe = f"'{x}+{TEXT_MOVE * 3}*pow(1-{u},3)'"
    chain += (f"[st{k}];{last}[st{k}]overlay=x={xe}:y={ye}:eof_action=pass:"
              f"enable='gte(t,{a:.3f})*lt(t,{b:.3f})'[sto{k}]")
    return chain, f"[sto{k}]"
