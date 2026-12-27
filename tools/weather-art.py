#!/usr/bin/env python3
"""Draws the weather scenes, and the wave next to a sound that plays, into src/animations. Needs nothing but Python: python3 tools/weather-art.py

The bar plays an animation by itself, many times faster than the app could draw it. So each scene is one whole animation: it moves
for 5 seconds, slows down over 4 more, and ends on the picture it began with, where the bar leaves it standing. A scene whose sun,
moon or lightning stands next to the time comes twice, since the time is in the middle (_mid) or on the left. The ones ending in
_front have only the clouds, rain and snow, to go in front of a sunrise or sunset.
"""
import math
import os
import random
import struct

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src")
W, H = 72, 16
# How far the light of a bolt reaches, in pixels.
BOLT_GLOW = 6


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



BLACK = (0, 0, 0, 255)
# What the scenes are put together from, by name.
PICTURES = {}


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
    """Drops or flakes on a strip twice as high as the display, which goes round. No two start in the same column close together."""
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
    PICTURES[name] = p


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
    PICTURES[name] = p


STARS = [(4, 1), (13, 14), (22, 2), (33, 13), (36, 1), (49, 13), (52, 2), (61, 14), (66, 1), (70, 13), (29, 1), (57, 1)]


def disc(name, color, shine=None):
    """The sun by itself, 11x16 with its middle at 5, 6: it goes where the information leaves room."""
    p = Picture(11, H)
    p.disc(5, 6, 4.4, color, 0.7 if shine else 1.6)
    if shine:
        p.disc(4, 5, 2.2, shine, 1.5)
    PICTURES[name] = p


def moon():
    """The same for the moon: a disc with another bitten out of it."""
    p = Picture(11, H)
    p.disc(5, 6, 4.4, "#FFF0C0E0")
    for y in range(H):
        for x in range(11):
            d = ((x - 7.6) ** 2 + (y - 4.6) ** 2) ** 0.5
            red, green, blue, a = p.px[y][x]
            p.px[y][x] = (red, green, blue, round(a * max(0, min(1, (d - 3.9) / 0.8))))
    PICTURES["moon"] = p


def draw_pictures():
    PICTURES["day"] = scene("#1E6FD060", "#59B4FF50")
    disc("sun", "#FFD050FF", "#FFF0A080")
    glow = Picture(21, H)
    glow.glow(10, 6, 4, 10, "#FFC04A90")
    PICTURES["glow"] = glow
    night = scene("#0C1434FF", "#1C2A66E0")
    for x, y in STARS[::2]:
        night.dot(x, y, rgba("#FFFFFF90"))
    PICTURES["night"] = night
    moon()
    twinkle = Picture()
    for x, y in STARS[1::2]:
        twinkle.dot(x, y, rgba("#FFFFFFC0"))
    PICTURES["twinkle"] = twinkle

    PICTURES["cloud_day"] = cloud("#AAB8CEF4", "#66768FF4")
    PICTURES["cloud_night"] = cloud("#5A6484F4", "#343C5CF4")
    PICTURES["cloud_light"] = cloud("#8A94A8F0", "#5A6478F0")
    PICTURES["cloud_dark"] = cloud("#5C6476F0", "#3C4456F0")
    PICTURES["cloudy"] = scene("#5A667868", "#8A94A860")

    PICTURES["haze"] = scene("#C08A4038", "#D8A86078")
    disc("haze_sun", "#FFC87098")
    bands("haze_drift", [(2, 3, 34, 2, "#FFD89038"), (40, 8, 40, 2, "#FFD89040"), (12, 12, 38, 2, "#FFD89038")])

    PICTURES["fog"] = scene("#30384450", "#606C7850")
    bands("fog_near", [(0, 2, 34, 2, "#B0BCC868"), (40, 8, 34, 2, "#B0BCC860"), (8, 13, 40, 2, "#B0BCC868")])
    bands("fog_far", [(30, 5, 38, 2, "#98A6B450"), (2, 10, 30, 2, "#98A6B448"), (52, 0, 30, 1, "#98A6B450")])

    PICTURES["windy"] = scene("#1E6FD048", "#59B4FF38")
    bands("wind_fast", [(28, 2, 24, 1, "#D8ECFFB0"), (4, 14, 20, 1, "#D8ECFFA0"), (56, 13, 14, 1, "#D8ECFF90")])
    bands("wind_slow", [(34, 7, 16, 1, "#D8ECFF60"), (60, 1, 14, 1, "#D8ECFF60"), (10, 0, 14, 1, "#D8ECFF50"), (34, 11, 12, 1, "#D8ECFF50")])

    PICTURES["drizzle"] = scene("#30405050", "#40586860")
    PICTURES["drizzle_night"] = scene("#1C2E4EFF", "#1E3456FF")
    falling("drops_fine", 22, 1, ["#8CC8FFA0", "#8CC8FF80"], 3)
    falling("drops_night", 18, 1, ["#6C98C890", "#6C98C870"], 5)

    PICTURES["rain"] = scene("#20304858", "#30507070")
    falling("drops", 24, 3, ["#6CB4FFB0", "#6CB4FF90"], 7)
    PICTURES["heavy_rain"] = scene("#10204070", "#20407090")
    falling("drops_heavy", 32, 5, ["#5AA4FFC8", "#5AA4FFA0"], 11)

    PICTURES["storm"] = scene("#302060A0", "#18204080")
    bolt = Picture(7, 14)
    for x, y, w, h in ((3, 0, 2, 3), (2, 3, 2, 3), (1, 6, 5, 1), (3, 7, 2, 3), (2, 10, 2, 2), (1, 12, 1, 2)):
        bolt.box(x, y, w, h, "#FFF080FF")
    PICTURES["bolt"] = bolt
    # Its light in the air around it, strongest close to it.
    lit = [(x, y) for y in range(bolt.h) for x in range(bolt.w) if bolt.px[y][x][3]]
    shine = Picture(bolt.w + 2 * BOLT_GLOW, H)
    for y in range(shine.h):
        for x in range(shine.w):
            near = min(((x - BOLT_GLOW - i) ** 2 + (y - j) ** 2) ** 0.5 for i, j in lit)
            shine.dot(x, y, rgba("#FFE89000")[:3] + (round(0x88 * max(0, 1 - near / (BOLT_GLOW + 1)) ** 1.6),))
    PICTURES["bolt_glow"] = shine

    PICTURES["snow"] = scene("#38486058", "#60789870")
    falling("flakes", 26, 1, ["#FFFFFFD0", "#FFFFFF80", "#FFFFFFB0"], 13)
    heavy = scene("#48587068", "#8098B878")
    heavy.box(0, 14, W, 2, "#E8F4FFB0")
    PICTURES["heavy_snow"] = heavy
    falling("flakes_big", 20, 1, ["#FFFFFFC8", "#FFFFFFA0"], 17, size=2)

    PICTURES["sleet"] = scene("#20405058", "#40707870")
    falling("flakes_few", 14, 1, ["#FFFFFFE0", "#FFFFFFB0"], 19)


# ---------- the scenes, as layers from the back to the front ----------

def rests(name, x=0, y=0, drift=0, light=None, far=False, loose=False):
    """A picture at one place, wandering `drift` pixels to either side. A sunrise or sunset replaces what is `far`; what is `loose`
    stands in the room next to the time."""
    return dict(name=name, x=x, y=y, drift=drift, light=light, far=far, loose=loose)


def falls(name, rounds, sway=0):
    return dict(name=name, down=rounds, sway=sway)


def passes(name, rounds, drift=0):
    return dict(name=name, along=rounds, drift=drift)


SUN = [rests("glow", 29, light="pulse", far=True, loose=True), rests("sun", 34, far=True, loose=True)]
MOON = [rests("twinkle", light="pulse", far=True), rests("moon", 34, far=True, loose=True)]
SCENES = {
    "clear": ("day", SUN),
    "partly": ("day", SUN + [rests("cloud_day", 38, 6, drift=-5, loose=True)]),
    "cloudy": ("cloudy", [rests("cloud_dark", 33, 0, drift=4), rests("cloud_dark", 3, 8, drift=3), rests("cloud_light", 46, 6, drift=-5)]),
    "haze": ("haze", [rests("haze_sun", 34, far=True, loose=True), passes("haze_drift", 0, 9)]),
    "fog": ("fog", [passes("fog_far", 0, -8), passes("fog_near", 0, 12)]),
    "windy": ("windy", [passes("wind_slow", 2), passes("wind_fast", 5)]),
    "drizzle": ("drizzle", [falls("drops_fine", 2)]),
    "rain": ("rain", [falls("drops", 6)]),
    "heavy_rain": ("heavy_rain", [falls("drops_heavy", 10)]),
    "storm": ("storm", [falls("drops", 7), rests("bolt_glow", 37 - BOLT_GLOW, light="afterglow", loose=True), rests("bolt", 37, light="strike", loose=True)]),
    "snow": ("snow", [falls("flakes", 1, 1.4)]),
    "heavy_snow": ("heavy_snow", [falls("flakes", 2, 1.4), falls("flakes_big", 3, 2)]),
    "sleet": ("sleet", [falls("drops", 5), falls("flakes_few", 2, 1.2)]),
    "clear_night": ("night", MOON),
    "partly_night": ("night", MOON + [rests("cloud_night", 38, 6, drift=-5, loose=True)]),
    "drizzle_night": ("drizzle_night", [falls("drops_night", 2)]),
}
# Everything in a scene ends a loop where it began: LOOP seconds at full speed, of which the last part is slowed down over SLOW.
FPS, LOOP, SLOW = 12, 7, 4
# How far what is loose moves right when the time is on the left, when it is in the middle, and to leave a rising or setting sun in sight.
LEFT_X, MIDDLE_X, CLEAR_OF_SUN_X = 1, 21, 10
# When lightning shows, in seconds of the loop. The last strike stays while the scene stands still.
STRIKES = [(0, 0.25), (0.8, 0.9), (1.05, 1.3), (3.3, 3.38), (3.5, 3.8), (6.2, LOOP)]

# Its glow fades away within this many seconds.
AFTERGLOW = 0.35


def phases():
    """The moment of the loop each picture of an animation shows, slowing down to a stop at the end of the loop."""
    fast = LOOP - SLOW / 2
    for n in range(round((fast + SLOW) * FPS)):
        t = n / FPS
        yield t - max(0, t - fast) ** 2 / (2 * SLOW)
    yield 0


def frame(scene, phase, loose_x, front):
    base, layers = SCENES[scene]
    part = phase / LOOP
    swing = lambda size, times: round(size * math.sin(2 * math.pi * times * part))
    p = Picture()
    if not front:
        p.paste(PICTURES[base], 0, 0)
    for layer in layers:
        picture = PICTURES[layer["name"]]
        if "down" in layer:
            y = round(layer["down"] * picture.h * part) % picture.h
            for top in (y - picture.h, y):
                p.paste(picture, swing(layer["sway"], 2), top)
        elif "along" in layer:
            x = (round(layer["along"] * W * part) + swing(layer["drift"], 1)) % W
            for left in (x - W, x):
                p.paste(picture, left, 0)
        elif not (front and layer["far"]):
            opacity = 100
            if layer["light"] == "pulse":
                opacity = 100 - 5 * round(7 * (1 - math.cos(6 * math.pi * part)))
            if layer["light"] == "strike" and not any(a <= phase < b for a, b in STRIKES):
                opacity = 0
            if layer["light"] == "afterglow":
                since = min(0 if a <= phase < b else phase - b if phase >= b else LOOP for a, b in STRIKES)
                opacity = max(0, 100 - round(100 * since / AFTERGLOW))
            faded = Picture(picture.w, picture.h)
            faded.px = [[c[:3] + (round(c[3] * opacity / 100),) for c in row] for row in picture.px]
            p.paste(faded, layer["x"] + swing(layer["drift"], 1) + (loose_x if layer["loose"] else 0), layer["y"])
    return [c for row in p.px for c in row]


# ---------- the bar's animation format, as its firmware's scripts/seq2anim.py writes it ----------

def runs(values, longest):
    """(value, how often in a row), none longer than `longest`."""
    out = []
    for v in values:
        if out and out[-1][0] == v and out[-1][1] < longest:
            out[-1][1] += 1
        else:
            out.append([v, 1])
    return out


def pack_pixels(pixels):
    """(1, runs of the same pixel) or (0, one after the other), whichever is shorter."""
    raw = b"".join(pixels)
    packed = b"".join(bytes([n]) + v for v, n in runs(pixels, 127))
    return (1, packed) if len(packed) < len(raw) else (0, raw)


def pack_mask(mask):
    """Which pixels changed: none, all, or a bit for each."""
    if not any(mask):
        return 0, 0, b""
    if all(mask):
        return 1, 0, b""
    bits = "".join("1" if m else "0" for m in mask)
    return 4, len(mask), bytes(int(bits[i:i + 8].ljust(8, "0"), 2) for i in range(0, len(bits), 8))


def save_animation(name, frames, clear, w=W, h=H, fps=None):
    """Each picture holds only what is different from the one before it. `clear` keeps the transparency."""
    order = (lambda c: bytes((c[2], c[1], c[0], c[3]))) if clear else (lambda c: bytes((c[2], c[1], c[0])))
    chunks, before, longest_mask, longest_pixels = [], None, 0, 0
    for pixels in frames:
        pixels = [order(c if c[3] else (0, 0, 0, 0)) for c in pixels]
        mask = [before is None or a != b for a, b in zip(pixels, before or pixels)]
        kind, bits, mask_bytes = pack_mask(mask)
        coding, data = pack_pixels([c for c, m in zip(pixels, mask) if m])
        chunks.append(struct.pack("<BHH", coding | kind << 4, bits, len(data)) + mask_bytes + data)
        longest_mask, longest_pixels, before = max(longest_mask, bits), max(longest_pixels, len(data)), pixels
    section = lambda start: struct.pack("<III", 0, len(chunks) - 1, start) + b"default\0"
    start = struct.calcsize("<8sBBBBHHBBIIII") + len(section(0))
    body = b"".join(chunks)
    head = struct.pack("<8sBBBBHHBBIIII", b"bicycle1", 0, w, h, 2 if clear else 0, longest_mask, longest_pixels, fps or FPS, 0, len(section(0)), len(body), 1, len(chunks))
    with open(os.path.join(SRC, "animations", name + ".anim"), "wb") as f:
        f.write(head + section(start) + body)


# ---------- the wave ----------

# Longer than any sound: the app takes it away when the sound ends.
WAVE_SECONDS, WAVE_FPS = 7, 10
WAVE_BARS, WAVE_H = 5, 5


def wave(step):
    """9x5: five thin bars around a middle line, each going up and down at a pace of its own."""
    p = Picture(2 * WAVE_BARS - 1, WAVE_H)
    for bar in range(WAVE_BARS):
        t = step / WAVE_FPS * 2 * math.pi
        loud = 0.5 + 0.3 * math.sin(t * (1.1 + 0.23 * bar) + 1.9 * bar) + 0.2 * math.sin(t * 2.3 + 2.6 * bar)
        reach = min(2, int(3 * max(0, loud)))
        p.box(2 * bar, 2 - reach, 1, 2 * reach + 1, "#FFE9C0FF")
    return [c for row in p.px for c in row]


def main():
    os.makedirs(os.path.join(SRC, "animations"), exist_ok=True)
    draw_pictures()
    for name, (_, layers) in SCENES.items():
        save_animation(name, [frame(name, phase, LEFT_X, False) for phase in phases()], False)
        if any(layer.get("loose") for layer in layers):
            save_animation(name + "_mid", [frame(name, phase, MIDDLE_X, False) for phase in phases()], False)
        if not all(layer.get("far") for layer in layers):
            save_animation(name + "_front", [frame(name, phase, CLEAR_OF_SUN_X, True) for phase in phases()], True)

    save_animation("wave", [wave(step) for step in range(WAVE_SECONDS * WAVE_FPS)], True, 2 * WAVE_BARS - 1, WAVE_H, WAVE_FPS)


main()
