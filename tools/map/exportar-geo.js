/* Exporta los lugares y las rutas del Viaje a JSON para generar el tablero en Blender (tools/map/tablero.py).
   Uso (desde la raíz del repo): node tools/map/exportar-geo.js tools/map/geo.json */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
globalThis.U = require(path.join(root, 'js', 'utils.js'));
const W = require(path.join(root, 'js', 'walk.js'));
const WM = require(path.join(root, 'js', 'walkmap.js'));

const out = {
  W: 4800, H: 3300,
  places: Object.entries(W.PLACES).map(([key, p]) => ({ key, name: p.name, x: p.x, y: p.y })),
  routes: WM.ROUTES,
};
const dst = process.argv[2] || path.join(__dirname, 'geo.json');
fs.writeFileSync(dst, JSON.stringify(out));
console.log(`geo → ${dst} (${out.places.length} lugares, ${Object.keys(out.routes).length} rutas)`);
