"""Convierte el render del tablero (tools/map/tablero.py) en las teselas WebP del mapa del Viaje.

Uso: python tools/map/empaquetar.py <render.png> css/images/mapa [--teselas 6x3] [--calidad 78]
Escribe tablero-<fila>-<columna>.webp; la grilla tiene que coincidir con la que anotó tablero.py en js/walkrelief.js.
Requiere Pillow.
"""
import os
import sys

from PIL import Image, ImageEnhance

args = sys.argv[1:]
def opt(name, default): return type(default)(args[args.index(name) + 1]) if name in args else default
src, dst = args[0], args[1]
cols, rows = map(int, opt('--teselas', '6x3').split('x'))
calidad = opt('--calidad', 78)

src_im = Image.open(src).convert('RGBA')
alpha = src_im.getchannel('A')
im = src_im.convert('RGB')
im = ImageEnhance.Color(im).enhance(1.1)       # estilo juego: colores un poco más vivos
im = ImageEnhance.Contrast(im).enhance(1.05)
im.putalpha(alpha)
w, h = im.size
os.makedirs(dst, exist_ok=True)
total = 0
for r in range(rows):
    for c in range(cols):
        box = (round(c * w / cols), round(r * h / rows), round((c + 1) * w / cols), round((r + 1) * h / rows))
        path = os.path.join(dst, f'tablero-{r}-{c}.webp')
        im.crop(box).save(path, 'WEBP', quality=calidad, method=6)
        total += os.path.getsize(path)
print(f'{cols}x{rows} teselas de {w // cols}x{h // rows} en {dst}: {total // 1024} KB en total')
