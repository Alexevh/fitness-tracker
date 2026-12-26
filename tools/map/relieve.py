"""Relieve de la Tierra Media para el mapa del Viaje, generado en Blender a partir de la geografía de js/walkmap.js.

Todo es procedural y propio: el mapa de alturas y los colores salen de las coordenadas del dibujo
(costa, ríos, cordilleras, bosques) más ruido; no se usa ningún mapa ni textura externa.

Uso (desde la raíz del repo):
  node tools/map/exportar-geo.js tools/map/geo.json
  <blender> -b --factory-startup -P tools/map/relieve.py -- --geo tools/map/geo.json --out <render.png> [--escala 2] [--muestras 64] [--rapido]
Después: python tools/map/empaquetar.py <render.png> css/images/mapa/tierra-media.webp
"""
import json
import math
import re
import sys
import time

import bpy
import numpy as np

# ------------------------------------------------------------------ argumentos
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
GEO = arg('--geo', 'tools/map/geo.json')
OUT = arg('--out', 'relieve.png')
RAPIDO = '--rapido' in argv
S = float(arg('--escala', 1 if RAPIDO else 2))      # píxeles por unidad del dibujo
SAMPLES = int(arg('--muestras', 16 if RAPIDO else 64))
EXAG = float(arg('--exag', 0.85))                    # exageración vertical

G = json.load(open(GEO, encoding='utf-8'))
MW, MH = G['W'], G['H']
W, H = int(MW * S), int(MH * S)
rng = np.random.default_rng(1954)
T0 = time.time()
def log(msg): print(f'[{time.time() - T0:6.1f}s] {msg}', flush=True)

# ------------------------------------------------------------------ utilidades
def parse_path(d, step=0.6):
    """Muestrea un trazado SVG (M, C, L, Z) como polilínea en unidades del dibujo."""
    tok = re.findall(r'[MCLZ]|-?\d+(?:\.\d+)?', d)
    pts, i, cmd, cur, start = [], 0, None, None, None
    while i < len(tok):
        t = tok[i]
        if t in 'MCLZ':
            cmd = t; i += 1
            if t == 'Z' and start is not None: pts.append(start); cur = start
            continue
        if cmd == 'M':
            cur = (float(tok[i]), float(tok[i + 1])); start = cur; pts.append(cur); i += 2; cmd = 'L'
        elif cmd == 'L':
            cur = (float(tok[i]), float(tok[i + 1])); pts.append(cur); i += 2
        elif cmd == 'C':
            p0 = np.array(cur); c1 = np.array(tok[i:i + 2], float); c2 = np.array(tok[i + 2:i + 4], float); p3 = np.array(tok[i + 4:i + 6], float)
            n = max(2, int((np.linalg.norm(c1 - p0) + np.linalg.norm(c2 - c1) + np.linalg.norm(p3 - c2)) / step))
            t_ = np.linspace(0, 1, n + 1)[1:, None]
            b = (1 - t_) ** 3 * p0 + 3 * (1 - t_) ** 2 * t_ * c1 + 3 * (1 - t_) * t_ ** 2 * c2 + t_ ** 3 * p3
            pts.extend(map(tuple, b)); cur = tuple(p3); i += 6
        else:
            i += 1
    return np.array(pts)

def resample(pts, spacing):
    pts = np.asarray(pts, float)
    seg = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    n = max(2, int(seg[-1] / spacing) + 1)
    s = np.linspace(0, seg[-1], n)
    return np.c_[np.interp(s, seg, pts[:, 0]), np.interp(s, seg, pts[:, 1])]

def catmull(pts, closed=False, per=12):
    """Curva suave que pasa por los puntos (como smooth() de walkmap.js)."""
    pts = np.asarray(pts, float); n = len(pts); out = []
    P = (lambda i: pts[i % n]) if closed else (lambda i: pts[max(0, min(n - 1, i))])
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = P(i - 1), P(i), P(i + 1), P(i + 2)
        for t in np.linspace(0, 1, per, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    if not closed: out.append(pts[-1])
    return np.array(out)

def resize(a, h, w, oy=0.0, ox=0.0):
    """Escalado bilineal con interpolación suavizada (para ruido de valores); oy/ox desplazan la grilla."""
    ys = np.linspace(oy, oy + a.shape[0] - 2.001, h); xs = np.linspace(ox, ox + a.shape[1] - 2.001, w)
    y0 = ys.astype(int); x0 = xs.astype(int); fy = ys - y0; fx = xs - x0
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a00 = a[y0][:, x0]; a01 = a[y0][:, x0 + 1]; a10 = a[y0 + 1][:, x0]; a11 = a[y0 + 1][:, x0 + 1]
    return (a00 * (1 - fx) + a01 * fx) * (1 - fy)[:, None] + (a10 * (1 - fx) + a11 * fx) * fy[:, None]

def fbm(cells, octaves, pers=0.5, h=None, w=None):
    """Ruido fractal 0..1; cells = celdas a lo ancho en la primera octava."""
    h = h or H; w = w or W
    tot = np.zeros((h, w), np.float32); amp = 1.0; norm = 0.0
    for o in range(octaves):
        cw = int(cells * 2 ** o) + 2; ch = max(3, int(cw * h / w) + 2)
        tot += amp * resize(rng.random((ch + 1, cw + 1)).astype(np.float32), h, w, rng.random(), rng.random()); norm += amp; amp *= pers
    return tot / norm

def box(a, r, axis):
    r = max(1, int(r)); pad = [(0, 0), (0, 0)]; pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
    hi = np.take(c, range(2 * r + 1, c.shape[axis]), axis=axis); lo = np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)

def blur(a, r):
    r = max(1, int(r / 1.7))
    for _ in range(3): a = box(box(a, r, 0), r, 1)
    return a

def poly_mask(pts):
    """Relleno par-impar de un polígono (unidades del dibujo) en la grilla de píxeles."""
    p = np.asarray(pts, float) * S
    x1, y1 = p[:, 0], p[:, 1]; x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    m = np.zeros((H, W), np.float32); xs = np.arange(W) + 0.5
    for y in range(H):
        yc = y + 0.5
        e = ((y1 <= yc) & (y2 > yc)) | ((y2 <= yc) & (y1 > yc))
        if not e.any(): continue
        xi = np.sort(x1[e] + (yc - y1[e]) * (x2[e] - x1[e]) / (y2[e] - y1[e]))
        for a, b in zip(xi[0::2], xi[1::2]):
            m[y, int(max(0, math.ceil(a - 0.5))):int(min(W, math.floor(b - 0.5) + 1))] = 1
    return m

def dist_field(polys, reach):
    """Distancia (px) a una o más polilíneas, calculada solo hasta `reach` px."""
    d = np.full((H, W), np.inf, np.float32); r = int(reach) + 1
    for pts in polys:
        for x, y in resample(np.asarray(pts, float) * S, max(0.7, reach / 40)):
            xa, xb, ya, yb = max(0, int(x) - r), min(W, int(x) + r + 1), max(0, int(y) - r), min(H, int(y) + r + 1)
            if xa >= xb or ya >= yb: continue
            gx = np.arange(xa, xb) + 0.5 - x; gy = np.arange(ya, yb) + 0.5 - y
            np.minimum(d[ya:yb, xa:xb], np.sqrt(gy[:, None] ** 2 + gx[None, :] ** 2), out=d[ya:yb, xa:xb])
    return d

def radial(x, y, r):
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float32)
    return np.hypot(gx + 0.5 - x * S, gy + 0.5 - y * S) / (r * S)

def srgb(c): return np.array(c, np.float32)
def mix(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
def sstep(e0, e1, x): t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ campos
log(f'grilla {W}×{H}')
coast = parse_path(G['svg']['coast'])
sea = poly_mask(np.r_[coast, [[0, MH], [0, 0]]])
lakes = np.zeros((H, W), np.float32)
for d in G['svg']['lakes']: lakes = np.maximum(lakes, poly_mask(parse_path(d)))
land = 1 - sea
log('costa y lagos')

near = blur(land, 26 * S)                       # cercanía a tierra (profundidad del mar)
shore = blur(land, 5 * S)                       # franja costera
inland = blur(land, 18 * S)
n_big = fbm(5, 7, 0.55); n_mid = fbm(18, 5, 0.5); n_fine = fbm(90, 3, 0.5); n_dry = fbm(4, 4, 0.5)
yy, xx = np.mgrid[0:H, 0:W]
wy_ = ((fbm(10, 3, 0.5) - 0.5) * 34 * S).astype(np.int32); wx_ = ((fbm(10, 3, 0.5) - 0.5) * 34 * S).astype(np.int32)
def warp(a): return a[np.clip(yy + wy_, 0, H - 1), np.clip(xx + wx_, 0, W - 1)]
log('ruido')

def noise1d(n, cells, seed_rng=rng):
    g = seed_rng.random(cells + 3)
    t = np.linspace(0, cells, n); i = t.astype(int); f = t - i; f = f * f * (3 - 2 * f)
    return g[i] * (1 - f) + g[i + 1] * f

def stamp_max(field, pts, radii, heights, k=1.6):
    """Suma de 'montículos' gaussianos (máximo) con radio y altura propios para cada punto (px)."""
    for (x, y), r, hh in zip(pts, radii, heights):
        R = int(r * 2.1) + 1
        xa, xb, ya, yb = max(0, int(x) - R), min(W, int(x) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
        if xa >= xb or ya >= yb: continue
        gx = (np.arange(xa, xb) + 0.5 - x) / r; gy = (np.arange(ya, yb) + 0.5 - y) / r
        np.maximum(field[ya:yb, xa:xb], hh * np.exp(-(gy[:, None] ** 2 + gx[None, :] ** 2) * k), out=field[ya:yb, xa:xb])

def wobble(pts, amp, cells):
    """Remuestrea la línea y la desplaza en perpendicular con ruido suave (líneas menos rectas)."""
    p = resample(pts, 2.0); n = len(p)
    tg = np.gradient(p, axis=0); tg /= np.maximum(np.linalg.norm(tg, axis=1), 1e-6)[:, None]
    nrm = np.c_[-tg[:, 1], tg[:, 0]]
    return p + nrm * ((noise1d(n, cells) - 0.5) * 2 * amp)[:, None], n

# Cordilleras: montículos a lo largo de la línea con ancho y altura variables, extremos afinados,
# erosionados con ruido "ridged" deformado (valles y estribaciones).
ridge = warp(1 - np.abs(fbm(22, 6, 0.55) * 2 - 1))
ridge2 = 1 - np.abs(fbm(60, 4, 0.5) * 2 - 1)
mtn = np.zeros((H, W), np.float32); snow_k = np.zeros((H, W), np.float32); dark_k = np.zeros((H, W), np.float32)
for r in G['RANGES']:
    o = r['o']; hmax = o.get('hMax', 30); spread = o.get('spread', 0) * (o.get('rows', 1) > 1)
    p, n = wobble(catmull(r['pts']), 5 + spread * 0.5, max(3, n_pts := len(r['pts']) * 2))
    t = np.linspace(0, 1, n); taper = np.sin(np.pi * np.clip(t * 1.0, 0, 1)) ** 0.45
    wv = noise1d(n, n_pts * 2); hv = noise1d(n, n_pts * 3)
    radii = (hmax * 0.85 + spread) * S * (0.65 + 0.6 * wv) * (0.55 + 0.45 * taper)
    heights = (hmax / 36) * 0.75 * (0.6 + 0.6 * hv) * (0.35 + 0.65 * taper)
    f = np.zeros((H, W), np.float32)
    stamp_max(f, p * S, radii, heights)
    foot = np.zeros((H, W), np.float32)          # estribaciones: banda más ancha y baja
    stamp_max(foot, p[::3] * S, radii[::3] * 2.6, heights[::3] * 0.22, k=1.2)
    mtn = np.maximum(mtn, np.maximum(f, foot * ridge2 ** 0.7))
    if o.get('snow'): snow_k = np.maximum(snow_k, (f > 0.02) * min(1.0, o['snow'] * 2.2))
    if r['name'] in ('Ered Lithui', 'Ephel Dúath', 'sur de Mordor'): dark_k = np.maximum(dark_k, sstep(0.06, 0.3, f))
mtn = mtn * (0.30 + 0.85 * ridge ** 1.3) * (0.8 + 0.3 * ridge2)
log('cordilleras')
doom_info = None
for pk in G['PEAKS']:
    cx, cy, rad = pk['x'], pk['y'] - pk['h'] * 0.3, pk['h'] * (1.3 if pk['name'] == 'Monte del Destino' else 1.05)
    rr = radial(cx, cy, rad)
    if pk['name'] == 'Monte del Destino':
        cone = np.clip(1 - rr, 0, 1) ** 1.1 * 0.75 - np.exp(-(rr / 0.12) ** 2) * 0.16
        doom_info = (cx, cy, rad, rr)
        dark_k = np.maximum(dark_k, np.clip(1.2 - rr, 0, 1))
        mtn = np.maximum(mtn, cone * (0.9 + 0.15 * ridge2))
    else:
        cone = np.clip(1 - rr, 0, 1) ** 1.3 * 0.95
        mtn = np.maximum(mtn, cone * (0.55 + 0.6 * ridge ** 1.2))
        snow_k = np.maximum(snow_k, np.clip((0.45 - rr) * 3, 0, 1))
hill = np.zeros((H, W), np.float32)
for h_ in G['HILLS']:
    p, n = wobble(catmull(h_['pts']), 4, 4)
    stamp_max(hill, p * S, 13 * S * (0.6 + 0.8 * noise1d(n, 6)), 0.14 * (0.5 + 0.7 * noise1d(n, 8)), k=1.8)
hill = hill * (0.5 + 0.7 * ridge2)
log('picos y colinas')

gorg = blur(poly_mask(catmull(G['GORGOROTH'], closed=True)), 10 * S)
mordor = blur(np.maximum(gorg, dark_k * 0.8), 5 * S)
forest = np.zeros((H, W), np.float32)
for f_ in G['FORESTS']: forest = np.maximum(forest, poly_mask(catmull(f_, closed=True)))
canopy = sstep(0.25, 0.8, fbm(int(MW / 4.5), 2, 0.3))
forest = sstep(0.4, 0.62, blur(forest, 7 * S) + (n_mid - 0.5) * 0.5 + (canopy - 0.5) * 0.35) * land
groves = sstep(0.73, 0.8, fbm(22, 3, 0.5)) * sstep(0.85, 1.0, shore) * land        # bosquecillos sueltos
groves *= (1 - sstep(0.03, 0.15, mtn)) * (1 - np.clip(mordor * 1.5, 0, 1)) * (1 - sstep(0.3, 0.6, gorg))
forest = np.maximum(forest, groves * sstep(0.35, 0.6, canopy) * 0.9)
mx, my = G['MARSH']['x'], G['MARSH']['y']
marsh = np.clip(1 - radial(mx + G['MARSH']['w'] / 2, my + G['MARSH']['h'] / 2, 44), 0, 1) ** 0.7
marsh = sstep(0.15, 0.5, marsh + (n_mid - 0.5) * 0.5)
pools = marsh * sstep(0.58, 0.64, n_fine)

# Ríos: se ensanchan desde la naciente hasta la desembocadura.
riv = np.zeros((H, W), np.float32)
for rv in G['svg']['rivers']:
    p = resample(parse_path(rv['d']), 0.6); n = len(p)
    hw = (rv['w'] * 0.62 + 0.3) * S * (0.4 + 0.6 * np.linspace(0, 1, n) ** 0.7)
    for (x, y), r_ in zip(p * S, hw):
        R = int(r_ + 2 * S) + 1
        xa, xb, ya, yb = max(0, int(x) - R), min(W, int(x) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
        if xa >= xb or ya >= yb: continue
        gx = np.arange(xa, xb) + 0.5 - x; gy = np.arange(ya, yb) + 0.5 - y
        cov = np.clip(1 - (np.sqrt(gy[:, None] ** 2 + gx[None, :] ** 2) - r_) / (0.8 * S), 0, 1)
        np.maximum(riv[ya:yb, xa:xb], cov, out=riv[ya:yb, xa:xb])
riv *= land
riparian = blur(riv, 9 * S)
log('bosques, ríos y ciénagas')

# Altura (unidades relativas; el mar queda plano en 0).
rolling = (1 - np.abs(fbm(14, 4, 0.5) * 2 - 1)) ** 2
base = 0.010 + inland * (0.05 * n_big ** 1.6 + 0.018 * rolling) + 0.006 * n_mid + 0.002 * n_fine
hgt = base + mtn + hill + gorg * (0.02 + 0.035 * ridge2 * n_mid) + forest * (0.004 + 0.01 * canopy)
hgt = hgt * sstep(0.0, 0.6, land * shore)
hgt = np.where(lakes > 0, np.minimum(hgt, 0.003), hgt)
hgt = hgt * (1 - riv * 0.9)
hgt = np.maximum(hgt, 0)

# ------------------------------------------------------------------ colores (sRGB)
gy_, gx_ = np.mgrid[0:H, 0:W].astype(np.float32); gx_ = (gx_ + 0.5) / S; gy_ = (gy_ + 0.5) / S
anchors = [  # (x, y, radio, color) — tonos de cada región, mezclados suavemente
    (330, 420, 260, (0.50, 0.58, 0.32)),   # Comarca y Lindon: verde fresco
    (600, 300, 320, (0.58, 0.58, 0.38)),   # Eriador
    (640, 640, 260, (0.64, 0.59, 0.40)),   # Enedwaith y Tierras Brunas
    (960, 760, 220, (0.70, 0.66, 0.40)),   # Rohan: pastizales
    (930, 960, 230, (0.47, 0.56, 0.32)),   # Gondor
    (1230, 560, 300, (0.56, 0.56, 0.36)),  # Rhovanion
    (1280, 630, 120, (0.62, 0.53, 0.38)),  # Tierras Pardas
    (800, 40, 520, (0.66, 0.66, 0.58)),    # norte frío
    (1500, 420, 300, (0.67, 0.60, 0.44)),  # este seco
]
gxw = gx_ + (fbm(6, 4, 0.55) - 0.5) * 220; gyw = gy_ + (fbm(6, 4, 0.55) - 0.5) * 220   # bordes de región irregulares
wsum = np.zeros((H, W), np.float32); col = np.zeros((H, W, 3), np.float32)
for ax, ay, ar, c in anchors:
    wgt = np.exp(-((gxw - ax) ** 2 + (gyw - ay) ** 2) / (ar * ar))
    wsum += wgt; col += wgt[..., None] * srgb(c)
col /= np.maximum(wsum, 1e-6)[..., None]
col = mix(col, col * srgb((1.08, 1.0, 0.86)), sstep(0.45, 0.75, n_dry))             # zonas más secas
col = mix(col, col * srgb((0.86, 1.0, 0.85)), sstep(0.5, 0.2, n_dry) * 0.7)          # zonas más húmedas
col *= (0.9 + 0.2 * n_mid)[..., None] * (0.95 + 0.1 * n_fine)[..., None]
col = mix(col, srgb((0.42, 0.52, 0.28)), riparian * 0.5)                             # orillas verdes
col = mix(col, srgb((0.74, 0.69, 0.52)), (1 - sstep(0.55, 0.9, shore)) * land * 0.6)  # playas
col = mix(col, srgb((0.34, 0.29, 0.26)), np.clip(mordor * 1.1, 0, 1))                # Mordor: ceniza
col = mix(col, srgb((0.24, 0.20, 0.19)), np.clip(gorg * sstep(0.45, 0.7, n_big) * 0.6, 0, 1))
mrel = np.clip(mtn / 0.75, 0, 1)
rock = mix(srgb((0.58, 0.52, 0.44)), srgb((0.46, 0.43, 0.40)), n_mid)
rock = mix(rock, srgb((0.27, 0.24, 0.23)), np.clip(dark_k, 0, 1))
col = mix(col, rock, sstep(0.05, 0.35, mrel))
snow = sstep(0.62, 0.85, mrel + (n_fine - 0.5) * 0.3 + (ridge2 - 0.5) * 0.2) * np.clip(snow_k, 0, 1)
col = mix(col, srgb((0.96, 0.96, 0.98)), snow)
col = mix(col, srgb((0.62, 0.57, 0.42)), np.clip(hill * 5, 0, 1) * 0.4)
fcol = mix(srgb((0.16, 0.27, 0.13)), srgb((0.30, 0.42, 0.20)), canopy)
fcol = np.where((gx_ > 1100)[..., None] & (gy_ < 490)[..., None], fcol * srgb((0.72, 0.78, 0.75)), fcol)  # Bosque Negro
fcol = np.where((gx_ > 970)[..., None] & (gx_ < 1065)[..., None] & (gy_ > 475)[..., None] & (gy_ < 580)[..., None],
                mix(fcol, srgb((0.62, 0.58, 0.22)), canopy * 0.55), fcol)                             # Lothlórien: dorado
col = mix(col, fcol, forest)
col = mix(col, srgb((0.43, 0.45, 0.30)), marsh * 0.8)
col = mix(col, srgb((0.30, 0.42, 0.42)), pools)
depth = np.clip(1 - near, 0, 1)
seacol = mix(srgb((0.56, 0.71, 0.70)), srgb((0.22, 0.38, 0.48)), sstep(0.0, 0.8, depth))
seacol = mix(seacol, srgb((0.70, 0.80, 0.76)), sstep(0.25, 0.6, shore) * sea * 0.6)    # agua baja junto a la costa
seacol *= (0.97 + 0.06 * n_mid)[..., None]
col = mix(col, seacol, sea)
col = mix(col, srgb((0.30, 0.50, 0.60)), np.maximum(lakes, riv))
# Monte del Destino: cráter encendido y coladas de lava.
cx, cy, rad, rr = doom_info
dx = (gx_ - cx) / rad; dy = (gy_ - cy) / rad
lava = np.exp(-(rr / 0.13) ** 2)
for ang, ln in ((math.radians(100), 0.75), (math.radians(160), 0.55), (math.radians(35), 0.6)):
    along = dx * math.cos(ang) + dy * math.sin(ang); perp = -dx * math.sin(ang) + dy * math.cos(ang)
    perp = perp + (n_fine - 0.5) * 0.08
    lava = np.maximum(lava, np.exp(-(perp / 0.045) ** 2) * sstep(0.05, 0.12, along) * sstep(ln, ln * 0.6, along))
col = mix(col, srgb((1.0, 0.38, 0.08)), np.clip(lava, 0, 1))
col = np.clip(col, 0, 1)
log(f'colores (media {col.mean(axis=(0,1)).round(3)})')

if '--diagnostico' in argv:   # guarda campos intermedios en escala de grises y termina
    def norm(a): a = np.nan_to_num(a.astype(np.float32)); return (a - a.min()) / max(1e-6, a.max() - a.min())
    for nm in ('land', 'shore', 'inland', 'n_big', 'n_mid', 'n_dry', 'riv', 'riparian', 'hill', 'mtn', 'forest', 'mordor', 'snow_k', 'wsum'):
        v = norm(globals()[nm]); img = bpy.data.images.new(nm, W, H, alpha=False)
        rgba = np.ones((H, W, 4), np.float32); rgba[..., :3] = v[::-1, :, None]; img.pixels.foreach_set(rgba.ravel())
        img.filepath_raw = re.sub(r'\.png$', '', OUT) + f'.dbg-{nm}.png'; img.file_format = 'PNG'; img.save()
    log('diagnóstico guardado'); sys.exit(0)

# ------------------------------------------------------------------ escena de Blender
def to_image(name, arr, srgb_space=True):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=not srgb_space)
    rgba = np.ones((h, w, 4), np.float32)
    if arr.ndim == 2: rgba[..., :3] = arr[..., None]
    else: rgba[..., :3] = arr
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.update()
    # Se guarda en disco junto al render y se vuelve a cargar: una imagen generada sin archivo no siempre llega a Cycles.
    path = re.sub(r'\.png$', '', OUT) + f'.{name}.png'
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'sRGB' if srgb_space else 'Non-Color'
    return img

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene
WX, WY = MW / 100, MH / 100   # el mapa mide 16 × 11 unidades de Blender (1 unidad = 100 del dibujo)
def sample(a, px, py):
    """Bilineal de un campo (píxeles) en posiciones de píxel."""
    px = np.clip(px, 0, a.shape[1] - 1.001); py = np.clip(py, 0, a.shape[0] - 1.001)
    x0 = px.astype(int); y0 = py.astype(int); fx = px - x0; fy = py - y0
    return a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy) + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy
zfield = hgt * EXAG

# Terreno
GX, GY = int(MW * min(S, 1.5)), int(MH * min(S, 1.5))
bpy.ops.mesh.primitive_grid_add(x_subdivisions=GX, y_subdivisions=GY, size=1, calc_uvs=True)
ob = bpy.context.active_object; me = ob.data
co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
co[:, 0] *= WX; co[:, 1] *= WY
co[:, 2] = sample(zfield, (co[:, 0] / WX + 0.5) * W - 0.5, (0.5 - co[:, 1] / WY) * H - 0.5)
me.vertices.foreach_set('co', co.ravel()); me.update(); me.shade_smooth()
log(f'malla {len(me.vertices)} vértices')

def principled(name, color=None, rough=0.9):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    if color: b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = 0.2
    return m, b
mat, bsdf = principled('relieve', rough=0.92)
nt = mat.node_tree; N = nt.nodes; L = nt.links
tex = N.new('ShaderNodeTexImage'); tex.image = to_image('albedo', col); tex.interpolation = 'Cubic'
L.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
lt = N.new('ShaderNodeTexImage'); lt.image = to_image('lava', lava, srgb_space=False)
L.new(tex.outputs['Color'], bsdf.inputs['Emission Color'])
L.new(lt.outputs['Color'], bsdf.inputs['Emission Strength'])
# Agua: más lisa (brillo del sol) y con oleaje suave.
wt = N.new('ShaderNodeTexImage'); wt.image = to_image('agua', np.maximum(sea, np.maximum(lakes, riv)), srgb_space=False)
rmap = N.new('ShaderNodeMapRange'); rmap.inputs['To Min'].default_value = 0.92; rmap.inputs['To Max'].default_value = 0.32
L.new(wt.outputs['Color'], rmap.inputs['Value']); L.new(rmap.outputs['Result'], bsdf.inputs['Roughness'])
wnz = N.new('ShaderNodeTexNoise'); wnz.inputs['Scale'].default_value = 420; wnz.inputs['Detail'].default_value = 3
wmul = N.new('ShaderNodeMath'); wmul.operation = 'MULTIPLY'; L.new(wnz.outputs['Fac'], wmul.inputs[0]); L.new(wt.outputs['Color'], wmul.inputs[1])
bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.25; bump.inputs['Distance'].default_value = 0.002
L.new(wmul.outputs[0], bump.inputs['Height']); L.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
me.materials.append(mat)

# Árboles en 3D: conos (coníferas) y copas redondeadas, repartidos donde hay bosque.
def lin(c): return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
tree_mats = [principled('pino', lin((0.13, 0.24, 0.12)))[0], principled('roble', lin((0.22, 0.34, 0.15)))[0],
             principled('roble claro', lin((0.33, 0.43, 0.18)))[0], principled('mallorn', lin((0.70, 0.60, 0.22)))[0],
             principled('bosque negro', lin((0.10, 0.17, 0.11)))[0]]
SP = float(arg('--arboles', 4.2))               # separación entre árboles (unidades del dibujo)
gy0, gx0 = np.mgrid[0:MH:SP, 0:MW:SP * 0.87]
gx0 = gx0 + (gy0 / SP % 2) * SP * 0.43
tx = (gx0 + (rng.random(gx0.shape) - 0.5) * SP * 0.8).ravel(); ty = (gy0 + (rng.random(gy0.shape) - 0.5) * SP * 0.8).ravel()
fv = sample(forest, tx * S, ty * S)
keep = fv > 0.35 + rng.random(len(fv)) * 0.4
tx, ty = tx[keep], ty[keep]; n_t = len(tx)
tz = sample(zfield, tx * S, ty * S)
mirk = (tx > 1100) & (ty < 490); lor = (tx > 970) & (tx < 1065) & (ty > 475) & (ty < 580)
conif = mirk | (rng.random(n_t) < np.clip((300 - ty) / 400 + 0.15, 0.1, 0.8))
size = 0.75 + rng.random(n_t) * 0.55
def cone(k=6):
    a = np.linspace(0, 2 * np.pi, k, endpoint=False)
    v = [(0, 0, 0.012)] + [(math.cos(t) * 0.9, math.sin(t) * 0.9, 0.35) for t in a] + [(0, 0, 2.6)]
    f = [(0, i % k + 1, (i + 1) % k + 1) for i in range(k)] + [(k + 1, (i + 1) % k + 1, i % k + 1) for i in range(k)] + [tuple(range(k, 0, -1))]
    return np.array(v), f
def blob(k=6):
    a = np.linspace(0, 2 * np.pi, k, endpoint=False); rows = [(0.55, 0.75), (1.05, 1.0), (1.6, 0.8)]
    v = [(0, 0, 0.3)]
    for z_, r_ in rows: v += [(math.cos(t + z_) * r_, math.sin(t + z_) * r_, z_) for t in a]
    v += [(0, 0, 2.0)]
    f = [(0, 1 + (i + 1) % k, 1 + i) for i in range(k)]
    for r in range(len(rows) - 1):
        for i in range(k): f.append((1 + r * k + i, 1 + r * k + (i + 1) % k, 1 + (r + 1) * k + (i + 1) % k, 1 + (r + 1) * k + i))
    top = len(v) - 1; f += [(1 + (len(rows) - 1) * k + i, 1 + (len(rows) - 1) * k + (i + 1) % k, top) for i in range(k)]
    return np.array(v), f
verts, faces, mats = [], [], []; off = 0
R_T = 0.017                                     # radio de un árbol (unidades de Blender)
for kind, sel in (('cone', conif), ('blob', ~conif)):
    tv, tf = cone() if kind == 'cone' else blob()
    idx = np.nonzero(sel)[0]
    for i in idx:
        s_ = size[i] * (1.3 if lor[i] else 1.0)
        p = tv * np.array([R_T * s_, R_T * s_, R_T * s_ * (1.05 if kind == 'cone' else 0.85)])
        p = p + np.array([tx[i] / 100 - WX / 2, WY / 2 - ty[i] / 100, tz[i]])
        verts.append(p); faces.extend([tuple(j + off for j in f_) for f_ in tf]); off += len(tv)
        m_ = 4 if mirk[i] else 3 if lor[i] else 0 if kind == 'cone' else (1 if rng.random() < 0.6 else 2)
        mats.extend([m_] * len(tf))
tm = bpy.data.meshes.new('arboles'); tm.from_pydata(np.concatenate(verts).tolist(), [], faces); tm.update()
for m_ in tree_mats: tm.materials.append(m_)
tm.polygons.foreach_set('material_index', np.array(mats, np.int32))
sc.collection.objects.link(bpy.data.objects.new('arboles', tm))
log(f'{n_t} árboles')

# Canto del bloque (cara sur): capas de tierra bajo la costa y agua bajo el mar.
SLAB = float(arg('--canto', 0.7))
xs_ = np.arange(0, MW + 0.1, 2.0)
ztop = sample(zfield, xs_ * S, np.full_like(xs_, H - 1.0))
seaB = sample(sea, xs_ * S, np.full_like(xs_, H - 1.0)) > 0.5
fv_, ff_, fm_ = [], [], []
for i, x in enumerate(xs_):
    X = x / 100 - WX / 2
    fv_ += [(X, -WY / 2, ztop[i]), (X, -WY / 2, -SLAB)]
    if i: ff_.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i)); fm_.append(1 if seaB[i] and seaB[i - 1] else 0)
fm = bpy.data.meshes.new('canto'); fm.from_pydata(fv_, [], ff_); fm.update()
earth, eb = principled('tierra', rough=1.0)
en, el = earth.node_tree.nodes, earth.node_tree.links
tc = en.new('ShaderNodeTexCoord'); sep = en.new('ShaderNodeSeparateXYZ'); el.new(tc.outputs['Object'], sep.inputs[0])
nz = en.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 18; el.new(tc.outputs['Object'], nz.inputs['Vector'])
mr = en.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -SLAB; mr.inputs['From Max'].default_value = 0.05
el.new(sep.outputs['Z'], mr.inputs['Value'])
add = en.new('ShaderNodeMath'); add.operation = 'ADD'; el.new(mr.outputs['Result'], add.inputs[0])
mul = en.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 0.08; el.new(nz.outputs['Fac'], mul.inputs[0]); el.new(mul.outputs[0], add.inputs[1])
ramp = en.new('ShaderNodeValToRGB'); el.new(add.outputs[0], ramp.inputs['Fac'])
cr = ramp.color_ramp; cr.interpolation = 'CONSTANT'
stops = [(0.0, (0.20, 0.17, 0.15)), (0.22, (0.30, 0.25, 0.20)), (0.42, (0.42, 0.33, 0.24)), (0.6, (0.36, 0.28, 0.20)), (0.78, (0.48, 0.38, 0.26)), (0.93, (0.30, 0.36, 0.18))]
cr.elements[0].position, cr.elements[0].color = stops[0][0], (*lin(stops[0][1]), 1)
cr.elements[1].position, cr.elements[1].color = stops[1][0], (*lin(stops[1][1]), 1)
for p_, c_ in stops[2:]:
    e_ = cr.elements.new(p_); e_.color = (*lin(c_), 1)
el.new(ramp.outputs['Color'], eb.inputs['Base Color'])
water, wb = principled('agua', rough=0.35)
wn, wl = water.node_tree.nodes, water.node_tree.links
tc2 = wn.new('ShaderNodeTexCoord'); sep2 = wn.new('ShaderNodeSeparateXYZ'); wl.new(tc2.outputs['Object'], sep2.inputs[0])
mr2 = wn.new('ShaderNodeMapRange'); mr2.inputs['From Min'].default_value = -SLAB; mr2.inputs['From Max'].default_value = 0.0
wl.new(sep2.outputs['Z'], mr2.inputs['Value'])
ramp2 = wn.new('ShaderNodeValToRGB'); wl.new(mr2.outputs['Result'], ramp2.inputs['Fac'])
ramp2.color_ramp.elements[0].color = (*lin((0.08, 0.16, 0.24)), 1); ramp2.color_ramp.elements[1].color = (*lin((0.24, 0.42, 0.52)), 1)
wl.new(ramp2.outputs['Color'], wb.inputs['Base Color'])
fm.materials.append(earth); fm.materials.append(water)
fm.polygons.foreach_set('material_index', np.array(fm_, np.int32))
sc.collection.objects.link(bpy.data.objects.new('canto', fm))

# Sombra del bloque sobre un piso invisible.
pm = bpy.data.meshes.new('piso'); pm.from_pydata([(-40, -40, -SLAB - 0.002), (40, -40, -SLAB - 0.002), (40, 40, -SLAB - 0.002), (-40, 40, -SLAB - 0.002)], [], [(0, 1, 2, 3)])
piso = bpy.data.objects.new('piso', pm); sc.collection.objects.link(piso); piso.is_shadow_catcher = True

# Cámara ortográfica inclinada (vista de maqueta) y proyección para el SVG.
TILT = math.radians(float(arg('--inclinacion', 40)))
C_, S_ = math.cos(TILT), math.sin(TILT)
zmax = float(zfield.max()) + R_T * 3
top_v = WY / 2 * C_ + zmax * S_ + 0.1
bot_v = -WY / 2 * C_ - SLAB * S_ - 0.3
cv = (top_v + bot_v) / 2
up = np.array([0, C_, S_]); dirv = np.array([0, S_, -C_])
cam_d = bpy.data.cameras.new('cam'); cam_d.type = 'ORTHO'; cam_d.ortho_scale = WX; cam_d.sensor_fit = 'HORIZONTAL'
cam_d.clip_end = 200
cam = bpy.data.objects.new('cam', cam_d); cam.location = tuple(cv * up - 40 * dirv); cam.rotation_euler = (TILT, 0, 0)
sc.collection.objects.link(cam); sc.camera = cam
RX = int(MW * S); RY = int(round((top_v - bot_v) * 100 * S))
# Punto del dibujo (x, y) con altura z → pantalla: (x, y·C + OY − z·ZK), con 1600 unidades de ancho.
proj = {'W': MW, 'H': round((top_v - bot_v) * 100, 2), 'C': round(C_, 5), 'OY': round(100 * top_v - (MH / 2) * C_, 3), 'ZK': round(100 * S_, 4)}
# Grilla de alturas (suavizada) para que rótulos y rutas se apoyen sobre el terreno.
zs = blur(zfield, 4 * S); step = 10
gxs = np.arange(0, MW + 0.1, step); gys = np.arange(0, MH + 0.1, step)
zg = sample(zs, (gxs[None, :] * S).repeat(len(gys), 0), (gys[:, None] * S).repeat(len(gxs), 1))
zq = np.clip(np.round(zg / max(zg.max(), 1e-6) * 255), 0, 255).astype(np.uint8)
import base64
proj.update({'step': step, 'zw': len(gxs), 'zh': len(gys), 'zmax': round(float(zg.max()), 5), 'z': base64.b64encode(zq.tobytes()).decode()})
RJS = arg('--proyeccion')
if RJS:
    with open(RJS, 'w', encoding='utf-8') as fh:
        fh.write('/* Generado por tools/map/relieve.py: proyección de la cámara del relieve y alturas del terreno. No editar a mano. */\n')
        fh.write('(function (root) {\n  const P = ' + json.dumps(proj) + ';\n  root.WM_RELIEF = P;\n'
                 "  if (typeof module !== 'undefined' && module.exports) module.exports = P;\n})(typeof window !== 'undefined' ? window : globalThis);\n")
    log(f'proyección → {RJS}')

sun_d = bpy.data.lights.new('sol', 'SUN'); sun_d.energy = 3.8; sun_d.angle = math.radians(4)
sun = bpy.data.objects.new('sol', sun_d); sun.rotation_euler = (math.radians(50), 0, math.radians(225)); sc.collection.objects.link(sun)
world = bpy.data.worlds.new('mundo'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.62, 0.68, 0.78, 1); bg.inputs['Strength'].default_value = 0.6

sc.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for dev in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = dev; prefs.get_devices()
            if any(d.type == dev for d in prefs.devices):
                for d in prefs.devices: d.use = d.type == dev
                sc.cycles.device = 'GPU'; log(f'GPU {dev}'); break
        except Exception: pass
except Exception as e: log(f'sin GPU: {e}')
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.render.resolution_x = RX; sc.render.resolution_y = RY; sc.render.resolution_percentage = 100
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '8'
sc.render.filepath = OUT
log(f'render {RX}×{RY}…')
bpy.ops.render.render(write_still=True)
log(f'listo → {OUT}')
