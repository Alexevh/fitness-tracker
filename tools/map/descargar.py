"""Descarga de Poly Haven (https://polyhaven.com, licencia CC0) las texturas y modelos que usa tools/map/tablero.py.

Los archivos quedan en tools/map/recursos/ (no se suben al repositorio; ver .gitignore). Cada recurso se anota en
tools/map/recursos/LICENCIAS.txt con su autor, su página y la licencia que declara la API de Poly Haven.

Uso (desde la raíz del repo): python tools/map/descargar.py
"""
import json
import os
import sys
import urllib.request

DST = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'recursos')
UA = {'User-Agent': 'avance-map-builder/1.0'}

# Texturas (2k, JPG): color, normal (OpenGL), rugosidad.
TEXTURAS = [
    'aerial_grass_rock', 'sparse_grass', 'forest_ground_04', 'dirt_aerial_02', 'aerial_beach_01', 'aerial_rocks_02',
    'rock_face_03', 'snow_field_aerial', 'burned_ground_01', 'dark_rock', 'farm_soil', 'withered_grass', 'aerial_mud_1',
    'castle_brick_02_white', 'white_sandstone_bricks', 'rough_plaster_brick', 'medieval_red_brick', 'stone_wall',
    'clay_roof_tiles', 'roof_slates_02', 'thatch_roof_angled', 'red_slate_roof_tiles_01', 'weathered_planks', 'dark_planks',
]
MAPAS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'Rough': 'rough'}
# Modelos (glTF 1k).
MODELOS = ['fir_sapling', 'island_tree_02', 'shrub_02', 'shrub_04', 'rock_moss_set_01', 'boulder_01', 'rock_07', 'tree_stump_01']

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r: return r.read()
def api(path): return json.loads(get('https://api.polyhaven.com/' + path))
def save(url, path):
    if os.path.exists(path): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path, 'wb') as fh: fh.write(data)

lic = []
for t in TEXTURAS:
    files = api(f'files/{t}'); info = api(f'info/{t}')
    for k, short in MAPAS.items():
        save(files[k]['2k']['jpg']['url'], os.path.join(DST, 'texturas', t, f'{short}.jpg'))
    lic.append((t, info))
    print('textura', t, flush=True)
for m in MODELOS:
    files = api(f'files/{m}'); info = api(f'info/{m}')
    g = files['gltf']['1k']['gltf']; base = os.path.join(DST, 'modelos', m)
    save(g['url'], os.path.join(base, os.path.basename(g['url'])))
    for rel, f in g.get('include', {}).items(): save(f['url'], os.path.join(base, rel))
    lic.append((m, info))
    print('modelo', m, flush=True)
with open(os.path.join(DST, 'LICENCIAS.txt'), 'w', encoding='utf-8') as fh:
    fh.write('Recursos de Poly Haven (https://polyhaven.com/license): todos con licencia CC0 1.0 (dominio público).\n\n')
    for k, info in lic:
        fh.write(f"{k}: {info.get('name')} · autores: {', '.join(info.get('authors', {}).keys())} · https://polyhaven.com/a/{k}\n")
print('listo:', DST)
