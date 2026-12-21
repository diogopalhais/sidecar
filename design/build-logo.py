#!/usr/bin/env python3
"""Builds every logo file from design/ward.png.

design/ward-original.png is the source art at its true size, one value per pixel
(200 x 200, with its dark background). design/ward.png is the ward cut out of
it (105 x 140). Run this after changing either, from the repo root:

    python3 design/build-logo.py      (needs Pillow and numpy)

It writes two kinds of picture, each in three moods (the eye recoloured only):
  - plain: the art scaled down smoothly, for 32 px and below (the app's header
    and tab icon, the website's small logos). Dithering would turn to noise there.
  - dithered: the art in six colours with an 8 x 8 ordered dither, for 48 px and
    up (the empty state, the website's install section, the README).
Every file is drawn at twice its display size, for Retina screens.
Moods: watch (as drawn), alert (the eye burns brighter and lights the stone
around it: a session waits on you), sleep (the eye dims to an ember).
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = Image.open(ROOT / "design" / "ward.png").convert("RGBA")

# The six colours of the dithered version: dark, mid and light stone, gold, orange, peach.
PALETTE = np.array([[30, 44, 38], [64, 98, 78], [124, 160, 134], [204, 146, 70], [240, 110, 64], [250, 212, 168]], float)
BAYER = (np.array([
    [0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21],
]) + 0.5) / 64


def eye_mask(img: Image.Image) -> np.ndarray:
    """The eye: the largest connected patch of orange and peach pixels (the asterisk included)."""
    a = np.asarray(img).astype(int)
    r, g, al = a[..., 0], a[..., 1], a[..., 3]
    m = (al > 0) & (r > g + 30) & (r > 140)
    h, w = m.shape
    label = np.zeros((h, w), int)
    best, best_size, n = 0, 0, 0
    for y in range(h):
        for x in range(w):
            if not m[y, x] or label[y, x]:
                continue
            n += 1
            stack, size = [(y, x)], 0
            label[y, x] = n
            while stack:
                cy, cx = stack.pop()
                size += 1
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not label[ny, nx]:
                            label[ny, nx] = n
                            stack.append((ny, nx))
            if size > best_size:
                best, best_size = n, size
    return label == best


EYE = eye_mask(SRC)


def mood(name: str) -> Image.Image:
    """The ward with its eye recoloured for a mood, at its true size."""
    a = np.asarray(SRC).astype(float)
    rgb = a[..., :3]
    if name == "alert":
        # The eye burns: lighter and warmer, and its light falls on the stone around it.
        rgb[EYE] = rgb[EYE] * 0.55 + np.array([255, 236, 196]) * 0.45
        ys, xs = np.nonzero(EYE)
        cy, cx, radius = ys.mean(), xs.mean(), max(np.ptp(ys), np.ptp(xs)) / 2
        yy, xx = np.mgrid[0 : a.shape[0], 0 : a.shape[1]]
        d = np.hypot(yy - cy, xx - cx)
        spill = np.clip(1 - (d - radius) / (radius * 1.4), 0, 1)[..., None] * (~EYE)[..., None]
        rgb += spill * 0.55 * (np.array([255, 120, 60]) - rgb * 0.4)
    elif name == "sleep":
        # The eye goes dark, and the asterisk stays as a faint ember.
        ember = EYE & (a[..., 0] - a[..., 1] > 90)
        rgb[EYE] = rgb[EYE] * 0.22 + np.array([34, 40, 36]) * 0.78
        rgb[ember] = np.array([120, 58, 40])
    a[..., :3] = np.clip(rgb, 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def scale(img: Image.Image, height: int) -> np.ndarray:
    """Scales to `height` px tall with alpha premultiplied, so edges stay clean. Returns floats 0..1."""
    width = round(img.width * height / img.height)
    a = np.asarray(img).astype(float) / 255
    a[..., :3] *= a[..., 3:4]
    filt = Image.NEAREST if height % img.height == 0 else Image.LANCZOS
    bands = [Image.fromarray((a[..., c] * 255).astype(np.uint8)).resize((width, height), filt) for c in range(4)]
    out = np.stack([np.asarray(b).astype(float) / 255 for b in bands], -1)
    out[..., :3] /= np.maximum(out[..., 3:4], 1e-4)
    return np.clip(out, 0, 1)


def plain(img: Image.Image, height: int) -> Image.Image:
    return Image.fromarray((scale(img, height) * 255).round().astype(np.uint8), "RGBA")


def dithered(img: Image.Image, height: int) -> Image.Image:
    """Six colours with an ordered dither, at exactly `height` px, so each dot is one screen pixel."""
    a = scale(img, height)
    rgb, solid = a[..., :3] * 255, a[..., 3] > 0.45
    h, w = solid.shape
    d = ((rgb[..., None, :] - PALETTE) ** 2).sum(-1)
    order = np.argsort(d, -1)
    first, second = order[..., 0], order[..., 1]
    d1 = np.sqrt(np.take_along_axis(d, first[..., None], -1)[..., 0])
    d2 = np.sqrt(np.take_along_axis(d, second[..., None], -1)[..., 0])
    toward_second = d1 / np.maximum(d1 + d2, 1e-6)
    yy, xx = np.mgrid[0:h, 0:w]
    pick = np.where(toward_second > BAYER[yy % 8, xx % 8], second, first)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = PALETTE[pick].astype(np.uint8)
    out[..., 3] = np.where(solid, 255, 0)
    return Image.fromarray(out, "RGBA")


def square(img: Image.Image, size: int) -> Image.Image:
    """Centres a picture on a transparent square, for the tab icon."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(img, ((size - img.width) // 2, (size - img.height) // 2))
    return canvas


def main() -> None:
    app = ROOT / "src" / "components" / "ward" / "img"
    site = ROOT / "site" / "images"
    docs = ROOT / "docs" / "images"
    for folder in (app, site, docs):
        folder.mkdir(parents=True, exist_ok=True)
    for old in list(app.glob("ward-crest-*.png")) + list(app.glob("ward-24-*.png")) + list(site.glob("ward-crest-*.png")):
        old.unlink()

    moods = {name: mood(name) for name in ("watch", "alert", "sleep")}
    for name, img in moods.items():
        plain(img, 64).save(app / f"ward-32-{name}.png")  # the header, 32 px tall
        dithered(img, 96).save(app / f"ward-48-{name}.png")  # the empty state, 48 px tall
        square(plain(img, 64), 64).save(app / f"ward-favicon-{name}.png")  # the tab icon, 32 px
    plain(moods["watch"], 48).save(site / "ward-24-watch.png")
    for name in ("watch", "alert"):
        plain(moods[name], 32).save(site / f"ward-16-{name}.png")  # the demo panel and the footer
    square(plain(moods["watch"], 64), 64).save(site / "ward-favicon.png")
    dithered(moods["watch"], 280).save(site / "ward.png")  # the install section, 140 px tall
    dithered(moods["watch"], 280).save(docs / "ward.png")  # the README
    print("Built the logo files.")


if __name__ == "__main__":
    main()
