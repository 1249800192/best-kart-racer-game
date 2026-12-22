#!/usr/bin/env python3
"""Rasterise draw-op JSON from tools/shots.mjs into screenshots/*.jpg.

The ops are produced by the game's own renderer (game/src/render.js); this
script only paints them, mirroring paintOps() on Canvas2D.
"""
import json
import os
import re

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES = os.path.join(HERE, "frames")
OUT = os.path.join(HERE, "..", "screenshots")
FONT_DIRS = ["/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/truetype/noto"]


def font(size, weight):
    name = "DejaVuSans-Bold.ttf" if weight >= 700 else "DejaVuSans.ttf"
    for d in FONT_DIRS:
        path = os.path.join(d, name)
        if os.path.exists(path):
            return ImageFont.truetype(path, max(8, int(round(size))))
    return ImageFont.load_default()


def colour(value, base):
    """Resolve a CSS colour, compositing rgba over the current image."""
    if value is None:
        return (255, 255, 255, 255)
    m = re.match(r"rgba?\(([^)]+)\)", value)
    if m:
        parts = [float(p) for p in m.group(1).split(",")]
        r, g, b = (int(parts[0]), int(parts[1]), int(parts[2]))
        a = int(parts[3] * 255) if len(parts) > 3 else 255
        return (r, g, b, a)
    if value.startswith("#"):
        h = value[1:]
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
    return (255, 255, 255, 255)


def paint(frame):
    w, h = frame["w"], frame["h"]
    img = Image.new("RGBA", (w, h), (16, 28, 46, 255))
    for op in frame["ops"]:
        layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        t = op["t"]
        c = colour(op.get("c"), img)
        if t == "rect":
            d.rectangle([op["x"], op["y"], op["x"] + op["w"], op["y"] + op["h"]], fill=c)
        elif t == "grad":
            stops = [(float(s[0]), colour(s[1], img)) for s in op["stops"]]
            for y in range(int(op["y"]), int(op["y"] + op["h"])):
                frac = (y - op["y"]) / max(1, op["h"])
                a, b = stops[0], stops[-1]
                for i in range(len(stops) - 1):
                    if stops[i][0] <= frac <= stops[i + 1][0]:
                        a, b = stops[i], stops[i + 1]
                        break
                span = max(1e-6, b[0] - a[0])
                k = max(0.0, min(1.0, (frac - a[0]) / span))
                mix = tuple(int(a[1][j] + (b[1][j] - a[1][j]) * k) for j in range(4))
                d.line([(op["x"], y), (op["x"] + op["w"], y)], fill=mix)
        elif t == "poly":
            d.polygon([(p[0], p[1]) for p in op["pts"]], fill=c)
        elif t == "circle":
            r = max(0.0, op["r"])
            d.ellipse([op["x"] - r, op["y"] - r, op["x"] + r, op["y"] + r], fill=c)
        elif t == "ellipse":
            d.ellipse([op["x"] - op["rx"], op["y"] - op["ry"],
                       op["x"] + op["rx"], op["y"] + op["ry"]], fill=c)
        elif t == "ring":
            r = max(0.0, op["r"])
            d.ellipse([op["x"] - r, op["y"] - r, op["x"] + r, op["y"] + r],
                      outline=c, width=max(1, int(round(op["lw"]))))
        elif t == "line":
            d.line([(op["x1"], op["y1"]), (op["x2"], op["y2"])], fill=c,
                   width=max(1, int(round(op["lw"]))))
            r = op["lw"] / 2
            for x, y in [(op["x1"], op["y1"]), (op["x2"], op["y2"])]:
                d.ellipse([x - r, y - r, x + r, y + r], fill=c)
        elif t in ("roundRect", "roundRectStroke"):
            box = [op["x"], op["y"], op["x"] + op["w"], op["y"] + op["h"]]
            if t == "roundRect":
                d.rounded_rectangle(box, radius=max(0.0, min(op["r"], (min(op["w"], op["h"]) - 2) / 2)), fill=c)
            else:
                d.rounded_rectangle(box, radius=max(0.0, min(op["r"], (min(op["w"], op["h"]) - 2) / 2)), outline=c,
                                    width=max(1, int(round(op["lw"]))))
        elif t == "text":
            f = font(op["size"], op.get("weight", 600))
            text = op["s"].replace("🔒 ", "")
            anchor = {"left": "ls", "center": "ms", "right": "rs"}.get(op.get("align", "left"), "la")
            d.text((op["x"] + 1.5, op["y"] + 1.5), text, font=f,
                   fill=(0, 0, 0, 110), anchor=anchor)
            d.text((op["x"], op["y"]), text, font=f, fill=c, anchor=anchor)
        img = Image.alpha_composite(img, layer)
    return img.convert("RGB")


def main():
    os.makedirs(OUT, exist_ok=True)
    for name in sorted(os.listdir(FRAMES)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(FRAMES, name)) as fh:
            frame = json.load(fh)
        img = paint(frame)
        out = os.path.join(OUT, name[:-5] + ".jpg")
        img.save(out, quality=86)
        print(out, os.path.getsize(out))


if __name__ == "__main__":
    main()
