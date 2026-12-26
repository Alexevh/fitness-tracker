# Tablero del mapa del Viaje

El mapa de la sección Viaje es un tablero isométrico de la Tierra Media, al estilo de los mapas de los juegos de estrategia.
Se renderiza en Blender (Cycles) con una cámara ortográfica inclinada 45° y se publica en teselas WebP
(`css/images/mapa/tablero-<fila>-<columna>.webp`). El tablero mide 4800 × 3300 unidades. A la escala normal, una casa
ocupa unos 50 px y un castillo entre 150 y 250 px. La app abre el mapa centrado en la ruta del mes y se recorre con zoom
y arrastre.

El tablero incluye:

- Mesetas con acantilados de roca y rampas donde pasan los caminos.
- Cordilleras de agujas de roca con nieve; las de Mordor son oscuras.
- Ríos que bajan en cascadas, lagos y un mar con espuma.
- Bosques, árboles sueltos, arbustos y rocas.
- Caminos de tierra a lo largo de las rutas, con puentes, y cultivos con cercas alrededor de los pueblos.
- Mordor con grietas de lava y el Monte del Destino.
- Un edificio o pueblo en cada lugar: Minas Tirith, Edoras, Isengard, Barad-dûr, Rivendel, la Comarca, Bree, la Ciudad del Lago y otros.

Rótulos, ruta, paradas y brújula son SVG ([js/walkmap.js](../../js/walkmap.js)). [js/walkrelief.js](../../js/walkrelief.js),
que escribe el render, trae la proyección de la cámara, una grilla de alturas y la grilla de teselas. Un punto del mapa
`(x, y)` se ve en `(x, y·C + OY − z·ZK)`, así rótulos y rutas quedan sobre el terreno.

## Origen y licencia

- Texturas (pasto, tierra, roca, arena, nieve, ceniza, muros y tejados) y rocas escaneadas: [Poly Haven](https://polyhaven.com),
  con licencia CC0 1.0 (dominio público). `descargar.py` las baja a `tools/map/recursos/` y anota autor y página de cada una
  en `recursos/LICENCIAS.txt`. Esa carpeta no se sube al repositorio.
- Árboles, agujas de roca y edificios: modelados por código en `tablero.py`.
- Geografía: diseño propio del tablero, que ubica regiones y lugares por su posición relativa sin calcar mapas publicados.
  Las posiciones de los lugares están en `js/walk.js` y las rutas en `js/walkmap.js`.

## Regenerar

Hace falta Blender 4.5 (se usó el portable en `C:/Users/Equipo/tools/blender-4.5`), Node y Python con Pillow.
Desde la raíz del repo:

```sh
python tools/map/descargar.py
node tools/map/exportar-geo.js tools/map/geo.json
blender -b --factory-startup -P tools/map/tablero.py -- --out <tmp>/tablero.png --muestras 32 --proyeccion js/walkrelief.js
python tools/map/empaquetar.py <tmp>/tablero.png css/images/mapa --teselas 6x3
```

- Las teselas y `js/walkrelief.js` van siempre juntos: regeneralos en el mismo paso y comitealos juntos.
- El render completo (9600 px de ancho, 32 muestras con eliminación de ruido) tarda alrededor de una hora en una RTX 3060 con OptiX.
- `--rapido` hace una prueba a 0,8 px por unidad en unos 3 minutos. Si usás `--proyeccion`, apuntalo a otro archivo para no pisar el definitivo.
- `--recorte x0,y0,x1,y1` renderiza solo una parte, en fracciones con y desde abajo. Sirve para revisar detalles a resolución final.
- `--diagnostico` guarda campos intermedios (tierra, alturas, mesetas, bosques, caminos…) en escala de grises y termina sin renderizar.
- Otras opciones: `--render` (píxeles por unidad, por defecto 2), `--inclinacion` (por defecto 45°), `--arboles` (separación
  en el bosque), `--sol`, `--exposicion` y `--teselas` (grilla, por defecto `6x3`).

Si cambiás lugares o rutas, volvé a correr los pasos. El diseño del relieve (costa, ríos, cordilleras, mesetas, bosques)
está al principio de `tablero.py`, escrito sobre un tablero de 3200 × 2200 y estirado al tamaño de `geo.json`: las distancias crecen y los árboles, montañas y edificios conservan su tamaño.

## Archivos

- `descargar.py`: baja de Poly Haven las texturas y rocas CC0.
- `exportar-geo.js`: vuelca lugares y rutas a `geo.json`.
- `tablero.py`: arma relieve, máscaras, agua, montañas, vegetación (instanciada con nodos de geometría) y edificios, renderiza y escribe la proyección.
- `empaquetar.py`: realza un poco color y contraste y corta el render en teselas WebP.
