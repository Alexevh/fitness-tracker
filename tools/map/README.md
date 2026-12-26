# Relieve del mapa del Viaje

`css/images/mapa/tierra-media.webp` es el fondo del mapa de la sección Viaje: una maqueta en relieve con estilo de
videojuego, renderizada en Blender con una cámara ortográfica inclinada (40°). Tiene acantilados y playas, aguas
turquesa con espuma, picos facetados con nieve, pinos en 3D, el canto del bloque y su sombra, con fondo transparente.
Los rótulos, la ruta, las paradas y la brújula siguen siendo SVG ([js/walkmap.js](../../js/walkmap.js)), y el dibujo
vectorial original queda debajo como respaldo mientras la imagen carga o si falla.

Para que el SVG coincida con la imagen, el render también escribe [js/walkrelief.js](../../js/walkrelief.js): la proyección
de la cámara y una grilla de alturas del terreno. Un punto del dibujo `(x, y)` se ve en `(x, y·C + OY − z·ZK)`, así las
rutas suben por los pasos de montaña. Sin ese archivo el mapa se ve de arriba, como el dibujo original.

## Origen y licencia

Todo es propio y procedural. El relieve sale de la misma geografía del dibujo de `walkmap.js` (costa, ríos, lagos,
cordilleras, bosques, Mordor), que ubica los lugares por su posición relativa sin calcar mapas publicados.
Las alturas y los colores se generan con ruido en numpy. No se usa ningún mapa, textura ni modelo externo.

## Regenerar

Hace falta Blender 4.5 (se usó el portable en `C:/Users/Equipo/tools/blender-4.5`), Node y Python con Pillow.
Desde la raíz del repo:

```sh
node tools/map/exportar-geo.js tools/map/geo.json
blender -b --factory-startup -P tools/map/relieve.py -- --geo tools/map/geo.json --out <tmp>/relieve.png --picos 1.15 --proyeccion js/walkrelief.js
python tools/map/empaquetar.py <tmp>/relieve.png css/images/mapa/tierra-media.webp --ancho 3200 --calidad 80
```

- La imagen y `js/walkrelief.js` van siempre juntos: regeneralos en el mismo paso y comitealos juntos.
- El render completo (3200 × 1974, 64 muestras) tarda unos 3 minutos con una RTX 3060 (Cycles con OptiX).
- `--rapido` hace una prueba a mitad de resolución con 16 muestras, en menos de un minuto (con `--proyeccion` apuntá a otro archivo para no pisar el definitivo).
- `--diagnostico` guarda los campos intermedios (tierra, ríos, montañas, bosques…) en escala de grises y termina sin renderizar.
- `--exag` cambia la exageración vertical del relieve (por defecto 0.85), `--inclinacion` el ángulo de la cámara
  (por defecto 40°), `--canto` el grosor del bloque, `--arboles` la separación entre árboles, `--picos` el tamaño de
  las montañas 3D y `--sol` la intensidad del sol. El render publicado usa `--picos 1.15`.

Si cambiás la geografía en `walkmap.js` (por ejemplo, un río o una cordillera), volvé a correr los tres pasos para que
el relieve coincida con los rótulos y las rutas.

## Archivos

- `exportar-geo.js`: vuelca `WM.GEO` y los trazados exactos del SVG (costa, ríos, lagos) a `geo.json`.
- `relieve.py`: arma el mapa de alturas y los colores, construye el terreno, los árboles, los picos y el canto,
  renderiza con luz del noroeste y escribe la proyección.
- `empaquetar.py`: realza un poco color y contraste y convierte a WebP (conserva la transparencia).
