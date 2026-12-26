/* Mapa de la Tierra Media, dibujado por código como una carta antigua (SVG).
   Es un dibujo propio: ubica regiones y lugares según su geografía relativa, sin copiar mapas publicados.
   Encima del dibujo va un relieve generado en Blender con la misma geografía (WM.BG); rótulos y rutas siguen en SVG.
   También contiene las ilustraciones de cada parada del viaje. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const WM = {};
  /** Relieve renderizado en Blender a partir de esta misma geografía (tools/map). Mientras no carga se ve el dibujo vectorial. */
  WM.BG = 'css/images/mapa/tierra-media.webp';
  const f1 = n => Math.round(n * 10) / 10;

  // ---------------------------------------------------------------- Proyección
  // El relieve se ve con una cámara inclinada (vista de maqueta). js/walkrelief.js, generado junto con la imagen,
  // trae la proyección y una grilla de alturas: un punto del dibujo (x, y) cae en pantalla en (x, y·C + OY − z·ZK).
  // Sin ese archivo el mapa se ve de arriba, como el dibujo original.
  const RL = root.WM_RELIEF || (typeof require !== 'undefined' ? (() => { try { return require('./walkrelief.js'); } catch (e) { return null; } })() : null);
  WM.RELIEF = !!RL;
  WM.W = 1600; WM.H = RL ? RL.H : 1100;
  const ZG = RL ? Uint8Array.from(atob(RL.z), ch => ch.charCodeAt(0)) : null;
  function zAt(x, y) {
    const gx = Math.max(0, Math.min(RL.zw - 1.001, x / RL.step)), gy = Math.max(0, Math.min(RL.zh - 1.001, y / RL.step));
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0, at = (i, j) => ZG[j * RL.zw + i];
    const v = at(x0, y0) * (1 - fx) * (1 - fy) + at(x0 + 1, y0) * fx * (1 - fy) + at(x0, y0 + 1) * (1 - fx) * fy + at(x0 + 1, y0 + 1) * fx * fy;
    return v / 255 * RL.zmax;
  }
  /** Punto del dibujo → punto en pantalla (coordenadas del SVG). */
  WM.pt = (x, y) => RL ? { x: f1(x), y: f1(y * RL.C + RL.OY - zAt(x, y) * RL.ZK) } : { x, y };
  /** Ángulo de un rótulo girado, tal como se ve con la inclinación. */
  const tiltRot = deg => RL ? f1(Math.atan2(Math.sin(deg * Math.PI / 180) * RL.C, Math.cos(deg * Math.PI / 180)) * 180 / Math.PI) : deg;

  // ---------------------------------------------------------------- Geometría
  /** Curva suave (Catmull-Rom → Bézier) que pasa por los puntos. */
  function smooth(pts, closed) {
    const n = pts.length, P = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
    let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
    }
    return d + (closed ? 'Z' : '');
  }
  /** Agrega irregularidad de dibujo a mano: subdivide cada tramo y lo desplaza un poco. */
  function rough(pts, rnd, amp, parts = 3) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      out.push(pts[i]);
      for (let k = 1; k < parts; k++) {
        const t = k / parts, o = (rnd() - 0.5) * 2 * amp;
        out.push([x1 + dx * t - dy / len * o, y1 + dy * t + dx / len * o]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  /** Puntos cada `step` unidades a lo largo de una poligonal. */
  function along(pts, step) {
    const out = [];
    let carry = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], len = Math.hypot(x2 - x1, y2 - y1);
      let d = carry;
      while (d <= len) { const t = d / len; out.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, nx: -(y2 - y1) / len, ny: (x2 - x1) / len }); d += step; }
      carry = d - len;
    }
    return out;
  }
  function inPoly(x, y, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  // ---------------------------------------------------------------- Dibujos
  function mountain(x, y, h, w, snow) {
    const px = x - w * 0.08, py = y - h;
    let s = `<path class="mt" d="M${f1(x - w)} ${f1(y)}Q${f1(x - w * 0.55)} ${f1(y - h * 0.45)} ${f1(px)} ${f1(py)}Q${f1(x + w * 0.4)} ${f1(y - h * 0.55)} ${f1(x + w)} ${f1(y)}Z"/>`;
    s += `<path class="mt-sh" d="M${f1(px)} ${f1(py)}Q${f1(x + w * 0.4)} ${f1(y - h * 0.55)} ${f1(x + w)} ${f1(y)}L${f1(x + w * 0.05)} ${f1(y)}Q${f1(x + w * 0.02)} ${f1(y - h * 0.5)} ${f1(px)} ${f1(py)}Z"/>`;
    if (snow) s += `<path class="mt-snow" d="M${f1(px - w * 0.3)} ${f1(py + h * 0.3)}L${f1(px)} ${f1(py)}L${f1(px + w * 0.32)} ${f1(py + h * 0.28)}L${f1(px + w * 0.1)} ${f1(py + h * 0.22)}L${f1(px - w * 0.08)} ${f1(py + h * 0.32)}Z"/>`;
    return { y, s };
  }
  /** Cordillera: picos a lo largo de una línea, en una o dos filas, ordenados para que los de adelante tapen a los de atrás. */
  function range(pts, rnd, o = {}) {
    const { step = 15, hMin = 18, hMax = 32, rows = 1, spread = 10, snow = 0 } = o;
    const out = [];
    for (let r = 0; r < rows; r++) {
      const off = rows === 1 ? 0 : (r / (rows - 1) - 0.5) * 2 * spread;
      for (const p of along(pts, step)) {
        const h = hMin + rnd() * (hMax - hMin), j = (rnd() - 0.5) * 6;
        out.push(mountain(p.x + p.nx * (off + j) + (r % 2) * step * 0.5 * -p.ny, p.y + p.ny * (off + j), h, h * (0.62 + rnd() * 0.18), rnd() < snow));
      }
    }
    return out;
  }
  function hills(pts, rnd, step = 16) {
    return along(pts, step).map(p => {
      const w = 9 + rnd() * 5, x = p.x + (rnd() - 0.5) * 8, y = p.y + (rnd() - 0.5) * 8;
      return { y, s: `<path class="hill" d="M${f1(x - w)} ${f1(y)}Q${f1(x)} ${f1(y - w * 1.1)} ${f1(x + w)} ${f1(y)}M${f1(x - w * 0.2)} ${f1(y - w * 0.55)}q${f1(w * 0.5)} ${f1(w * 0.1)} ${f1(w * 0.7)} ${f1(w * 0.5)}"/>` };
    });
  }
  /** Bosque: árboles repartidos dentro de un polígono. */
  function forest(poly, rnd, step = 13, rMin = 4.5, rMax = 6.5) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const out = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step * 0.8) {
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
        const px = x + (rnd() - 0.5) * step * 0.8 + ((y / step) % 2) * step * 0.4, py = y + (rnd() - 0.5) * step * 0.6;
        if (!inPoly(px, py, poly)) continue;
        const r = rMin + rnd() * (rMax - rMin);
        out.push({ y: py, s: `<path class="tr" d="M${f1(px)} ${f1(py + r * 1.6)}V${f1(py + r * 0.4)}"/><circle class="tr" cx="${f1(px)}" cy="${f1(py)}" r="${f1(r)}"/>` });
      }
    }
    return out;
  }
  /** Rótulo en coordenadas de pantalla. */
  const text = (x, y, t, cls, o = {}) =>
    `<text class="${cls}" x="${x}" y="${y}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${U.esc(t)}</text>`;
  /** Rótulo ubicado en un punto del dibujo. */
  const label = (x, y, txt, cls, o = {}) => { const q = WM.pt(x, y); return text(q.x, q.y, txt, cls, o.rot ? { ...o, rot: tiltRot(o.rot) } : o); };
  const dot = (x, y) => { const q = WM.pt(x, y); return `<circle class="pl" cx="${q.x}" cy="${q.y}" r="4"/>`; };
  const tower = (x, y, s = 1) => `<path class="tw" d="M${x - 5 * s} ${y}L${x - 3.5 * s} ${y - 20 * s}L${x - 6 * s} ${y - 22 * s}L${x - 6 * s} ${y - 27 * s}L${x - 3 * s} ${y - 27 * s}L${x - 3 * s} ${y - 24 * s}L${x - 1 * s} ${y - 24 * s}L${x - 1 * s} ${y - 27 * s}L${x + 1 * s} ${y - 27 * s}L${x + 1 * s} ${y - 24 * s}L${x + 3 * s} ${y - 24 * s}L${x + 3 * s} ${y - 27 * s}L${x + 6 * s} ${y - 27 * s}L${x + 6 * s} ${y - 22 * s}L${x + 3.5 * s} ${y - 20 * s}L${x + 5 * s} ${y}Z"/>`;

  function compass(cx, cy, r) {
    let s = `<g class="compass"><circle cx="${cx}" cy="${cy}" r="${r}" class="c-ring"/><circle cx="${cx}" cy="${cy}" r="${r * 0.86}" class="c-ring thin"/>`;
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8, long = i % 4 === 0, mid = i % 2 === 0;
      const L = long ? r * 1.15 : mid ? r * 0.7 : r * 0.5, wd = long ? r * 0.16 : r * 0.1;
      const tip = [cx + Math.sin(a) * L, cy - Math.cos(a) * L];
      const l = [cx + Math.sin(a - Math.PI / 2) * wd, cy - Math.cos(a - Math.PI / 2) * wd];
      const rr = [cx + Math.sin(a + Math.PI / 2) * wd, cy - Math.cos(a + Math.PI / 2) * wd];
      s += `<path class="c-pt a" d="M${f1(cx)} ${f1(cy)}L${f1(tip[0])} ${f1(tip[1])}L${f1(l[0])} ${f1(l[1])}Z"/><path class="c-pt b" d="M${f1(cx)} ${f1(cy)}L${f1(tip[0])} ${f1(tip[1])}L${f1(rr[0])} ${f1(rr[1])}Z"/>`;
    }
    return s + `<circle cx="${cx}" cy="${cy}" r="${r * 0.08}" class="c-hub"/><text class="lb-compass" x="${cx}" y="${cy - r * 1.28}" text-anchor="middle">N</text></g>`;
  }

  // ---------------------------------------------------------------- Geografía (coordenadas del dibujo, 1600 × 1100)
  const COAST = [[175, 0], [190, 70], [168, 140], [195, 210], [220, 275], [262, 305], [305, 318], [330, 330], [300, 342], [255, 350], [214, 365], [190, 420],
    [200, 480], [214, 540], [232, 610], [250, 680], [276, 750], [310, 805], [360, 855], [430, 885], [500, 905], [570, 930], [640, 965], [700, 995], [760, 1010],
    [830, 1012], [890, 992], [950, 965], [1010, 980], [1060, 1025], [1100, 1070], [1130, 1100]];
  const RIVERS = [
    { cls: 'rv big', pts: [[1085, 30], [1070, 150], [1078, 270], [1066, 390], [1072, 470], [1090, 560], [1110, 640], [1125, 700], [1140, 760], [1158, 812], [1150, 870], [1120, 930], [1090, 985], [1060, 1025]] }, // Anduin
    { cls: 'rv', pts: [[400, 222], [420, 330], [432, 420], [440, 500], [420, 600], [380, 700], [300, 800]] }, // Brandivino
    { cls: 'rv', pts: [[880, 330], [840, 420], [780, 500], [700, 580], [600, 660], [500, 740], [430, 820], [372, 860]] }, // Fontegrís
    { cls: 'rv', pts: [[868, 705], [820, 745], [760, 790], [690, 830], [620, 880], [575, 930]] }, // Isen
    { cls: 'rv', pts: [[935, 700], [985, 740], [1050, 770], [1110, 792], [1150, 802]] }, // Entaguas
    { cls: 'rv thin', pts: [[930, 318], [905, 345], [888, 372], [860, 380]] }, // Bruinen
  ];
  const FORESTS = [
    [[1110, 90], [1240, 70], [1350, 95], [1372, 200], [1345, 330], [1320, 450], [1230, 482], [1140, 462], [1115, 340], [1120, 200]], // Bosque Negro
    [[975, 490], [1030, 478], [1062, 505], [1056, 560], [1010, 576], [975, 550]], // Lothlórien
    [[895, 625], [945, 612], [975, 645], [965, 695], [920, 708], [893, 685]], // Fangorn
    [[450, 420], [500, 410], [526, 440], [506, 482], [460, 486], [445, 455]], // Bosque Viejo
    [[575, 382], [612, 376], [622, 404], [590, 412]], // Bosque de Chet
    [[815, 338], [858, 332], [868, 362], [828, 372]], // Landas de los Trolls
    [[640, 900], [700, 890], [735, 920], [690, 940], [650, 930]], // bosques del sur de Gondor
  ];
  const GORGOROTH = [[1240, 700], [1400, 672], [1560, 672], [1585, 975], [1440, 990], [1270, 970], [1232, 830]];
  const RANGES = [
    { name: 'Ered Luin norte', pts: [[255, 40], [262, 120], [250, 200], [262, 268]], o: { hMin: 14, hMax: 24, step: 14 } },
    { name: 'Ered Luin sur', pts: [[232, 385], [240, 450], [226, 520]], o: { hMin: 14, hMax: 22, step: 14 } },
    { name: 'Montañas Nubladas', pts: [[965, 40], [958, 120], [948, 200], [940, 280], [930, 350], [925, 420], [912, 480], [900, 540], [890, 600], [878, 660], [870, 690]],
      o: { rows: 2, spread: 9, hMin: 20, hMax: 36, step: 15, snow: 0.35 } },
    { name: 'Montañas Grises', pts: [[1120, 40], [1200, 34], [1290, 42]], o: { hMin: 14, hMax: 22, step: 15 } },
    { name: 'Montañas Blancas', pts: [[720, 895], [780, 885], [840, 870], [900, 857], [960, 849], [1020, 842], [1075, 845]], o: { rows: 2, spread: 7, hMin: 18, hMax: 32, step: 15, snow: 0.25 } },
    { name: 'Ered Lithui', pts: [[1250, 690], [1320, 675], [1400, 665], [1480, 660], [1565, 668]], o: { hMin: 18, hMax: 30, step: 14 } },
    { name: 'Ephel Dúath', pts: [[1240, 700], [1232, 760], [1222, 820], [1230, 880], [1250, 940], [1270, 975]], o: { hMin: 20, hMax: 34, step: 14 } },
    { name: 'sur de Mordor', pts: [[1270, 975], [1350, 990], [1440, 995], [1530, 985], [1590, 975]], o: { hMin: 16, hMax: 26, step: 14 } },
  ];
  const HILLS = [
    { name: 'Colinas del Viento', pts: [[688, 345], [696, 380], [690, 420], [700, 452]], step: 15 },
    { name: 'Colinas del Norte', pts: [[560, 320], [610, 300], [660, 296]], step: 18 },
    { name: 'Emyn Muil', pts: [[1128, 650], [1160, 660], [1180, 690], [1150, 705]], step: 13 },
    { name: 'colinas de la Comarca', pts: [[300, 440], [340, 455], [380, 445]], step: 20 },
  ];
  const EXTRA_RIVERS = [[[1400, 92], [1404, 108], [1406, 122]], [[1416, 198], [1430, 240], [1446, 290], [1470, 340]]];
  const LAKES = [[[372, 206], [392, 200], [414, 204], [418, 216], [398, 222], [376, 218]], [[1404, 120], [1416, 124], [1424, 158], [1422, 194], [1411, 200], [1403, 170]]];
  /** Geografía del dibujo, también usada para generar el relieve en Blender (tools/map). */
  WM.GEO = { W: 1600, H: 1100, COAST, RIVERS, FORESTS, GORGOROTH, RANGES, HILLS, EXTRA_RIVERS, LAKES,
    PEAKS: [{ name: 'Erebor', x: 1400, y: 78, h: 44 }, { name: 'Monte del Destino', x: 1360, y: 822, h: 52 }], MARSH: { x: 1180, y: 615, w: 50, h: 40 } };

  /** Rutas: puntos por los que pasa cada una; el tercer valor marca una parada (clave de W.PLACES). */
  WM.ROUTES = {
    ring: [[330, 400, 'hobbiton'], [400, 418], [470, 428], [520, 420], [560, 420, 'bree'], [630, 405], [700, 400, 'amonsul'], [780, 393], [850, 385], [900, 370, 'rivendell'],
      [904, 410], [915, 460, 'caradhras'], [898, 486], [882, 505, 'moria'], [935, 503], [975, 512], [1010, 525, 'lorien'], [1045, 585], [1035, 655], [995, 725],
      [955, 790, 'edoras'], [1015, 808], [1060, 815], [1105, 815, 'minastirith'], [1160, 806], [1205, 812], [1235, 815, 'cirithungol'], [1290, 832], [1360, 820, 'doom']],
    erebor: [[330, 400, 'hobbiton'], [400, 418], [470, 428], [520, 420], [560, 420, 'bree'], [630, 402], [705, 385], [780, 362], [840, 352, 'trolls'], [875, 360], [900, 370, 'rivendell'],
      [922, 322], [938, 282], [948, 255, 'highpass'], [992, 240], [1035, 238], [1072, 235, 'carrock'], [1100, 262, 'beorn'], [1125, 252], [1180, 236], [1240, 228, 'elfpath'],
      [1320, 214], [1380, 196], [1414, 164, 'laketown'], [1410, 128], [1400, 88, 'erebor']],
    north: [[330, 400, 'hobbiton'], [400, 418], [470, 428], [520, 420], [560, 420, 'bree'], [568, 360], [560, 300, 'fornost'], [500, 262], [440, 238], [400, 224, 'annuminas']],
    west: [[330, 400, 'hobbiton'], [312, 418], [292, 430, 'michel'], [272, 410], [262, 376, 'towers'], [272, 345], [292, 322, 'havens']],
    oldforest: [[330, 400, 'hobbiton'], [370, 408], [412, 404], [452, 398, 'buckland'], [470, 420], [480, 440], [490, 455, 'bombadil'], [505, 472], [528, 492, 'barrows']],
    rohan: [[330, 400, 'hobbiton'], [400, 418], [470, 428], [520, 420], [560, 420, 'bree'], [590, 480], [622, 555], [650, 620, 'tharbad'], [720, 668], [790, 726],
      [845, 784, 'helm'], [872, 742], [870, 706, 'isengard'], [882, 688], [898, 672, 'fangorn']],
  };
  // Rutas que siguen el camino del Anillo hasta Lothlórien o Minas Tirith y después se separan.
  const ringTo = key => WM.ROUTES.ring.slice(0, WM.ROUTES.ring.findIndex(p => p[2] === key) + 1);
  WM.ROUTES.river = [...ringTo('lorien'), [1060, 560], [1095, 610], [1115, 660], [1125, 700, 'rauros'], [1160, 680], [1190, 650], [1210, 620, 'cienagas'],
    [1230, 660], [1244, 700, 'morannon'], [1300, 722], [1385, 736], [1470, 740, 'baraddur']];
  WM.ROUTES.osgiliath = [...ringTo('lorien'), [1060, 560], [1095, 610], [1115, 660], [1125, 700, 'rauros'], [1138, 752], [1157, 808, 'osgiliath']];
  WM.ROUTES.dolguldur = [...ringTo('lorien'), [1045, 500], [1075, 474], [1125, 448], [1180, 428, 'dolguldur']];
  WM.ROUTES.gondor = [...ringTo('minastirith'), [1122, 870], [1112, 945, 'pelargir'], [1040, 950], [960, 948], [890, 975], [838, 996, 'dolamroth']];
  /** Un trazado por tramo entre paradas consecutivas de una ruta, hasta el destino (para dibujar el avance tramo por tramo). */
  WM.segments = (route = 'ring', dest) => {
    const R = WM.ROUTES[route];
    let idx = R.map((p, i) => p[2] ? i : -1).filter(i => i >= 0);
    if (dest) idx = idx.slice(0, idx.findIndex(i => R[i][2] === dest) + 1);
    const pts = R.map(p => [p[0], p[1]]), last = idx[idx.length - 1];
    // La curva del último tramo no se tuerce hacia los puntos que siguen al destino.
    const P = i => pts[Math.max(0, Math.min(last, i))];
    const out = [];
    for (let k = 0; k < idx.length - 1; k++) {
      const s0 = WM.pt(...pts[idx[k]]);
      let d = `M${s0.x} ${s0.y}`;
      for (let i = idx[k]; i < idx[k + 1]; i++) {
        const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        if (!RL) { d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${p2[0]} ${p2[1]}`; continue; }
        // Con relieve, la curva se muestrea y cada punto se proyecta sobre el terreno.
        const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 5));
        for (let j = 1; j <= n; j++) {
          const t = j / n, u = 1 - t, b = [0, 1].map(a => u * u * u * p1[a] + 3 * u * u * t * c1[a] + 3 * u * t * t * c2[a] + t * t * t * p2[a]);
          const q = WM.pt(b[0], b[1]); d += `L${q.x} ${q.y}`;
        }
      }
      out.push(d);
    }
    return out;
  };
  /** Rectángulo (en pantalla) que contiene la ruta hasta el destino. */
  WM.bbox = (route, dest) => {
    const R = WM.ROUTES[route], end = R.findIndex(p => p[2] === dest);
    const pts = R.slice(0, end + 1).map(p => WM.pt(p[0], p[1])), xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };

  /** Rótulos de las paradas: posición y alineación relativas al punto. */
  WM.STOP_LABELS = {
    hobbiton: [0, 30, 'middle'], bree: [0, 30, 'middle'], amonsul: [0, -26, 'middle'], rivendell: [16, 10, 'start'], caradhras: [24, 4, 'start'],
    moria: [-14, 10, 'end'], lorien: [58, -2, 'start'], edoras: [-14, -6, 'end'], minastirith: [-12, -18, 'end'], cirithungol: [-12, 40, 'end'], doom: [0, 42, 'middle'],
    trolls: [-6, -24, 'end'], highpass: [-16, -4, 'end'], carrock: [4, -20, 'middle'], beorn: [6, 30, 'middle'], elfpath: [0, -16, 'middle'],
    laketown: [-16, 10, 'end'], erebor: [-26, 0, 'end'], buckland: [12, -6, 'start'], bombadil: [-10, 32, 'end'],
    barrows: [12, 6, 'start'], tharbad: [14, 6, 'start'], helm: [-8, 26, 'end'], isengard: [-12, 4, 'end'], fangorn: [10, -12, 'start'], rauros: [-12, 2, 'end'], cienagas: [0, -14, 'middle'],
    morannon: [10, 6, 'start'], baraddur: [18, -28, 'start'], osgiliath: [0, -14, 'middle'], dolguldur: [12, -16, 'start'], pelargir: [12, 6, 'start'],
    dolamroth: [-10, -12, 'end'], fornost: [-12, 4, 'end'], annuminas: [-14, 10, 'end'], michel: [-12, 22, 'end'], towers: [-14, -2, 'end'], havens: [0, -18, 'middle'],
  };

  // ---------------------------------------------------------------- Mapa completo
  let cache = null;
  WM.svg = (places) => {
    if (cache) return cache;
    const rnd = U.rng(31415);
    const sea = smooth(rough(COAST, rnd, 7, 3), false) + 'L0 1100L0 0Z';
    const coastLine = sea.replace(/L0 1100L0 0Z$/, '');
    let land = [];
    for (const r of RANGES) land.push(...range(r.pts, rnd, r.o));
    land.push(mountain(1400, 78, 44, 30, true)); // Erebor
    for (const h of HILLS) land.push(...hills(h.pts, rnd, h.step));
    for (const f of FORESTS) land.push(...forest(f, rnd));
    land.sort((a, b) => a.y - b.y);

    // Juncos en las Ciénagas de los Muertos.
    let marsh = '';
    for (let i = 0; i < 26; i++) {
      const x = 1180 + rnd() * 50, y = 615 + rnd() * 40;
      marsh += `M${f1(x - 4)} ${f1(y)}h8M${f1(x)} ${f1(y)}v-5M${f1(x - 2.5)} ${f1(y)}l-1.5 -4M${f1(x + 2.5)} ${f1(y)}l1.5 -4`;
    }
    // Monte del Destino: volcán más grande, con resplandor y humo.
    const doom = `<g class="doom"><circle cx="1360" cy="800" r="46" fill="url(#wm-glow)"/>${mountain(1360, 822, 52, 40).s}
      <path class="lava" d="M1352 771q4 14 -2 28M1360 770q-2 18 6 34"/><path class="smoke" d="M1354 765c-10 -16 8 -22 -2 -40c-6 -12 6 -20 2 -32M1362 766c8 -14 -4 -22 8 -38"/></g>`;

    let labels = '';
    labels += label(560, 250, 'ERIADOR', 'lb-region');
    labels += label(228, 455, 'LINDON', 'lb-region sm', { rot: -82 });
    labels += label(345, 372, 'La Comarca', 'lb-area');
    labels += label(1232, 545, 'RHOVANION', 'lb-region');
    labels += label(1240, 320, 'Bosque Negro', 'lb-area');
    labels += label(470, 800, 'ROHAN', 'lb-region');
    labels += label(895, 932, 'GONDOR', 'lb-region');
    labels += label(1320, 935, 'MORDOR', 'lb-region dark');
    labels += label(1000, 250, 'Montañas Nubladas', 'lb-range', { rot: -84 });
    labels += label(720, 912, 'Montañas Blancas', 'lb-range');
    labels += label(1400, 640, 'Ered Lithui', 'lb-range');
    labels += label(1196, 900, 'Ephel Dúath', 'lb-range', { rot: -78 });
    labels += label(258, 150, 'Ered Luin', 'lb-range', { rot: -86 });
    labels += label(92, 600, 'BELEGAER · EL GRAN MAR', 'lb-sea', { rot: -90 });
    labels += label(860, 1062, 'Bahía de Belfalas', 'lb-sea sm');
    labels += label(1103, 610, 'Anduin', 'lb-river', { rot: 72 });
    labels += label(452, 560, 'Brandivino', 'lb-river', { rot: 78 });
    labels += label(548, 712, 'Fontegrís', 'lb-river', { rot: -38 });
    labels += label(658, 845, 'Isen', 'lb-river', { rot: -32 });
    labels += label(1452, 236, 'Río Rápido', 'lb-river', { rot: 64 });
    labels += label(1432, 140, 'Lago Largo', 'lb-river', { anchor: 'start' });
    { const a = WM.pt(1180, 428), b = WM.pt(1470, 740); labels += tower(a.x, a.y, 0.6) + tower(b.x, b.y, 1.1); }
    labels += label(392, 198, 'Lago Evendim', 'lb-river', { anchor: 'middle' });
    labels += label(1112, 726, 'Emyn Muil', 'lb-minor', { anchor: 'end' });
    labels += label(470, 524, 'Bosque Viejo', 'lb-minor', { anchor: 'middle' });
    labels += label(712, 445, 'Colinas del Viento', 'lb-minor', { anchor: 'start' });
    labels += label(612, 285, 'Colinas del Norte', 'lb-minor', { anchor: 'middle' });
    for (const p of places) {
      const [dx, dy, anchor] = WM.STOP_LABELS[p.key] || [0, 26, 'middle'];
      const q = WM.pt(p.x, p.y);
      labels += dot(p.x, p.y) + text(f1(q.x + dx), f1(q.y + dy), p.name, 'lb-stop', { anchor });
    }

    const frame = `<rect class="frame" x="10" y="10" width="1580" height="1080"/><rect class="frame thin" x="22" y="22" width="1556" height="1056"/>`;
    const cartouche = `<g class="cartouche"><path d="M60 952h440q14 0 14 14v84q0 14 -14 14h-440q-14 0 -14 -14v-84q0 -14 14 -14z" class="ct-box"/>
      <path d="M68 960h424q10 0 10 10v76q0 10 -10 10h-424q-10 0 -10 -10v-76q0 -10 10 -10z" class="ct-in"/>
      <text class="lb-title" x="280" y="1008" text-anchor="middle">La Tierra Media</text>
      <text class="lb-sub" x="280" y="1040" text-anchor="middle">Los caminos que parten de la Comarca</text></g>`;

    cache = `<svg class="wm${RL ? ' tilt' : ''}" viewBox="0 0 ${WM.W} ${WM.H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="wm-title">
      <title id="wm-title">Mapa de la Tierra Media con el recorrido del viaje del mes desde Hobbiton, en la Comarca.</title>
      <defs>
        <pattern id="wm-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="4" class="hatch"/></pattern>
        <pattern id="wm-waves" width="46" height="30" patternUnits="userSpaceOnUse"><path d="M4 16q5 -5 10 0t10 0" class="wave"/><path d="M27 4q5 -5 10 0t10 0" class="wave"/></pattern>
        <radialGradient id="wm-glow"><stop offset="0" stop-color="#ff6a1a" stop-opacity=".75"/><stop offset=".5" stop-color="#e2401a" stop-opacity=".28"/><stop offset="1" stop-color="#e2401a" stop-opacity="0"/></radialGradient>
        <clipPath id="wm-sea-clip"><path d="${sea}"/></clipPath>
      </defs>
      <g class="wm-vec"${RL ? ` transform="translate(0 ${RL.OY}) scale(1 ${RL.C})"` : ''}>
      <path class="gorgoroth" d="${smooth(GORGOROTH, true)}"/>
      <path class="sea" d="${sea}"/>
      <g clip-path="url(#wm-sea-clip)"><rect width="1600" height="1100" fill="url(#wm-waves)"/>
        <path class="coast-halo a" d="${coastLine}"/><path class="coast-halo b" d="${coastLine}"/><path class="coast-halo c" d="${coastLine}"/></g>
      <path class="coast" d="${coastLine}"/>
      ${RIVERS.map(r => `<path class="${r.cls}" d="${smooth(rough(r.pts, rnd, 4, 2), false)}"/>`).join('')}
      <path class="marsh" d="${marsh}"/>
      ${EXTRA_RIVERS.map(r => `<path class="rv" d="${smooth(r, false)}"/>`).join('')}
      ${LAKES.map(l => `<path class="lake" d="${smooth(l, true)}"/>`).join('')}
      <path class="mt" d="M1062 242q3 -14 10 -16q7 3 10 16z"/><path class="mt-sh" d="M1072 226q7 3 10 16h-8z"/>
      ${land.map(x => x.s).join('')}
      ${doom}
      </g>
      <image class="wm-bg" href="${WM.BG}" x="0" y="0" width="${WM.W}" height="${WM.H}" preserveAspectRatio="none"/>
      <g class="labels">${labels}</g>
      ${(c => compass(c.x, c.y, 58))(RL ? WM.pt(1515, 300) : { x: 1515, y: 215 })}
      ${RL ? `<g transform="translate(0 ${f1(WM.H - 60 - 1064)})">${cartouche}</g>` : cartouche}
      ${RL ? '' : frame}
      <g id="wm-dyn"></g>
    </svg>`;
    return cache;
  };

  // ---------------------------------------------------------------- Ilustraciones de las paradas (240 × 150)
  const ART = {
    hobbiton: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M-5 150V98Q60 40 130 52Q200 62 245 100V150Z"/><path d="M-5 98Q60 40 130 52Q200 62 245 100"/>
      <circle class="a-door" cx="120" cy="104" r="26"/><circle cx="120" cy="104" r="20"/><path d="M120 84v40M104 92l32 24M136 92l-32 24" class="a-thin"/><circle cx="120" cy="104" r="2.5" class="a-ink"/>
      <circle cx="70" cy="96" r="10"/><path d="M60 96h20M70 86v20" class="a-thin"/><circle cx="172" cy="96" r="10"/><path d="M162 96h20M172 86v20" class="a-thin"/>
      <path d="M150 58v-14h8v16"/><path class="a-thin" d="M154 40c-6 -8 6 -12 0 -20c-4 -6 4 -10 2 -16"/><path d="M90 130h60M100 140h40"/>
      <path class="a-thin" d="M20 120l4 -8 4 8M34 126l4 -8 4 8M196 122l4 -8 4 8M212 128l4 -8 4 8"/>`,
    bree: `<path class="a-sky" d="M0 0h240v150H0z"/><path d="M0 132h240"/><path class="a-fill" d="M50 132V70L110 34L170 70V132Z"/><path d="M40 74L110 30L180 74"/>
      <path d="M70 132V104h22v28M126 88h26v20h-26zM72 78h22v18H72zM126 116h26v16"/><path class="a-thin" d="M139 88v20M126 98h26M83 78v18M72 87h22"/>
      <path d="M180 64h36M210 64v14"/><path class="a-fill" d="M196 78h28v22h-28z"/><path class="a-thin" d="M202 94q4 -10 10 -8q6 2 6 8M205 94v-4M214 94v-4"/>
      <path d="M150 44v-16h10v22"/><path class="a-thin" d="M155 24c-6 -8 6 -12 0 -20"/><circle cx="30" cy="22" r="7" class="a-thin"/>`,
    amonsul: `<path class="a-sky" d="M0 0h240v150H0z"/><circle cx="190" cy="30" r="14" class="a-moon"/><path class="a-fill" d="M0 150L70 70Q120 40 170 70L240 150Z"/><path d="M0 150L70 70Q120 40 170 70L240 150"/>
      <path d="M86 62v-14h8v12M104 54v-22h10v20M124 54v-16h8v16M142 60v-12h8v14"/><path class="a-thin" d="M80 64q40 -14 78 0"/>
      <path class="a-thin" d="M118 52c-3 -6 4 -8 1 -14M114 52q4 -8 8 0"/><path class="a-thin" d="M30 30q20 -6 40 0M150 104q20 -4 30 4M60 110q14 -6 24 2"/>`,
    rivendell: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150V20Q30 40 40 90L60 150ZM240 150V24Q210 40 200 90L180 150Z"/><path d="M0 20Q30 40 40 90L60 150M240 24Q210 40 200 90L180 150"/>
      <path class="a-water" d="M36 60q6 40 18 90M42 58q6 42 20 92"/><path class="a-water" d="M206 64q-8 40 -20 86"/>
      <path class="a-fill" d="M88 112h64v24H88z"/><path d="M84 112h72M92 112q10 -26 28 -36q18 10 28 36"/><path class="a-thin" d="M96 136v-14q4 -6 8 0v14M116 136v-14q4 -6 8 0v14M136 136v-14q4 -6 8 0v14"/>
      <path d="M120 76v-14"/><path class="a-thin" d="M60 150q60 -14 120 0"/><path class="a-thin" d="M150 40l3 -6 3 6M164 50l3 -6 3 6M76 44l3 -6 3 6"/>`,
    caradhras: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150L80 50L110 76L140 20L240 150Z"/><path d="M0 150L80 50L110 76L140 20L240 150"/>
      <path class="a-snow" d="M120 46L140 20L162 50L150 46L142 58L132 46Z"/><path class="a-snow" d="M70 62L80 50L92 62L84 60Z"/><path class="a-thin" d="M140 20l-12 60M140 20l20 70M80 50l-6 40"/>
      ${Array.from({ length: 14 }, (_, i) => `<path class="a-thin" d="M${18 + (i * 37) % 210} ${12 + (i * 23) % 120}m-3 0h6m-3 -3v6m-2 -4l4 2m-4 0l4 -2"/>`).join('')}`,
    moria: `<path class="a-sky dark" d="M0 0h240v150H0z"/><path class="a-rock" d="M0 0h240v150H0z"/><path class="a-dark" d="M78 150V70Q120 20 162 70V150Z"/><path d="M70 150V68Q120 12 170 68V150"/>
      <path d="M64 150V72h8v78M168 150V72h8v78"/><path class="a-thin" d="M84 64q36 -36 72 0"/><circle cx="120" cy="48" r="5" class="a-thin"/><path class="a-thin" d="M120 38v20M110 48h20"/>
      <path class="a-water" d="M0 140q30 -4 60 0t60 0t60 0t60 0"/><path class="a-thin" d="M20 20l10 6M200 30l14 -4M30 100l12 4M200 110l12 -6"/>`,
    lorien: `<path class="a-sky" d="M0 0h240v150H0z"/><path d="M0 140h240"/>
      ${[[40, 0.9], [100, 1.15], [160, 1], [215, 0.8]].map(([x, s]) => `<path class="a-trunk" d="M${x - 6 * s} 140C${x - 4 * s} 90 ${x - 3 * s} 60 ${x} 10M${x + 6 * s} 140C${x + 4 * s} 90 ${x + 3 * s} 60 ${x} 10"/>
        <ellipse class="a-gold" cx="${x}" cy="${40 * s}" rx="${26 * s}" ry="${18 * s}"/><ellipse class="a-gold" cx="${x - 16 * s}" cy="${70 * s}" rx="${18 * s}" ry="${12 * s}"/><ellipse class="a-gold" cx="${x + 16 * s}" cy="${64 * s}" rx="${18 * s}" ry="${12 * s}"/>`).join('')}
      <path d="M76 88h48M80 88v6M120 88v6"/><path class="a-thin" d="M92 88l4 -12h12l4 12"/>`,
    edoras: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150V120Q60 112 90 88Q120 70 150 88Q180 112 240 120V150Z"/><path d="M0 120Q60 112 90 88Q120 70 150 88Q180 112 240 120"/>
      <path class="a-fill" d="M100 92V76h40v16Z"/><path class="a-gold" d="M96 77L120 56L144 77Z"/><path class="a-thin" d="M114 92v-9h12v9M104 80v8M136 80v8"/><path class="a-thin" d="M120 56l-5 -7M120 56l5 -7"/>
      <path d="M170 104V70"/><path class="a-flag" d="M170 70h22l-6 7l6 7h-22z"/><path class="a-thin" d="M10 136q20 -6 40 0M190 138q20 -6 40 0M80 140l6 -10M150 140l-6 -10"/>
      <path class="a-thin" d="M20 60q12 -8 24 0M200 40q10 -6 20 0"/>`,
    minastirith: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M150 150L210 30L240 60V150Z"/><path d="M150 150L210 30L240 60"/>
      ${[0, 1, 2, 3, 4, 5, 6].map(i => `<path class="a-wall" d="M${40 + i * 12} ${140 - i * 15}h${150 - i * 24}v8h-${150 - i * 24}z"/>`).join('')}
      <path d="M118 50V14h8v36"/><path class="a-thin" d="M122 14v-8M119 10l3 -4 3 4"/><path class="a-thin" d="M196 46l-22 54"/>`,
    cirithungol: `<path class="a-sky red" d="M0 0h240v150H0z"/><path class="a-dark" d="M0 150L40 60L70 90L100 30L130 80L160 40L200 100L240 70V150Z"/><path d="M0 150L40 60L70 90L100 30L130 80L160 40L200 100L240 70"/>
      <path class="a-dark" d="M150 64v-30h8v-6h6v6h8v30z"/><path d="M146 64h30M154 34v-6M166 34v-6"/><circle cx="162" cy="44" r="2" class="a-ember"/>
      <path class="a-thin" d="M60 140l6 -8 6 8 6 -8 6 8 6 -8 6 8"/><path class="a-thin" d="M98 32v70M102 40v60"/>`,
    doom: `<path class="a-sky red" d="M0 0h240v150H0z"/><circle class="a-glow" cx="120" cy="40" r="60"/><path class="a-dark" d="M0 150L80 60Q92 50 104 56L120 44L136 56Q148 50 160 60L240 150Z"/>
      <path d="M0 150L80 60Q92 50 104 56L120 44L136 56Q148 50 160 60L240 150"/><path class="a-lava" d="M112 52q-6 30 -24 98M126 52q4 30 24 98M118 50q2 40 -4 100"/>
      <path class="a-thin smoke" d="M112 40c-14 -10 6 -18 -6 -30M124 38c10 -10 -6 -18 8 -32M118 38c-4 -12 6 -16 2 -30"/>
      <circle cx="120" cy="120" r="10" class="a-ring"/><circle cx="120" cy="120" r="7" class="a-ring2"/>`,
    trolls: `<path class="a-sky" d="M0 0h240v150H0z"/><path d="M0 132h240"/>
      ${[[60, 1], [120, 1.2], [182, 0.95]].map(([x, k]) => `<path class="a-stone" d="M${x - 22 * k} 132C${x - 26 * k} 100 ${x - 20 * k} 70 ${x - 10 * k} 58C${x - 14 * k} 44 ${x - 4 * k} 34 ${x + 6 * k} 38C${x + 16 * k} 42 ${x + 16 * k} 56 ${x + 10 * k} 62C${x + 22 * k} 74 ${x + 26 * k} 104 ${x + 22 * k} 132Z"/>
        <path class="a-thin" d="M${x - 2 * k} 48h3M${x + 5 * k} 48h3M${x - 16 * k} 84l-12 -10M${x + 16 * k} 84l14 -12M${x - 6 * k} 110q6 -4 12 0"/>`).join('')}
      <path class="a-fill" d="M106 132q14 -16 28 0z"/><path d="M104 120h32"/><path class="a-thin" d="M14 40l4 -10 4 10M220 36l4 -10 4 10M30 26l4 -10 4 10"/>`,
    highpass: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150L46 40L84 92L120 30L160 96L196 36L240 110V150Z"/><path d="M0 150L46 40L84 92L120 30L160 96L196 36L240 110"/>
      <path class="a-snow" d="M36 64L46 40L58 66L48 60Z"/><path class="a-snow" d="M110 52L120 30L132 54L122 48Z"/><path class="a-snow" d="M186 58L196 36L208 60L198 54Z"/>
      <path d="M84 150Q100 120 120 112Q140 104 150 86"/><path class="a-dark" d="M150 118q10 -14 20 0z"/><path class="a-thin" d="M60 20q14 -10 30 -2q10 -8 22 0M150 16q14 -8 24 0"/><path class="a-thin" d="M132 14l-8 14h8l-8 14"/>`,
    carrock: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water" d="M0 120q30 -6 60 0t60 0t60 0t60 0M0 134q30 -6 60 0t60 0t60 0t60 0"/>
      <path class="a-stone" d="M70 120C72 80 90 50 120 46C152 48 168 82 170 120Z"/><path class="a-thin" d="M120 46l-8 20h10l-8 18h10l-6 16M90 100q12 -6 24 0M140 90q10 -4 18 2"/>
      <path class="a-thin" d="M20 60l10 -24 10 24M200 58l10 -26 10 26M24 30q20 -10 36 0"/>`,
    beorn: `<path class="a-sky" d="M0 0h240v150H0z"/><path d="M0 132h240"/><path class="a-wood" d="M60 132V82h120v50Z"/><path d="M48 86L120 44L192 86"/><path class="a-thin" d="M60 96h120M60 110h120M60 124h120"/>
      <path class="a-dark" d="M108 132v-26h24v26z"/><path class="a-gold" d="M20 132v-16q8 -10 16 0v16z"/><path class="a-gold" d="M200 132v-16q8 -10 16 0v16z"/>
      <path class="a-thin" d="M30 102l3 -3 3 3M42 94l3 -3 3 3M206 98l3 -3 3 3"/><circle class="a-flower" cx="80" cy="138" r="3"/><circle class="a-flower" cx="150" cy="140" r="3"/><circle class="a-flower" cx="170" cy="136" r="3"/>`,
    elfpath: `<path class="a-sky dark" d="M0 0h240v150H0z"/>
      ${[20, 62, 178, 220].map((x, i) => `<path class="a-dark" d="M${x - 10} 150C${x - 6} 100 ${x - 12} 50 ${x - 4} 0H${x + 6}C${x + 12} 50 ${x + 8} 100 ${x + 12} 150Z"/><path class="a-thin light" d="M${x} 40q${i % 2 ? 24 : -24} 10 ${i % 2 ? 40 : -40} -4M${x} 80q${i % 2 ? 20 : -20} 12 ${i % 2 ? 34 : -34} 2"/>`).join('')}
      <path class="a-path" d="M96 150Q110 100 120 60Q126 100 150 150Z"/><path class="a-thin light" d="M86 20l14 14M100 20l-14 14M93 16v22M82 27h22"/>
      <circle class="a-ember" cx="140" cy="40" r="2.5"/><circle class="a-ember" cx="158" cy="56" r="2"/><circle class="a-ember" cx="74" cy="64" r="2"/>`,
    laketown: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M150 50L190 14L230 50Z"/><path d="M140 50L190 10L240 50"/>
      <path class="a-water-fill" d="M0 104h240v46H0z"/><path class="a-water" d="M0 104h240M10 120q20 -4 40 0M120 126q20 -4 40 0M190 116q20 -4 40 0"/>
      ${[[40, 70], [86, 60], [132, 72]].map(([x, y]) => `<path class="a-wood" d="M${x - 18} ${y + 10}v${94 - y - 10}h36v-${94 - y - 10}Z"/><path d="M${x - 22} ${y + 12}L${x} ${y - 6}L${x + 22} ${y + 12}"/><path class="a-thin" d="M${x - 14} 94v14M${x} 94v14M${x + 14} 94v14"/>`).join('')}
      <path d="M154 102h44M162 102l4 -10h24l4 10"/><path class="a-thin" d="M176 92v-22l12 16"/>`,
    erebor: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M10 150L90 30Q120 12 150 30L230 150Z"/><path d="M10 150L90 30Q120 12 150 30L230 150"/>
      <path class="a-thin" d="M90 30l-16 60M150 30l20 70M120 18l-4 40"/><path class="a-dark" d="M104 150V112q16 -18 32 0V150Z"/><path d="M98 150V108q22 -26 44 0V150"/>
      <path class="a-water" d="M120 150c-2 -10 4 -16 0 -26"/><path class="a-thin" d="M30 30q6 -8 14 -6q4 -8 12 -4q8 -2 10 6q-6 -2 -10 2q-6 -2 -10 2q-8 -2 -16 0z"/>`,
    michel: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M-5 150V90Q50 60 110 72Q170 50 245 86V150Z"/><path d="M-5 90Q50 60 110 72Q170 50 245 86"/>
      <circle class="a-door" cx="70" cy="104" r="14"/><circle class="a-door" cx="170" cy="96" r="14"/><circle cx="70" cy="104" r="2" class="a-ink"/><circle cx="170" cy="96" r="2" class="a-ink"/>
      <path class="a-wood" d="M104 134v-22h32v22Z"/><path d="M100 114l20 -12 20 12"/><path class="a-thin" d="M110 124h20M30 140l4 -8 4 8M206 138l4 -8 4 8"/><path class="a-flag" d="M120 102v-18h12l-4 4 4 4h-12"/>`,
    towers: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150V112Q60 86 120 90Q180 86 240 112V150Z"/><path d="M0 112Q60 86 120 90Q180 86 240 112"/>
      ${[[74, 50], [120, 30], [166, 56]].map(([x, y]) => `<path class="a-wall" d="M${x - 8} 96V${y}h16V96Z"/><path d="M${x - 10} ${y}h20M${x - 10} ${y}v-6h4v3h4v-3h4v3h4v-3h4v6"/><path class="a-thin" d="M${x} ${y + 12}v8"/>`).join('')}
      <path class="a-water" d="M0 30q20 -4 40 0t40 0M170 24q20 -4 40 0t40 0"/>`,
    havens: `<path class="a-sky" d="M0 0h240v150H0z"/><circle class="a-moon" cx="190" cy="80" r="26"/><path class="a-water-fill" d="M0 92h240v58H0z"/><path class="a-water" d="M0 92h240M20 110q20 -4 40 0M140 118q20 -4 40 0"/>
      <path class="a-stone" d="M0 150V100h70l20 50Z"/><path class="a-thin" d="M10 112h56M14 126h60"/>
      <path class="a-wall" d="M110 104q30 10 70 0l-8 10q-26 6 -54 0z"/><path d="M146 104V40"/><path class="a-sail" d="M146 44q22 18 0 54z"/><path class="a-sail" d="M146 50q-20 16 0 44z"/>`,
    buckland: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 110h240v40H0z"/><path class="a-water" d="M0 110h240M20 126q20 -4 40 0M150 132q20 -4 40 0"/>
      <path class="a-wood" d="M70 112h80l-6 10h-68z"/><path d="M60 104l100 -40"/><path class="a-fill" d="M150 80q30 -30 70 -10v40h-70z"/><path d="M150 80q30 -30 70 -10"/>
      <path class="a-wood" d="M172 110v-24h26v24z"/><circle class="a-door" cx="185" cy="100" r="6"/><path class="a-thin" d="M188 74v-14h6v12"/>
      ${[20, 44].map(x => `<path class="a-tree" d="M${x} 108l12 -40 12 40z"/>`).join('')}`,
    bombadil: `<path class="a-sky" d="M0 0h240v150H0z"/><path d="M0 132h240"/>
      ${[16, 44, 196, 224].map(x => `<path class="a-dark" d="M${x - 8} 132C${x - 4} 90 ${x - 10} 40 ${x - 2} 0H${x + 6}C${x + 10} 40 ${x + 6} 90 ${x + 10} 132Z"/>`).join('')}
      <path class="a-fill" d="M70 132V84h100v48Z"/><path class="a-roof" d="M60 88L120 50L180 88Z"/><path class="a-dark" d="M108 132v-28q12 -10 24 0v28z"/>
      <path class="a-gold" d="M82 108h16v12h-16zM142 108h16v12h-16z"/><path class="a-thin" d="M140 40q6 -8 12 0M150 30q6 -8 12 0"/><circle class="a-flower" cx="84" cy="138" r="3"/><circle class="a-flower" cx="160" cy="140" r="3"/>`,
    barrows: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M-5 150V112Q40 70 90 106Q140 60 190 100Q220 84 245 96V150Z"/><path d="M-5 112Q40 70 90 106Q140 60 190 100Q220 84 245 96"/>
      <path class="a-stone" d="M134 80v-26h8v26zM44 94v-18h7v18zM196 98v-14h6v14z"/><path class="a-dark" d="M126 112q14 -16 28 0z"/>
      <path class="a-mist" d="M0 120q40 -8 80 0t80 0t80 0M10 134q40 -8 80 0t80 0t80 0"/><circle class="a-moon" cx="200" cy="34" r="14"/>`,
    tharbad: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 96h240v54H0z"/><path class="a-water" d="M0 96h240M20 116q20 -4 40 0M150 124q20 -4 40 0"/>
      <path class="a-stone" d="M40 140V70h18v70zM110 140V64h18v76zM180 140V74h18v66z"/><path d="M30 70h38M100 64h38M170 74h38"/>
      <path class="a-thin" d="M58 76q26 -14 52 -8M128 70q26 -8 52 4"/><path class="a-thin" d="M44 64q6 -10 12 0M114 58q6 -10 12 0"/>`,
    helm: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M0 150V40L60 90V150ZM240 150V30L180 86V150Z"/><path d="M0 40L60 90M240 30L180 86"/>
      <path class="a-wall" d="M50 150V100h140v50Z"/><path d="M50 100v-6h8v4h8v-4h8v4h8v-4h8v4h8v-4h8v4h8v-4h8v4h8v-4h8v4h8v-4h8v4h8v-4h8v4h8v-4h6v6"/>
      <path class="a-wall" d="M150 100V54h28v46Z"/><path d="M146 54h36v-8h-36z"/><path class="a-dark" d="M108 150v-24q12 -12 24 0v24z"/><path class="a-flag" d="M164 46v-18h12l-4 4 4 4h-12"/>`,
    isengard: `<path class="a-sky" d="M0 0h240v150H0z"/><ellipse class="a-stone" cx="120" cy="128" rx="110" ry="14"/>
      <path class="a-dark" d="M104 128V40l-8 -24 14 14 10 -26 10 26 14 -14 -8 24v88Z"/><path class="a-thin light" d="M112 60v60M128 60v60"/>
      <path class="a-thin" d="M20 40q16 -10 32 0q12 -8 24 0M170 30q14 -8 28 0"/>`,
    fangorn: `<path class="a-sky dark" d="M0 0h240v150H0z"/>
      ${[24, 78, 168, 218].map((x, i) => `<path class="a-wood" d="M${x - 14} 150C${x - 10} 110 ${x - 18} 60 ${x - 6} 0H${x + 8}C${x + 18} 60 ${x + 10} 110 ${x + 16} 150Z"/><path class="a-thin" d="M${x} 150q${i % 2 ? 14 : -14} -8 ${i % 2 ? 26 : -26} 0M${x} 60q${i % 2 ? 20 : -20} -6 ${i % 2 ? 34 : -34} -20"/>`).join('')}
      <path class="a-tree" d="M108 150V96l12 -44 12 44v54z"/><circle class="a-ember" cx="114" cy="84" r="2.5"/><circle class="a-ember" cx="126" cy="84" r="2.5"/><path class="a-thin light" d="M114 100q6 4 12 0"/>`,
    rauros: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-stone" d="M0 150V40h70v110ZM170 150V40h70v110Z"/><path class="a-water-fill" d="M70 40h100v110H70z"/>
      <path class="a-water" d="M80 40v110M100 40v110M120 40v110M140 40v110M160 40v110"/><path class="a-mist" d="M60 136q20 -10 40 0t40 0t40 0"/>
      <path class="a-stone" d="M20 40V14h14v26zM206 40V14h14v26z"/><path d="M14 14h26M200 14h26"/>`,
    cienagas: `<path class="a-sky dark" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 100h240v50H0z"/><path class="a-water" d="M10 112q20 -4 40 0M120 124q20 -4 40 0M170 108q20 -4 40 0"/>
      ${[30, 70, 150, 200].map(x => `<path d="M${x} 100v-30M${x + 6} 100v-22M${x - 6} 100v-18"/>`).join('')}
      <circle class="a-ember" cx="96" cy="126" r="3"/><circle class="a-ember" cx="140" cy="138" r="2.5"/><circle class="a-ember" cx="60" cy="134" r="2"/>`,
    morannon: `<path class="a-sky dark" d="M0 0h240v150H0z"/><path class="a-dark" d="M0 150V50L50 20L80 150ZM240 150V40L190 16L160 150Z"/>
      <path class="a-stone" d="M60 150V60h30v90ZM150 150V60h30v90Z"/><path d="M56 60h38M146 60h38"/><path class="a-dark" d="M90 150V86h60v64Z"/><path class="a-thin light" d="M100 90v60M110 90v60M120 90v60M130 90v60M140 90v60"/>
      <circle class="a-ember" cx="75" cy="76" r="2.5"/><circle class="a-ember" cx="165" cy="76" r="2.5"/>`,
    baraddur: `<path class="a-sky dark" d="M0 0h240v150H0z"/><path class="a-mist" d="M40 30q30 -20 60 0t60 0t60 0"/>
      <path class="a-dark" d="M90 150L100 40L94 30V14h12v8h6v-8h16v8h6v-8h12v16L140 40L150 150Z"/><circle class="a-ember" cx="120" cy="30" r="5"/>
      <path class="a-thin" d="M0 150q60 -20 120 -12t120 12"/>`,
    osgiliath: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 112h240v38H0z"/><path class="a-water" d="M0 112h240M30 128q20 -4 40 0M160 134q20 -4 40 0"/>
      <path class="a-wall" d="M10 112V80h60v32ZM170 112V86h60v26Z"/><path d="M70 92q20 -24 40 0"/><path d="M130 96q20 -20 40 0"/>
      <path class="a-wall" d="M24 80q16 -30 32 0z"/><path class="a-stone" d="M190 86V56h8v30zM212 86V66h7v20z"/><circle class="a-flower" cx="40" cy="108" r="3"/>`,
    dolguldur: `<path class="a-sky dark" d="M0 0h240v150H0z"/>
      ${[16, 50, 190, 224].map(x => `<path class="a-dark" d="M${x - 8} 150C${x - 4} 100 ${x - 10} 50 ${x - 2} 0H${x + 6}C${x + 10} 50 ${x + 6} 100 ${x + 10} 150Z"/>`).join('')}
      <path class="a-stone" d="M70 150Q120 70 170 150Z"/><path class="a-dark" d="M108 104V60h24v44Z"/><path d="M104 60h32v-8h-32z"/><circle class="a-ember" cx="120" cy="76" r="3"/>`,
    pelargir: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 100h240v50H0z"/><path class="a-water" d="M0 100h240M20 120q20 -4 40 0M150 130q20 -4 40 0"/>
      <path class="a-stone" d="M0 100V80h90v20Z"/><path class="a-wall" d="M10 80V50h30v30ZM50 80V60h30v20Z"/><path d="M8 50h34M48 60h34"/>
      <path class="a-wall" d="M120 98q30 10 70 0l-8 10q-26 6 -54 0z"/><path d="M156 98V40"/><path class="a-sail" d="M156 44q24 20 0 50z"/>`,
    dolamroth: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 110h240v40H0z"/><path class="a-water" d="M0 110h240M150 126q20 -4 40 0"/>
      <path class="a-stone" d="M20 150L50 90H130L170 150Z"/><path class="a-wall" d="M60 90V50h60v40Z"/><path class="a-wall" d="M76 50V24h28v26Z"/><path d="M58 50h64M74 24h32"/>
      <path class="a-flag" d="M90 24v-16h14l-4 4 4 4h-14"/><path class="a-thin" d="M180 40q6 -6 12 0q6 -6 12 0M196 60q6 -6 12 0q6 -6 12 0"/>`,
    fornost: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-fill" d="M-5 150V100Q120 30 245 100V150Z"/><path d="M-5 100Q120 30 245 100"/>
      <path class="a-stone" d="M70 76V56h14v14h10V50h14v22h12V60h14v14h10V58h14v20"/><path class="a-thin" d="M30 130l4 -8 4 8M200 128l4 -8 4 8M110 120q10 -6 20 0"/>`,
    annuminas: `<path class="a-sky" d="M0 0h240v150H0z"/><path class="a-water-fill" d="M0 96h240v54H0z"/><path class="a-water" d="M0 96h240M30 116q20 -4 40 0M150 126q20 -4 40 0"/>
      <path class="a-wall" d="M60 96V44h18v52ZM100 96V60h16v36ZM150 96V36h20v60Z"/><path d="M58 44l10 -10 10 10M98 60h20M148 36l12 -14 12 14"/>
      <path class="a-thin" d="M60 104h18M100 104h16M150 106h20"/><path class="a-stone" d="M122 96v-12h12v12z"/>`,
  };
  /** Imágenes que reemplazan la ilustración dibujada de un lugar (css/images/<lugar>.webp; origen y licencia en el README). */
  const PHOTO_POS = { amonsul: '50% 30%', highpass: '50% 35%', erebor: '50% 40%' };
  WM.PHOTOS = Object.fromEntries(['amonsul', 'annuminas', 'barrows', 'beorn', 'bombadil', 'bree', 'buckland', 'caradhras', 'carrock', 'cienagas', 'cirithungol', 'dolamroth', 'dolguldur', 'doom', 'erebor', 'fangorn', 'fornost', 'havens', 'highpass', 'hobbiton', 'lorien', 'michel', 'minastirith', 'morannon', 'moria', 'osgiliath', 'rauros', 'rivendell', 'tharbad', 'towers']
    .map(k => [k, { src: `css/images/${k}.webp`, pos: PHOTO_POS[k] || '50% 50%' }]));
  /** Ilustración de un lugar; si tiene imagen, va encima del dibujo y, si no carga (p. ej. sin conexión), queda el dibujo. */
  WM.art = (key, label) => {
    const svg = `<svg class="art" viewBox="0 0 240 150" role="img" aria-label="${U.esc(label || '')}"><defs><radialGradient id="art-glow"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".8"/><stop offset="1" stop-color="#ff3a1a" stop-opacity="0"/></radialGradient></defs><g class="art-ink">${ART[key] || ''}</g></svg>`;
    const ph = WM.PHOTOS[key];
    return ph ? `<span class="art-stack">${svg}<img class="art photo" src="${ph.src}" alt="${U.esc(label || '')}" style="object-position:${ph.pos}" loading="lazy" decoding="async" onerror="this.remove()"></span>` : svg;
  };

  root.WM = WM;
  if (typeof module !== 'undefined') module.exports = WM;
})(typeof window !== 'undefined' ? window : globalThis);
