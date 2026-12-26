/* Mapa de la Tierra Media, dibujado por código como una carta antigua (SVG).
   Es un dibujo propio: ubica regiones y lugares según su geografía relativa, sin copiar mapas publicados.
   También contiene las ilustraciones de cada parada del viaje. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const WM = {};
  WM.W = 1600; WM.H = 1100;
  const f1 = n => Math.round(n * 10) / 10;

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
  const label = (x, y, text, cls, o = {}) =>
    `<text class="${cls}" x="${x}" y="${y}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${U.esc(text)}</text>`;
  const dot = (x, y) => `<circle class="pl" cx="${x}" cy="${y}" r="4"/>`;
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
    { cls: 'rv', pts: [[395, 240], [420, 330], [432, 420], [440, 500], [420, 600], [380, 700], [300, 800]] }, // Brandivino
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

  /** Ruta del viaje: puntos por los que pasa; `stop` marca las paradas (en el orden de W.STOPS). */
  WM.ROUTE = [
    [330, 400, 'hobbiton'], [400, 418], [470, 428], [520, 420], [560, 420, 'bree'], [630, 405], [700, 400, 'amonsul'], [780, 393], [850, 385], [900, 370, 'rivendell'],
    [904, 410], [915, 460, 'caradhras'], [898, 486], [882, 505, 'moria'], [935, 503], [975, 512], [1010, 525, 'lorien'], [1045, 585], [1035, 655], [995, 725],
    [955, 790, 'edoras'], [1015, 808], [1060, 815], [1105, 815, 'minastirith'], [1160, 806], [1205, 812], [1235, 815, 'cirithungol'], [1290, 832], [1360, 820, 'doom'],
  ];
  /** Un trazado por tramo entre paradas consecutivas (para dibujar el avance tramo por tramo). */
  WM.segments = () => {
    const idx = WM.ROUTE.map((p, i) => p[2] ? i : -1).filter(i => i >= 0);
    const out = [];
    for (let k = 0; k < idx.length - 1; k++) {
      const pts = WM.ROUTE.slice(Math.max(0, idx[k] - 1), idx[k + 1] + 2).map(p => [p[0], p[1]]);
      // Curva por todos los puntos, recortada al tramo: se usan los vecinos solo como tangentes.
      const a = idx[k] - Math.max(0, idx[k] - 1), b = a + (idx[k + 1] - idx[k]);
      const full = pts, segPts = full.slice(a, b + 1);
      const P = i => full[Math.max(0, Math.min(full.length - 1, i))];
      let d = `M${segPts[0][0]} ${segPts[0][1]}`;
      for (let i = a; i < b; i++) {
        const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
        d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]} ${p2[1]}`;
      }
      out.push(d);
    }
    return out;
  };

  /** Rótulos de las paradas: posición y alineación relativas al punto. */
  WM.STOP_LABELS = {
    hobbiton: [0, 30, 'middle'], bree: [0, 30, 'middle'], amonsul: [0, -18, 'middle'], rivendell: [-14, -6, 'end'], caradhras: [24, 4, 'start'],
    moria: [-14, 10, 'end'], lorien: [58, -2, 'start'], edoras: [-14, -6, 'end'], minastirith: [-12, -18, 'end'], cirithungol: [-12, 40, 'end'], doom: [0, 42, 'middle'],
  };

  // ---------------------------------------------------------------- Mapa completo
  let cache = null;
  WM.svg = (stops) => {
    if (cache) return cache;
    const rnd = U.rng(31415);
    const sea = smooth(rough(COAST, rnd, 7, 3), false) + 'L0 1100L0 0Z';
    const coastLine = sea.replace(/L0 1100L0 0Z$/, '');
    let land = [];
    land.push(...range([[255, 40], [262, 120], [250, 200], [262, 268]], rnd, { hMin: 14, hMax: 24, step: 14 })); // Ered Luin norte
    land.push(...range([[232, 385], [240, 450], [226, 520]], rnd, { hMin: 14, hMax: 22, step: 14 })); // Ered Luin sur
    land.push(...range([[965, 40], [958, 120], [948, 200], [940, 280], [930, 350], [925, 420], [912, 480], [900, 540], [890, 600], [878, 660], [870, 690]], rnd,
      { rows: 2, spread: 9, hMin: 20, hMax: 36, step: 15, snow: 0.35 })); // Montañas Nubladas
    land.push(...range([[1120, 40], [1200, 34], [1290, 42]], rnd, { hMin: 14, hMax: 22, step: 15 })); // Montañas Grises
    land.push(...range([[720, 895], [780, 885], [840, 870], [900, 857], [960, 849], [1020, 842], [1075, 845]], rnd, { rows: 2, spread: 7, hMin: 18, hMax: 32, step: 15, snow: 0.25 })); // Montañas Blancas
    land.push(...range([[1250, 690], [1320, 675], [1400, 665], [1480, 660], [1565, 668]], rnd, { hMin: 18, hMax: 30, step: 14 })); // Ered Lithui
    land.push(...range([[1240, 700], [1232, 760], [1222, 820], [1230, 880], [1250, 940], [1270, 975]], rnd, { hMin: 20, hMax: 34, step: 14 })); // Ephel Dúath
    land.push(...range([[1270, 975], [1350, 990], [1440, 995], [1530, 985], [1590, 975]], rnd, { hMin: 16, hMax: 26, step: 14 })); // sur de Mordor
    land.push(mountain(1400, 78, 44, 30, true)); // Erebor
    land.push(...hills([[688, 345], [696, 380], [690, 420], [700, 452]], rnd, 15)); // Colinas del Viento
    land.push(...hills([[560, 320], [610, 300], [660, 296]], rnd, 18)); // Colinas del Norte
    land.push(...hills([[1128, 650], [1160, 660], [1180, 690], [1150, 705]], rnd, 13)); // Emyn Muil
    land.push(...hills([[300, 440], [340, 455], [380, 445]], rnd, 20)); // colinas de la Comarca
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
    labels += label(1240, 285, 'Bosque Negro', 'lb-area');
    labels += label(690, 765, 'ROHAN', 'lb-region');
    labels += label(905, 955, 'GONDOR', 'lb-region');
    labels += label(1320, 935, 'MORDOR', 'lb-region dark');
    labels += label(1000, 250, 'Montañas Nubladas', 'lb-range', { rot: -84 });
    labels += label(890, 905, 'Montañas Blancas', 'lb-range');
    labels += label(1400, 640, 'Ered Lithui', 'lb-range');
    labels += label(1196, 900, 'Ephel Dúath', 'lb-range', { rot: -78 });
    labels += label(258, 150, 'Ered Luin', 'lb-range', { rot: -86 });
    labels += label(92, 600, 'BELEGAER · EL GRAN MAR', 'lb-sea', { rot: -90 });
    labels += label(860, 1062, 'Bahía de Belfalas', 'lb-sea sm');
    labels += label(1103, 610, 'Anduin', 'lb-river', { rot: 72 });
    labels += label(452, 560, 'Brandivino', 'lb-river', { rot: 78 });
    labels += label(640, 640, 'Fontegrís', 'lb-river', { rot: -38 });
    labels += label(658, 845, 'Isen', 'lb-river', { rot: -32 });
    labels += label(1400, 40, 'Erebor', 'lb-minor', { anchor: 'middle' });
    labels += label(270, 300, 'Puertos Grises', 'lb-minor', { anchor: 'middle' }) + dot(292, 322);
    labels += label(860, 724, 'Isengard', 'lb-minor', { anchor: 'end' }) + dot(870, 706);
    labels += label(1192, 412, 'Dol Guldur', 'lb-minor', { anchor: 'start' }) + tower(1180, 428, 0.6);
    labels += label(1166, 834, 'Osgiliath', 'lb-minor', { anchor: 'start' }) + dot(1157, 808);
    labels += label(1488, 712, 'Barad-dûr', 'lb-minor', { anchor: 'start' }) + tower(1470, 740, 1.1);
    labels += label(1210, 606, 'Ciénagas de los Muertos', 'lb-minor', { anchor: 'middle' });
    labels += label(1112, 726, 'Emyn Muil', 'lb-minor', { anchor: 'end' });
    labels += label(1252, 704, 'Morannon', 'lb-minor', { anchor: 'start' });
    labels += label(452, 500, 'Bosque Viejo', 'lb-minor', { anchor: 'middle' });
    labels += label(735, 470, 'Colinas del Viento', 'lb-minor', { anchor: 'start' });
    labels += label(612, 285, 'Colinas del Norte', 'lb-minor', { anchor: 'middle' });
    labels += label(920, 655, 'Fangorn', 'lb-minor', { anchor: 'middle' });
    labels += label(1132, 700, 'Rauros', 'lb-minor', { anchor: 'start' });
    for (const p of stops) {
      const [dx, dy, anchor] = WM.STOP_LABELS[p.key] || [0, 26, 'middle'];
      labels += label(p.x + dx, p.y + dy, p.name, 'lb-stop', { anchor });
    }

    const frame = `<rect class="frame" x="10" y="10" width="1580" height="1080"/><rect class="frame thin" x="22" y="22" width="1556" height="1056"/>`;
    const cartouche = `<g class="cartouche"><path d="M60 952h440q14 0 14 14v84q0 14 -14 14h-440q-14 0 -14 -14v-84q0 -14 14 -14z" class="ct-box"/>
      <path d="M68 960h424q10 0 10 10v76q0 10 -10 10h-424q-10 0 -10 -10v-76q0 -10 10 -10z" class="ct-in"/>
      <text class="lb-title" x="280" y="1008" text-anchor="middle">La Tierra Media</text>
      <text class="lb-sub" x="280" y="1040" text-anchor="middle">El camino de la Comarca a la montaña de fuego</text></g>`;

    cache = `<svg class="wm" viewBox="0 0 ${WM.W} ${WM.H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="wm-title">
      <title id="wm-title">Mapa de la Tierra Media con el recorrido del viaje desde Hobbiton, en la Comarca, hasta el Monte del Destino, en Mordor.</title>
      <defs>
        <pattern id="wm-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="4" class="hatch"/></pattern>
        <pattern id="wm-waves" width="46" height="30" patternUnits="userSpaceOnUse"><path d="M4 16q5 -5 10 0t10 0" class="wave"/><path d="M27 4q5 -5 10 0t10 0" class="wave"/></pattern>
        <radialGradient id="wm-glow"><stop offset="0" stop-color="#ff6a1a" stop-opacity=".75"/><stop offset=".5" stop-color="#e2401a" stop-opacity=".28"/><stop offset="1" stop-color="#e2401a" stop-opacity="0"/></radialGradient>
        <clipPath id="wm-sea-clip"><path d="${sea}"/></clipPath>
      </defs>
      <path class="gorgoroth" d="${smooth(GORGOROTH, true)}"/>
      <path class="sea" d="${sea}"/>
      <g clip-path="url(#wm-sea-clip)"><rect width="${WM.W}" height="${WM.H}" fill="url(#wm-waves)"/>
        <path class="coast-halo a" d="${coastLine}"/><path class="coast-halo b" d="${coastLine}"/><path class="coast-halo c" d="${coastLine}"/></g>
      <path class="coast" d="${coastLine}"/>
      ${RIVERS.map(r => `<path class="${r.cls}" d="${smooth(rough(r.pts, rnd, 4, 2), false)}"/>`).join('')}
      <path class="marsh" d="${marsh}"/>
      ${land.map(x => x.s).join('')}
      ${doom}
      <g class="labels">${labels}</g>
      ${compass(1515, 215, 58)}
      ${cartouche}
      ${frame}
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
  };
  WM.art = (key, label) => `<svg class="art" viewBox="0 0 240 150" role="img" aria-label="${U.esc(label || '')}"><defs><radialGradient id="art-glow"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".8"/><stop offset="1" stop-color="#ff3a1a" stop-opacity="0"/></radialGradient></defs><g class="art-ink">${ART[key] || ''}</g></svg>`;

  root.WM = WM;
  if (typeof module !== 'undefined') module.exports = WM;
})(typeof window !== 'undefined' ? window : globalThis);
