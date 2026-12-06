#!/usr/bin/env python3
"""Milestone 1 style study. Throwaway code.

Written in Python (stdlib only) because Node isn't installed on the dev box yet. The structure
mirrors the planned engine so the winning style is known to be buildable:

  pencils: rig joints -> limbs as tubes between joints, parametric face, character spec
           -> a list of style-agnostic primitives (point lists + colour *roles*)
  inker:   primitives (and parsed raw prop SVG) -> house style: densify, seeded wobble,
           line weight / brush, palette snap, halftone
  letterer: balloon outline with a tail to the mouth anchor + wrapped text

Run: python3 studies/style_study.py   -> studies/out/*.svg + studies/out/comparison.html
"""
import math
import os
import random
import re
import zlib
import xml.etree.ElementTree as ET
from html import escape

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")


# ---------------------------------------------------------------- geometry
def vec(a):
    """Rig angle: 0 = straight down, 90 = toward +x, 180 = straight up."""
    r = math.radians(a)
    return (math.sin(r), math.cos(r))


def add(p, q, k=1.0):
    return (p[0] + q[0] * k, p[1] + q[1] * k)


def sub(p, q):
    return (p[0] - q[0], p[1] - q[1])


def length(v):
    return math.hypot(v[0], v[1])


def norm(v):
    l = length(v) or 1.0
    return (v[0] / l, v[1] / l)


def perp(v):
    return (-v[1], v[0])


def angle_to(p, q):
    d = sub(q, p)
    return math.degrees(math.atan2(d[0], d[1]))


def ellipse_pts(cx, cy, rx, ry, n=32, a0=0.0, a1=360.0):
    full = (a1 - a0) >= 360
    m = n if full else n + 1
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(m)]


def rect_pts(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


def seed_of(*parts):
    return zlib.crc32("|".join(str(p) for p in parts).encode())


def prim(kind, pts, role=None, closed=True, smooth=True, w=1.0, shade=False, seed=0,
         opacity=1.0, shade_dir="br", presampled=False):
    """kind: shape (fill + outline) | line (outline only) | fill (fill only) | ink (solid ink, no outline)"""
    return dict(kind=kind, pts=pts, role=role, closed=closed, smooth=smooth, w=w, shade=shade,
                seed=seed, opacity=opacity, shade_dir=shade_dir, presampled=presampled)


def tube(pts, w, ncap=8):
    """Closed outline around a polyline with round caps: how every limb is drawn."""
    h = w / 2
    left, right = [], []
    n = len(pts)
    for i, p in enumerate(pts):
        if i == 0:
            d = norm(sub(pts[1], p))
        elif i == n - 1:
            d = norm(sub(p, pts[i - 1]))
        else:
            d1 = norm(sub(p, pts[i - 1]))
            d = norm(add(d1, norm(sub(pts[i + 1], p))))
        k = 1.0
        if 0 < i < n - 1:
            c = d1[0] * d[0] + d1[1] * d[1]
            k = 1 / max(c, 0.6)
        nn = perp(d)
        left.append(add(p, nn, h * k))
        right.append(add(p, nn, -h * k))

    def cap(center, d, start):
        a = math.degrees(math.atan2(d[1], d[0]))
        out = []
        for j in range(1, ncap):
            t = j / ncap
            th = (a + 90 - 180 * t) if not start else (a - 90 - 180 * t)
            out.append((center[0] + h * math.cos(math.radians(th)),
                        center[1] + h * math.sin(math.radians(th))))
        return out

    d_end = norm(sub(pts[-1], pts[-2]))
    d_start = norm(sub(pts[1], pts[0]))
    return left + cap(pts[-1], d_end, False) + right[::-1] + cap(pts[0], d_start, True)


# ---------------------------------------------------------------- faces
EMOTIONS = {
    "neutral":   dict(brow=0.0, browH=0.0, lid=1.0, wide=0.0, happy=0.0, px=0.0, py=0.0, mc=0.15, mo=0.0, skew=0.0, blush=0.0),
    "tired":     dict(brow=0.45, browH=-0.4, lid=0.45, wide=0.0, happy=0.0, px=0.0, py=0.6, mc=-0.45, mo=0.0, skew=0.15, blush=0.0),
    "smug":      dict(brow=-0.45, browH=0.0, lid=0.55, wide=0.0, happy=0.0, px=0.3, py=0.0, mc=0.6, mo=0.0, skew=0.8, blush=0.0),
    "amused":    dict(brow=0.2, browH=0.4, lid=0.75, wide=0.0, happy=0.4, px=0.0, py=0.0, mc=0.9, mo=0.35, skew=0.2, blush=0.5),
    "horrified": dict(brow=1.0, browH=1.0, lid=1.0, wide=1.0, happy=0.0, px=0.0, py=0.0, mc=-0.8, mo=0.8, skew=0.0, blush=0.0),
    "joyful":    dict(brow=0.3, browH=0.8, lid=1.0, wide=0.0, happy=1.0, px=0.0, py=0.0, mc=1.0, mo=0.9, skew=0.0, blush=0.8),
}


def blend(spec):
    """[('tired', .8)] -> parameter dict. Weights < 1 are topped up with neutral."""
    total = sum(w for _, w in spec)
    if total < 1:
        spec = list(spec) + [("neutral", 1 - total)]
        total = 1.0
    out = {k: 0.0 for k in EMOTIONS["neutral"]}
    for name, w in spec:
        for k, v in EMOTIONS[name].items():
            out[k] += v * w / total
    return out


def face(c, r, f, e, kit, seed):
    P = []
    turn = 0.14 * r * f
    fx = c[0] + turn
    for side in (-1, 1):
        cx, cy = fx + side * 0.36 * r, c[1] + 0.08 * r
        sh = (e["px"] * 0.05 * r * f + 0.03 * r * f, e["py"] * 0.07 * r)
        if e["happy"] > 0.5:
            P.append(prim("line", ellipse_pts(cx, cy + 0.07 * r, 0.13 * r, 0.12 * r, 8, 200, 340),
                          closed=False, w=1.1, seed=seed + side))
        elif kit == "oval":
            rx, ry = 0.16 * r, 0.21 * r * (1 + 0.2 * e["wide"])
            P.append(prim("shape", ellipse_pts(cx, cy, rx, ry, 20), "white", w=0.75, seed=seed + side))
            pr = 0.085 * r * (1 - 0.45 * e["wide"])
            P.append(prim("ink", ellipse_pts(cx + sh[0] * 1.4, cy + sh[1] * 1.2, pr, pr * 1.15, 12)))
            if e["lid"] < 0.85:
                ycut = cy - ry + 2 * ry * (1 - e["lid"]) * 0.9
                arc = [(x, min(y, ycut)) for x, y in ellipse_pts(cx, cy, rx * 1.12, ry * 1.12, 14, 180, 360)]
                P.append(prim("shape", arc, "skin", w=0.85, seed=seed + 3 * side))
        else:  # dot eyes
            if e["wide"] > 0.5:
                P.append(prim("shape", ellipse_pts(cx, cy, 0.15 * r, 0.17 * r, 18), "white", w=0.7, seed=seed + side))
                P.append(prim("ink", ellipse_pts(cx, cy, 0.045 * r, 0.05 * r, 10)))
            elif e["lid"] < 0.8:
                ex, ey = cx + sh[0], cy + sh[1]
                P.append(prim("ink", ellipse_pts(ex, ey - 0.02 * r, 0.085 * r, 0.11 * r, 10, 0, 180)))
                P.append(prim("line", [(ex - 0.14 * r, ey - 0.02 * r), (ex, ey - 0.05 * r), (ex + 0.14 * r, ey - 0.02 * r)],
                              closed=False, w=1.0, seed=seed + side))
            else:
                P.append(prim("ink", ellipse_pts(cx + sh[0], cy + sh[1], 0.075 * r, 0.12 * r, 12)))
        # brows: inner end toward the face centre
        by = cy - 0.33 * r - e["browH"] * 0.12 * r
        raise_ = e["skew"] * 0.1 * r if side == f else 0.0
        inner = (cx - side * 0.11 * r, by - e["brow"] * 0.12 * r - raise_)
        outer = (cx + side * 0.17 * r, by + e["brow"] * 0.06 * r - raise_)
        mid = ((inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2 - 0.03 * r)
        P.append(prim("line", [outer, mid, inner], closed=False, w=1.15, seed=seed + 10 + side))
    # nose: a small hook toward the facing side
    nx, ny = fx + 0.07 * r * f, c[1] + 0.3 * r
    P.append(prim("line", [(nx - 0.02 * r * f, ny - 0.06 * r), (nx + 0.05 * r * f, ny), (nx - 0.03 * r * f, ny + 0.03 * r)],
                  closed=False, w=0.8, seed=seed + 20))
    # mouth
    mx, my = fx + 0.03 * r * f, c[1] + 0.54 * r
    hw = 0.17 * r * (1 + 0.55 * e["mo"])

    def corner(side):
        return (mx + side * hw, my - e["mc"] * 0.05 * r - (e["skew"] * 0.09 * r if side == f else 0))

    top_mid = (mx, my + e["mc"] * 0.12 * r)
    if e["mo"] > 0.15:
        bot = (mx, top_mid[1] + e["mo"] * 0.22 * r)
        pts = [corner(-1), top_mid, corner(1)] + ellipse_pts(mx, (corner(1)[1] + top_mid[1]) / 2, hw * 0.92,
                                                             bot[1] - (corner(1)[1] + top_mid[1]) / 2, 8, 20, 160)
        P.append(prim("shape", pts, "mouth", w=1.0, seed=seed + 30))
    else:
        P.append(prim("line", [corner(-1), top_mid, corner(1)], closed=False, w=1.1, seed=seed + 30))
    if e["blush"] > 0.05:
        for side in (-1, 1):
            P.append(prim("fill", ellipse_pts(fx + side * 0.52 * r, c[1] + 0.32 * r, 0.13 * r, 0.065 * r, 14),
                          "blush", opacity=0.65 * min(1, e["blush"]), shade=True))
    return P, {"mouth": (mx, my), "eyes": (fx, c[1] + 0.08 * r)}


# ---------------------------------------------------------------- characters
MIA = dict(name="mia", headR=25, headRy=0.96, torso=38, shoulder=12, hip=9, upper=20, fore=18, thigh=24,
           shin=23, limbW=8.5, legW=10, neck=4, neckW=8, hair="bun", beard=False, glasses=True, hood=False,
           colors=dict(skin="skin", hair="brown", top="teal", bottom="navy", shoe="dark"))
REX = dict(name="rex", headR=24, headRy=1.1, torso=52, shoulder=16, hip=11, upper=27, fore=25, thigh=33,
           shin=32, limbW=10, legW=12, neck=6, neckW=10, hair="shaggy", beard=True, glasses=False, hood=True,
           colors=dict(skin="skin", hair="brown2", top="mustard", bottom="denim", shoe="dark"))

# arm pairs are (upper, fore) for the arm on the +x side; the -x arm is mirrored
POSES = {
    "standing":    dict(arms=(12, 4), legs=(4, 0)),
    "sitting":     dict(sit=True, legs=(16, 3), arms=(10, -40)),
    "slumped":     dict(slump=1.0, arms=(4, 1)),
    "pointing":    dict(point=True),
    "arms raised": dict(arms=(132, 156), legs=(9, 2)),
    "shrugging":   dict(arms=(35, 125)),
}


def resolve_pose(names):
    p = dict(arms=(12, 4), legs=(4, 0), sit=False, slump=0.0, point=False)
    for n in names:
        q = POSES[n]
        if n == "slumped" and p["sit"]:
            q = dict(q, arms=p["arms"])  # slumped while sitting keeps hands in lap
        p.update(q)
    return p


def build_char(S, pose_names, emo, f, kit, target=None, seat_y=-40.0, limb_mult=1.0):
    """Returns (prims in local coords with origin at ground centre, anchors)."""
    pose = resolve_pose(pose_names)
    e = blend(emo)
    C = S["colors"]
    sd = seed_of(S["name"])
    slump = pose["slump"]
    limbW, legW = S["limbW"] * limb_mult, S["legW"] * limb_mult
    if pose["sit"]:
        hip = (0.0, seat_y - legW * 0.4)
    else:
        hip = (0.0, -(S["thigh"] + S["shin"]) * 0.99 - 4)
    tilt = 180 - 5 * slump * f
    td = vec(tilt)
    pd = perp(td)
    if pd[0] < 0:
        pd = (-pd[0], -pd[1])
    neck = add(hip, td, S["torso"] * (1 - 0.1 * slump))
    head_c = add(neck, vec(tilt - 10 * slump * f), S["neck"] + S["headR"] * 0.92 - slump * 5)
    r = S["headR"]

    arms = {}
    for s in (-1, 1):
        sh = add(add(neck, pd, s * S["shoulder"]), td, -5)
        ua, fa = s * pose["arms"][0], s * pose["arms"][1]
        if pose["point"] and s == f:
            if target is not None:
                ua = fa = angle_to(sh, target)
                ua -= 8 * s
            else:
                ua, fa = s * 88, s * 92
        el = add(sh, vec(ua), S["upper"])
        wr = add(el, vec(fa), S["fore"])
        arms[s] = (sh, el, wr, fa, pose["point"] and s == f)
    legs = {}
    for s in (-1, 1):
        hp = add(hip, pd, s * S["hip"])
        ta, sa = s * pose["legs"][0], s * pose["legs"][1]
        if pose["sit"]:
            kn = add(hp, vec(ta), S["thigh"] * 0.35)
            need = -5 - kn[1]
            an = add(kn, vec(sa), min(S["shin"], need))
        else:
            kn = add(hp, vec(ta), S["thigh"])
            an = add(kn, vec(sa), S["shin"])
        legs[s] = (hp, kn, an)

    P = []
    for s in (-1, 1):
        hp, kn, an = legs[s]
        P.append(prim("shape", tube([hp, kn, an], legW), C["bottom"], shade=True, seed=sd + 100 + s))
    for s in (-1, 1):
        an = legs[s][2]
        P.append(prim("shape", ellipse_pts(an[0] + s * 3, an[1] + 2.5, legW * 0.78, legW * 0.45, 16), C["shoe"], seed=sd + 110 + s))
    # torso
    ext = 8 if S["hood"] else 3
    tl = [add(add(neck, pd, -S["shoulder"] - 3), td, -3), add(add(neck, pd, S["shoulder"] + 3), td, -3),
          add(add(hip, pd, S["hip"] + 4), td, 4), add(add(hip, pd, S["hip"] + 5), td, -ext),
          add(add(hip, pd, -S["hip"] - 5), td, -ext), add(add(hip, pd, -S["hip"] - 4), td, 4)]
    P.append(prim("shape", tl, C["top"], shade=True, seed=sd + 120))
    if S["hood"]:
        P.append(prim("shape", ellipse_pts(*add(neck, td, -2), S["shoulder"] * 0.9, 7, 20), C["top"], shade=True, seed=sd + 121))
    for s in (-1, 1):
        sh, el, wr, fa, pointing = arms[s]
        P.append(prim("shape", tube([sh, el, wr], limbW), C["top"], shade=True, seed=sd + 130 + s))
        hc = add(wr, vec(fa), 2)
        if pointing:
            tip = add(wr, vec(fa), 11)
            P.append(prim("shape", tube([add(wr, vec(fa), 2), tip], 3.6, 5), C["skin"], seed=sd + 133))
        P.append(prim("shape", ellipse_pts(hc[0], hc[1], limbW * 0.62, limbW * 0.62, 14), C["skin"], seed=sd + 135 + s))
    P.append(prim("shape", tube([add(neck, td, -3), add(neck, td, S["neck"] + 6)], S["neckW"]), C["skin"], seed=sd + 140))

    cx, cy = head_c
    ry = r * S["headRy"]
    turn = 0.14 * r * f
    # hair behind head
    if S["hair"] == "bun":
        P.append(prim("shape", ellipse_pts(cx - f * 0.15 * r, cy - ry * 1.12, 0.5 * r, 0.42 * r, 20), C["hair"], shade=True, seed=sd + 150))
    else:
        P.append(prim("shape", ellipse_pts(cx, cy - 0.05 * r, r * 1.12, ry * 1.06, 24), C["hair"], shade=True, seed=sd + 150))
    for s in (-1, 1):
        P.append(prim("shape", ellipse_pts(cx + s * r * 0.97 + turn * 0.5, cy + 0.12 * r, 0.15 * r, 0.22 * r, 12), C["skin"], seed=sd + 155 + s))
    P.append(prim("shape", ellipse_pts(cx, cy, r, ry, 36), C["skin"], seed=sd + 160))
    if S["beard"]:
        bx = cx + turn
        beard = ellipse_pts(cx, cy, r * 1.04, ry * 1.04, 14, 12, 168)
        beard += [(bx - 0.6 * r, cy + 0.36 * r), (bx - 0.3 * r, cy + 0.48 * r), (bx, cy + 0.42 * r),
                  (bx + 0.3 * r, cy + 0.48 * r), (bx + 0.6 * r, cy + 0.36 * r)]
        P.append(prim("shape", beard, C["hair"], shade=True, seed=sd + 165))
    fp, anchors = face((cx, cy), r, f, e, kit, sd + 200)
    P += fp
    hx = cx + turn * 0.3
    if S["hair"] == "bun":
        cap = ellipse_pts(cx, cy, r * 1.06, ry * 1.05, 16, 165, 375)
        fr = [(0.95, 0.05), (0.62, -0.3), (0.2, -0.44), (-0.25, -0.4), (-0.65, -0.25), (-0.98, 0.08)]
        fr = [(hx + f * a * r, cy + b * r) for a, b in fr]
        cap += sorted(fr, key=lambda q: -q[0]) if f < 0 else fr
        P.append(prim("shape", cap, C["hair"], shade=True, seed=sd + 170))
        P.append(prim("line", [(cx - f * 0.96 * r, cy - 0.05 * r), (cx - f * 1.08 * r, cy + 0.35 * r), (cx - f * 0.95 * r, cy + 0.6 * r)],
                      closed=False, w=0.8, seed=sd + 171))
    else:
        cap = ellipse_pts(cx, cy, r * 1.1, ry * 1.05, 16, 160, 380)
        fr = [(1.02, -0.05), (0.8, -0.32), (0.58, -0.22), (0.36, -0.46), (0.12, -0.32), (-0.12, -0.52),
              (-0.36, -0.34), (-0.6, -0.48), (-0.82, -0.22), (-1.04, -0.02)]
        fr = [(hx + f * a * r, cy + b * r) for a, b in fr]
        cap += fr[::-1] if f < 0 else fr
        P.append(prim("shape", cap, C["hair"], shade=True, seed=sd + 170))
    if S["glasses"]:
        ex, ey = anchors["eyes"]
        for s in (-1, 1):
            P.append(prim("line", ellipse_pts(ex + s * 0.36 * r, ey, 0.21 * r, 0.2 * r, 18), w=0.8, seed=sd + 180 + s))
        P.append(prim("line", [(ex - 0.15 * r, ey - 0.03 * r), (ex, ey - 0.07 * r), (ex + 0.15 * r, ey - 0.03 * r)], closed=False, w=0.8, seed=sd + 183))
    anchors["head"] = (cx, cy, r)
    return P, anchors


def place(prims, x, g, k):
    out = []
    for p in prims:
        q = dict(p)
        q["pts"] = [(x + a * k, g + b * k) for a, b in p["pts"]]
        out.append(q)
    return out


def place_pt(pt, x, g, k):
    return (x + pt[0] * k, g + pt[1] * k)


# ---------------------------------------------------------------- raw SVG props (inker input)
MUG_SVG = """<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="body" x1="0" x2="1">
      <stop offset="0" stop-color="#e74c3c"/><stop offset="1" stop-color="#922b21"/>
    </linearGradient>
  </defs>
  <path d="M34 22 C39 14 31 10 36 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M50 22 C55 14 47 10 52 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M70 42 C93 40 93 74 68 72" fill="none" stroke="#c0392b" stroke-width="8"/>
  <rect x="22" y="28" width="50" height="62" rx="7" fill="url(#body)" stroke="#7b241c" stroke-width="1"/>
  <ellipse cx="47" cy="30" rx="25" ry="5.5" fill="#4a2c1a"/>
  <path d="M35 50 L59 50 L56 70 L38 70 Z" fill="#fdfefe" opacity="0.9"/>
  <path d="M41 58 L53 58" stroke="#e74c3c" stroke-width="2"/>
</svg>"""


def parse_path(d):
    toks = re.findall(r"[MmLlHhVvCcQqZz]|-?\d*\.?\d+(?:e-?\d+)?", d)
    subpaths, cur, pos, start, cmd, i = [], [], (0.0, 0.0), (0.0, 0.0), None, 0

    def num():
        nonlocal i
        v = float(toks[i]); i += 1
        return v

    while i < len(toks):
        if re.match(r"[A-Za-z]", toks[i]):
            cmd = toks[i]; i += 1
        rel = cmd.islower()
        c = cmd.upper()
        base = pos if rel else (0.0, 0.0)
        if c == "M":
            if cur:
                subpaths.append((cur, False))
            pos = (base[0] + num(), base[1] + num()); start = pos; cur = [pos]
            cmd = "l" if rel else "L"
        elif c == "L":
            pos = (base[0] + num(), base[1] + num()); cur.append(pos)
        elif c == "H":
            pos = ((pos[0] if rel else 0) + num(), pos[1]); cur.append(pos)
        elif c == "V":
            pos = (pos[0], (pos[1] if rel else 0) + num()); cur.append(pos)
        elif c in "CQ":
            n = 3 if c == "C" else 2
            ctrl = [pos] + [(base[0] + num(), base[1] + num()) for _ in range(n)]
            for j in range(1, 13):
                t = j / 12
                if c == "C":
                    a, b, cc, dd = ctrl
                    x = (1-t)**3*a[0] + 3*(1-t)**2*t*b[0] + 3*(1-t)*t*t*cc[0] + t**3*dd[0]
                    y = (1-t)**3*a[1] + 3*(1-t)**2*t*b[1] + 3*(1-t)*t*t*cc[1] + t**3*dd[1]
                else:
                    a, b, cc = ctrl
                    x = (1-t)**2*a[0] + 2*(1-t)*t*b[0] + t*t*cc[0]
                    y = (1-t)**2*a[1] + 2*(1-t)*t*b[1] + t*t*cc[1]
                cur.append((x, y))
            pos = ctrl[-1]
        elif c == "Z":
            subpaths.append((cur, True)); cur = []; pos = start
        else:
            i += 1
    if cur:
        subpaths.append((cur, False))
    return subpaths


def rounded_rect(x, y, w, h, rx):
    pts = []
    for cx, cy, a0 in ((x + w - rx, y + rx, 270), (x + w - rx, y + h - rx, 0), (x + rx, y + h - rx, 90), (x + rx, y + rx, 180)):
        pts += ellipse_pts(cx, cy, rx, rx, 4, a0, a0 + 90)
    return pts


def svg_to_prims(src, seed):
    """Inker front end: any SVG -> primitives. Colours stay as hex and are palette-snapped at render;
    gradients collapse to their mean colour and become halftone candidates; strokes are re-drawn in
    house weights (thick strokes become tubes)."""
    ns = "{http://www.w3.org/2000/svg}"
    root = ET.fromstring(src)
    grads = {}
    for g in root.iter():
        if g.tag in (ns + "linearGradient", ns + "radialGradient"):
            stops = [hex_rgb(s.get("stop-color")) for s in g if s.tag == ns + "stop"]
            grads[g.get("id")] = rgb_hex(tuple(sum(c[k] for c in stops) / len(stops) for k in range(3)))
    out = []
    for k, el in enumerate(root.iter()):
        tag = el.tag.replace(ns, "")
        fill, stroke = el.get("fill", "#000000"), el.get("stroke")
        sw = float(el.get("stroke-width", "1"))
        shade = False
        if fill.startswith("url("):
            fill = grads[fill[5:-1]]; shade = True
        shapes = []
        if tag == "rect":
            x, y, w, h = (float(el.get(a)) for a in ("x", "y", "width", "height"))
            rx = float(el.get("rx", "0"))
            shapes = [(rounded_rect(x, y, w, h, rx) if rx else rect_pts(x, y, w, h), True, rx > 0)]
        elif tag in ("circle", "ellipse"):
            rx = float(el.get("r") or el.get("rx")); ry = float(el.get("r") or el.get("ry"))
            shapes = [(ellipse_pts(float(el.get("cx")), float(el.get("cy")), rx, ry, 24), True, True)]
        elif tag == "path":
            shapes = [(pts, closed, False) for pts, closed in parse_path(el.get("d"))]
        for pts, closed, smooth in shapes:
            if fill == "none" or not closed:
                if stroke and sw >= 4:
                    out.append(prim("shape", tube(pts, sw), stroke, seed=seed + k, presampled=False))
                else:
                    out.append(prim("line", pts, closed=closed, smooth=False, w=0.8, seed=seed + k))
            else:
                out.append(prim("shape", pts, fill, smooth=smooth, shade=shade, seed=seed + k))
    return out


# ---------------------------------------------------------------- colour
def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgb_hex(c):
    return "#%02x%02x%02x" % tuple(max(0, min(255, int(round(v)))) for v in c)


def darken(h, k):
    return rgb_hex(tuple(v * (1 - k) for v in hex_rgb(h)))


def nearest(h, pal):
    """'Redmean' perceptual RGB distance; good enough to snap prop colours to the house palette."""
    r1, g1, b1 = hex_rgb(h)
    best, bd = None, 1e18
    for key in PROP_SNAP_KEYS:
        r2, g2, b2 = hex_rgb(pal[key])
        rm = (r1 + r2) / 2
        d = (2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2
        if d < bd:
            best, bd = pal[key], d
    return best


PROP_SNAP_KEYS = ["white", "skin", "teal", "mustard", "navy", "denim", "brown", "red", "leaf", "dark"]


# ---------------------------------------------------------------- styles
STYLES = [
    dict(key="loose", name="Loose ink", blurb="Brush line that swells and tapers, seeded wobble, black and white with one spot colour per character.",
         lw=1.9, wobble=1.0, brush=True, halftone=False, misreg=None, eye="dot", limb=1.0, balloon_n=2.0,
         font="'Comic Neue','Comic Sans MS','Chalkboard SE','Patrick Hand',cursive", fw=700, fs=15,
         pal=dict(paper="#fffdf8", ink="#1b1a19", skin="#fffdf8", white="#fffdf8", teal="#2a9d8f", mustard="#e2a42b",
                  navy="#1b1a19", denim="#fffdf8", brown="#1b1a19", brown2="#1b1a19", dark="#1b1a19", red="#d1495b",
                  sky1="#fffdf8", sky2="#fffdf8", sky3="#fffdf8", sun="#f4a259", hill="#fffdf8", ground="#fffdf8",
                  wood="#fffdf8", metal="#1b1a19", leaf="#fffdf8", trunk="#fffdf8", lamp="#f4d35e", blush="#f28b82",
                  mouth="#1b1a19", leaf2="#fffdf8")),
    dict(key="retro", name="Retro print", blurb="Firm outlines, six-ink flat palette on newsprint, Ben-Day dot shading, slight plate misregistration.",
         lw=2.5, wobble=0.45, brush=False, halftone=True, misreg=(1.3, 0.9), eye="dot", limb=1.05, balloon_n=3.2,
         font="'Comic Neue','Comic Sans MS','Arial Rounded MT Bold',sans-serif", fw=700, fs=15,
         pal=dict(paper="#f2e8cf", ink="#2a1f1d", skin="#f3c4a0", white="#fbf5e6", teal="#23877e", mustard="#eaa83a",
                  navy="#2c3654", denim="#46658a", brown="#6a3d27", brown2="#3a2a20", dark="#2a1f1d", red="#d2462f",
                  sky1="#f1b45c", sky2="#e2694a", sky3="#a9566c", sun="#fbe8b0", hill="#23877e", ground="#8a9a5b",
                  wood="#c47a3c", metal="#2c3654", leaf="#2f6e5e", trunk="#6a3d27", lamp="#fbe8b0", blush="#d2462f",
                  mouth="#6a1f1a", leaf2="#2f6e5e")),
    dict(key="bold", name="Bold flat", blurb="Thick even outline, chunky limbs, big white eyes, saturated flat colour, no shading at all.",
         lw=3.4, wobble=0.0, brush=False, halftone=False, misreg=None, eye="oval", limb=1.3, balloon_n=4.5,
         font="'Comic Neue','Comic Sans MS','Arial Rounded MT Bold',sans-serif", fw=800, fs=15,
         pal=dict(paper="#ffffff", ink="#161616", skin="#ffcf9e", white="#ffffff", teal="#00b3a7", mustard="#ffbe0b",
                  navy="#22315e", denim="#3a86ff", brown="#7a3e1d", brown2="#4a2c1a", dark="#161616", red="#ef3e36",
                  sky1="#ff9e4f", sky2="#ff5e78", sky3="#6a4c93", sun="#ffe066", hill="#7c4dab", ground="#3f8f5a",
                  wood="#d0763a", metal="#22315e", leaf="#2f9e6a", trunk="#7a3e1d", lamp="#ffe066", blush="#ff8fa3",
                  mouth="#6b1d2a", leaf2="#2f9e6a")),
    dict(key="clean", name="Clean line", blurb="Ligne claire: thin even outline everywhere (figures and background), calm flat colour, no shading.",
         lw=1.35, wobble=0.0, brush=False, halftone=False, misreg=None, eye="dot", limb=1.0, balloon_n=2.0,
         font="'Comic Neue','Comic Sans MS','Chalkboard SE',sans-serif", fw=700, fs=14,
         pal=dict(paper="#fbfaf6", ink="#23262b", skin="#f6d8bf", white="#ffffff", teal="#4a9a94", mustard="#dcae52",
                  navy="#3d4b6e", denim="#6f8fb3", brown="#8a5a3c", brown2="#5a4030", dark="#2c2f36", red="#c8553d",
                  sky1="#f6c89f", sky2="#e9a08b", sky3="#9fa6c8", sun="#fbe3a8", hill="#8fae9a", ground="#b7c49a",
                  wood="#b9814f", metal="#4d5566", leaf="#6f9e72", trunk="#8a5a3c", lamp="#fbe3a8", blush="#ef9a8a",
                  mouth="#7a2e2e", leaf2="#6f9e72")),
]


_loose = STYLES[0]
STYLES.append(dict(_loose, key="hybrid", name="Loose ink + dots (hybrid)",
    blurb="Loose brush line from option 1, plus Ben-Day dots for shading and sky in a small spot palette. No plate offset.",
    halftone=True,
    pal=dict(_loose["pal"], skin="#fdf1e4", sky1="#f6b26b", sky2="#ee8f84", sky3="#a99bd0", hill="#fffdf8",
             ground="#c9c27f", leaf="#7fb48a", wood="#e2b383", blush="#e86a6a", red="#d1495b", denim="#9db8d6", trunk="#fffdf8")))

# ---------------------------------------------------------------- inker
def catmull(pts, closed, step=2.0):
    n = len(pts)
    if n < 3:
        return linear(pts, closed, step)
    out = []
    segs = n if closed else n - 1
    for i in range(segs):
        p0 = pts[(i - 1) % n] if (closed or i > 0) else pts[0]
        p1, p2 = pts[i], pts[(i + 1) % n]
        p3 = pts[(i + 2) % n] if (closed or i + 2 < n) else p2
        m = max(1, int(length(sub(p2, p1)) / step))
        for j in range(m):
            t = j / m; t2 = t * t; t3 = t2 * t
            out.append(tuple(0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
                                    + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in (0, 1)))
    if not closed:
        out.append(pts[-1])
    return out


def linear(pts, closed, step=2.0):
    out = []
    n = len(pts)
    segs = n if closed else n - 1
    for i in range(segs):
        p1, p2 = pts[i], pts[(i + 1) % n]
        m = max(1, int(length(sub(p2, p1)) / step))
        for j in range(m):
            t = j / m
            out.append((p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t))
    if not closed:
        out.append(pts[-1])
    return out


def arclen(pts):
    s, out = 0.0, [0.0]
    for i in range(1, len(pts)):
        s += length(sub(pts[i], pts[i - 1]))
        out.append(s)
    return out


def wobble(pts, amp, seed, closed):
    if amp <= 0 or len(pts) < 2:
        return pts
    rng = random.Random(seed)
    s = arclen(pts)
    total = s[-1] + (length(sub(pts[0], pts[-1])) if closed else 0)
    fr = [rng.uniform(0.025, 0.045), rng.uniform(0.09, 0.14)]
    if closed and total > 0:  # whole number of cycles so the seam closes cleanly
        fr = [2 * math.pi * max(1, round(total * f / (2 * math.pi))) / total for f in fr]
    ph = [rng.uniform(0, 6.283) for _ in range(4)]
    return [(p[0] + amp * (0.7 * math.sin(si * fr[0] + ph[0]) + 0.3 * math.sin(si * fr[1] + ph[1])),
             p[1] + amp * (0.7 * math.sin(si * fr[0] + ph[2]) + 0.3 * math.sin(si * fr[1] + ph[3])))
            for p, si in zip(pts, s)]


def normals(pts, closed):
    n = len(pts)
    out = []
    for i in range(n):
        a = pts[(i - 1) % n] if (closed or i > 0) else pts[i]
        b = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        out.append(perp(norm(sub(b, a))))
    return out


def signed_area(pts):
    return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) / 2


def brush_open(pts, W, seed):
    rng = random.Random(seed)
    ph = rng.uniform(0, 6.283)
    s = arclen(pts)
    total = s[-1] or 1
    L, R = [], []
    for p, si, nn in zip(pts, s, normals(pts, False)):
        t = si / total
        tp = min(1.0, t / 0.2, (1 - t) / 0.2) if total > 12 else 1.0
        w = W * (0.3 + 0.7 * max(0.0, tp) ** 0.8) * (0.85 + 0.3 * math.sin(si * 0.06 + ph))
        L.append(add(p, nn, w / 2)); R.append(add(p, nn, -w / 2))
    return poly_d(L + R[::-1], True)


def brush_closed(pts, W, seed):
    """Outline whose weight swells on the shadow side (light from top-left), like a dipped brush."""
    rng = random.Random(seed)
    ph = rng.uniform(0, 6.283)
    s = arclen(pts)
    total = s[-1] + length(sub(pts[0], pts[-1]))
    k = 2 * math.pi * max(1, round(total * 0.05 / (2 * math.pi))) / max(total, 1)
    flip = -1 if signed_area(pts) > 0 else 1  # make normals point outward
    O, I = [], []
    for p, si, nn in zip(pts, s, normals(pts, True)):
        nn = (nn[0] * flip, nn[1] * flip)
        shadow = max(0.0, nn[0] * 0.55 + nn[1] * 0.83)
        w = W * (0.6 + 0.75 * shadow) * (0.88 + 0.24 * math.sin(si * k + ph))
        O.append(add(p, nn, w * 0.55)); I.append(add(p, nn, -w * 0.45))
    return poly_d(O, True) + " " + poly_d(I[::-1], True)


def fmt(v):
    s = "%.1f" % v
    return "0" if s in ("-0.0", "0.0") else (s[:-2] if s.endswith(".0") else s)


def poly_d(pts, closed):
    d = "M" + " L".join("%s %s" % (fmt(x), fmt(y)) for x, y in pts)
    return d + (" Z" if closed else "")


class Ctx:
    def __init__(self, prefix):
        self.prefix, self.n, self.defs = prefix, 0, []

    def id(self):
        self.n += 1
        return "%s%d" % (self.prefix, self.n)


def halftone(dense, color, ctx, mode, spacing):
    xs = [p[0] for p in dense]; ys = [p[1] for p in dense]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    w, h = max(x1 - x0, 1), max(y1 - y0, 1)
    cid = ctx.id()
    ctx.defs.append('<clipPath id="%s"><path d="%s"/></clipPath>' % (cid, poly_d(dense, True)))
    dots = []
    row, y = 0, y0
    while y <= y1 + spacing:
        x = x0 + (spacing / 2 if row % 2 else 0)
        while x <= x1 + spacing:
            if mode == "top":
                u = 1 - (y - y0) / h
            elif mode == "flat":
                u = 1.0
            else:
                u = (x - x0) / w * 0.55 + (y - y0) / h * 0.45
            v = (u - 0.42) / 0.58 if mode != "flat" else 0.55
            if v > 0.04:
                dots.append('<circle cx="%s" cy="%s" r="%s"/>' % (fmt(x), fmt(y), fmt(spacing * 0.5 * min(1, v) ** 0.85)))
            x += spacing
        y += spacing * 0.866
        row += 1
    return '<g clip-path="url(#%s)" fill="%s">%s</g>' % (cid, color, "".join(dots))


def color_of(role, st):
    if role is None:
        return st["pal"]["ink"]
    if role.startswith("#"):
        return nearest(role, st["pal"])
    return st["pal"][role]


def ink(prims, st, ctx):
    """Render primitives in the house style. This is the Inker."""
    pal = st["pal"]
    out = []
    for p in prims:
        pts = p["pts"]
        if p["presampled"]:
            dense = pts
        elif p["smooth"]:
            dense = catmull(pts, p["closed"])
        else:
            dense = linear(pts, p["closed"])
        dense = wobble(dense, st["wobble"] * (0.8 if p["kind"] == "ink" else 1.0), p["seed"], p["closed"])
        col = color_of(p["role"], st)
        k = p["kind"]
        lw = st["lw"] * p["w"]
        if k in ("shape", "fill"):
            if k == "fill" and st["halftone"] and p["shade"]:
                out.append(halftone(dense, col, ctx, "flat", 3.2))
                continue
            g = []
            g.append('<path d="%s" fill="%s"%s/>' % (poly_d(dense, True), col,
                     ' opacity="%s"' % fmt(p["opacity"]) if p["opacity"] < 1 else ""))
            if st["halftone"] and p["shade"] and k == "shape":
                big = (max(q[0] for q in dense) - min(q[0] for q in dense)) > 150
                g.append(halftone(dense, darken(col, 0.3), ctx, p["shade_dir"], 6.5 if big else 3.6))
            if st["misreg"]:
                out.append('<g transform="translate(%s %s)">%s</g>' % (fmt(st["misreg"][0]), fmt(st["misreg"][1]), "".join(g)))
            else:
                out.append("".join(g))
        if k in ("shape", "line"):
            if st["brush"]:
                d = brush_closed(dense, lw * 1.35, p["seed"]) if p["closed"] else brush_open(dense, lw * 1.45, p["seed"])
                out.append('<path d="%s" fill="%s" fill-rule="evenodd"/>' % (d, pal["ink"]))
            else:
                out.append('<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" stroke-linecap="round"/>'
                           % (poly_d(dense, p["closed"]), pal["ink"], fmt(lw)))
        if k == "ink":
            out.append('<path d="%s" fill="%s"/>' % (poly_d(dense, True), pal["ink"]))
    return "\n".join(out)


# ---------------------------------------------------------------- letterer
def wrap(text, maxc):
    lines, cur = [], ""
    for w in text.split():
        if cur and len(cur) + 1 + len(w) > maxc:
            lines.append(cur); cur = w
        else:
            cur = (cur + " " + w).strip()
    return lines + [cur]


def balloon(text, cx, cy, target, st, seed, stop=10):
    fs = st["fs"]
    lines = wrap(text.upper(), 13)
    cw, lh = fs * 0.64, fs * 1.18
    a = max(len(l) for l in lines) * cw / 2 + fs * 0.9
    b = len(lines) * lh / 2 + fs * 0.7
    n = st["balloon_n"]
    if n <= 2.2:
        a *= 1.2; b *= 1.3
    N = 120
    pts = []
    for i in range(N):
        t = 2 * math.pi * i / N
        c, s = math.cos(t), math.sin(t)
        pts.append((cx + a * math.copysign(abs(c) ** (2 / n), c), cy + b * math.copysign(abs(s) ** (2 / n), s)))
    ta = math.atan2(target[1] - cy, target[0] - cx)
    i0 = min(range(N), key=lambda i: abs(math.atan2(math.sin(math.atan2(pts[i][1] - cy, pts[i][0] - cx) - ta),
                                                    math.cos(math.atan2(pts[i][1] - cy, pts[i][0] - cx) - ta))))
    d = norm(sub(target, (cx, cy)))
    tip = sub(target, (d[0] * stop, d[1] * stop))
    span = 3
    keep = [pts[(i0 + span + j) % N] for j in range(N - 2 * span + 1)]
    base_l, base_r = keep[-1], keep[0]
    bend = perp(d)
    mid1 = add(((base_l[0] + tip[0]) / 2, (base_l[1] + tip[1]) / 2), bend, 3)
    mid2 = add(((base_r[0] + tip[0]) / 2, (base_r[1] + tip[1]) / 2), bend, 3)
    shape = keep + [mid1, tip, mid2]
    pr = prim("shape", shape, "white", w=1.0, seed=seed, presampled=True)
    y = cy - (len(lines) - 1) * lh / 2 + fs * 0.36
    tsp = "".join('<tspan x="%s" y="%s">%s</tspan>' % (fmt(cx), fmt(y + i * lh), escape(l)) for i, l in enumerate(lines))
    txt = ('<text font-family="%s" font-size="%s" font-weight="%s" text-anchor="middle" fill="%s" letter-spacing="0.4">%s</text>'
           % (escape(st["font"], quote=True), fs, st["fw"], st["pal"]["ink"], tsp))
    return [pr], txt


# ---------------------------------------------------------------- scenes
def panel_one(st, ctx, W=960, H=360):
    G = 318
    k = 1.3
    bg = []
    bg.append(prim("fill", rect_pts(0, 0, W, 130), "sky3", smooth=False, shade=True, shade_dir="top"))
    bg.append(prim("fill", rect_pts(0, 128, W, 90), "sky2", smooth=False, shade=True, shade_dir="top"))
    bg.append(prim("fill", rect_pts(0, 216, W, G - 216), "sky1", smooth=False, shade=True, shade_dir="top"))
    bg.append(prim("shape", ellipse_pts(700, 252, 42, 42, 36), "sun", w=0.7, seed=1))
    for p in bg:
        if p["kind"] == "fill":
            p["kind"] = "fill_bg"
    hills = [(-10, G + 5), (-10, 252), (150, 234), (330, 256), (520, 240), (760, 260), (970, 244), (970, G + 5)]
    bg.append(prim("shape", hills, "hill", w=0.7, shade=True, seed=2))
    bg.append(prim("shape", rect_pts(-10, G, W + 20, H - G + 10), "ground", smooth=False, w=0.7, shade=True, seed=3))
    bg.append(prim("shape", tube([(880, G + 6), (874, 210), (888, 150)], 20), "trunk", w=0.7, seed=4))
    blob = [(868 + 78 * (1 + 0.1 * math.sin(7 * t)) * math.cos(t), 120 + 62 * (1 + 0.1 * math.sin(7 * t)) * math.sin(t))
            for t in [2 * math.pi * i / 42 for i in range(42)]]
    bg.append(prim("shape", blob, "leaf", w=0.7, shade=True, seed=5))
    bg.append(prim("shape", tube([(92, G + 4), (92, 118)], 7), "metal", w=0.7, seed=6))
    bg.append(prim("shape", [(78, 120), (106, 120), (100, 98), (84, 98)], "lamp", smooth=False, w=0.7, seed=7))
    bg.append(prim("shape", [(80, 98), (104, 98), (92, 88)], "metal", smooth=False, w=0.7, seed=8))
    seat = G - 40 * k
    bx = 480
    for s in (-1, 1):
        bg.append(prim("shape", tube([(bx + s * 112, seat - 4), (bx + s * 112, seat - 72)], 6), "metal", w=0.8, seed=10 + s))
    bg.append(prim("shape", rect_pts(bx - 128, seat - 70, 256, 11), "wood", smooth=False, w=0.8, shade=True, seed=12))
    bg.append(prim("shape", rect_pts(bx - 128, seat - 50, 256, 11), "wood", smooth=False, w=0.8, shade=True, seed=13))
    for s in (-1, 1):
        bg.append(prim("shape", tube([(bx + s * 104, seat + 4), (bx + s * 108, G + 3)], 7), "metal", w=0.8, seed=14 + s))
    bg.append(prim("shape", rect_pts(bx - 132, seat - 2, 264, 10), "wood", smooth=False, w=0.8, shade=True, seed=16))

    mia, ma = build_char(MIA, ["sitting", "slumped"], [("tired", 0.8)], 1, st["eye"], limb_mult=st["limb"])
    mx, rx = 382, 582
    mhead = place_pt(ma["head"][:2], mx, G, k)
    tgt = ((mhead[0] - rx) / k, (mhead[1] - G) / k)
    rex, ra = build_char(REX, ["sitting", "pointing"], [("smug", 1.0)], -1, st["eye"], target=tgt, limb_mult=st["limb"])
    chars = place(mia, mx, G, k) + place(rex, rx, G, k)
    b1, t1 = balloon("Another Monday.", 250, 72, place_pt(ma["mouth"], mx, G, k), st, 31, stop=ma["head"][2] * k * 1.75)
    b2, t2 = balloon("It's Sunday.", 700, 92, place_pt(ra["mouth"], rx, G, k), st, 32, stop=ra["head"][2] * k * 1.85)
    border = prim("line", rect_pts(3, 3, W - 6, H - 6), smooth=False, w=1.5, seed=40)

    body = []
    for p in bg:
        if p["kind"] == "fill_bg":
            q = dict(p, kind="fill")
            if not st["halftone"]:
                q["shade"] = False
            body.append(ink([q], st, ctx))
        else:
            body.append(ink([p], st, ctx))
    body.append(ink(chars, st, ctx))
    body.append(ink(b1 + b2, st, ctx))
    body += [t1, t2]
    cid = ctx.id()
    ctx.defs.append('<clipPath id="%s"><rect width="%d" height="%d"/></clipPath>' % (cid, W, H))
    return ('<g clip-path="url(#%s)"><rect width="%d" height="%d" fill="%s"/>%s</g>%s'
            % (cid, W, H, st["pal"]["paper"], "\n".join(body), ink([border], st, ctx)))


def cell(x, y, w, h, vb, inner, st, label):
    return ('<svg x="%s" y="%s" width="%s" height="%s" viewBox="%s">%s</svg>'
            '<text x="%s" y="%s" font-family="system-ui,sans-serif" font-size="12" fill="#6b6b6b" text-anchor="middle">%s</text>'
            % (x, y, w, h, vb, inner, x + w / 2, y + h + 15, escape(label)))


def sheet(st):
    ctx = Ctx(st["key"])
    pal = st["pal"]
    parts = []
    W = 1000
    parts.append('<text x="20" y="34" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="#222">%s</text>' % escape(st["name"]))
    poses = [(["standing"], [("neutral", 1)], "standing · neutral"),
             (["sitting", "slumped"], [("tired", 0.8)], "sitting, slumped · tired 0.8"),
             (["standing", "pointing"], [("smug", 1)], "pointing · smug"),
             (["standing", "arms raised"], [("joyful", 1)], "arms raised · joyful")]
    for i, (pn, em, lab) in enumerate(poses):
        ps, _ = build_char(MIA, pn, em, 1, st["eye"], limb_mult=st["limb"])
        k = 1.45
        g = 250
        inner = []
        inner.append(ink([prim("line", [(-10, g), (220, g)], closed=False, smooth=False, w=0.6, seed=i)], st, ctx))
        if "sitting" in pn:
            inner.append(ink([prim("shape", rect_pts(100 - 30, g - 40 * k, 60, 40 * k), "wood", smooth=False, w=0.8, shade=True, seed=50)], st, ctx))
        inner.append(ink(place(ps, 100, g, k), st, ctx))
        parts.append(cell(20 + i * 196, 50, 190, 260, "0 0 200 274", "".join(inner), st, lab))
    # prop: raw Claude SVG through the inker
    mug = svg_to_prims(MUG_SVG, 900)
    inner = ink(place(mug, 10, 10, 1.6), st, ctx)
    parts.append(cell(810, 80, 175, 175, "0 0 180 180", inner, st, "Claude-drawn mug, inked"))
    heads = [([("neutral", 1)], "neutral"), ([("tired", 1)], "tired"), ([("smug", 1)], "smug"),
             ([("horrified", 0.6), ("amused", 0.4)], "horrified 0.6, amused 0.4"), ([("joyful", 1)], "joyful")]
    for i, (em, lab) in enumerate(heads):
        ps, an = build_char(MIA, ["standing"], em, 1, st["eye"], limb_mult=st["limb"])
        hx, hy, r = an["head"]
        k = 2.4
        inner = ink(place(ps, 0, 0, k), st, ctx)
        vb = "%s %s %s %s" % (fmt(hx * k - 105), fmt(hy * k - 115), 210, 210)
        parts.append(cell(20 + i * 196, 345, 180, 180, vb, inner, st, lab))
    parts.append('<g transform="translate(20 565)">%s</g>' % panel_one(st, ctx))
    parts.append('<text x="20" y="948" font-family="system-ui,sans-serif" font-size="12" fill="#6b6b6b">'
                 'Panel 1 of the example script: mia (sitting, slumped, tired 0.8) and rex (sitting, pointing at mia, smug)</text>')
    H = 960
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">'
            '<defs>%s</defs><rect width="%d" height="%d" fill="%s"/>%s</svg>'
            % (W, H, W, H, "".join(ctx.defs), W, H, "#ffffff" if st["key"] != "retro" else "#faf6ec", "\n".join(parts)))


def panel_only(st):
    ctx = Ctx(st["key"] + "p")
    body = panel_one(st, ctx)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 360" width="960" height="360"><defs>%s</defs>%s</svg>'
            % ("".join(ctx.defs), body))


def main():
    os.makedirs(OUT, exist_ok=True)
    sheets, panels = {}, {}
    for st in STYLES:
        sheets[st["key"]] = sheet(st)
        panels[st["key"]] = panel_only(st)
        for name, svg in (("sheet", sheets[st["key"]]), ("panel1", panels[st["key"]])):
            ET.fromstring(svg)  # well-formedness check
            with open(os.path.join(OUT, "%s-%s.svg" % (st["key"], name)), "w") as fh:
                fh.write(svg)
    with open(os.path.join(OUT, "raw-mug.svg"), "w") as fh:
        fh.write(MUG_SVG)
    with open(os.path.join(HERE, "comparison_template.html")) as fh:
        tpl = fh.read()
    grid = "".join('<figure><figcaption><b>%s</b> %s</figcaption>%s</figure>' % (escape(s["name"]), escape(s["blurb"]), panels[s["key"]]) for s in STYLES)
    full = "".join('<section><h2>%s</h2><p>%s</p>%s</section>' % (escape(s["name"]), escape(s["blurb"]), sheets[s["key"]]) for s in STYLES)
    html = tpl.replace("{{GRID}}", grid).replace("{{SHEETS}}", full).replace("{{RAWMUG}}", MUG_SVG)
    with open(os.path.join(OUT, "comparison.html"), "w") as fh:
        fh.write(html)
    print("wrote", OUT, "sizes:", {k: len(v) // 1024 for k, v in sheets.items()}, "KB")


if __name__ == "__main__":
    main()
