#!/usr/bin/env python3
"""Draws the weather scenes' pictures into src/images, as weather_*.png and icon_*.png. Needs nothing but Python: python3 tools/weather-art.py

A scene is a still background of 72x16 and layers that move over it (src/weather-scenes.ts says how). The bar
takes no picture larger than the display, so rain and snow are two tiles, _a and _b, that follow each other round, and mist
and wind are one that follows itself.
"""
import os
import random
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "images")
W, H = 72, 16


def rgba(color):
    return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5, 7))


class Picture:
    def __init__(self, w=W, h=H, fill=(0, 0, 0, 0)):
        self.w, self.h = w, h
        self.px = [[fill] * w for _ in range(h)]

    def dot(self, x, y, c):
        """Paints one pixel over what is there."""
        if not (0 <= x < self.w and 0 <= y < self.h) or c[3] == 0:
            return
        r, g, b, a = self.px[y][x]
        top, under = c[3] / 255, a / 255
        out = top + under * (1 - top)
        self.px[y][x] = tuple(round((n * top + o * under * (1 - top)) / out) for n, o in zip(c, (r, g, b))) + (round(out * 255),)

    def box(self, x, y, w, h, color):
        for j in range(y, y + h):
            for i in range(x, x + w):
                self.dot(i, j, rgba(color))

    def sky(self, top, bottom):
        a, b = rgba(top), rgba(bottom)
        for y in range(self.h):
            p = y / (self.h - 1)
            for x in range(self.w):
                self.dot(x, y, tuple(round(m + (n - m) * p) for m, n in zip(a, b)))

    def disc(self, cx, cy, r, color, soft=0.7):
        """A disc around a pixel's middle, its edge a little soft; `cut` shapes are discs of nothing."""
        c = rgba(color)
        for y in range(self.h):
            for x in range(self.w):
                d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
                light = max(0, min(1, (r + soft / 2 - d) / soft))
                self.dot(x, y, c[:3] + (round(c[3] * light),))

    def glow(self, cx, cy, inner, outer, color):
        c = rgba(color)
        for y in range(self.h):
            for x in range(self.w):
                d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
                p = max(0, min(1, (outer - d) / (outer - inner)))
                self.dot(x, y, c[:3] + (round(c[3] * p * p),))

    def paste(self, other, x, y):
        for j in range(other.h):
            for i in range(other.w):
                self.dot(x + i, y + j, other.px[j][i])

    def save(self, name, kind="weather_"):
        raw = b"".join(b"\0" + b"".join(bytes(p) for p in row) for row in self.px)
        chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        head = struct.pack(">IIBBBBB", self.w, self.h, 8, 6, 0, 0, 0)
        with open(os.path.join(OUT, kind + name + ".png"), "wb") as f:
            f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


BLACK = (0, 0, 0, 255)


def scene(top, bottom):
    p = Picture(fill=BLACK)
    p.sky(top, bottom)
    return p


def cloud(light, base):
    """16x9: a flat bottom, a big round and a small one, lit from above."""
    p = Picture(17, 9)
    shape = Picture(17, 9)
    for cx, cy, r in ((6, 4, 3.7), (11, 5, 2.8), (2.6, 6, 2.1), (14, 6.2, 1.9)):
        shape.disc(cx, cy, r, "#FFFFFFFF")
    a, b = rgba(light), rgba(base)
    for y in range(8):
        q = y / 7
        for x in range(17):
            cover = shape.px[y][x][3] / 255
            c = tuple(round(m + (n - m) * q) for m, n in zip(a, b))
            p.dot(x, y, c[:3] + (round(c[3] * cover),))
    return p


def falling(name, count, length, colors, seed, size=1):
    """Drops or flakes in two tiles, one above the other. No two start in the same column close together."""
    period = 2 * H
    r = random.Random(seed)
    p = Picture(W, period)
    columns = [round(k * W / count) for k in range(count)]
    rows = [(k * period * 0.618) % period for k in range(count)]
    for k, x in enumerate(columns):
        x = (x + r.randint(-1, 1)) % (W - size + 1)
        y = round(rows[k])
        color = rgba(colors[k % len(colors)])
        for n in range(length):
            # A drop is brightest at its foot.
            c = color[:3] + (round(color[3] * (0.45 + 0.55 * (n + 1) / length)),) if length > 1 else color
            for top in (y + n - period, y + n, y + n + period):
                for i in range(size):
                    for j in range(size):
                        p.dot(x + i, top + j, c)
    for tile, rows in (("_a", p.px[:H]), ("_b", p.px[H:])):
        half = Picture()
        half.px = rows
        half.save(name + tile)


def bands(name, rows):
    """Bands of mist or wind going sideways; what leaves on one side comes back on the other."""
    p = Picture()
    for x, y, w, h, color in rows:
        c = rgba(color)
        for i in range(w):
            edge = min(1, (i + 1) / 5, (w - i) / 5)
            for left in (x - W, x):
                for j in range(h):
                    p.dot(left + i, y + j, c[:3] + (round(c[3] * edge),))
    p.save(name)


STARS = [(4, 1), (13, 14), (22, 2), (33, 13), (36, 1), (49, 13), (52, 2), (61, 14), (66, 1), (70, 13), (29, 1), (57, 1)]


def disc(name, color, shine=None):
    """The sun by itself, 11x16 with its middle at 5, 6: it goes where the information leaves room."""
    p = Picture(11, H)
    p.disc(5, 6, 4.4, color, 0.7 if shine else 1.6)
    if shine:
        p.disc(4, 5, 2.2, shine, 1.5)
    p.save(name)


def moon():
    """The same for the moon: a disc with another bitten out of it."""
    p = Picture(11, H)
    p.disc(5, 6, 4.4, "#FFF0C0E0")
    for y in range(H):
        for x in range(11):
            d = ((x - 7.6) ** 2 + (y - 4.6) ** 2) ** 0.5
            red, green, blue, a = p.px[y][x]
            p.px[y][x] = (red, green, blue, round(a * max(0, min(1, (d - 3.9) / 0.8))))
    p.save("moon")


def icon(name, rows):
    """A small sign for the strip along the bottom, with the dark edge the information has over a background."""
    p = Picture(len(rows[0]) + 2, len(rows) + 2)
    lit = [(x + 1, y + 1) for y, row in enumerate(rows) for x, c in enumerate(row) if c == "#"]
    for x, y in {(x + dx, y + dy) for x, y in lit for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))} - set(lit):
        p.dot(x, y, (0, 0, 0, 150))
    for x, y in lit:
        p.dot(x, y, rgba("#FFE9C0FF"))
    p.save(name, "icon_")


def main():
    os.makedirs(OUT, exist_ok=True)
    icon("cloud", ["...##....", "..#####..", ".########", "#########", ".#######."])
    icon("light", ["..#.#.#..", "...###...", "..#####..", "...###...", "..#.#.#.."])
    scene("#1E6FD060", "#59B4FF50").save("day")
    disc("sun", "#FFD050FF", "#FFF0A080")
    glow = Picture(21, H)
    glow.glow(10, 6, 4, 10, "#FFC04A90")
    glow.save("glow")
    night = scene("#060A1EFF", "#101840C0")
    for x, y in STARS[::2]:
        night.dot(x, y, rgba("#FFFFFF90"))
    night.save("night")
    moon()
    twinkle = Picture()
    for x, y in STARS[1::2]:
        twinkle.dot(x, y, rgba("#FFFFFFC0"))
    twinkle.save("twinkle")

    cloud("#AAB8CEF4", "#66768FF4").save("cloud_day")
    cloud("#5A6484F4", "#343C5CF4").save("cloud_night")
    cloud("#8A94A8F0", "#5A6478F0").save("cloud_light")
    cloud("#5C6476F0", "#3C4456F0").save("cloud_dark")
    scene("#5A667848", "#8A94A848").save("cloudy")

    scene("#C08A4038", "#D8A86078").save("haze")
    disc("haze_sun", "#FFC87098")
    bands("haze_drift", [(2, 3, 34, 2, "#FFD89038"), (40, 8, 40, 2, "#FFD89040"), (12, 12, 38, 2, "#FFD89038")])

    scene("#30384450", "#606C7850").save("fog")
    bands("fog_near", [(0, 2, 34, 2, "#B0BCC868"), (40, 8, 34, 2, "#B0BCC860"), (8, 13, 40, 2, "#B0BCC868")])
    bands("fog_far", [(30, 5, 38, 2, "#98A6B450"), (2, 10, 30, 2, "#98A6B448"), (52, 0, 30, 1, "#98A6B450")])

    scene("#1E6FD048", "#59B4FF38").save("windy")
    bands("wind_fast", [(28, 2, 24, 1, "#D8ECFFB0"), (4, 14, 20, 1, "#D8ECFFA0"), (56, 13, 14, 1, "#D8ECFF90")])
    bands("wind_slow", [(34, 7, 16, 1, "#D8ECFF60"), (60, 1, 14, 1, "#D8ECFF60"), (10, 0, 14, 1, "#D8ECFF50"), (34, 11, 12, 1, "#D8ECFF50")])

    scene("#30405050", "#40586860").save("drizzle")
    scene("#101A2CFF", "#101C30FF").save("drizzle_night")
    falling("drops_fine", 22, 1, ["#8CC8FFA0", "#8CC8FF80"], 3)
    falling("drops_night", 18, 1, ["#6C98C890", "#6C98C870"], 5)

    scene("#20304858", "#30507070").save("rain")
    falling("drops", 24, 3, ["#6CB4FFB0", "#6CB4FF90"], 7)
    scene("#10204070", "#20407090").save("heavy_rain")
    falling("drops_heavy", 32, 5, ["#5AA4FFC8", "#5AA4FFA0"], 11)

    scene("#302060A0", "#18204080").save("storm")
    bolt = Picture(7, 14)
    for x, y, w, h in ((3, 0, 2, 3), (2, 3, 2, 3), (1, 6, 5, 1), (3, 7, 2, 3), (2, 10, 2, 2), (1, 12, 1, 2)):
        bolt.box(x, y, w, h, "#FFF080FF")
    bolt.save("bolt")

    scene("#38486058", "#60789870").save("snow")
    falling("flakes", 26, 1, ["#FFFFFFD0", "#FFFFFF80", "#FFFFFFB0"], 13)
    heavy = scene("#48587068", "#8098B878")
    heavy.box(0, 14, W, 2, "#E8F4FFB0")
    heavy.save("heavy_snow")
    falling("flakes_big", 20, 1, ["#FFFFFFC8", "#FFFFFFA0"], 17, size=2)

    scene("#20405058", "#40707870").save("sleet")
    falling("flakes_few", 14, 1, ["#FFFFFFE0", "#FFFFFFB0"], 19)


main()
