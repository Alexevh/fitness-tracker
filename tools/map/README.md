# Relieve del mapa del Viaje

`css/images/mapa/tierra-media.webp` es el fondo del mapa de la sección Viaje: un relieve renderizado en Blender.
Los rótulos, la ruta, la brújula y el marco siguen siendo SVG ([js/walkmap.js](../../js/walkmap.js)), y el dibujo
vectorial original queda debajo como respaldo mientras la imagen carga o si falla.

## Origen y licencia

Todo es propio y procedural. El relieve sale de la misma geografía del dibujo de `walkmap.js` (costa, ríos, lagos,
cordilleras, bosques, Mordor), que ubica los lugares por su posición relativa sin calcar mapas publicados.
Las alturas y los colores se generan con ruido en numpy. No se usa ningún mapa, textura ni modelo externo.

## Regenerar

Hace falta Blender 4.5 (se usó el portable en `C:/Users/Equipo/tools/blender-4.5`), Node y Python con Pillow.
Desde la raíz del repo:

```sh
node tools/map/exportar-geo.js tools/map/geo.json
blender -b --factory-startup -P tools/map/relieve.py -- --geo tools/map/geo.json --out <tmp>/relieve.png
python tools/map/empaquetar.py <tmp>/relieve.png css/images/mapa/tierra-media.webp --ancho 3200 --calidad 80
```

- El render completo (3200 × 2200, 64 muestras) tarda unos 4 minutos con una RTX 3060 (Cycles con OptiX).
- `--rapido` hace una prueba a 1600 × 1100 con 16 muestras, en menos de un minuto.
- `--diagnostico` guarda los campos intermedios (tierra, ríos, montañas, bosques…) en escala de grises y termina sin renderizar.
- `--exag` cambia la exageración vertical del relieve (por defecto 0.55).

Si cambiás la geografía en `walkmap.js` (por ejemplo, un río o una cordillera), volvé a correr los tres pasos para que
el relieve coincida con los rótulos y las rutas.

## Archivos

- `exportar-geo.js`: vuelca `WM.GEO` y los trazados exactos del SVG (costa, ríos, lagos) a `geo.json`.
- `relieve.py`: arma el mapa de alturas y los colores, construye la malla y renderiza con luz del noroeste.
- `empaquetar.py`: tono levemente cálido, viñeta suave y conversión a WebP.
