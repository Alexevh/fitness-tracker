"""Tablero isométrico de la Tierra Media para el mapa del Viaje, al estilo de los mapas de juegos de estrategia.

Se arma de cero en Blender: relieve en mesetas con acantilados, cordilleras de agujas de roca, ríos con cascadas, bosques,
caminos, cultivos y un edificio o pueblo en cada lugar del viaje, con cámara ortográfica inclinada.
Texturas y rocas: Poly Haven (CC0), descargadas con tools/map/descargar.py. Árboles, montañas y edificios: modelados acá.
Los lugares y las rutas vienen de js/walk.js y js/walkmap.js (tools/map/exportar-geo.js).

Uso (desde la raíz del repo):
  python tools/map/descargar.py
  node tools/map/exportar-geo.js tools/map/geo.json
  <blender> -b --factory-startup -P tools/map/tablero.py -- --out <render.png> --proyeccion js/walkrelief.js
  python tools/map/empaquetar.py <render.png> css/images/mapa --teselas
"""
import base64
import glob
import json
import math
import os
import random
import re
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None): return argv[argv.index(name) + 1] if name in argv else default
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else 'tools/map'
GEO = arg('--geo', 'tools/map/geo.json')
REC = os.path.abspath(arg('--recursos', 'tools/map/recursos'))
OUT = arg('--out', 'tablero.png')
RAPIDO = '--rapido' in argv
RS = float(arg('--render', 0.8 if RAPIDO else 2.0))     # píxeles por unidad del mapa en el render
SAMPLES = int(arg('--muestras', 24 if RAPIDO else 96))
G = json.load(open(GEO, encoding='utf-8'))
MW, MH = G['W'], G['H']                                   # 4800 × 3300 unidades
S = 1.0                                                   # campos: un píxel por unidad
W, H = int(MW * S), int(MH * S)
rng = np.random.default_rng(1954)
T0 = time.time()
def log(m): print(f'[{time.time() - T0:6.1f}s] {m}', flush=True)
PL = {p['key']: (p['x'], p['y']) for p in G['places']}

# ================================================================== diseño del tablero (unidades del mapa)
COAST = [(430, 0), (3200, 0), (3200, 2200), (2520, 2200), (2470, 2110), (2380, 2060), (2290, 2040), (2230, 2085), (2160, 2050), (2040, 2090),
         (1900, 2070), (1760, 2095), (1680, 2060), (1610, 2085), (1540, 2040), (1420, 2010), (1300, 1975), (1170, 1930), (1040, 1860), (920, 1770),
         (800, 1660), (700, 1520), (620, 1360), (560, 1190), (520, 1040), (430, 960), (380, 840), (385, 710), (445, 655), (500, 632), (508, 600),
         (495, 575), (420, 560), (345, 540), (360, 420), (420, 300), (400, 160)]
LAKES = [(790, 372, 78, 42, 0.1), (2872, 300, 34, 92, 0.05)]           # (x, y, rx, ry, giro)
RIVERS = [  # puntos desde la naciente a la desembocadura, ancho al nacer y al final
    ([(2160, 110), (2150, 300), (2140, 460), (2125, 700), (2112, 900), (2105, 1050), (2160, 1200), (2235, 1340), (2262, 1395), (2300, 1500), (2335, 1600),
      (2300, 1740), (2262, 1900), (2235, 2100)], 10, 30),                                                              # Anduin
    ([(880, 420), (905, 600), (885, 790), (860, 1000), (800, 1300), (730, 1560), (700, 1700)], 6, 20),                  # Brandivino
    ([(1820, 760), (1700, 860), (1560, 930), (1460, 1060), (1360, 1220), (1250, 1480), (1120, 1720), (1040, 1900)], 6, 22),  # Fontegrís
    ([(1760, 1360), (1650, 1560), (1500, 1790), (1400, 1990)], 5, 14),                                                  # Isen
    ([(2845, 210), (2862, 260), (2880, 420), (2930, 640), (3010, 900), (3200, 1060)], 5, 12),                           # Río Rápido
    ([(560, 330), (540, 470), (505, 590)], 5, 10),                                                                     # Lhûn
    ([(2010, 1050), (2060, 1080), (2100, 1090)], 4, 7),                                                                # Celebrant
    ([(1880, 1290), (2000, 1330), (2120, 1340), (2240, 1350)], 4, 9),                                                  # Entaguas
]
RANGES = [  # (puntos, semiancho, alto, nieve, oscura)
    ([(560, 60), (575, 220), (560, 420)], 55, 150, 0.0, 0),                                  # Ered Luin norte
    ([(470, 930), (490, 1060), (545, 1200)], 50, 130, 0.0, 0),                               # Ered Luin sur
    ([(1965, 40), (1955, 230), (1928, 410), (1915, 590), (1925, 760), (1905, 880), (1880, 980), (1835, 1110), (1795, 1240), (1770, 1320)],
     85, 290, 0.6, 0),                                                                        # Nubladas, de punta a punta
    ([(2060, 70), (2300, 50), (2550, 60), (2730, 95)], 55, 170, 0.35, 0),                    # Montañas Grises
    ([(1540, 1730), (1700, 1690), (1850, 1712), (2000, 1745), (2110, 1725), (2160, 1690)], 75, 260, 0.5, 0),  # Blancas
    ([(2600, 1440), (2800, 1422), (3000, 1418), (3200, 1428)], 60, 200, 0.0, 1),             # Ered Lithui
    ([(2600, 1440), (2588, 1600), (2600, 1780), (2670, 1890), (2860, 1945), (3200, 1945)], 60, 210, 0.0, 1),  # Ephel Dúath
]
PASSES = [(1900, 500, 70), (1880, 930, 55), (2560, 1670, 45), (2585, 1435, 50)]   # pasos: las agujas se abren
HILLS = [([(1425, 690), (1440, 800), (1425, 930)], 70, 55), ([(1080, 520), (1180, 560), (1260, 520)], 60, 40),
         ([(1060, 990), (1130, 1020), (1180, 990)], 50, 30), ([(720, 760), (760, 860), (820, 900)], 60, 18), ([(1740, 1400), (1720, 1470)], 50, 45)]
PLATEAUS = [  # meseta: (cx, cy, rx, ry, alto)
    (1200, 380, 560, 230, 30), (1600, 520, 230, 150, 30), (2560, 650, 420, 420, 26), (2330, 1330, 95, 70, 55),
    (2900, 1680, 330, 240, 26), (2560, 1080, 160, 120, 18), (1420, 1560, 220, 150, 24), (720, 1180, 160, 160, 22),
]
FORESTS = [  # (cx, cy, rx, ry, tipo) — tipo: mixto, pino, oscuro, dorado, viejo
    (2550, 600, 250, 380, 'oscuro'), (2480, 900, 120, 110, 'oscuro'), (995, 905, 70, 55, 'viejo'), (1850, 1340, 75, 85, 'viejo'),
    (2060, 1065, 105, 80, 'dorado'), (1660, 690, 85, 55, 'pino'), (1290, 880, 60, 40, 'mixto'), (780, 650, 110, 60, 'mixto'),
    (1500, 1150, 90, 70, 'mixto'), (2050, 1890, 120, 60, 'mixto'), (1150, 1640, 100, 70, 'mixto'), (900, 1450, 110, 80, 'pino'),
    (650, 1050, 70, 50, 'mixto'), (2350, 260, 140, 80, 'pino'), (3050, 600, 120, 160, 'pino'), (1600, 300, 120, 70, 'pino'),
]
DRY = [(1930, 1470, 300, 150, 1.0), (1350, 1480, 260, 200, 0.6), (2460, 1130, 130, 90, 0.9), (3050, 1150, 200, 200, 0.7)]
MARSH = (2440, 1225, 95, 60)
MORDOR = [(2600, 1440), (3200, 1428), (3200, 1945), (2860, 1945), (2670, 1890), (2600, 1780), (2588, 1600)]
DOOM = (2760, 1680)
EREBOR = (2830, 125, 105, 260)
FARMS = [('hobbiton', 14, 120), ('michel', 8, 90), ('bree', 10, 110), ('buckland', 6, 80), ('beorn', 6, 80),
         ('pelargir', 8, 110), ('minastirith', 10, 140), ('edoras', 8, 120), ('dolamroth', 6, 90), ('laketown', 0, 0)]

# El diseño está escrito en un tablero de 3200 × 2200; se estira al tamaño de geo.json. Distancias y regiones crecen con E;
# los anchos de cordilleras y colinas, con √E. Árboles, montañas y edificios conservan su tamaño, así hay más campo entre lugares.
E = MW / 3200.0; Q = math.sqrt(E)
def _e(pts): return [(x * E, y * E) for x, y in pts]
COAST = _e(COAST); MORDOR = _e(MORDOR); DOOM = (DOOM[0] * E, DOOM[1] * E)
LAKES = [(x * E, y * E, rx * E, ry * E, r) for x, y, rx, ry, r in LAKES]
RIVERS = [(_e(pts), w0, w1) for pts, w0, w1 in RIVERS]
RANGES = [(_e(pts), hw * Q, hh, sn, dk) for pts, hw, hh, sn, dk in RANGES]
PASSES = [(x * E, y * E, r * Q) for x, y, r in PASSES]
HILLS = [(_e(pts), hw * Q, hh) for pts, hw, hh in HILLS]
PLATEAUS = [(cx * E, cy * E, rx * E, ry * E, hh) for cx, cy, rx, ry, hh in PLATEAUS]
FORESTS = [(cx * E, cy * E, rx * E, ry * E, k) for cx, cy, rx, ry, k in FORESTS]
DRY = [(cx * E, cy * E, rx * E, ry * E, k) for cx, cy, rx, ry, k in DRY]
MARSH = tuple(v * E for v in MARSH)
EREBOR = (EREBOR[0] * E, EREBOR[1] * E, EREBOR[2] * Q, EREBOR[3])
FARMS = [(k, int(round(n * E)), rad * Q) for k, n, rad in FARMS]

# ================================================================== utilidades numéricas
def resize(a, h, w, oy=0.0, ox=0.0):
    ys = np.linspace(oy, oy + a.shape[0] - 2.001, h); xs = np.linspace(ox, ox + a.shape[1] - 2.001, w)
    y0 = ys.astype(int); x0 = xs.astype(int); fy = ys - y0; fx = xs - x0
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    a00 = a[y0][:, x0]; a01 = a[y0][:, x0 + 1]; a10 = a[y0 + 1][:, x0]; a11 = a[y0 + 1][:, x0 + 1]
    return (a00 * (1 - fx) + a01 * fx) * (1 - fy)[:, None] + (a10 * (1 - fx) + a11 * fx) * fy[:, None]
def fbm(cells, octaves, pers=0.5):
    tot = np.zeros((H, W), np.float32); amp = 1.0; norm = 0.0
    for o in range(octaves):
        cw = int(cells * 2 ** o) + 2; ch = max(3, int(cw * H / W) + 2)
        tot += amp * resize(rng.random((ch + 1, cw + 1)).astype(np.float32), H, W, rng.random(), rng.random()); norm += amp; amp *= pers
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
def sstep(e0, e1, x): t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
def mixa(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
def catmull(pts, closed=False, per=12):
    pts = np.asarray(pts, float); n = len(pts); out = []
    P = (lambda i: pts[i % n]) if closed else (lambda i: pts[max(0, min(n - 1, i))])
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = P(i - 1), P(i), P(i + 1), P(i + 2)
        for t in np.linspace(0, 1, per, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    if not closed: out.append(pts[-1])
    return np.array(out)
def resample(pts, spacing):
    pts = np.asarray(pts, float); seg = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    n = max(2, int(seg[-1] / spacing) + 1); s = np.linspace(0, seg[-1], n)
    return np.c_[np.interp(s, seg, pts[:, 0]), np.interp(s, seg, pts[:, 1])]
def poly_mask(pts):
    p = np.asarray(pts, float) * S; x1, y1 = p[:, 0], p[:, 1]; x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    m = np.zeros((H, W), np.float32)
    for y in range(H):
        yc = y + 0.5; e = ((y1 <= yc) & (y2 > yc)) | ((y2 <= yc) & (y1 > yc))
        if not e.any(): continue
        xi = np.sort(x1[e] + (yc - y1[e]) * (x2[e] - x1[e]) / (y2[e] - y1[e]))
        for a, b in zip(xi[0::2], xi[1::2]): m[y, int(max(0, math.ceil(a - 0.5))):int(min(W, math.floor(b - 0.5) + 1))] = 1
    return m
def dist_field(polys, reach):
    d = np.full((H, W), np.inf, np.float32); r = int(reach) + 1
    for pts in polys:
        for x, y in resample(np.asarray(pts, float) * S, max(0.7, reach / 30)):
            xa, xb, ya, yb = max(0, int(x) - r), min(W, int(x) + r + 1), max(0, int(y) - r), min(H, int(y) + r + 1)
            if xa >= xb or ya >= yb: continue
            gx = np.arange(xa, xb) + 0.5 - x; gy = np.arange(ya, yb) + 0.5 - y
            np.minimum(d[ya:yb, xa:xb], np.sqrt(gy[:, None] ** 2 + gx[None, :] ** 2), out=d[ya:yb, xa:xb])
    return d
gy_, gx_ = np.mgrid[0:H, 0:W].astype(np.float32); gx_ += 0.5; gy_ += 0.5
wn1 = (fbm(8, 4, 0.55) - 0.5); wn2 = (fbm(8, 4, 0.55) - 0.5)
def blob(cx, cy, rx, ry, rot=0.0, wob=0.35):
    """Mancha elíptica con bordes irregulares (0..1)."""
    dx = gx_ - cx; dy = gy_ - cy; c, s_ = math.cos(rot), math.sin(rot)
    u = (dx * c + dy * s_) / rx; v = (-dx * s_ + dy * c) / ry
    return 1 - sstep(0.85, 1.0, np.sqrt(u * u + v * v) + wn1 * wob * 2)
def stamp_max(field, pts, radii, heights, k=1.6):
    for (x, y), r, hh in zip(pts, radii, heights):
        R = int(r * 2.1) + 1
        xa, xb, ya, yb = max(0, int(x) - R), min(W, int(x) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
        if xa >= xb or ya >= yb: continue
        gx = (np.arange(xa, xb) + 0.5 - x) / r; gy = (np.arange(ya, yb) + 0.5 - y) / r
        np.maximum(field[ya:yb, xa:xb], hh * np.exp(-(gy[:, None] ** 2 + gx[None, :] ** 2) * k), out=field[ya:yb, xa:xb])
def sample(a, px, py):
    px = np.clip(px, 0, a.shape[1] - 1.001); py = np.clip(py, 0, a.shape[0] - 1.001)
    x0 = px.astype(int); y0 = py.astype(int); fx = px - x0; fy = py - y0
    return a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy) + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy

# ================================================================== campos
log(f'campos {W}×{H}')
land = poly_mask(COAST)
lakes = np.zeros((H, W), np.float32)
for x, y, rx, ry, rot in LAKES: lakes = np.maximum(lakes, blob(x, y, rx, ry, rot, 0.12))
n_mid = fbm(24, 5, 0.5); n_big = fbm(6, 5, 0.55); n_fine = fbm(120, 3, 0.5)
ridged = 1 - np.abs(fbm(30, 6, 0.55) * 2 - 1)
log('costa')

# Caminos (rutas del viaje).
road_lines = [catmull(np.array([[p[0], p[1]] for p in R], float), per=16) for R in G['routes'].values()]
RPT = np.concatenate([resample(l, 6.0) for l in road_lines])
road_d = dist_field(road_lines, 40) + (n_fine - 0.5) * 2.5
road = np.clip(1 - (road_d - 4.0) / 2.5, 0, 1)

# Mesetas con acantilados (escalones nítidos), con rampas donde pasa un camino.
plat = np.zeros((H, W), np.float32)
for cx, cy, rx, ry, hh in PLATEAUS: plat = np.maximum(plat, sstep(0.42, 0.58, blob(cx, cy, rx, ry, 0, 0.5) * 0.999 + wn2 * 0.12) * hh)
ramp = sstep(45, 10, road_d)
plat = plat * (1 - ramp) + blur(plat, 40) * ramp
# Cordilleras: macizo de base (las agujas van encima como objetos).
massif = np.zeros((H, W), np.float32); snow_k = np.zeros((H, W), np.float32); dark_k = np.zeros((H, W), np.float32)
RANGE_PTS = []
for pts, hw, hh, sn, dk in RANGES:
    p = resample(catmull(pts), 6.0); n = len(p)
    t = np.linspace(0, 1, n); taper = np.sin(np.pi * t) ** 0.35
    rad = hw * (0.75 + 0.35 * np.sin(t * 7.0 + hh)) * (0.6 + 0.4 * taper)
    f = np.zeros((H, W), np.float32); stamp_max(f, p, rad * 1.1, hh * 0.45 * (0.5 + 0.5 * taper), 1.4)
    massif = np.maximum(massif, f)
    if sn: snow_k = np.maximum(snow_k, sstep(10, 40, f) * sn)
    if dk: dark_k = np.maximum(dark_k, sstep(5, 30, f))
    RANGE_PTS.append((p, rad, hh * (0.5 + 0.5 * taper), sn, dk))
massif *= 0.55 + 0.6 * ridged
for x, y, r in PASSES: massif *= 1 - 0.75 * np.exp(-((gx_ - x) ** 2 + (gy_ - y) ** 2) / (r * r))
ex, ey, er, eh = EREBOR
rr = np.hypot(gx_ - ex, gy_ - ey) / er
massif = np.maximum(massif, np.clip(1 - rr, 0, 1) ** 1.2 * eh * (0.7 + 0.4 * ridged))
snow_k = np.maximum(snow_k, sstep(0.55, 0.3, rr) * 0.8)
rr = np.hypot(gx_ - DOOM[0], gy_ - DOOM[1]) / (120 * Q)
volc = np.clip(1 - rr, 0, 1) ** 1.15 * 175 - np.exp(-(rr / 0.11) ** 2) * 30
hills = np.zeros((H, W), np.float32)
for pts, hw, hh in HILLS:
    p = resample(catmull(pts), 8.0); stamp_max(hills, p, np.full(len(p), hw), hh * (0.7 + 0.5 * rng.random(len(p))), 1.8)
mordor = blur(poly_mask(MORDOR), 30)
log('relieve')

# Altura (unidades). El mar es un plano en z = 0; la tierra es una meseta de 12 unidades con acantilados en la costa.
L0 = 12.0
rolling = (n_big - 0.5) * 16 + (n_mid - 0.5) * 5
land_s = blur(land, 4)
beach = sstep(0.58, 0.7, fbm(10, 3, 0.5)) * (1 - mordor)
coastp = (1 - beach) * sstep(0.45, 0.62, land_s) + beach * sstep(0.45, 1.0, blur(land, 22))
hgt_land = L0 + np.maximum(rolling, -6) + plat + hills + massif + np.maximum(volc, 0) * mordor
seafloor = -4 - 50 * sstep(0, 1, 1 - blur(land, 90))
hgt = seafloor + (hgt_land - seafloor) * coastp
# Lugares: el terreno se aplana un poco alrededor (los edificios quedan asentados).
flat = np.zeros((H, W), np.float32)
for key, (x, y) in PL.items(): flat = np.maximum(flat, np.exp(-((gx_ - x) ** 2 + (gy_ - y) ** 2) / 55 ** 2))
flat *= (1 - sstep(40, 120, massif))
hgt = hgt * (1 - flat * 0.8) + blur(hgt, 50) * flat * 0.8
# Lagos: superficie plana.
LAKE_Z = []
for x, y, rx, ry, rot in LAKES:
    m = blob(x, y, rx, ry, rot, 0.12); zl = float(np.percentile(hgt[m > 0.5], 20)) - 2
    hgt = np.where(m > 0.02, np.minimum(hgt, zl - 4 * m), hgt); LAKE_Z.append(zl)
log('alturas')

# Ríos: cinta de agua que siempre baja (cascadas en los escalones) y cauce tallado en el terreno.
river_data = []; riv = np.zeros((H, W), np.float32)
hs = blur(hgt, 6)
for pts, w0, w1 in RIVERS:
    p = resample(catmull(pts, per=10), 2.0); n = len(p)
    d_ = np.gradient(p, axis=0); d_ /= np.maximum(np.linalg.norm(d_, axis=1), 1e-6)[:, None]
    sl_ = np.arange(n) * 2.0; mea = (np.sin(sl_ / 41 + w0) * 9 + np.sin(sl_ / 15 + w1) * 3.5) * np.sin(np.linspace(0, np.pi, n)) ** 0.3
    p = p + np.c_[-d_[:, 1], d_[:, 0]] * mea[:, None]
    zt = sample(hs, p[:, 0], p[:, 1]) - 2.0
    zt = np.minimum.accumulate(zt)
    wv = w0 + (w1 - w0) * np.linspace(0, 1, n) ** 0.8
    river_data.append((p, zt, wv))
    for (x, y), z, w in zip(p, zt, wv):
        R = int(w + 14) + 1
        xa, xb, ya, yb = max(0, int(x) - R), min(W, int(x) + R + 1), max(0, int(y) - R), min(H, int(y) + R + 1)
        if xa >= xb or ya >= yb: continue
        d = np.sqrt((np.arange(ya, yb)[:, None] + 0.5 - y) ** 2 + (np.arange(xa, xb)[None, :] + 0.5 - x) ** 2)
        bed = z - 3.5 + np.clip(d - w * 0.5, 0, None) * 0.3
        np.minimum(hgt[ya:yb, xa:xb], bed, out=hgt[ya:yb, xa:xb])
        np.maximum(riv[ya:yb, xa:xb], np.clip(1 - (d - w * 0.5) / 3, 0, 1), out=riv[ya:yb, xa:xb])
riv *= land
log('ríos')

# Máscaras de suelo.
dry = np.zeros((H, W), np.float32)
for cx, cy, rx, ry, k in DRY: dry = np.maximum(dry, blob(cx, cy, rx, ry, 0, 0.9) * k)
dry = blur(dry, 45) * sstep(0.35, 0.65, n_big + 0.15)
forest = np.zeros((H, W), np.float32)
for cx, cy, rx, ry, kind in FORESTS: forest = np.maximum(forest, blob(cx, cy, rx, ry, 0, 0.45))
groves = sstep(0.62, 0.7, fbm(26, 3, 0.5)) * (1 - dry) * (1 - mordor)
forest = np.clip(np.maximum(forest, groves), 0, 1) * land * (1 - sstep(25, 60, massif)) * (1 - lakes) * (1 - sstep(0.2, 0.6, riv))
forest *= sstep(16, 30, road_d)
cold = sstep(300 * E, 120 * E, gy_) * land
marsh = sstep(0.3, 0.6, blob(*MARSH, 0, 0.6) + (n_mid - 0.5) * 0.6)
pools = marsh * sstep(0.6, 0.66, n_fine)
farm = np.zeros((H, W), np.float32); fence_segs = []
frng = np.random.default_rng(3)
for key, n_f, rad in FARMS:
    if not n_f: continue
    cx, cy = PL[key]; th0 = frng.random() * math.pi
    for _ in range(n_f):
        a = frng.random() * 2 * math.pi; dd = rad * (0.55 + 0.45 * math.sqrt(frng.random()))
        fx, fy = cx + math.cos(a) * dd, cy + math.sin(a) * dd * 0.8
        fw, fh = frng.uniform(40, 70), frng.uniform(28, 46); th = th0 + frng.normal(0, 0.12)
        if sample(land * (1 - sstep(10, 40, massif)) * (1 - riv) * (1 - lakes), np.array([fx]), np.array([fy]))[0] < 0.9: continue
        if sample(road, np.array([fx]), np.array([fy]))[0] > 0.1: continue
        R_ = int(fw + fh); xa, xb, ya, yb = max(0, int(fx) - R_), min(W, int(fx) + R_), max(0, int(fy) - R_), min(H, int(fy) + R_)
        gx = np.arange(xa, xb) + 0.5 - fx; gy = np.arange(ya, yb) + 0.5 - fy
        u = gx[None, :] * math.cos(th) + gy[:, None] * math.sin(th); v = -gx[None, :] * math.sin(th) + gy[:, None] * math.cos(th)
        crop = frng.integers(1, 5)
        m = ((np.abs(u) < fw / 2) & (np.abs(v) < fh / 2)).astype(np.float32) * crop / 4
        farm[ya:yb, xa:xb] = np.maximum(farm[ya:yb, xa:xb], m)
        corners = [(fx + math.cos(th) * su * fw / 2 - math.sin(th) * sv * fh / 2, fy + math.sin(th) * su * fw / 2 + math.cos(th) * sv * fh / 2) for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        fence_segs.append(corners)
farm *= (1 - road) * (1 - riv)
forest *= (1 - sstep(0.0, 0.1, farm))
log('máscaras')
zfield = hgt / 100.0                                       # unidades de Blender (1 = 100 del mapa)
if '--diagnostico' in argv:
    from PIL import Image
    for nm in ('land', 'hgt', 'plat', 'massif', 'forest', 'road', 'farm', 'riv', 'dry', 'mordor'):
        a = globals()[nm].astype(np.float32); a = (a - a.min()) / max(1e-6, a.max() - a.min())
        Image.fromarray((a * 255).astype(np.uint8)).save(re.sub(r'\.png$', '', OUT) + f'.dbg-{nm}.png')
    log('diagnóstico'); sys.exit(0)

# ================================================================== escena
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene
WX, WY = MW / 100, MH / 100
def bx(x): return x / 100 - WX / 2
def by(y): return WY / 2 - y / 100
def zat(x, y): return float(sample(zfield, np.array([x * S]), np.array([y * S]))[0])
def lin(c): return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
def lin_arr(a): a = np.asarray(a, np.float32); return np.where(a > 0.04045, ((a + 0.055) / 1.055) ** 2.4, a / 12.92)
def save_img(name, arr, color=False):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=not color)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = arr[..., None] if arr.ndim == 2 else arr
    img.pixels.foreach_set(rgba[::-1].ravel()); img.update()
    path = re.sub(r'\.png$', '', OUT) + f'.{name}.png'
    img.filepath_raw = path; img.file_format = 'PNG'; img.save(); bpy.data.images.remove(img)
    img = bpy.data.images.load(path); img.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    return img
TEXC = {}
def tex_img(name, kind):
    k = (name, kind)
    if k not in TEXC:
        TEXC[k] = bpy.data.images.load(os.path.join(REC, 'texturas', name, f'{kind}.jpg'))
        if kind != 'diff': TEXC[k].colorspace_settings.name = 'Non-Color'
    return TEXC[k]

class NT:
    def __init__(self, mat):
        mat.use_nodes = True; self.t = mat.node_tree; self.n = self.t.nodes; self.l = self.t.links
        self.bsdf = self.n['Principled BSDF']; self.bsdf.inputs['Specular IOR Level'].default_value = 0.3
        self.tc = self.n.new('ShaderNodeTexCoord'); self.geo = self.n.new('ShaderNodeNewGeometry')
    def node(self, kind, **props):
        nd = self.n.new(kind)
        for k, v in props.items():
            if hasattr(nd, k): setattr(nd, k, v)
            else: nd.inputs[k].default_value = v
        return nd
    def link(self, a, b): self.l.new(a, b)
    def _in(self, sock, x):
        if isinstance(x, (int, float)): sock.default_value = x
        elif isinstance(x, tuple): sock.default_value = (*lin(x), 1) if len(sock.default_value) == 4 else x
        else: self.link(x, sock)
    def math(self, op, a, b=0.0):
        m = self.node('ShaderNodeMath', operation=op); self._in(m.inputs[0], a); self._in(m.inputs[1], b); return m.outputs[0]
    def mix(self, fac, a, b, blend='MIX'):
        m = self.node('ShaderNodeMix', data_type='RGBA', blend_type=blend, clamp_factor=True)
        self._in(m.inputs[0], fac); self._in(m.inputs[6], a); self._in(m.inputs[7], b); return m.outputs[2]
    def mixv(self, fac, a, b):
        m = self.node('ShaderNodeMix', data_type='VECTOR', clamp_factor=True)
        self._in(m.inputs[0], fac); self.link(a, m.inputs[4]); self.link(b, m.inputs[5]); return m.outputs[1]
    def mr(self, x, a, b, c=0.0, d=1.0):
        m = self.node('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP'); self._in(m.inputs['Value'], x)
        m.inputs['From Min'].default_value = a; m.inputs['From Max'].default_value = b; m.inputs['To Min'].default_value = c; m.inputs['To Max'].default_value = d
        return m.outputs['Result']
    def noise(self, scale, detail=4, rough=0.55, vec=None):
        nz = self.node('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail; nz.inputs['Roughness'].default_value = rough
        self.link(vec or self.tc.outputs['Object'], nz.inputs['Vector']); return nz.outputs['Fac']
    def sep(self, v, c):
        s = self.node('ShaderNodeSeparateXYZ'); self.link(v, s.inputs[0]); return s.outputs[c]
    def scalevec(self, k, vec=None):
        m = self.node('ShaderNodeVectorMath', operation='SCALE'); self.link(vec or self.tc.outputs['Object'], m.inputs[0]); m.inputs['Scale'].default_value = k
        return m.outputs[0]
    def texture(self, name, scale, box=False, hsv=None):
        """Color y normal de una textura de Poly Haven, con proyección plana (desde arriba) o caja."""
        vec = self.scalevec(scale)
        out = []
        for kind in ('diff', 'nor'):
            ti = self.node('ShaderNodeTexImage', interpolation='Linear'); ti.image = tex_img(name, kind)
            if box: ti.projection = 'BOX'; ti.projection_blend = 0.25
            self.link(vec, ti.inputs['Vector']); out.append(ti.outputs['Color'])
        col = out[0]
        if hsv:
            hs = self.node('ShaderNodeHueSaturation'); hs.inputs['Hue'].default_value = hsv[0]; hs.inputs['Saturation'].default_value = hsv[1]; hs.inputs['Value'].default_value = hsv[2]
            self.link(col, hs.inputs['Color']); col = hs.outputs['Color']
        nm = self.node('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0; self.link(out[1], nm.inputs['Color'])
        return col, nm.outputs['Normal']
    def recolor(self, col, target, amount=0.75):
        """Conserva el detalle (luminancia) de la textura con el color de diseño: pasto verde de juego, no foto."""
        bw = self.node('ShaderNodeRGBToBW'); self.link(col, bw.inputs[0])
        k = self.math('MULTIPLY', bw.outputs[0], 2.4)
        cg = self.node('ShaderNodeCombineColor'); [self.link(k, cg.inputs[i]) for i in range(3)]
        return self.mix(amount, col, self.mix(1.0, cg.outputs[0], target, 'MULTIPLY'))
    def ao(self, color, dist):
        a = self.node('ShaderNodeAmbientOcclusion', samples=8); a.inputs['Distance'].default_value = dist; self.link(color, a.inputs['Color']); return a.outputs['AO']

# ------------------------------------------------------------------ terreno
GX, GY = int(MW / max(1.0, Q)), int(MH / max(1.0, Q))   # unos 9 millones de vértices
bpy.ops.mesh.primitive_grid_add(x_subdivisions=GX, y_subdivisions=GY, size=1, calc_uvs=True)
ter = bpy.context.active_object; ter.name = 'terreno'; me = ter.data
co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
co[:, 0] *= WX; co[:, 1] *= WY
co[:, 2] = sample(zfield, (co[:, 0] / WX + 0.5) * W - 0.5, (0.5 - co[:, 1] / WY) * H - 0.5)
me.vertices.foreach_set('co', co.ravel()); me.update(); me.shade_smooth()
log(f'malla {len(me.vertices)} vértices')
m1 = save_img('m1', np.stack([dry, forest, beach * (1 - sstep(0.62, 0.95, blur(land, 22))) * land], -1))
m2 = save_img('m2', np.stack([road, farm, marsh], -1))
m3 = save_img('m3', np.stack([np.clip(mordor + dark_k, 0, 1), snow_k, cold], -1))
m4 = save_img('m4', np.stack([riv, sstep(0.0, 1.0, lakes), pools], -1))
tmat = bpy.data.materials.new('terreno'); T = NT(tmat)
def mask(img):
    ti = T.node('ShaderNodeTexImage', interpolation='Linear'); ti.image = img; T.link(T.tc.outputs['UV'], ti.inputs['Vector'])
    s = T.node('ShaderNodeSeparateColor'); T.link(ti.outputs['Color'], s.inputs[0]); return s.outputs
dry_m, for_m, sand_m = mask(m1); road_m, farm_m, marsh_m = mask(m2); dark_m, snow_m, cold_m = mask(m3); riv_m, lake_m, pool_m = mask(m4)
K = 2.2   # repeticiones de textura por unidad de Blender (≈ 45 unidades del mapa)
grass_c, grass_n = T.texture('aerial_grass_rock', K, hsv=(0.52, 1.45, 1.05))
grass2_c, grass2_n = T.texture('sparse_grass', K * 1.6, hsv=(0.5, 1.35, 1.0))
dry_c, dry_n = T.texture('withered_grass', K * 1.4, hsv=(0.5, 1.2, 1.12))
for_c, for_n = T.texture('forest_ground_04', K * 1.5, hsv=(0.5, 1.1, 0.8))
dirt_c, dirt_n = T.texture('dirt_aerial_02', K * 1.8, hsv=(0.5, 1.0, 1.15))
farm_c, farm_n = T.texture('farm_soil', K * 2.2)
sand_c, sand_n = T.texture('aerial_beach_01', K, hsv=(0.5, 1.0, 1.15))
rgnd_c, rgnd_n = T.texture('aerial_rocks_02', K * 0.8)
cliff_c, cliff_n = T.texture('rock_face_03', 3.0, box=True, hsv=(0.5, 0.75, 1.05))
snow_c, snow_n = T.texture('snow_field_aerial', K)
ash_c, ash_n = T.texture('burned_ground_01', K * 1.3, hsv=(0.5, 0.9, 0.9))
dcliff_c, dcliff_n = T.texture('dark_rock', 3.0, box=True, hsv=(0.5, 0.7, 0.9))
mud_c, mud_n = T.texture('aerial_mud_1', K * 1.2)
nz = T.sep(T.geo.outputs['Normal'], 'Z'); zz = T.sep(T.tc.outputs['Object'], 'Z')
grass_c = T.recolor(grass_c, (0.30, 0.56, 0.12)); grass2_c = T.recolor(grass2_c, (0.38, 0.60, 0.14))
dry_c = T.recolor(dry_c, (0.66, 0.60, 0.26), 0.8); for_c = T.recolor(for_c, (0.20, 0.30, 0.10), 0.6)
v1 = T.mr(T.noise(1.4, 4), 0.35, 0.65)
c_ = T.mix(v1, grass_c, grass2_c); n_ = T.mixv(v1, grass_n, grass2_n)
tint = T.mr(T.noise(0.6, 3), 0.3, 0.7)
c_ = T.mix(T.math('MULTIPLY', tint, 0.35), c_, T.mix(1.0, c_, (1.2, 1.05, 0.7), 'MULTIPLY'))
fdry = T.mr(dry_m, 0.2, 0.9); c_ = T.mix(fdry, c_, dry_c); n_ = T.mixv(fdry, n_, dry_n)
fcold = T.math('MULTIPLY', cold_m, 0.6); c_ = T.mix(fcold, c_, T.mix(1.0, c_, (0.85, 0.95, 0.9), 'MULTIPLY'))
ffor = T.mr(for_m, 0.2, 0.8); c_ = T.mix(ffor, c_, for_c); n_ = T.mixv(ffor, n_, for_n)
c_ = T.mix(sand_m, c_, sand_c); n_ = T.mixv(sand_m, n_, sand_n)
ffarm = T.mr(farm_m, 0.05, 0.2)
crop = T.node('ShaderNodeValToRGB'); T.link(farm_m, crop.inputs['Fac']); cr = crop.color_ramp; cr.interpolation = 'CONSTANT'
for i, (p, c) in enumerate([(0.0, (0.5, 0.4, 0.25)), (0.3, (0.88, 0.72, 0.30)), (0.55, (0.46, 0.64, 0.18)), (0.8, (0.78, 0.60, 0.26))]):
    e = cr.elements[i] if i < 2 else cr.elements.new(p); e.position = p; e.color = (*c, 1)
c_ = T.mix(ffarm, c_, T.recolor(farm_c, crop.outputs['Color'], 0.85)); n_ = T.mixv(ffarm, n_, farm_n)
c_ = T.mix(road_m, c_, dirt_c); n_ = T.mixv(road_m, n_, dirt_n)
c_ = T.mix(marsh_m, c_, mud_c); n_ = T.mixv(marsh_m, n_, mud_n)
fash = T.mr(dark_m, 0.2, 0.7); c_ = T.mix(fash, c_, ash_c); n_ = T.mixv(fash, n_, ash_n)
frg = T.mr(T.math('ADD', T.math('SUBTRACT', 1.0, nz), T.math('MULTIPLY', T.noise(3, 3), 0.25)), 0.12, 0.3)
c_ = T.mix(frg, c_, rgnd_c); n_ = T.mixv(frg, n_, rgnd_n)
steep = T.mr(nz, 0.78, 0.55)
cl_c = T.mix(dark_m, cliff_c, dcliff_c); cl_n = T.mixv(dark_m, cliff_n, dcliff_n)
c_ = T.mix(steep, c_, cl_c); n_ = T.mixv(steep, n_, cl_n)
fsnow = T.math('MULTIPLY', T.math('MULTIPLY', T.mr(T.math('ADD', zz, T.math('MULTIPLY', T.noise(4, 4), 0.25)), 1.0, 1.4), T.mr(nz, 0.45, 0.7)), snow_m)
fsnow = T.math('MAXIMUM', fsnow, T.math('MULTIPLY', T.math('MULTIPLY', T.math('MULTIPLY', cold_m, 0.7), T.mr(T.noise(2.5, 4), 0.62, 0.7)), T.mr(nz, 0.8, 0.95)))
c_ = T.mix(fsnow, c_, snow_c); n_ = T.mixv(fsnow, n_, snow_n)
c_ = T.mix(T.math('MAXIMUM', riv_m, lake_m), c_, T.mix(1.0, sand_c, (0.7, 0.75, 0.6), 'MULTIPLY'))
c_ = T.mix(pool_m, c_, (0.18, 0.32, 0.30))
# Grietas de lava en Mordor y coladas del volcán.
vor = T.node('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); vor.inputs['Scale'].default_value = 7; T.link(T.tc.outputs['Object'], vor.inputs['Vector'])
lava = T.math('MULTIPLY', T.math('MULTIPLY', T.mr(vor.outputs['Distance'], 0.025, 0.0), T.math('MULTIPLY', dark_m, T.math('SUBTRACT', 1.0, steep))), T.mr(T.noise(1.5, 3), 0.5, 0.62))
aoc = T.ao(c_, 0.05); c_ = T.mix(aoc, T.mix(1.0, c_, (0.5, 0.5, 0.55), 'MULTIPLY'), c_)
T.link(c_, T.bsdf.inputs['Base Color']); T.link(n_, T.bsdf.inputs['Normal'])
T.bsdf.inputs['Roughness'].default_value = 0.92
T.bsdf.inputs['Emission Color'].default_value = (1.0, 0.25, 0.03, 1); T.link(T.math('MULTIPLY', lava, 4.0), T.bsdf.inputs['Emission Strength'])
me.materials.append(tmat)

# ------------------------------------------------------------------ agua: mar, lagos y ríos
def water_material(name, base_img=None, foam_img=None, river=False):
    m = bpy.data.materials.new(name); T = NT(m)
    if base_img:
        ti = T.node('ShaderNodeTexImage', interpolation='Cubic'); ti.image = base_img; T.link(T.tc.outputs['UV'], ti.inputs['Vector']); col = ti.outputs['Color']
    else: col = T.mix(T.mr(T.noise(3, 3), 0.3, 0.7), (0.10, 0.46, 0.58), (0.14, 0.56, 0.62))
    foam = None
    if foam_img:
        fi = T.node('ShaderNodeTexImage', interpolation='Linear'); fi.image = foam_img; T.link(T.tc.outputs['UV'], fi.inputs['Vector'])
        foam = T.math('MULTIPLY', T.sep(fi.outputs['Color'], 'X'), T.mr(T.noise(120, 3, 0.6), 0.42, 0.62, 0.1, 1.0))
    if river:   # espuma en los rápidos y cascadas (donde la cinta baja de golpe)
        nzr = T.sep(T.geo.outputs['Normal'], 'Z'); foam = T.math('MULTIPLY', T.mr(nzr, 0.97, 0.7), T.mr(T.noise(80, 3), 0.3, 0.6, 0.4, 1.0))
    if foam is not None:
        fm = T.mr(foam, 0.3, 0.55); col = T.mix(fm, col, (0.93, 0.97, 1.0))
        T.link(T.math('ADD', T.math('MULTIPLY', fm, 0.7), 0.05), T.bsdf.inputs['Roughness'])
    else: T.bsdf.inputs['Roughness'].default_value = 0.05
    T.link(col, T.bsdf.inputs['Base Color']); T.bsdf.inputs['Specular IOR Level'].default_value = 0.5
    wv = T.node('ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL'); wv.inputs['Scale'].default_value = 25; wv.inputs['Distortion'].default_value = 12
    T.link(T.tc.outputs['Object'], wv.inputs['Vector'])
    bmp = T.node('ShaderNodeBump'); bmp.inputs['Strength'].default_value = 0.25; bmp.inputs['Distance'].default_value = 0.003
    T.link(T.math('ADD', T.math('MULTIPLY', wv.outputs['Fac'], 0.6), T.noise(140, 3)), bmp.inputs['Height']); T.link(bmp.outputs['Normal'], T.bsdf.inputs['Normal'])
    return m
far = blur(land, 160); shallow = blur(land, 30)
seacol = mixa(np.array((0.02, 0.10, 0.27), np.float32)[None, None, :].repeat(H, 0).repeat(W, 1), np.array((0.04, 0.27, 0.50), np.float32), sstep(0.0, 0.3, far))
seacol = mixa(seacol, np.array((0.10, 0.55, 0.62), np.float32), sstep(0.04, 0.4, shallow))
foamf = np.clip(sstep(0.08, 0.4, blur(land, 6)) * 1.1 + np.exp(-((blur(land, 16) - 0.1) / 0.03) ** 2) * 0.6, 0, 1)
bpy.ops.mesh.primitive_plane_add(size=1, calc_uvs=True); sea_o = bpy.context.active_object; sea_o.name = 'mar'; sea_o.scale = (WX, WY, 1)
sea_o.data.materials.append(water_material('mar', save_img('marcol', seacol, True), save_img('espuma', foamf)))
lake_mat = water_material('lago')
for (x, y, rx, ry, rot), zl in zip(LAKES, LAKE_Z):
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=1, fill_type='NGON', location=(bx(x), by(y), zl / 100))
    o = bpy.context.active_object; o.scale = (rx / 100 * 1.05, ry / 100 * 1.05, 1); o.rotation_euler = (0, 0, -rot); o.data.materials.append(lake_mat)
riv_mat = water_material('rio', river=True)
rv, rf = [], []
for p, zt, wv in river_data:
    d = np.gradient(p, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1), 1e-6)[:, None]; nrm = np.c_[-d[:, 1], d[:, 0]]
    b0 = len(rv)
    for i in range(len(p)):
        for s_ in (-1, 1):
            q = p[i] + nrm[i] * s_ * (wv[i] * 0.5 + 1.5); rv.append((bx(q[0]), by(q[1]), (zt[i] + 0.4) / 100))
    for i in range(len(p) - 1): rf.append((b0 + 2 * i, b0 + 2 * i + 1, b0 + 2 * i + 3, b0 + 2 * i + 2))
rm = bpy.data.meshes.new('rios'); rm.from_pydata(rv, [], rf); rm.update(); rm.materials.append(riv_mat)
sc.collection.objects.link(bpy.data.objects.new('rios', rm))
log('agua')

# ------------------------------------------------------------------ modelos: árboles, agujas de roca y rocas de Poly Haven
mods = bpy.data.collections.new('modelos'); sc.collection.children.link(mods)
vegc = bpy.data.collections.new('m-vegetacion'); mods.children.link(vegc)
mtnc = bpy.data.collections.new('m-montanas'); mods.children.link(mtnc)
rokc = bpy.data.collections.new('m-rocas'); mods.children.link(rokc)
def mesh_obj(name, bm, coll, smooth=False, attrs=None):
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    if smooth: m.shade_smooth()
    for an, fn_ in (attrs or {}).items():
        a = m.attributes.new(an, 'FLOAT', 'POINT'); a.data.foreach_set('value', [fn_(v.co) for v in m.vertices])
    o = bpy.data.objects.new(name, m); coll.objects.link(o); return o
def displace(bm, amp, freq, seed):
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.7))
    for v in bm.verts: v.co += v.normal * noise.noise(v.co * freq + off) * amp
def ico(bm, c, r, sub=2, sq=(1, 1, 1)):
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*sq, 1)))
def cylinder(bm, z0, z1, r0, r1, k):
    vs = [[bm.verts.new((math.cos(2 * math.pi * i / k) * r, math.sin(2 * math.pi * i / k) * r, z)) for i in range(k)] for z, r in ((z0, r0), (z1, r1))]
    for i in range(k): bm.faces.new((vs[0][i], vs[0][(i + 1) % k], vs[1][(i + 1) % k], vs[1][i]))
def make_pine(seed):
    rnd = random.Random(seed); bm = bmesh.new(); cylinder(bm, -0.05, 0.2, 0.04, 0.03, 7)
    tiers, k = 7, 12
    for t in range(tiers):
        z0 = 0.12 + t * 0.12; r = 0.34 * (1 - t / tiers * 0.85) * rnd.uniform(0.92, 1.08); z1 = z0 + 0.24
        ring = []
        for i in range(2 * k):
            a = math.pi * i / k + t * 0.5 + rnd.uniform(-0.06, 0.06); rr = r * (1 if i % 2 == 0 else 0.72) * rnd.uniform(0.9, 1.1)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, z0 - (0.045 if i % 2 == 0 else 0.0))))
        mid = [bm.verts.new((math.cos(math.pi * i / k + t * 0.5) * r * 0.45, math.sin(math.pi * i / k + t * 0.5) * r * 0.45, z0 + 0.1)) for i in range(2 * k)]
        top = bm.verts.new((0, 0, z1))
        for i in range(2 * k):
            j = (i + 1) % (2 * k); bm.faces.new((ring[i], ring[j], mid[j], mid[i])); bm.faces.new((mid[i], mid[j], top))
        bm.faces.new(list(reversed(ring)))
    bm.normal_update(); displace(bm, 0.015, 14, seed); return bm
def make_broad(seed):
    rnd = random.Random(seed); bm = bmesh.new(); cylinder(bm, -0.05, 0.42, 0.055, 0.04, 7)
    blobs = [((0, 0, 0.62), 0.3), ((0, 0, 0.84), 0.22)] + [((math.cos(a) * 0.19, math.sin(a) * 0.19, rnd.uniform(0.5, 0.7)), rnd.uniform(0.18, 0.24))
                                                        for a in np.linspace(0, 2 * math.pi, 6, endpoint=False) + rnd.random()]
    for c, r in blobs: ico(bm, Vector(c), r, 3)
    bm.normal_update(); displace(bm, 0.04, 11, seed); return bm
def make_bush(seed):
    rnd = random.Random(seed); bm = bmesh.new()
    for _ in range(4): ico(bm, Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), 0.14)), rnd.uniform(0.17, 0.25), 3, (1, 1, 0.8))
    bm.normal_update(); displace(bm, 0.04, 12, seed); return bm
TR = {'tronco': lambda c: 1.0 if c.z < 0.2 and math.hypot(c.x, c.y) < 0.06 else 0.0}
TRB = {'tronco': lambda c: 1.0 if c.z < 0.4 and math.hypot(c.x, c.y) < 0.07 else 0.0}
veg_models = [mesh_obj('k0_pino', make_pine(1), vegc, False, TR), mesh_obj('k1_pino', make_pine(2), vegc, False, TR),
              mesh_obj('k2_copa', make_broad(3), vegc, True, TRB), mesh_obj('k3_copa', make_broad(4), vegc, True, TRB),
              mesh_obj('k4_arbusto', make_bush(5), vegc, True), mesh_obj('k5_arbusto', make_bush(6), vegc, True)]
def make_spire(seed):
    rnd = random.Random(seed); bm = bmesh.new()
    parts = [(0.0, 0.0, 1.0, 0.36)] + [(rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(0.4, 0.72), rnd.uniform(0.2, 0.3)) for _ in range(rnd.randint(2, 4))]
    off = Vector((seed * 5.3, seed * 2.1, seed * 9.7))
    for ox, oy, hh, r in parts:
        K_, RG = 40, 26; ex_ = rnd.uniform(0.85, 1.3); rows = []
        for j in range(RG):
            t = j / RG; rad = r * (1 - t) ** ex_; ring = []
            for i in range(K_):
                a = 2 * math.pi * i / K_; p = Vector((ox + math.cos(a) * rad, oy + math.sin(a) * rad, hh * t))
                n1 = noise.ridged_multi_fractal(Vector((p.x * 6, p.y * 6, p.z * 2.5)) + off, 1.0, 2.0, 5, 1.0, 2.0); n2 = noise.noise(p * 16 + off)
                k_ = 1 + 0.34 * (n1 - 0.6) + 0.1 * n2
                ring.append(bm.verts.new((ox + math.cos(a) * rad * k_, oy + math.sin(a) * rad * k_, hh * t + 0.02 * n2)))
            rows.append(ring)
        top = bm.verts.new((ox, oy, hh))
        for j in range(RG - 1):
            for i in range(K_): bm.faces.new((rows[j][i], rows[j][(i + 1) % K_], rows[j + 1][(i + 1) % K_], rows[j + 1][i]))
        for i in range(K_): bm.faces.new((rows[-1][i], rows[-1][(i + 1) % K_], top))
    bm.normal_update(); return bm
mtn_models = [mesh_obj(f'm{i}_aguja', make_spire(10 + i), mtnc) for i in range(10)]
# Rocas escaneadas (Poly Haven): cada pieza normalizada a altura 1 con la base en z = 0.
rock_models = []
for name in ('boulder_01', 'rock_moss_set_01', 'rock_07', 'tree_stump_01'):
    f = glob.glob(os.path.join(REC, 'modelos', name, '*.gltf'))[0]
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f); new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type != 'MESH': continue
        o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix.Identity(4)
        v = np.array([vv.co[:] for vv in o.data.vertices]); mn, mx = v.min(0), v.max(0); s_ = 1.0 / max(mx[2] - mn[2], 1e-6)
        o.data.transform(Matrix.Diagonal((s_, s_, s_, 1)) @ Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2])))
        for c in list(o.users_collection): c.objects.unlink(o)
        o.name = f'r{len(rock_models)}_{o.name}'; rokc.objects.link(o); rock_models.append(o)
    for o in new:
        if o.type != 'MESH' and o.name in bpy.data.objects: bpy.data.objects.remove(o, do_unlink=True)
STUMP = len(rock_models) - 1
log(f'modelos ({len(rock_models)} rocas escaneadas)')

def scatter(name, coll, pts, kind, scale, rot, extra, material=None):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(p) for p in pts], [], []); m.update()
    m.attributes.new('kind', 'INT', 'POINT').data.foreach_set('value', np.asarray(kind, np.int32))
    m.attributes.new('scale', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.asarray(scale, np.float32).ravel())
    m.attributes.new('rot', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.c_[np.zeros((len(rot), 2)), rot].astype(np.float32).ravel())
    for an, (typ, val) in extra.items():
        if typ == 'FLOAT_COLOR': m.attributes.new(an, typ, 'POINT').data.foreach_set('color', np.c_[val, np.ones(len(val))].astype(np.float32).ravel())
        else: m.attributes.new(an, typ, 'POINT').data.foreach_set('value', np.asarray(val, np.float32))
    o = bpy.data.objects.new(name, m); sc.collection.objects.link(o)
    ng = bpy.data.node_groups.new(name, 'GeometryNodeTree')
    ng.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket(name='Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N_, L_ = ng.nodes, ng.links; gi = N_.new('NodeGroupInput'); go = N_.new('NodeGroupOutput')
    ci = N_.new('GeometryNodeCollectionInfo'); ci.transform_space = 'ORIGINAL'
    ci.inputs['Collection'].default_value = coll; ci.inputs['Separate Children'].default_value = True; ci.inputs['Reset Children'].default_value = True
    io = N_.new('GeometryNodeInstanceOnPoints'); io.inputs['Pick Instance'].default_value = True
    def named(nm, typ):
        a = N_.new('GeometryNodeInputNamedAttribute'); a.data_type = typ; a.inputs['Name'].default_value = nm; return a.outputs['Attribute']
    L_.new(gi.outputs[0], io.inputs['Points']); L_.new(ci.outputs[0], io.inputs['Instance']); L_.new(named('kind', 'INT'), io.inputs['Instance Index'])
    e2r = N_.new('FunctionNodeEulerToRotation'); L_.new(named('rot', 'FLOAT_VECTOR'), e2r.inputs[0]); L_.new(e2r.outputs[0], io.inputs['Rotation'])
    L_.new(named('scale', 'FLOAT_VECTOR'), io.inputs['Scale'])
    last = io.outputs[0]
    if material:
        sm = N_.new('GeometryNodeSetMaterial'); sm.inputs['Material'].default_value = material; L_.new(last, sm.inputs[0]); last = sm.outputs[0]
    L_.new(last, go.inputs[0]); o.modifiers.new(name, 'NODES').node_group = ng
    return o

veg_mat = bpy.data.materials.new('vegetacion'); T = NT(veg_mat)
tint = T.node('ShaderNodeAttribute', attribute_type='INSTANCER', attribute_name='tint').outputs['Color']
trunk = T.node('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='tronco').outputs['Fac']
grad = T.mr(T.sep(T.tc.outputs['Object'], 'Z'), 0.0, 1.0, 0.45, 1.3)
cg = T.node('ShaderNodeCombineColor'); [T.link(grad, cg.inputs[i]) for i in range(3)]
c_ = T.mix(1.0, tint, cg.outputs[0], 'MULTIPLY')
leaf = T.mr(T.noise(60, 3), 0.35, 0.65)
c_ = T.mix(T.math('MULTIPLY', leaf, 0.5), c_, T.mix(1.0, c_, (1.35, 1.3, 0.85), 'MULTIPLY'))
c_ = T.mix(trunk, c_, (0.28, 0.18, 0.10))
aoc = T.ao(c_, 0.012); c_ = T.mix(aoc, T.mix(1.0, c_, (0.55, 0.6, 0.55), 'MULTIPLY'), c_)
T.link(c_, T.bsdf.inputs['Base Color']); T.bsdf.inputs['Roughness'].default_value = 0.75
bmp = T.node('ShaderNodeBump'); bmp.inputs['Strength'].default_value = 0.6; bmp.inputs['Distance'].default_value = 0.002
T.link(T.noise(90, 3), bmp.inputs['Height']); T.link(bmp.outputs['Normal'], T.bsdf.inputs['Normal'])

rock_mat = bpy.data.materials.new('montanas'); T = NT(rock_mat)
snowline = T.node('ShaderNodeAttribute', attribute_type='INSTANCER', attribute_name='nieve').outputs['Fac']
darkness = T.node('ShaderNodeAttribute', attribute_type='INSTANCER', attribute_name='oscuro').outputs['Fac']
t_ = T.sep(T.tc.outputs['Object'], 'Z'); nzm = T.sep(T.geo.outputs['Normal'], 'Z')
rc, rn = T.texture('rock_face_03', 4.0, box=True, hsv=(0.5, 0.55, 0.8))
dc, dn = T.texture('dark_rock', 4.0, box=True, hsv=(0.5, 0.6, 0.85))
c_ = T.mix(darkness, T.mix(1.0, rc, (0.72, 0.74, 0.82), 'MULTIPLY'), T.mix(1.0, dc, (0.75, 0.62, 0.6), 'MULTIPLY'))
n_ = T.mixv(darkness, rn, dn)
c_ = T.mix(T.mr(nzm, 0.3, 0.8, 0.0, 0.3), c_, T.mix(1.0, c_, (1.3, 1.28, 1.25), 'MULTIPLY'))
sn_ = T.math('MULTIPLY', T.mr(T.math('SUBTRACT', T.math('ADD', t_, T.math('MULTIPLY', T.noise(9, 4), 0.18)), snowline), -0.02, 0.06), T.mr(nzm, 0.12, 0.45))
c_ = T.mix(sn_, c_, (0.95, 0.97, 1.0))
aoc = T.ao(c_, 0.06); c_ = T.mix(aoc, T.mix(1.0, c_, (0.5, 0.5, 0.56), 'MULTIPLY'), c_)
T.link(c_, T.bsdf.inputs['Base Color']); T.link(n_, T.bsdf.inputs['Normal']); T.bsdf.inputs['Roughness'].default_value = 0.85

# ------------------------------------------------------------------ montañas
mx_, my_, mh_, mw_, msn, mdk = [], [], [], [], [], []
prng = np.random.default_rng(7)
for p, rad, hh, sn, dk in RANGE_PTS:
    i = 0
    while i < len(p):
        r = rad[i]; n_ac = 1 + int(r / 34)
        j = min(len(p) - 2, i); d = p[j + 1] - p[j]; d = d / max(1e-6, np.hypot(*d)); nx_, ny_ = -d[1], d[0]
        for k in range(n_ac):
            off = ((k / (n_ac - 1) - 0.5) * 2 * r * 0.7 if n_ac > 1 else 0) + prng.normal(0, 8)
            x, y = p[i][0] + nx_ * off + d[0] * prng.normal(0, 6), p[i][1] + ny_ * off + d[1] * prng.normal(0, 6)
            gap = min((math.hypot(x - px_, y - py_) / pr for px_, py_, pr in PASSES), default=9)
            if gap < 1.0: continue
            fall = 1 - min(1, abs(off) / max(r, 1e-6)) ** 1.6 * 0.6
            h_ = hh[i] * fall * prng.uniform(0.5, 1.0) * min(1, gap - 0.5)
            # Con la cámara inclinada, una aguja al sur de un lugar sube en pantalla y lo tapa: se recorta su altura.
            for px_, py_ in PL.values():
                if py_ < y and abs(x - px_) < h_ * 0.6 + 60: h_ = min(h_, y - py_ - 85)
            # Lo mismo con los caminos: ninguna aguja tapa una ruta que pasa detrás.
            mk_ = (RPT[:, 1] < y) & (np.abs(RPT[:, 0] - x) < h_ * 0.6 + 30) & (y - RPT[:, 1] < h_ + 40)
            if mk_.any(): h_ = min(h_, float((y - RPT[mk_, 1]).min()) - 40)
            if h_ < 35: continue
            mx_.append(x); my_.append(y); mh_.append(h_); mw_.append(h_ * prng.uniform(0.75, 1.15) * (1.1 if dk else 1.0))
            msn.append(prng.uniform(0.62, 0.8) if sn and h_ > 100 else 2.0); mdk.append(float(dk))
        i += max(3, int(r * 0.42 / 6.0))
ex, ey, er, eh = EREBOR
for a in np.linspace(0, 2 * math.pi, 9, endpoint=False):
    mx_.append(ex + math.cos(a) * 45); my_.append(ey + 10 + math.sin(a) * 28); h_ = prng.uniform(110, 160); mh_.append(h_); mw_.append(h_ * 1.1); msn.append(0.55); mdk.append(0)
mx_.append(ex); my_.append(ey); mh_.append(230); mw_.append(200); msn.append(0.5); mdk.append(0)
mx_ = np.array(mx_); my_ = np.array(my_); mh_ = np.array(mh_); mw_ = np.array(mw_)
mz = sample(zfield, mx_ * S, my_ * S) - mh_ / 100 * 0.1
mt_obj = scatter('montanas', mtnc, np.c_[bx(mx_), by(my_), mz], prng.integers(0, len(mtn_models), len(mx_)), np.c_[mw_, mw_, mh_] / 100,
                 prng.random(len(mx_)) * 6.283, {'nieve': ('FLOAT', msn), 'oscuro': ('FLOAT', mdk)}, rock_mat)
log(f'{len(mx_)} agujas de roca')

# ------------------------------------------------------------------ árboles, arbustos y rocas
SP = float(arg('--arboles', 13.0))
gy0, gx0 = np.mgrid[0:MH:SP, 0:MW:SP * 0.87]; gx0 = gx0 + (gy0 / SP % 2) * SP * 0.43
tx = (gx0 + (rng.random(gx0.shape) - 0.5) * SP * 0.9).ravel(); ty = (gy0 + (rng.random(gy0.shape) - 0.5) * SP * 0.9).ravel()
keep = sample(forest, tx, ty) > 0.25 + rng.random(len(tx)) * 0.5
near = np.zeros(len(tx), bool)
for (px_, py_) in PL.values(): near |= np.hypot(tx - px_, ty - py_) < 62
keep &= ~near
fx_, fy_ = tx[keep], ty[keep]
SP2 = 16.0
gy1, gx1 = np.mgrid[0:MH:SP2, 0:MW:SP2]
ox_ = (gx1 + rng.random(gx1.shape) * SP2).ravel(); oy_ = (gy1 + rng.random(gy1.shape) * SP2).ravel()
slope_ = np.hypot(*np.gradient(hgt))
openf = land * (1 - forest) * (1 - road) * (1 - sstep(0.0, 0.1, farm)) * (1 - sstep(0.1, 0.4, riv)) * (1 - lakes) * (1 - sstep(25, 60, massif))
po = sample(openf, ox_, oy_); clump = sample(fbm(40, 3, 0.5), ox_, oy_); md = sample(np.clip(mordor + dark_k, 0, 1), ox_, oy_)
sl = sample(slope_, ox_, oy_); drv = sample(dry, ox_, oy_)
rv_ = rng.random(len(ox_))
p_tree = po * (1 - md) * sstep(0.5, 0.75, clump) * 0.35 * (1 - 0.7 * drv)
p_bush = po * (1 - md) * sstep(0.3, 0.7, clump) * 0.25
p_rock = np.clip(sstep(0.8, 2.0, sl) * 0.5 + md * po * 0.08 + po * 0.02 + sample(sstep(15, 40, massif) * (1 - sstep(80, 140, massif)), ox_, oy_) * 0.4, 0, 1)
far_ = np.ones(len(ox_), bool)
for (px_, py_) in PL.values(): far_ &= np.hypot(ox_ - px_, oy_ - py_) > 62
far_ &= sample(land * (1 - lakes), ox_, oy_) > 0.5
is_t = (rv_ < p_tree) & far_; is_b = (rv_ >= p_tree) & (rv_ < p_tree + p_bush) & far_; is_r = (rv_ >= p_tree + p_bush) & (rv_ < p_tree + p_bush + p_rock) & far_
AX = np.r_[fx_, ox_[is_t], ox_[is_b]]; AY = np.r_[fy_, oy_[is_t], oy_[is_b]]
cat = np.r_[np.zeros(len(fx_)), np.ones(is_t.sum()), np.full(is_b.sum(), 2)].astype(int); n_v = len(AX)
def in_blob(kind):
    m = np.zeros(n_v, bool)
    for cx, cy, rx, ry, k in FORESTS:
        if k == kind: m |= ((AX - cx) / rx) ** 2 + ((AY - cy) / ry) ** 2 < 1.1
    return m
dark_f = in_blob('oscuro') & (cat == 0); gold = in_blob('dorado') & (cat <= 1); old_f = in_blob('viejo') & (cat == 0); pine_f = in_blob('pino') & (cat == 0)
north = np.clip((700 - AY) / 700 + 0.25, 0.15, 0.9)
pine = (cat <= 1) & (dark_f | pine_f | (rng.random(n_v) < north)) & ~gold
kind = np.where(cat == 2, rng.integers(4, 6, n_v), np.where(pine, rng.integers(0, 2, n_v), rng.integers(2, 4, n_v)))
ht = np.where(cat == 2, rng.uniform(7, 11, n_v), rng.uniform(26, 38, n_v)); ht = np.where(gold, ht * 1.35, ht); ht = np.where(old_f, ht * 1.2, ht)
wd = ht * np.where(kind <= 1, 0.95, 1.05) * rng.uniform(0.85, 1.15, n_v)
def tints(lo, hi, n): return np.asarray(lo) + (np.asarray(hi) - np.asarray(lo)) * rng.random((n, 1))
tint = tints((0.22, 0.44, 0.10), (0.40, 0.60, 0.14), n_v)
tint[kind <= 1] = tints((0.12, 0.34, 0.14), (0.22, 0.48, 0.20), int((kind <= 1).sum()))
tint[dark_f] = tints((0.12, 0.28, 0.16), (0.20, 0.38, 0.22), int(dark_f.sum()))
tint[old_f] = tints((0.16, 0.34, 0.10), (0.26, 0.46, 0.14), int(old_f.sum()))
aut = (kind >= 2) & (kind <= 3) & (rng.random(n_v) < 0.06) & ~gold
tint[aut] = tints((0.80, 0.42, 0.10), (0.95, 0.66, 0.18), int(aut.sum()))
tint[gold] = tints((0.92, 0.66, 0.14), (1.0, 0.84, 0.28), int(gold.sum()))
tint[kind >= 4] = tints((0.26, 0.48, 0.10), (0.42, 0.60, 0.16), int((kind >= 4).sum()))
tint = lin_arr(np.clip(tint, 0, 1))
AZ = sample(zfield, AX, AY) - 0.01
scatter('vegetacion', vegc, np.c_[bx(AX), by(AY), AZ], kind, np.c_[wd, wd, ht] / 100, rng.random(n_v) * 6.283, {'tint': ('FLOAT_COLOR', tint)}, veg_mat)
RX_, RY_ = ox_[is_r], oy_[is_r]; n_r = len(RX_)
rk = rng.integers(0, STUMP, n_r); rh = rng.uniform(5, 14, n_r) * np.where(sample(slope_, RX_, RY_) > 1.2, 1.8, 1.0)
scatter('rocas', rokc, np.c_[bx(RX_), by(RY_), sample(zfield, RX_, RY_) - rh / 100 * 0.15], rk, np.c_[rh * 1.3, rh * 1.3, rh] / 100, rng.random(n_r) * 6.283, {})
log(f'{n_v} plantas, {n_r} rocas')

# ------------------------------------------------------------------ edificios (texturas de Poly Haven)
MATS = {}
def bmat(name, tex=None, tint=(1, 1, 1), scale=12.0, rough=0.85, color=None, metal=0.0, hsv=(0.5, 1.0, 1.0)):
    m = bpy.data.materials.new(name); T = NT(m)
    if tex:
        c, n = T.texture(tex, scale, box=True, hsv=hsv); c = T.mix(1.0, c, tint, 'MULTIPLY'); T.link(n, T.bsdf.inputs['Normal'])
    else: c = T.mix(T.mr(T.noise(40, 3), 0.3, 0.7), color, tuple(min(1, v * 1.15) for v in color))
    aoc = T.ao(c, 0.02); c = T.mix(aoc, T.mix(1.0, c, (0.45, 0.45, 0.5), 'MULTIPLY'), c)
    T.link(c, T.bsdf.inputs['Base Color']); T.bsdf.inputs['Roughness'].default_value = rough; T.bsdf.inputs['Metallic'].default_value = metal
    MATS[name] = len(MATS); return m
mat_list = [bmat('yeso', 'rough_plaster_brick', (1.05, 1.0, 0.9)), bmat('piedra', 'castle_brick_02_white', (1.05, 1.05, 1.02)),
            bmat('arenisca', 'white_sandstone_bricks', (1.0, 0.97, 0.9)), bmat('ladrillo', 'medieval_red_brick'),
            bmat('madera', 'weathered_planks', (1.15, 0.92, 0.7), 14), bmat('oscura', 'stone_wall', (0.32, 0.28, 0.3), 10),
            bmat('teja', 'clay_roof_tiles', (1.3, 0.95, 0.85), 10), bmat('pizarra', 'roof_slates_02', (0.95, 1.1, 1.35), 10),
            bmat('paja', 'thatch_roof_angled', (1.45, 1.25, 0.85), 8), bmat('tejaroja', 'red_slate_roof_tiles_01', (1.0, 0.9, 0.9), 10),
            bmat('oro', None, color=(0.92, 0.68, 0.18), rough=0.35, metal=0.6), bmat('cesped', 'aerial_grass_rock', (0.9, 1.1, 0.8), 3, hsv=(0.52, 1.4, 1.0)),
            bmat('madera_osc', 'dark_planks', (0.8, 0.7, 0.6), 14), bmat('negra', 'dark_rock', (0.35, 0.32, 0.34), 8)]
class Builder:
    def __init__(self): self.v, self.f, self.m = [], [], []
    def add(self, verts, faces, mat):
        o = len(self.v); self.v += verts; self.f += [tuple(i + o for i in f) for f in faces]; self.m += [MATS[mat]] * len(faces)
    @staticmethod
    def xf(x, y, lx, ly, rot): cr, sr = math.cos(rot), math.sin(rot); return bx(x + lx * cr - ly * sr), by(y + lx * sr + ly * cr)
    def box(self, x, y, z, w, d, h, rot, mat, top=True):
        vs = [(*self.xf(x, y, lx, ly, rot), zz) for zz in (z - 0.02, z + h / 100) for lx, ly in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
        self.add(vs, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(4, 5, 6, 7)] if top else []), mat)
    def roof(self, x, y, z, w, d, hr, rot, mat, o=2.0):
        a, b = w / 2 + o, d / 2 + o; zt = z + hr / 100
        vs = [(*self.xf(x, y, -a, -b, rot), z), (*self.xf(x, y, a, -b, rot), z), (*self.xf(x, y, a, b, rot), z), (*self.xf(x, y, -a, b, rot), z),
              (*self.xf(x, y, -a, 0, rot), zt), (*self.xf(x, y, a, 0, rot), zt)]
        self.add(vs, [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)], mat)
    def cyl(self, x, y, z, r, h, mat, k=16, r2=None, cap=True):
        r2 = r if r2 is None else r2
        vs = [(bx(x + math.cos(2 * math.pi * i / k) * rr), by(y + math.sin(2 * math.pi * i / k) * rr), zz) for zz, rr in ((z - 0.02, r), (z + h / 100, r2)) for i in range(k)]
        self.add(vs, [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)] + ([tuple(range(k, 2 * k))] if cap else []), mat)
    def cone(self, x, y, z, r, h, mat, k=16):
        vs = [(bx(x + math.cos(2 * math.pi * i / k) * r), by(y + math.sin(2 * math.pi * i / k) * r), z) for i in range(k)] + [(bx(x), by(y), z + h / 100)]
        self.add(vs, [(i, (i + 1) % k, k) for i in range(k)], mat)
    def merlons(self, x, y, z, r, mat, k=12, size=3.0):
        for i in range(k):
            a = 2 * math.pi * i / k; self.box(x + math.cos(a) * r, y + math.sin(a) * r, z, size, size, size, a, mat)
    def wall(self, x0, y0, x1, y1, z0, z1, h, th, mat, crenel=True):
        L = math.hypot(x1 - x0, y1 - y0); rot = math.atan2(y1 - y0, x1 - x0); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        self.box(cx, cy, min(z0, z1), L, th, h + abs(z1 - z0) * 100, rot, mat)
        if crenel:
            for i in range(int(L / 7)):
                t = (i + 0.5) / int(L / 7); self.box(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, max(z0, z1) + h / 100, 3.5, th, 3, rot, mat)
    def tower(self, x, y, r, h, wall='piedra', roof='pizarra', roof_h=None, crenel=False):
        z = zat(x, y); self.cyl(x, y, z, r, h, wall, 20)
        if crenel: self.merlons(x, y, z + h / 100, r - 1.2, wall, 10, 2.6)
        else: self.cone(x, y, z + h / 100, r * 1.22, roof_h or r * 2.4, roof, 20)
B = Builder(); brng = random.Random(11)
def house(x, y, rot, wall='yeso', roof='teja', w=None, d=None, h=None, chimney=True):
    w = w or brng.uniform(40, 52); d = d or brng.uniform(28, 34); h = h or brng.uniform(20, 26); z = zat(x, y)
    B.box(x, y, z, w, d, h, rot, wall); B.roof(x, y, z + h / 100, w, d, d * 0.62, rot, roof)
    if chimney: lx, ly = B.xf(0, 0, w * 0.28, d * 0.18, rot); B.box(x + w * 0.28 * math.cos(rot), y + w * 0.28 * math.sin(rot), z + h / 100, 5, 5, d * 0.62 + 6, rot, 'piedra')
def spots(cx, cy, n, spread, mind=58):
    pts = []
    for _ in range(n * 40):
        if len(pts) >= n: break
        a = brng.random() * 2 * math.pi; r = spread * math.sqrt(brng.random()); p = (cx + math.cos(a) * r, cy + math.sin(a) * r * 0.85)
        if all(math.hypot(p[0] - q[0], p[1] - q[1]) > mind for q in pts): pts.append(p)
    return pts
def village(key, n, spread, walls=('yeso', 'madera'), roofs=('teja', 'paja'), palisade=False):
    cx, cy = PL[key]; rot0 = brng.random() * math.pi
    for p in spots(cx, cy, n, spread): house(p[0], p[1], rot0 + brng.choice((0, math.pi / 2)) + brng.uniform(-0.15, 0.15), brng.choice(walls), brng.choice(roofs))
    if palisade:
        k = 40; z = zat(cx, cy)
        for i in range(k):
            if i in (9, 10, 29, 30): continue
            a0, a1 = 2 * math.pi * i / k, 2 * math.pi * (i + 1) / k
            B.wall(cx + math.cos(a0) * spread * 1.2, cy + math.sin(a0) * spread * 1.1, cx + math.cos(a1) * spread * 1.2, cy + math.sin(a1) * spread * 1.1, z, z, 9, 3, 'madera_osc', False)
def ruins(key, n, spread):
    cx, cy = PL[key]
    for p in spots(cx, cy, n, spread, 26):
        B.box(p[0], p[1], zat(*p), brng.uniform(14, 34), 5, brng.uniform(6, 22), brng.random() * math.pi, 'arenisca')
    for i in range(6): a = brng.random() * 6.28; B.cyl(cx + math.cos(a) * 24, cy + math.sin(a) * 18, zat(cx, cy), 3.2, brng.uniform(8, 26), 'arenisca', 10)
def castle(cx, cy, r, wall='piedra', roof='pizarra', keep_h=55):
    z = zat(cx, cy); pts = [(cx + math.cos(a) * r, cy + math.sin(a) * r * 0.9) for a in np.linspace(0, 2 * math.pi, 7)[:-1] + 0.3]
    for i in range(6): B.wall(*pts[i], *pts[(i + 1) % 6], z, z, 16, 6, wall)
    for p in pts: B.tower(p[0], p[1], 9, 28, wall, roof, 22)
    B.box(cx, cy, z, r * 0.8, r * 0.6, keep_h * 0.55, 0.3, wall); B.roof(cx, cy, z + keep_h * 0.55 / 100, r * 0.8, r * 0.6, r * 0.4, 0.3, roof)
    B.tower(cx + r * 0.25, cy - r * 0.2, 10, keep_h, wall, roof, 30)

village('hobbiton', 7, 75, walls=('yeso',), roofs=('paja', 'teja'))
for p in spots(PL['hobbiton'][0] + 10, PL['hobbiton'][1] - 30, 4, 50, 40):   # colinas-casa con puerta redonda
    z = zat(*p); B.cyl(p[0], p[1], z, 20, 10, 'cesped', 16, 12); B.cyl(p[0], p[1] + 19, z, 5, 8, 'madera', 12)
village('michel', 6, 65, walls=('yeso', 'ladrillo')); village('bree', 9, 80, walls=('yeso', 'madera'), roofs=('paja', 'teja'), palisade=True); village('buckland', 4, 55)
house(*PL['bombadil'], 0.3, 'yeso', 'paja')
cx, cy = PL['beorn']; z = zat(cx, cy); B.box(cx, cy, z, 80, 34, 22, 0.2, 'madera'); B.roof(cx, cy, z + 0.22, 80, 34, 22, 0.2, 'paja')
village('laketown', 0, 0)
cx, cy = PL['laketown']; zl = LAKE_Z[1] / 100 + 0.02
B.box(cx + 20, cy, zl - 0.05, 70, 130, 7, 0.0, 'madera_osc')
for p in spots(cx + 20, cy, 7, 55, 34):
    rot = brng.choice((0, math.pi / 2)); zt = zl + 0.02
    B.box(p[0], p[1], zt, 30, 22, 18, rot, 'madera'); B.roof(p[0], p[1], zt + 0.18, 30, 22, 16, rot, 'madera_osc')
cx, cy = PL['rivendell']
for p in spots(cx, cy, 6, 70, 45): house(p[0], p[1], brng.random() * 3.14, 'arenisca', 'pizarra', chimney=False)
for dx_, dy_ in ((-40, -30), (35, 10), (0, 40)): B.tower(cx + dx_, cy + dy_, 7, 50, 'arenisca', 'pizarra', 22)
for dx_, dy_ in ((0, 0), (-60, 40), (60, -30)): B.tower(PL['towers'][0] + dx_, PL['towers'][1] + dy_, 10, 80, 'piedra', 'pizarra', 24)
cx, cy = PL['havens']
for dx_, dy_ in ((-30, -40), (30, 20)): B.tower(cx + dx_, cy + dy_, 9, 60, 'piedra', 'pizarra', 24)
for p in spots(cx + 20, cy + 30, 4, 50, 46): house(p[0], p[1], 0.5, 'piedra', 'pizarra', chimney=False)
B.box(cx - 40, cy, zat(cx, cy) - 0.08, 70, 10, 8, 0.0, 'piedra')
for key in ('fornost', 'annuminas', 'tharbad', 'osgiliath'): ruins(key, 12, 70)
cx, cy = PL['amonsul']; z = zat(cx, cy)
for i in range(14):
    if i in (3, 8, 11): continue
    a0, a1 = 2 * math.pi * i / 14, 2 * math.pi * (i + 1) / 14
    B.wall(cx + math.cos(a0) * 34, cy + math.sin(a0) * 30, cx + math.cos(a1) * 34, cy + math.sin(a1) * 30, z, z, brng.uniform(6, 16), 6, 'arenisca', False)
# Minas Tirith: siete anillos de muralla blanca escalonados contra la montaña, con la torre en la cima.
cx, cy = PL['minastirith']; z0 = zat(cx, cy)
for i in range(7):
    r = 120 - i * 15; zz = z0 + i * 0.12; ccy = cy - i * 7
    B.cyl(cx, ccy, zz, r, 12, 'piedra', 48)
    k = 48
    for j in range(k): a = 2 * math.pi * j / k; B.box(cx + math.cos(a) * r, ccy + math.sin(a) * r, zz + 0.12, 3, 3, 3, a, 'piedra')
    for p in spots(cx, ccy, 10 - i, r * 0.85, 18):
        if math.hypot(p[0] - cx, (p[1] - ccy)) < r - 15:
            B.box(p[0], p[1], zz + 0.12, 14, 10, 9, brng.random() * 3, 'piedra'); B.roof(p[0], p[1], zz + 0.21, 14, 10, 6, brng.random() * 3, 'pizarra', 1)
zt = z0 + 7 * 0.12; B.cyl(cx, cy - 50, zt, 7, 70, 'piedra', 16); B.cone(cx, cy - 50, zt + 0.7, 8, 16, 'pizarra', 16)
# Edoras: colina verde con el salón dorado, casas y empalizada.
cx, cy = PL['edoras']; z = zat(cx, cy)
B.cyl(cx, cy, z, 70, 22, 'cesped', 32, 50)
B.box(cx, cy - 6, z + 0.22, 60, 26, 16, 0.1, 'madera'); B.roof(cx, cy - 6, z + 0.38, 60, 26, 20, 0.1, 'oro')
for p in spots(cx, cy + 20, 6, 80, 40): house(p[0], p[1], brng.random() * 3.14, 'madera', 'paja')
for i in range(44):
    if i in (32, 33): continue
    a0, a1 = 2 * math.pi * i / 44, 2 * math.pi * (i + 1) / 44
    B.wall(cx + math.cos(a0) * 105, cy + math.sin(a0) * 95, cx + math.cos(a1) * 105, cy + math.sin(a1) * 95, z, z, 9, 3, 'madera_osc', False)
# Abismo de Helm: muralla curva y torre.
cx, cy = PL['helm']; z = zat(cx, cy)
for i in range(8):
    a0, a1 = math.pi * (0.55 + i * 0.11), math.pi * (0.55 + (i + 1) * 0.11)
    B.wall(cx + math.cos(a0) * 70, cy + math.sin(a0) * 45, cx + math.cos(a1) * 70, cy + math.sin(a1) * 45, z, z, 20, 9, 'piedra')
B.tower(cx, cy - 20, 18, 45, 'piedra', 'tejaroja', crenel=True)
# Isengard: anillo de piedra y la torre negra.
cx, cy = PL['isengard']; z = zat(cx, cy)
for i in range(36):
    if i == 27: continue
    a0, a1 = 2 * math.pi * i / 36, 2 * math.pi * (i + 1) / 36
    B.wall(cx + math.cos(a0) * 85, cy + math.sin(a0) * 80, cx + math.cos(a1) * 85, cy + math.sin(a1) * 80, z, z, 14, 8, 'oscura', False)
B.cyl(cx, cy, z, 14, 150, 'negra', 8, 10)
for a in range(4): B.cone(cx + math.cos(a * 1.57) * 8, cy + math.sin(a * 1.57) * 8, z + 1.5, 4, 26, 'negra', 6)
# Costa de Gondor.
cx, cy = PL['pelargir']
for p in spots(cx, cy, 8, 80, 46): house(p[0], p[1], brng.random() * 3.14, 'arenisca', brng.choice(('pizarra', 'tejaroja')))
B.tower(cx + 50, cy - 40, 9, 55, 'piedra', 'pizarra', 22)
castle(*PL['dolamroth'], 70, 'piedra', 'pizarra', 70)
# Mordor y sus fortalezas.
cx, cy = PL['cirithungol']; z = zat(cx, cy); B.cyl(cx, cy, z, 18, 40, 'negra', 8, 13); B.cyl(cx, cy, z + 0.4, 11, 40, 'negra', 8, 7); B.cone(cx, cy, z + 0.8, 8, 22, 'negra', 8)
cx, cy = PL['morannon']; z = zat(cx, cy)
B.wall(cx - 70, cy + 5, cx + 70, cy - 5, z, z, 34, 14, 'negra')
for dx_ in (-80, 80): B.tower(cx + dx_, cy - dx_ * 0.07, 14, 90, 'negra', 'negra', crenel=True)
cx, cy = PL['baraddur']; z = zat(cx, cy); zz = z
for r, h in ((50, 60), (38, 60), (28, 70), (19, 70)):
    B.cyl(cx, cy, zz, r, h, 'negra', 12, r * 0.86); zz += h / 100
for dx_ in (-10, 10): B.cone(cx + dx_, cy, zz, 5, 40, 'negra', 6)
eye_z = zz + 0.18
cx, cy = PL['dolguldur']; z = zat(cx, cy); B.cyl(cx, cy, z, 20, 80, 'oscura', 9, 13)
for i in range(18):
    if i in (3, 4, 12): continue
    a0, a1 = 2 * math.pi * i / 18, 2 * math.pi * (i + 1) / 18
    B.wall(cx + math.cos(a0) * 50, cy + math.sin(a0) * 45, cx + math.cos(a1) * 50, cy + math.sin(a1) * 45, z, z, 12, 6, 'oscura')
for p in spots(*PL['barrows'], 6, 60, 36): z = zat(*p); B.cyl(p[0], p[1], z, 18, 12, 'cesped', 16, 7); B.cyl(p[0], p[1], z + 0.12, 2.2, 10, 'arenisca', 6)
cx, cy = PL['trolls']
for dx_ in (-18, 0, 18): B.cyl(cx + dx_, cy, zat(cx + dx_, cy), 7, 22, 'arenisca', 8, 4)
cx, cy = PL['carrock']; B.cyl(cx, cy, zat(cx, cy) - 0.05, 22, 50, 'arenisca', 12, 12)
# Cercas de los cultivos.
for corners in fence_segs:
    for i in range(4):
        (x0, y0), (x1, y1) = corners[i], corners[(i + 1) % 4]
        B.wall(x0, y0, x1, y1, zat(x0, y0), zat(x1, y1), 2.2, 0.7, 'madera', False)
# Puentes donde los caminos cruzan ríos.
bridges = 0
for line in road_lines:
    q = resample(line, 3.0); rvq = sample(riv, q[:, 0], q[:, 1]) > 0.5
    i = 0
    while i < len(q):
        if rvq[i]:
            j = i
            while j < len(q) - 1 and rvq[j]: j += 1
            a, b = q[max(0, i - 4)], q[min(len(q) - 1, j + 4)]
            za, zb = zat(*a), zat(*b); B.wall(a[0], a[1], b[0], b[1], max(za, zb) - 0.04, max(za, zb) - 0.04, 5, 14, 'arenisca', False)
            bridges += 1; i = j + 5
        else: i += 1
mesh = bpy.data.meshes.new('edificios'); mesh.from_pydata(B.v, [], B.f); mesh.update()
for m in mat_list: mesh.materials.append(m)
mesh.polygons.foreach_set('material_index', np.array(B.m, np.int32))
sc.collection.objects.link(bpy.data.objects.new('edificios', mesh))
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.06, location=(bx(PL['baraddur'][0]), by(PL['baraddur'][1]), eye_z))
eye = bpy.context.active_object; em = bpy.data.materials.new('ojo'); em.use_nodes = True
eb = em.node_tree.nodes['Principled BSDF']; eb.inputs['Emission Color'].default_value = (1.0, 0.25, 0.02, 1); eb.inputs['Emission Strength'].default_value = 60; eye.data.materials.append(em)
for nm_, loc, en in (('ojo-luz', eye.location, 40.0), ('lava-luz', (bx(DOOM[0]), by(DOOM[1]), zat(*DOOM) + 0.4), 120.0)):
    l = bpy.data.lights.new(nm_, 'POINT'); l.energy = en; l.color = (1.0, 0.35, 0.08); l.shadow_soft_size = 0.1
    lo = bpy.data.objects.new(nm_, l); lo.location = loc; sc.collection.objects.link(lo)
log(f'edificios: {len(B.v)} vértices, {bridges} puentes')

# ------------------------------------------------------------------ canto del bloque, cámara, proyección, luz y render
SLAB = 0.9
xs_ = np.arange(0, MW + 0.1, 2.0); ztop = np.maximum(sample(zfield, xs_, np.full_like(xs_, H - 1.0)), 0.0)
seaB = sample(land, xs_, np.full_like(xs_, H - 1.0)) < 0.5
fv_, ff_, fm_ = [], [], []
for i, x in enumerate(xs_):
    fv_ += [(bx(x), -WY / 2, ztop[i]), (bx(x), -WY / 2, -SLAB)]
    if i: ff_.append((2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i)); fm_.append(1 if seaB[i] and seaB[i - 1] else 0)
fm = bpy.data.meshes.new('canto'); fm.from_pydata(fv_, [], ff_); fm.update()
earth = bpy.data.materials.new('tierra'); T = NT(earth)
ec, en_ = T.texture('rock_face_03', 2.0, box=True, hsv=(0.5, 0.6, 0.8))
wave = T.node('ShaderNodeTexWave', wave_type='BANDS', bands_direction='Z'); wave.inputs['Scale'].default_value = 5; wave.inputs['Distortion'].default_value = 4
T.link(T.tc.outputs['Object'], wave.inputs['Vector'])
c_ = T.mix(T.mr(wave.outputs['Fac'], 0.2, 0.9, 0.0, 0.4), T.mix(1.0, ec, (0.85, 0.72, 0.58), 'MULTIPLY'), (0.2, 0.16, 0.12))
T.link(c_, T.bsdf.inputs['Base Color']); T.link(en_, T.bsdf.inputs['Normal'])
wat = bpy.data.materials.new('agua-canto'); T = NT(wat)
c_ = T.mix(T.mr(T.sep(T.tc.outputs['Object'], 'Z'), -SLAB, 0.0), (0.02, 0.07, 0.15), (0.08, 0.32, 0.46)); T.link(c_, T.bsdf.inputs['Base Color'])
fm.materials.append(earth); fm.materials.append(wat); fm.polygons.foreach_set('material_index', np.array(fm_, np.int32))
sc.collection.objects.link(bpy.data.objects.new('canto', fm))
pm = bpy.data.meshes.new('piso'); pm.from_pydata([(-60, -60, -SLAB - 0.01), (60, -60, -SLAB - 0.01), (60, 60, -SLAB - 0.01), (-60, 60, -SLAB - 0.01)], [], [(0, 1, 2, 3)])
piso = bpy.data.objects.new('piso', pm); sc.collection.objects.link(piso); piso.is_shadow_catcher = True
for lc in bpy.context.view_layer.layer_collection.children:
    if lc.collection == mods: lc.exclude = True

TILT = math.radians(float(arg('--inclinacion', 45)))
C_, S_ = math.cos(TILT), math.sin(TILT)
zmax = max(float(zfield.max()), float((mz + mh_ / 100).max()), max(v[2] for v in B.v))
top_v = WY / 2 * C_ + zmax * S_ + 0.1; bot_v = -WY / 2 * C_ - SLAB * S_ - 0.3; cv = (top_v + bot_v) / 2
up = np.array([0, C_, S_]); dirv = np.array([0, S_, -C_])
cam_d = bpy.data.cameras.new('cam'); cam_d.type = 'ORTHO'; cam_d.ortho_scale = WX; cam_d.sensor_fit = 'HORIZONTAL'; cam_d.clip_end = 300
cam = bpy.data.objects.new('cam', cam_d); cam.location = tuple(cv * up - 80 * dirv); cam.rotation_euler = (TILT, 0, 0)
sc.collection.objects.link(cam); sc.camera = cam
RX = int(MW * RS); RY = int(round((top_v - bot_v) * 100 * RS))
proj = {'W': MW, 'H': round((top_v - bot_v) * 100, 2), 'C': round(C_, 5), 'OY': round(100 * top_v - (MH / 2) * C_, 3), 'ZK': round(100 * S_, 4)}
zs = blur(np.maximum(zfield, 0), 6); step = 10
gxs = np.arange(0, MW + 0.1, step); gys = np.arange(0, MH + 0.1, step)
zg = sample(zs, gxs[None, :].repeat(len(gys), 0), gys[:, None].repeat(len(gxs), 1))
zq = np.clip(np.round(zg / max(zg.max(), 1e-6) * 255), 0, 255).astype(np.uint8)
proj.update({'step': step, 'zw': len(gxs), 'zh': len(gys), 'zmax': round(float(zg.max()), 5), 'z': base64.b64encode(zq.tobytes()).decode()})
TILES = arg('--teselas', '6x3')
proj['tiles'] = {'cols': int(TILES.split('x')[0]), 'rows': int(TILES.split('x')[1]), 'src': 'css/images/mapa/tablero-{r}-{c}.webp'}
RJS = arg('--proyeccion')
if RJS:
    with open(RJS, 'w', encoding='utf-8') as fh:
        fh.write('/* Generado por tools/map/tablero.py: proyección de la cámara del tablero, alturas del terreno y teselas de la imagen. No editar a mano. */\n')
        fh.write('(function (root) {\n  const P = ' + json.dumps(proj) + ';\n  root.WM_RELIEF = P;\n'
                 "  if (typeof module !== 'undefined' && module.exports) module.exports = P;\n})(typeof window !== 'undefined' ? window : globalThis);\n")
    log(f'proyección → {RJS}')

sun_d = bpy.data.lights.new('sol', 'SUN'); sun_d.energy = float(arg('--sol', 5.2)); sun_d.angle = math.radians(2.5); sun_d.color = (1.0, 0.95, 0.85)
sun = bpy.data.objects.new('sol', sun_d); sun.rotation_euler = (math.radians(52), 0, math.radians(205)); sc.collection.objects.link(sun)
world = bpy.data.worlds.new('mundo'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.55, 0.68, 0.9, 1); bg.inputs['Strength'].default_value = 1.0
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
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6
sc.render.film_transparent = True
sc.view_settings.exposure = float(arg('--exposicion', 0.35))
sc.render.resolution_x = RX; sc.render.resolution_y = RY; sc.render.resolution_percentage = 100
try: sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = arg('--look', 'AgX - Punchy')
except Exception as e: log(f'sin AgX: {e}')
REC_ = arg('--recorte')
if REC_:
    x0, y0, x1, y1 = map(float, REC_.split(','))
    sc.render.use_border = True; sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_min_y, sc.render.border_max_x, sc.render.border_max_y = x0, y0, x1, y1
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '8'
sc.render.filepath = OUT
log(f'render {RX}×{RY}…')
bpy.ops.render.render(write_still=True)
log(f'listo → {OUT}')
