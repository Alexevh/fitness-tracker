/* Mapa de la Tierra Media del Viaje: un tablero isométrico renderizado en Blender (tools/map/tablero.py), en teselas,
   con rótulos, rutas y paradas encima en SVG. Ubica regiones y lugares según su geografía relativa, sin copiar mapas publicados.
   También contiene las ilustraciones de cada parada del viaje. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const WM = {};
  const f1 = n => Math.round(n * 10) / 10;

  // ---------------------------------------------------------------- Proyección
  // El relieve se ve con una cámara inclinada (vista de maqueta). js/walkrelief.js, generado junto con la imagen,
  // trae la proyección y una grilla de alturas: un punto del dibujo (x, y) cae en pantalla en (x, y·C + OY − z·ZK).
  // Sin ese archivo el mapa se ve de arriba, como el dibujo original.
  const RL = root.WM_RELIEF || (typeof require !== 'undefined' ? (() => { try { return require('./walkrelief.js'); } catch (e) { return null; } })() : null);
  WM.RELIEF = !!RL;
  WM.W = RL ? RL.W : 4800; WM.H = RL ? RL.H : 3300;
  /** Escala de rótulos, rutas y marcas: el tablero es grande y se mira de cerca. */
  WM.K = 1.6;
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

  // ---------------------------------------------------------------- Rótulos
  /** Rótulo en coordenadas de pantalla. */
  const text = (x, y, t, cls, o = {}) =>
    `<text class="${cls}" x="${x}" y="${y}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${U.esc(t)}</text>`;
  /** Rótulo ubicado en un punto del dibujo. */
  const label = (x, y, txt, cls, o = {}) => { const q = WM.pt(x, y); return text(q.x, q.y, txt, cls, o.rot ? { ...o, rot: tiltRot(o.rot) } : o); };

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

  /** Rutas: puntos por los que pasa cada una; el tercer valor marca una parada (clave de W.PLACES). */
  WM.ROUTES = {
    ring: [[1050, 1230, 'hobbiton'], [1230, 1275], [1440, 1293], [1620, 1278], [1800, 1275, 'bree'], [1980, 1233], [2145, 1200, 'amonsul'], [2370, 1170], [2550, 1137], [2730, 1110, 'rivendell'],
      [2757, 1245], [2820, 1395, 'caradhras'], [2760, 1485], [2685, 1545, 'moria'], [2820, 1563], [2970, 1575], [3090, 1590, 'lorien'], [3165, 1755], [3120, 1980], [3000, 2190],
      [2820, 2385, 'edoras'], [2990, 2375], [3160, 2410], [3300, 2475, 'minastirith'], [3480, 2460], [3660, 2478], [3840, 2505, 'cirithungol'], [3975, 2535], [4140, 2520, 'doom']],
    erebor: [[1050, 1230, 'hobbiton'], [1230, 1275], [1440, 1293], [1620, 1278], [1800, 1275, 'bree'], [1950, 1218], [2130, 1158], [2310, 1089], [2460, 1050, 'trolls'], [2610, 1074], [2730, 1110, 'rivendell'],
      [2775, 960], [2823, 840], [2850, 750, 'highpass'], [3000, 705], [3120, 696], [3210, 690, 'carrock'], [3345, 810, 'beorn'], [3450, 765], [3600, 705], [3750, 660, 'elfpath'],
      [3975, 615], [4140, 570], [4275, 495, 'laketown'], [4278, 375], [4245, 255, 'erebor']],
    north: [[1050, 1230, 'hobbiton'], [1230, 1275], [1440, 1293], [1620, 1278], [1800, 1275, 'bree'], [1809, 1125], [1758, 990], [1725, 870, 'fornost'], [1530, 780], [1350, 705], [1200, 645, 'annuminas']],
    west: [[1050, 1230, 'hobbiton'], [933, 1293], [840, 1350, 'michel'], [750, 1263], [705, 1140, 'towers'], [735, 1020], [795, 900, 'havens']],
    oldforest: [[1050, 1230, 'hobbiton'], [1170, 1222], [1275, 1209], [1380, 1200, 'buckland'], [1443, 1293], [1500, 1395, 'bombadil'], [1575, 1462], [1665, 1515, 'barrows']],
    rohan: [[1050, 1230, 'hobbiton'], [1230, 1275], [1440, 1293], [1620, 1278], [1800, 1275, 'bree'], [1848, 1440], [1920, 1665], [1995, 1875, 'tharbad'], [2160, 1995], [2340, 2130],
      [2460, 2370, 'helm'], [2520, 2250], [2550, 2130, 'isengard'], [2640, 2058], [2730, 1995, 'fangorn']],
  };
  // Rutas que siguen el camino del Anillo hasta Lothlórien o Minas Tirith y después se separan.
  const ringTo = key => WM.ROUTES.ring.slice(0, WM.ROUTES.ring.findIndex(p => p[2] === key) + 1);
  WM.ROUTES.river = [...ringTo('lorien'), [3210, 1725], [3300, 1875], [3360, 1980], [3390, 2070, 'rauros'], [3495, 1995], [3600, 1920], [3660, 1845, 'cienagas'],
    [3765, 1995], [3878, 2152, 'morannon'], [4050, 2205], [4275, 2223], [4470, 2220, 'baraddur']];
  WM.ROUTES.osgiliath = [...ringTo('lorien'), [3210, 1725], [3300, 1875], [3360, 1980], [3390, 2070, 'rauros'], [3435, 2220], [3483, 2340], [3510, 2415, 'osgiliath']];
  WM.ROUTES.dolguldur = [...ringTo('lorien'), [3210, 1500], [3345, 1410], [3450, 1350], [3570, 1305, 'dolguldur']];
  WM.ROUTES.gondor = [...ringTo('minastirith'), [3348, 2640], [3360, 2880, 'pelargir'], [3150, 2925], [2910, 2943], [2670, 2985], [2460, 3000, 'dolamroth']];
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
    hobbiton: [0, 34, 'middle'], bree: [0, 34, 'middle'], amonsul: [-16, 4, 'end'], rivendell: [18, 8, 'start'], caradhras: [22, 4, 'start'],
    moria: [-18, -6, 'end'], lorien: [20, 30, 'start'], edoras: [-18, -8, 'end'], minastirith: [0, 44, 'middle'], cirithungol: [16, 30, 'start'], doom: [0, 40, 'middle'],
    trolls: [0, -22, 'middle'], highpass: [-18, -4, 'end'], carrock: [0, -22, 'middle'], beorn: [8, 32, 'middle'], elfpath: [0, 34, 'middle'],
    laketown: [-18, 10, 'end'], erebor: [-26, 4, 'end'], buckland: [14, -12, 'start'], bombadil: [-16, 22, 'end'],
    barrows: [0, 36, 'middle'], tharbad: [16, 8, 'start'], helm: [-14, 24, 'end'], isengard: [-16, 6, 'end'], fangorn: [16, -12, 'start'], rauros: [-16, 4, 'end'], cienagas: [0, -18, 'middle'],
    morannon: [-16, -14, 'end'], baraddur: [20, -26, 'start'], osgiliath: [12, -16, 'start'], dolguldur: [16, -14, 'start'], pelargir: [16, 8, 'start'],
    dolamroth: [0, 36, 'middle'], fornost: [-16, 6, 'end'], annuminas: [0, 36, 'middle'], michel: [-16, 22, 'end'], towers: [-16, -2, 'end'], havens: [16, -10, 'start'],
  };

  // ---------------------------------------------------------------- Mapa completo
  let cache = null;
  /** Imagen del tablero (tools/map), en teselas (filas × columnas) que cubren el mapa. Sin walkrelief.js queda el papel. */
  function background() {
    const T = RL && RL.tiles;
    if (!T) return '';
    const tw = WM.W / T.cols, th = WM.H / T.rows;
    let s = '';
    for (let r = 0; r < T.rows; r++) for (let c = 0; c < T.cols; c++) {
      s += `<image class="wm-bg" href="${T.src.replace('{r}', r).replace('{c}', c)}" x="${f1(c * tw)}" y="${f1(r * th)}" width="${f1(tw + 1.5)}" height="${f1(th + 1.5)}" preserveAspectRatio="none"/>`;
    }
    return s;
  }
  WM.svg = (places) => {
    if (cache) return cache;
    let labels = '';
    labels += label(1935, 705, 'ERIADOR', 'lb-region');
    labels += label(627, 645, 'LINDON', 'lb-region sm', { rot: -82 });
    labels += label(1140, 1462, 'La Comarca', 'lb-area');
    labels += label(4080, 1620, 'RHOVANION', 'lb-region');
    labels += label(3900, 990, 'Bosque Negro', 'lb-area');
    labels += label(3015, 2212, 'ROHAN', 'lb-region');
    labels += label(2835, 2858, 'GONDOR', 'lb-region');
    labels += label(4425, 2708, 'MORDOR', 'lb-region dark');
    labels += label(3060, 450, 'Montañas Nubladas', 'lb-range', { rot: -84 });
    labels += label(2685, 2700, 'Montañas Blancas', 'lb-range');
    labels += label(4395, 2078, 'Ered Lithui', 'lb-range');
    labels += label(3840, 2700, 'Ephel Dúath', 'lb-range', { rot: -80 });
    labels += label(960, 300, 'Ered Luin', 'lb-range', { rot: -86 });
    labels += label(285, 1875, 'BELEGAER · EL GRAN MAR', 'lb-sea', { rot: -90 });
    labels += label(2280, 3210, 'Bahía de Belfalas', 'lb-sea sm');
    labels += label(3267, 1170, 'Anduin', 'lb-river', { rot: 86 });
    labels += label(1308, 1740, 'Brandivino', 'lb-river', { rot: 80 });
    labels += label(2108, 1710, 'Fontegrís', 'lb-river', { rot: -58 });
    labels += label(2378, 2535, 'Isen', 'lb-river', { rot: -56 });
    labels += label(4448, 1080, 'Río Rápido', 'lb-river', { rot: 72 });
    labels += label(4372, 435, 'Lago Largo', 'lb-river', { anchor: 'start' });
    labels += label(1185, 483, 'Lago Evendim', 'lb-river', { anchor: 'middle' });
    labels += label(3495, 1935, 'Emyn Muil', 'lb-minor', { anchor: 'middle' });
    labels += label(1492, 1290, 'Bosque Viejo', 'lb-minor', { anchor: 'middle' });
    labels += label(2217, 1395, 'Colinas del Viento', 'lb-minor', { anchor: 'start' });
    labels += label(1905, 900, 'Quebradas del Norte', 'lb-minor', { anchor: 'middle' });
    for (const p of places) {
      const [dx, dy, anchor] = WM.STOP_LABELS[p.key] || [0, 30, 'middle'];
      const q = WM.pt(p.x, p.y);
      labels += text(f1(q.x + dx * WM.K), f1(q.y + dy * WM.K), p.name, 'lb-stop', { anchor });
    }
    const c = WM.pt(4620, 780);
    const cartouche = `<g class="cartouche" transform="translate(40 ${f1(WM.H - 230)}) scale(${WM.K})"><path d="M60 952h440q14 0 14 14v84q0 14 -14 14h-440q-14 0 -14 -14v-84q0 -14 14 -14z" class="ct-box" transform="translate(0 -952)"/>
      <path d="M68 960h424q10 0 10 10v76q0 10 -10 10h-424q-10 0 -10 -10v-76q0 -10 10 -10z" class="ct-in" transform="translate(0 -952)"/>
      <text class="lb-title" x="280" y="56" text-anchor="middle">La Tierra Media</text>
      <text class="lb-sub" x="280" y="88" text-anchor="middle">Los caminos que parten de la Comarca</text></g>`;
    cache = `<svg class="wm tablero${RL ? ' tilt' : ''}" viewBox="0 0 ${WM.W} ${WM.H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="wm-title">
      <title id="wm-title">Mapa de la Tierra Media con el recorrido del viaje del mes desde Hobbiton, en la Comarca.</title>
      <rect class="wm-paper" width="${WM.W}" height="${WM.H}"/>
      <g class="wm-bgs">${background()}</g>
      <g class="labels">${labels}</g>
      ${compass(c.x, c.y, 58 * WM.K)}
      ${cartouche}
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
