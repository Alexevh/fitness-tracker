/* Exporta la geografía del mapa de js/walkmap.js a JSON para generar el relieve en Blender.
   Uso (desde la raíz del repo): node tools/map/exportar-geo.js tools/map/geo.json
   Además de las constantes (WM.GEO), guarda los trazados exactos que dibuja el SVG
   (costa, ríos y lagos ya suavizados), para que el relieve coincida con rótulos y rutas. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
globalThis.U = require(path.join(root, 'js', 'utils.js'));
const W = require(path.join(root, 'js', 'walk.js'));
const WM = require(path.join(root, 'js', 'walkmap.js'));

const places = Object.entries(W.PLACES).map(([key, p]) => ({ key, ...p }));
const svg = WM.svg(places);
const paths = cls => [...svg.matchAll(new RegExp(`<path class="${cls}" d="([^"]+)"`, 'g'))].map(m => m[1]);
const out = {
  ...WM.GEO,
  svg: {
    coast: paths('coast')[0],
    rivers: [...paths('rv big').map(d => ({ w: 3, d })), ...paths('rv').map(d => ({ w: 1.9, d })), ...paths('rv thin').map(d => ({ w: 1.2, d }))],
    lakes: paths('lake'),
  },
  places: places.map(p => ({ key: p.key, x: p.x, y: p.y })),
};
const dst = process.argv[2] || path.join(__dirname, 'geo.json');
fs.writeFileSync(dst, JSON.stringify(out));
console.log(`geo → ${dst} (${out.svg.rivers.length} ríos, ${out.svg.lakes.length} lagos)`);
