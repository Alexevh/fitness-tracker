"""Convierte el render de Blender en la imagen de fondo del mapa (WebP), con un tono levemente envejecido.

Uso: python tools/map/empaquetar.py <render.png> css/images/mapa/tierra-media.webp [--ancho 2400] [--calidad 80]
Requiere Pillow.
"""
import os
import sys

from PIL import Image, ImageChops, ImageEnhance

args = sys.argv[1:]
def opt(name, default):
    return type(default)(args[args.index(name) + 1]) if name in args else default
src, dst = args[0], args[1]
ancho = opt('--ancho', 2400)
calidad = opt('--calidad', 80)

src_im = Image.open(src)
alpha = src_im.getchannel('A') if 'A' in src_im.getbands() else None   # el render inclinado trae fondo transparente
im = src_im.convert('RGB')
w, h = im.size
# Mapa plano: un poco menos saturado y apenas cálido, para que combine con los rótulos de carta antigua.
if alpha is None:
    im = ImageEnhance.Color(im).enhance(0.9)
    im = ImageChops.multiply(im, Image.new('RGB', im.size, (255, 244, 222)))
    # Viñeta suave en los bordes (solo en el mapa plano; el inclinado ya tiene bordes propios).
    g = Image.radial_gradient('L').resize((w, h), Image.BICUBIC)          # 0 en el centro, 255 en las esquinas
    g = g.point(lambda v: 255 - int(max(0, v - 150) * 0.55))
    im = ImageChops.multiply(im, Image.merge('RGB', (g, g, g)))
else:
    # Maqueta inclinada, estilo videojuego: colores un poco más vivos y algo de contraste.
    im = ImageEnhance.Color(im).enhance(1.12)
    im = ImageEnhance.Contrast(im).enhance(1.06)
    im.putalpha(alpha)
if ancho and ancho != w:
    im = im.resize((ancho, round(h * ancho / w)), Image.LANCZOS)
os.makedirs(os.path.dirname(dst) or '.', exist_ok=True)
im.save(dst, 'WEBP', quality=calidad, method=6)
print(f'{dst}: {im.size[0]}×{im.size[1]}, {os.path.getsize(dst) // 1024} KB')
