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
RANGE_DATA = []
MTN_K = 0.38                                     # el relieve del mapa de alturas es la base; los picos son objetos 3D
for r in G['RANGES']:
    o = r['o']; hmax = o.get('hMax', 30); spread = o.get('spread', 0) * (o.get('rows', 1) > 1)
    p, n = wobble(catmull(r['pts']), 5 + spread * 0.5, max(3, n_pts := len(r['pts']) * 2))
    t = np.linspace(0, 1, n); taper = np.sin(np.pi * np.clip(t * 1.0, 0, 1)) ** 0.45
    wv = noise1d(n, n_pts * 2); hv = noise1d(n, n_pts * 3)
    radii = (hmax * 0.85 + spread) * S * (0.65 + 0.6 * wv) * (0.55 + 0.45 * taper)
    heights = (hmax / 36) * 0.75 * (0.6 + 0.6 * hv) * (0.35 + 0.65 * taper)
    RANGE_DATA.append({'name': r['name'], 'p': p, 'radii': radii / S, 'heights': heights, 'snow': o.get('snow', 0), 'rows': o.get('rows', 1), 'spread': spread})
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
volc = np.zeros((H, W), np.float32)
for pk in G['PEAKS']:
    cx, cy, rad = pk['x'], pk['y'] - pk['h'] * 0.3, pk['h'] * (1.3 if pk['name'] == 'Monte del Destino' else 1.05)
    rr = radial(cx, cy, rad)
    if pk['name'] == 'Monte del Destino':
        cone = np.clip(1 - rr, 0, 1) ** 1.1 * 0.75 - np.exp(-(rr / 0.12) ** 2) * 0.16
        doom_info = (cx, cy, rad, rr)
        dark_k = np.maximum(dark_k, np.clip(1.2 - rr, 0, 1))
        volc = np.maximum(volc, cone * (0.9 + 0.15 * ridge2))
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
groves = sstep(0.64, 0.72, fbm(22, 3, 0.5)) * (1 - np.exp(-(((gxr := (np.mgrid[0:H, 0:W][1] + 0.5) / S) - 930) ** 2 + ((np.mgrid[0:H, 0:W][0] + 0.5) / S - 770) ** 2) / 160 ** 2)) * sstep(0.85, 1.0, shore) * land        # bosquecillos sueltos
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

# Altura (unidades relativas; el mar queda plano en 0). La tierra es una meseta sobre el mar:
# acantilados en la mayor parte de la costa y playas suaves donde el ruido lo indica.
rolling = (1 - np.abs(fbm(14, 4, 0.5) * 2 - 1)) ** 2
PLATEAU = 0.13
base = PLATEAU + inland * (0.05 * n_big ** 1.6 + 0.02 * rolling) + 0.006 * n_mid + 0.002 * n_fine
hgt = base + mtn * MTN_K + volc + hill + gorg * (0.02 + 0.035 * ridge2 * n_mid) + forest * 0.004
s_n = blur(land, 2.2 * S); s_w = blur(land, 10 * S)
beach = sstep(0.56, 0.68, fbm(9, 3, 0.5)) * (1 - sstep(0.2, 0.5, mordor))
coastp = (1 - beach) * sstep(0.5, 0.78, s_n) + beach * sstep(0.5, 1.0, s_w)
hgt = hgt * coastp * land
hgt = np.where(lakes > 0, np.minimum(hgt, PLATEAU * 0.55), hgt)
hgt = np.maximum(hgt - riv * 0.035, 0)
gzy, gzx = np.gradient(hgt * EXAG, 1 / (100 * S))
slope = np.hypot(gzx, gzy)                       # pendiente (alto/ancho en unidades de Blender)

# ------------------------------------------------------------------ colores (sRGB), paleta de videojuego
gy_, gx_ = np.mgrid[0:H, 0:W].astype(np.float32); gx_ = (gx_ + 0.5) / S; gy_ = (gy_ + 0.5) / S
anchors = [  # (x, y, radio, color) — tonos de cada región, mezclados suavemente
    (330, 420, 260, (0.32, 0.56, 0.14)),   # Comarca y Lindon: verde intenso
    (600, 300, 320, (0.40, 0.58, 0.17)),   # Eriador
    (640, 640, 260, (0.50, 0.58, 0.21)),   # Enedwaith y Tierras Brunas
    (960, 760, 220, (0.64, 0.64, 0.24)),   # Rohan: pastizales dorados
    (930, 960, 230, (0.30, 0.54, 0.15)),   # Gondor
    (1230, 560, 300, (0.36, 0.56, 0.16)),  # Rhovanion
    (1280, 630, 120, (0.62, 0.55, 0.28)),  # Tierras Pardas
    (800, 40, 520, (0.58, 0.68, 0.46)),    # norte frío
    (1500, 420, 300, (0.56, 0.56, 0.26)),  # este seco
]
gxw = gx_ + (fbm(6, 4, 0.55) - 0.5) * 220; gyw = gy_ + (fbm(6, 4, 0.55) - 0.5) * 220   # bordes de región irregulares
wsum = np.zeros((H, W), np.float32); col = np.zeros((H, W, 3), np.float32)
for ax, ay, ar, c in anchors:
    wgt = np.exp(-((gxw - ax) ** 2 + (gyw - ay) ** 2) / (ar * ar))
    wsum += wgt; col += wgt[..., None] * srgb(c)
col /= np.maximum(wsum, 1e-6)[..., None]
col = mix(col, col * srgb((1.12, 1.02, 0.8)), sstep(0.5, 0.75, n_dry))              # parches secos
col = mix(col, col * srgb((0.82, 1.0, 0.8)), sstep(0.45, 0.2, n_dry) * 0.7)          # parches húmedos
col *= (0.88 + 0.24 * n_mid)[..., None] * (0.94 + 0.12 * n_fine)[..., None]
meadow = fbm(12, 4, 0.5)
col = mix(col, col * srgb((0.72, 0.84, 0.72)), sstep(0.55, 0.72, meadow))            # manchas de pasto oscuro
col = mix(col, col * srgb((1.08, 1.06, 0.9)), sstep(0.42, 0.28, meadow) * 0.8)       # claros
col = mix(col, srgb((0.30, 0.56, 0.16)), riparian * 0.55)                            # orillas verdes
col = mix(col, srgb((0.30, 0.22, 0.30)), np.clip(mordor * 1.1, 0, 1))                # Mordor: ceniza violácea
col = mix(col, srgb((0.20, 0.15, 0.19)), np.clip(gorg * sstep(0.45, 0.7, n_big) * 0.6, 0, 1))
rock = mix(srgb((0.52, 0.45, 0.36)), srgb((0.40, 0.36, 0.33)), n_mid)               # roca de acantilados y laderas
rock = mix(rock, srgb((0.24, 0.20, 0.23)), np.clip(mordor + dark_k, 0, 1))
col = mix(col, rock, sstep(0.55, 1.3, slope) * land)
mrel = np.clip(mtn * MTN_K / 0.4, 0, 1)
col = mix(col, rock, sstep(0.15, 0.5, mrel))
snow = sstep(0.6, 0.85, mrel + (n_fine - 0.5) * 0.3) * np.clip(snow_k, 0, 1)
col = mix(col, srgb((0.95, 0.96, 1.0)), snow)
sand = (1 - sstep(0.62, 0.9, s_w)) * beach * land
col = mix(col, srgb((0.90, 0.80, 0.55)), sand)                                       # playas
fcol = mix(srgb((0.10, 0.28, 0.10)), srgb((0.20, 0.40, 0.14)), canopy)               # suelo del bosque
col = mix(col, fcol, forest)
col = mix(col, srgb((0.36, 0.44, 0.22)), marsh * 0.8)
col = mix(col, srgb((0.22, 0.48, 0.50)), pools)
depth = np.clip(1 - near, 0, 1)
far = blur(land, 60 * S); shallow = blur(land, 16 * S)
seacol = mix(srgb((0.03, 0.14, 0.34)), srgb((0.06, 0.32, 0.54)), sstep(0.0, 0.3, far))
seacol = mix(seacol, srgb((0.16, 0.62, 0.68)), sstep(0.04, 0.32, shallow))
seacol *= (0.95 + 0.1 * n_mid)[..., None]
f1 = sstep(0.12, 0.4, blur(land, 3.5 * S)) * (0.5 + 0.5 * n_fine)                     # espuma contra la costa
ring = blur(land, 8 * S)
f2 = np.exp(-((ring - 0.09) / 0.02) ** 2) * sstep(0.4, 0.6, n_fine) * 0.7            # olas más afuera
seacol = mix(seacol, srgb((0.92, 0.97, 0.98)), np.clip(f1 + f2, 0, 1))
col = mix(col, seacol, sea)
col = mix(col, srgb((0.22, 0.66, 0.74)), np.maximum(lakes, riv))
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

# Objetos 3D con color por vértice (un solo material que lee el atributo «Col»).
def lin(c): return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
def lin_arr(a): a = np.asarray(a, np.float32); return np.where(a > 0.04045, ((a + 0.055) / 1.055) ** 2.4, a / 12.92)
vc_mat = bpy.data.materials.new('color por vértice'); vc_mat.use_nodes = True
vb = vc_mat.node_tree.nodes['Principled BSDF']; vb.inputs['Roughness'].default_value = 0.85; vb.inputs['Specular IOR Level'].default_value = 0.15
at_ = vc_mat.node_tree.nodes.new('ShaderNodeAttribute'); at_.attribute_name = 'Col'
vc_mat.node_tree.links.new(at_.outputs['Color'], vb.inputs['Base Color'])

def build(name, verts, faces, colors, smooth=False):
    m = bpy.data.meshes.new(name); m.from_pydata(verts, [], faces); m.update()
    ca = m.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    rgba = np.ones((len(verts), 4), np.float32); rgba[:, :3] = lin_arr(colors)
    ca.data.foreach_set('color', rgba.ravel())
    m.materials.append(vc_mat)
    if smooth: m.shade_smooth()
    o = bpy.data.objects.new(name, m); sc.collection.objects.link(o)
    return o

# Árboles: pinos de tres pisos (y copas redondeadas fuera del norte), repartidos donde hay bosque.
SP = float(arg('--arboles', 5.2))               # separación entre árboles (unidades del dibujo)
gy0, gx0 = np.mgrid[0:MH:SP, 0:MW:SP * 0.87]
gx0 = gx0 + (gy0 / SP % 2) * SP * 0.43
tx = (gx0 + (rng.random(gx0.shape) - 0.5) * SP * 0.8).ravel(); ty = (gy0 + (rng.random(gy0.shape) - 0.5) * SP * 0.8).ravel()
fv = sample(forest, tx * S, ty * S)
keep = fv > 0.35 + rng.random(len(fv)) * 0.4
tx, ty = tx[keep], ty[keep]; n_t = len(tx)
tz = sample(zfield, tx * S, ty * S)
mirk = (tx > 1100) & (ty < 490); lor = (tx > 970) & (tx < 1065) & (ty > 475) & (ty < 580)
conif = mirk | (rng.random(n_t) < np.clip((420 - ty) / 500 + 0.35, 0.3, 0.9))
conif &= ~lor
size = 0.75 + rng.random(n_t) * 0.6
def pine(k=7):
    v, f, t = [], [], []
    for tier, (z0, z1, r) in enumerate(((0.25, 1.55, 1.0), (0.95, 2.25, 0.78), (1.65, 2.95, 0.55))):
        b = len(v); a0 = tier * 0.4
        v += [(math.cos(a0 + 2 * math.pi * i / k) * r, math.sin(a0 + 2 * math.pi * i / k) * r, z0) for i in range(k)] + [(0, 0, z1)]
        t += [tier / 2 * 0.6] * k + [tier / 2 * 0.6 + 0.4]
        f += [(b + i, b + (i + 1) % k, b + k) for i in range(k)] + [tuple(b + i for i in range(k - 1, -1, -1))]
    b = len(v); v += [(0.12, 0, 0), (-0.06, 0.1, 0), (-0.06, -0.1, 0), (0, 0, 0.4)]; t += [-1, -1, -1, -1]
    f += [(b, b + 1, b + 3), (b + 1, b + 2, b + 3), (b + 2, b, b + 3)]
    return np.array(v), f, np.array(t)
def blob(k=7):
    a = np.linspace(0, 2 * np.pi, k, endpoint=False); rows = [(0.55, 0.75), (1.05, 1.0), (1.6, 0.8)]
    v = [(0, 0, 0.3)]; t = [0.0]
    for z_, r_ in rows: v += [(math.cos(q + z_) * r_, math.sin(q + z_) * r_, z_) for q in a]; t += [z_ / 2] * k
    v += [(0, 0, 2.0)]; t += [1.0]
    f = [(0, 1 + (i + 1) % k, 1 + i) for i in range(k)]
    for r in range(len(rows) - 1):
        for i in range(k): f.append((1 + r * k + i, 1 + r * k + (i + 1) % k, 1 + (r + 1) * k + (i + 1) % k, 1 + (r + 1) * k + i))
    top = len(v) - 1; f += [(1 + (len(rows) - 1) * k + i, 1 + (len(rows) - 1) * k + (i + 1) % k, top) for i in range(k)]
    return np.array(v), f, np.array(t)
R_T = 0.03                                     # radio de un árbol (unidades de Blender)
verts, faces, cols = [], [], []; off = 0
for kind, sel in (('pine', conif), ('blob', ~conif)):
    tv, tf, tt = pine() if kind == 'pine' else blob()
    for i in np.nonzero(sel)[0]:
        s_ = size[i] * (1.25 if lor[i] else 1.0)
        p = tv * np.array([R_T * s_, R_T * s_, R_T * s_ * (1.15 if kind == 'pine' else 0.9)]) + np.array([tx[i] / 100 - WX / 2, WY / 2 - ty[i] / 100, tz[i]])
        verts.append(p); faces.extend([tuple(j + off for j in f_) for f_ in tf]); off += len(tv)
        if mirk[i]: lo_, hi_ = (0.05, 0.16, 0.10), (0.14, 0.32, 0.18)
        elif lor[i]: lo_, hi_ = (0.62, 0.46, 0.10), (0.98, 0.82, 0.30)
        elif kind == 'pine': lo_, hi_ = (0.06, 0.22, 0.09), (0.22, 0.46, 0.16)
        else: lo_, hi_ = (0.14, 0.32, 0.08), (0.40, 0.62, 0.18)
        jit = 0.85 + rng.random() * 0.3
        c = (np.array(lo_)[None] + (np.array(hi_) - np.array(lo_))[None] * np.clip(tt, 0, 1)[:, None]) * jit
        c[tt < 0] = (0.30, 0.20, 0.12)            # tronco
        cols.append(c)
build('arboles', np.concatenate(verts).tolist(), faces, np.concatenate(cols))
log(f'{n_t} árboles')

# Picos: montañas facetadas (estilo low-poly) a lo largo de cada cordillera, con nieve en las cumbres.
def peak(h, r, k, rnd):
    rings = [(0.0, 1.0), (0.3, 0.76), (0.56, 0.5), (0.8, 0.26)]
    v, t = [], []
    for z_, rr_ in rings:
        a0 = rnd.random() * 6.28
        for i in range(k):
            a = a0 + 2 * math.pi * i / k + (rnd.random() - 0.5) * 0.5
            rj = rr_ * (0.75 + rnd.random() * 0.5)
            v.append((math.cos(a) * rj * r, math.sin(a) * rj * r, z_ * h * (0.9 + rnd.random() * 0.2))); t.append(z_)
    v.append(((rnd.random() - 0.5) * r * 0.25, (rnd.random() - 0.5) * r * 0.25, h)); t.append(1.0)
    f = []
    for ri in range(len(rings) - 1):
        for i in range(k): f.append((ri * k + i, ri * k + (i + 1) % k, (ri + 1) * k + (i + 1) % k, (ri + 1) * k + i))
    top = len(v) - 1; lr = (len(rings) - 1) * k
    f += [(lr + i, lr + (i + 1) % k, top) for i in range(k)]
    return np.array(v), f, np.array(t)
PK_EX = float(arg('--picos', 1.0))
pv, pf, pc = [], [], []; off = 0; prng = np.random.default_rng(7)
def add_peak(x, y, h, r, snowy, dark):
    global off
    v, f, t = peak(h, r, int(prng.integers(6, 9)), prng)
    z0 = float(sample(zfield, np.array([x * S]), np.array([y * S]))[0]) - 0.02
    v = v + np.array([x / 100 - WX / 2, WY / 2 - y / 100, z0])
    pv.append(v); pf.extend([tuple(j + off for j in f_) for f_ in f]); off += len(v)
    if dark: lo_, hi_ = (0.12, 0.10, 0.12), (0.30, 0.24, 0.27)
    else: lo_, hi_ = (0.20, 0.21, 0.27), (0.38, 0.39, 0.46)
    c = np.array(lo_)[None] + (np.array(hi_) - np.array(lo_))[None] * t[:, None]
    c *= (0.85 + prng.random(len(t)) * 0.3)[:, None]
    if snowy: c[t > 0.75] = (0.94, 0.95, 1.0) * (0.95 + prng.random((int((t > 0.75).sum()), 1)) * 0.05)
    pc.append(c)
DARK = ('Ered Lithui', 'Ephel Dúath', 'sur de Mordor')
for rd in RANGE_DATA:
    p, radii, heights = rd['p'], rd['radii'], rd['heights']
    step = max(1, int(np.median(radii) * 1.25 / 2.0))   # puntos remuestreados cada 2 unidades
    rows = 2 if rd['rows'] > 1 else 1
    for row in range(rows):
        for i in range(row * step // 2, len(p), step):
            hh = heights[i] * EXAG * 1.3 * PK_EX * (0.55 + prng.random() * 0.75)
            if hh < 0.03: continue
            off_n = (row - (rows - 1) / 2) * rd['spread'] * 1.6 + (prng.random() - 0.5) * 6
            j = min(len(p) - 2, i); d = p[j + 1] - p[j]; d = d / max(1e-6, np.hypot(*d)); nx_, ny_ = -d[1], d[0]
            x, y = p[i][0] + nx_ * off_n, p[i][1] + ny_ * off_n
            snowy = rd['snow'] > 0 and hh > 0.14 and prng.random() < 0.55 + rd['snow']
            add_peak(x, y, hh, hh * (0.36 + prng.random() * 0.14) + 0.03, snowy, rd['name'] in DARK)
for pk in G['PEAKS']:
    if pk['name'] != 'Monte del Destino': add_peak(pk['x'], pk['y'] - pk['h'] * 0.3, 0.6 * PK_EX, 0.32, True, False)
build('picos', np.concatenate(pv).tolist(), pf, np.concatenate(pc))
log(f'{len(pv)} picos, {sum(1 for c in pc if (c > 0.85).all(axis=1).any())} con nieve')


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
zmax = max(float(zfield.max()) + R_T * 3.5, float(np.concatenate(pv)[:, 2].max()))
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

sun_d = bpy.data.lights.new('sol', 'SUN'); sun_d.energy = float(arg('--sol', 3.0)); sun_d.angle = math.radians(4)
sun = bpy.data.objects.new('sol', sun_d); sun.rotation_euler = (math.radians(50), 0, math.radians(225)); sc.collection.objects.link(sun)
world = bpy.data.worlds.new('mundo'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.62, 0.68, 0.78, 1); bg.inputs['Strength'].default_value = 0.5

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
