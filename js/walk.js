/* Viaje mensual por la Tierra Media: progreso del mes a partir de los pasos ya registrados.
   El recorrido completo equivale a la meta del mes; las paradas se reparten en proporción. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const W = {};

  W.DEFAULT = { unit: 'steps', goal: 360000, stepsPerKm: 1300, dest: 'doom' };
  /** Meta por defecto de las versiones anteriores (se reemplaza al cargar si nunca se cambió). */
  W.OLD_DEFAULT = { unit: 'km', goal: 120, stepsPerKm: 1300, dest: 'doom' };
  W.LIMITS = { km: [1, 3000], steps: [1000, 5000000], stepsPerKm: [500, 3000] };

  /** Lugares: posición en el mapa (x, y) y texto que se desbloquea al llegar. */
  W.PLACES = {
    hobbiton: { name: 'Hobbiton', region: 'La Comarca', x: 1050, y: 1230,
      story: 'Todo empieza en una colina de la Comarca, frente a una puerta redonda pintada de verde. El camino sale por el portón del jardín y ya no se detiene: cada paso de este mes te aleja de los huertos y te acerca a tu destino.' },
    bree: { name: 'Bree', region: 'Tierras de Bree', x: 1800, y: 1275,
      story: 'Una posada de techo bajo, fuego en la chimenea y voces de viajeros que vienen de todas partes. En un rincón, alguien con capa gastada te observa sin decir nada. Desde aquí los caminos se vuelven menos amables.' },
    amonsul: { name: 'Amon Sûl', region: 'Colinas del Viento', x: 2145, y: 1200,
      story: 'En la cima de la colina solo quedan piedras de una torre antigua, ordenadas en círculo. El viento sopla fuerte y la noche es larga, pero el fuego encendido entre las ruinas alcanza para seguir adelante al amanecer.' },
    rivendell: { name: 'Rivendel', region: 'Valle del Bruinen', x: 2730, y: 1110,
      story: 'Un valle escondido entre barrancos, con cascadas que no paran de cantar. Aquí se descansa, se come bien y se escuchan historias viejas. Muchos viajes cambian de rumbo en este lugar.' },
    caradhras: { name: 'Caradhras', region: 'Montañas Nubladas', x: 2820, y: 1395,
      story: 'La montaña no quiere visitas: la nieve llega a la cintura y el viento borra las huellas apenas se marcan. A veces avanzar es saber cuándo cambiar de ruta, y por eso el camino sigue por debajo de las rocas.' },
    moria: { name: 'Moria', region: 'Montañas Nubladas', x: 2685, y: 1545,
      story: 'Salones de piedra tan grandes que la luz de una antorcha no llega al techo. Los pasos resuenan en la oscuridad durante horas. Al otro lado espera la luz del día, y llegar hasta ella es mérito de cada paso dado.' },
    lorien: { name: 'Lothlórien', region: 'El Bosque Dorado', x: 3090, y: 1590,
      story: 'Árboles de corteza plateada y hojas doradas que no caen en invierno. Se duerme en plataformas entre las ramas y el tiempo parece andar más despacio. Es un buen lugar para tomar aire antes de seguir río abajo.' },
    edoras: { name: 'Edoras', region: 'Rohan', x: 2820, y: 2385,
      story: 'Una colina verde en medio de la llanura, coronada por un salón de techo dorado que brilla desde lejos. Por aquí los caballos corren más rápido que las noticias. Las montañas blancas marcan el camino hacia el este.' },
    minastirith: { name: 'Minas Tirith', region: 'Gondor', x: 3300, y: 2475,
      story: 'La ciudad blanca sube por la ladera en siete anillos de murallas, uno sobre otro. Desde la torre más alta se ve, al otro lado del río, la sombra de las montañas de Mordor. Desde acá, el camino hacia el este se vuelve oscuro.' },
    cirithungol: { name: 'Cirith Ungol', region: 'Mordor', x: 3840, y: 2505,
      story: 'Una escalera interminable tallada en la roca y un paso estrecho entre las montañas. Del otro lado la tierra es gris y el aire pesa. Cada paso cuenta doble cuando las piernas ya no quieren más.' },
    doom: { name: 'Monte del Destino', region: 'Mordor', x: 4140, y: 2520,
      story: 'La montaña de fuego por fin está a tus pies. Llegaste caminando, día tras día, sin atajos. Lo que hay que dejar acá queda atrás: el viaje de este mes está completo.' },
    trolls: { name: 'Landas de los Trolls', region: 'Tierras Solitarias', x: 2460, y: 1050,
      story: 'En un claro del bosque hay tres figuras enormes de piedra, con cara de pocos amigos y las manos todavía extendidas hacia una olla. Parece que el sol las sorprendió en plena discusión. Mejor no hacer ruido al pasar.' },
    highpass: { name: 'Paso Alto', region: 'Montañas Nubladas', x: 2850, y: 750,
      story: 'Un sendero angosto entre picos, con tormentas que se arman en minutos y cuevas que conviene no explorar. Cruzar las montañas por arriba lleva su tiempo, pero del otro lado se abren los valles del Anduin.' },
    carrock: { name: 'Carroca', region: 'Valle del Anduin', x: 3210, y: 690,
      story: 'Una roca enorme en medio del río, con escalones tallados que suben hasta la cima. Desde arriba se ve el bosque oscuro hacia el este y las montañas que quedaron atrás. Buen lugar para recuperar el aliento.' },
    beorn: { name: 'Casa de Beorn', region: 'Valle del Anduin', x: 3345, y: 810,
      story: 'Una casa de troncos rodeada de flores, colmenas y animales que parecen entender lo que se les dice. El dueño es grande, gruñón y generoso: hay miel, pan y crema para quien llega con buenos modales.' },
    elfpath: { name: 'Senda de los Elfos', region: 'Bosque Negro', x: 3750, y: 660,
      story: 'Bajo los árboles la luz casi no llega y el sendero es lo único seguro. Hay telarañas entre las ramas y luces que bailan a lo lejos. La regla es simple: no salirse del camino y seguir caminando.' },
    laketown: { name: 'Ciudad del Lago', region: 'El Lago Largo', x: 4275, y: 495,
      story: 'Casas de madera sobre pilotes, puentes y barcas que van y vienen por el agua. Es una ciudad de comerciantes y de canciones, y desde sus muelles ya se ve la montaña solitaria recortada en el cielo.' },
    erebor: { name: 'Erebor', region: 'La Montaña Solitaria', x: 4245, y: 255,
      story: 'La montaña se levanta sola sobre la llanura, con una gran puerta tallada en la roca. Adentro hay salones, forjas y tesoros que alguna vez cuidó un dragón. Llegaste hasta la puerta: el viaje de este mes está completo.' },
    michel: { name: 'Cavada Grande', region: 'La Comarca', x: 840, y: 1350,
      story: 'El pueblo más importante de la Comarca, con su mercado, su alcalde y túneles excavados en las colinas. Acá se guardan los registros y se discuten las cosas serias, siempre con algo para comer cerca.' },
    towers: { name: 'Torres Blancas', region: 'Colinas de las Torres', x: 705, y: 1140,
      story: 'Tres torres blancas sobre las colinas del oeste. Dicen que desde la más alta, en un día claro, se puede ver el mar. El viento ya trae olor a sal.' },
    havens: { name: 'Puertos Grises', region: 'Lindon', x: 795, y: 900,
      story: 'Muelles de piedra gris al final del golfo y barcos blancos que esperan la marea. Desde acá solo queda el mar. Fue un viaje corto pero completo: este mes llegaste a donde terminan las tierras.' },
    buckland: { name: 'Los Gamos', region: 'Más allá del Brandivino', x: 1380, y: 1200,
      story: 'Cruzás el río en una balsa que cruje y del otro lado te espera una casa con la chimenea encendida. Detrás del seto alto empieza un bosque que nadie del pueblo quiere nombrar después de que oscurece.' },
    bombadil: { name: 'Casa de Tom Bombadil', region: 'Bosque Viejo', x: 1500, y: 1395,
      story: 'Después de horas entre árboles que parecen moverse a tus espaldas, una canción alegre se oye entre las ramas. Hay una casa con mesa larga, velas y pan caliente, y un anfitrión de botas amarillas que no le teme a nada.' },
    barrows: { name: 'Quebradas de los Túmulos', region: 'Al este del Bosque Viejo', x: 1665, y: 1515,
      story: 'Colinas verdes coronadas de piedras viejas y una niebla que baja sin avisar. El frío se mete en los huesos, pero el sol vuelve a salir y el camino sigue. Llegaste lejos de casa, y por tus propios pasos.' },
    tharbad: { name: 'Tharbad', region: 'Vado del Fontegrís', x: 1995, y: 1875,
      story: 'Del puente antiguo quedan pilares cubiertos de musgo y el río pasa ancho y lento. Cruzás por el vado con el agua hasta las rodillas. Al sur, las tierras se abren y el aire ya huele a pasto.' },
    helm: { name: 'Abismo de Helm', region: 'Rohan', x: 2460, y: 2370,
      story: 'Un valle angosto que termina en una muralla alta y una fortaleza tallada en la roca. Las piedras guardan memoria de noches largas de defensa. Desde arriba se ven los campos de Rohan, dorados y sin fin.' },
    isengard: { name: 'Isengard', region: 'Valle del Mago', x: 2550, y: 2130,
      story: 'Un anillo de piedra encierra una torre negra y lisa que se alza hacia el cielo. Alrededor, el valle parece cansado. Seguí de largo: el bosque que se ve al este tiene más para contarte.' },
    fangorn: { name: 'Fangorn', region: 'El Bosque de los Ents', x: 2730, y: 1995,
      story: 'Un bosque tan antiguo que el aire se siente espeso. Las raíces forman escalones y las ramas crujen como si hablaran despacio, muy despacio. Llegaste al corazón de lo salvaje con tus propios pasos.' },
    rauros: { name: 'Rauros', region: 'Cascadas del Río Grande', x: 3390, y: 2070,
      story: 'El río se ensancha, pasa entre dos reyes de piedra enormes y de pronto se despeña con un rugido que se oye a leguas. La bruma moja la cara. Desde la colina de la orilla se ven tierras en todas direcciones.' },
    cienagas: { name: 'Ciénagas de los Muertos', region: 'Tierras pardas', x: 3660, y: 1845,
      story: 'Charcos quietos, juncos grises y luces pálidas bajo el agua que es mejor no mirar. Cada paso se elige con cuidado. Lo atravesaste sin hundirte, y eso ya es una hazaña.' },
    morannon: { name: 'La Puerta Negra', region: 'Morannon', x: 3878, y: 2152,
      story: 'Dos torres de vigía y un portón de hierro que cierra el paso entre las montañas. Desde las almenas nadie te ve, por ahora. Hasta acá llegan pocos caminantes, y vos sos uno de ellos.' },
    baraddur: { name: 'Barad-dûr', region: 'Mordor', x: 4470, y: 2220,
      story: 'La torre más alta y oscura que hayas visto se pierde entre nubes de humo. El suelo está seco y la luz es rojiza. Llegaste al fondo del mapa, mucho más lejos de lo que creías posible a principio de mes.' },
    osgiliath: { name: 'Osgiliath', region: 'Gondor', x: 3510, y: 2415,
      story: 'Una ciudad partida por el río: puentes rotos, cúpulas caídas y columnas que todavía se mantienen en pie. Entre las ruinas crecen flores. Alguna vez fue la capital de un reino; hoy es tu meta cumplida.' },
    dolguldur: { name: 'Dol Guldur', region: 'Sur del Bosque Negro', x: 3570, y: 1305,
      story: 'Una colina pelada en medio del bosque, coronada de piedras negras. Los árboles se apartan de ella y los pájaros no cantan. Hace falta valor para llegar hasta acá, y lo tuviste día tras día.' },
    pelargir: { name: 'Pelargir', region: 'Gondor', x: 3360, y: 2880,
      story: 'Un puerto viejo sobre el río, con muelles de piedra, barcos de velas blancas y olor a sal que ya llega desde el mar. Los marineros hablan de costas lejanas. El camino sigue hacia el oeste, junto a la bahía.' },
    dolamroth: { name: 'Dol Amroth', region: 'Belfalas', x: 2460, y: 3000,
      story: 'Un castillo blanco sobre un promontorio, con cisnes en los estandartes y el mar golpeando las rocas. Las gaviotas gritan arriba. Llegaste a la costa del sur caminando desde la Comarca.' },
    fornost: { name: 'Fornost', region: 'Colinas del Norte', x: 1725, y: 870,
      story: 'Murallas cubiertas de pasto en lo alto de una colina: lo que queda de la ciudad de los reyes del norte. El viento silba entre las piedras. Desde acá se ve todo Eriador, verde y vacío.' },
    annuminas: { name: 'Annúminas', region: 'Lago Evendim', x: 1200, y: 645,
      story: 'Torres caídas a orillas de un lago tranquilo, donde nace el Brandivino. El agua refleja el cielo como un espejo. Fue la primera capital del reino del norte; ahora es el final de tu viaje del mes.' },
  };

  /**
   * Pasos desde Hobbiton hasta cada lugar. La referencia es el Monte del Destino: 360.000 pasos. Los lugares del camino
   * del Anillo conservan su proporción; los demás se miden sobre el mapa, con la misma escala, desde donde se separan de él.
   */
  W.STEPS = {
    hobbiton: 0, bree: 45000, amonsul: 68000, rivendell: 90000, caradhras: 119000, moria: 150000, lorien: 195000, edoras: 255000,
    minastirith: 300000, cirithungol: 331000, doom: 360000,
    rauros: 237000, cienagas: 262000, morannon: 290000, baraddur: 334000, osgiliath: 263000, dolguldur: 236000,
    pelargir: 330000, dolamroth: 396000,
    tharbad: 91000, helm: 142000, isengard: 161000, fangorn: 177000,
    trolls: 77000, highpass: 118000, carrock: 145000, beorn: 158000, elfpath: 189000, laketown: 230000, erebor: 247000,
    fornost: 76000, annuminas: 117000,
    buckland: 20000, bombadil: 33000, barrows: 46000,
    michel: 14000, towers: 30000, havens: 45000,
  };
  /** Rutas desde Hobbiton: cada parada con sus pasos desde la salida. */
  const path = keys => keys.split(' ').map(k => [k, W.STEPS[k]]);
  const TO_LORIEN = 'hobbiton bree amonsul rivendell caradhras moria lorien';
  const TO_MINAS = `${TO_LORIEN} edoras minastirith`;
  W.ROUTES = {
    ring: { name: 'El camino del Anillo', stops: path(`${TO_MINAS} cirithungol doom`) },
    river: { name: 'Por el Río Grande y la Puerta Negra', stops: path(`${TO_LORIEN} rauros cienagas morannon baraddur`) },
    osgiliath: { name: 'Río abajo hasta Osgiliath', stops: path(`${TO_LORIEN} rauros osgiliath`) },
    dolguldur: { name: 'A la colina de la hechicería', stops: path(`${TO_LORIEN} dolguldur`) },
    gondor: { name: 'Por Gondor hasta el mar', stops: path(`${TO_MINAS} pelargir dolamroth`) },
    rohan: { name: 'Por las tierras de Rohan', stops: path('hobbiton bree tharbad helm isengard fangorn') },
    erebor: { name: 'Rumbo a la Montaña Solitaria', stops: path('hobbiton bree trolls rivendell highpass carrock beorn elfpath laketown erebor') },
    north: { name: 'Por el antiguo Reino del Norte', stops: path('hobbiton bree fornost annuminas') },
    oldforest: { name: 'Por el Bosque Viejo', stops: path('hobbiton buckland bombadil barrows') },
    west: { name: 'Hacia el oeste', stops: path('hobbiton michel towers havens') },
  };
  /** Meta por defecto de un destino, en la unidad pedida. */
  W.defaultGoal = (dest, unit, stepsPerKm = W.DEFAULT.stepsPerKm) => {
    const steps = W.STEPS[W.isDest(dest) ? dest : W.DEFAULT.dest];
    return unit === 'km' ? Math.round(steps / stepsPerKm * 100) / 100 : steps;
  };
  /**
   * Destinos que se pueden elegir como meta del mes: todos los lugares menos Hobbiton, cada uno en la primera
   * ruta que pasa por él. El viaje es esa ruta hasta ese lugar.
   */
  W.DESTS = [];
  for (const [route, r] of Object.entries(W.ROUTES)) {
    for (const [key] of r.stops) if (key !== 'hobbiton' && !W.DESTS.some(d => d.key === key)) W.DESTS.push({ key, route });
  }
  W.isDest = key => W.DESTS.some(d => d.key === key);
  const jcache = {};
  /** Viaje hasta un destino: paradas con su fracción del recorrido (el destino es 1). */
  W.journey = dest => {
    if (!W.isDest(dest)) dest = W.DEFAULT.dest;
    if (jcache[dest]) return jcache[dest];
    const d = W.DESTS.find(x => x.key === dest), route = W.ROUTES[d.route];
    const end = route.stops.findIndex(([k]) => k === dest), atD = route.stops[end][1];
    const stops = route.stops.slice(0, end + 1).map(([key, at]) => ({ key, ...W.PLACES[key], at: at / atD }));
    return (jcache[dest] = { dest, route: d.route, routeName: route.name, place: { key: dest, ...W.PLACES[dest] }, stops });
  };
  /** Paradas del viaje por defecto (de la Comarca al Monte del Destino). */
  W.STOPS = W.journey('doom').stops;

  W.ym = iso => iso.slice(0, 7);
  W.monthRange = ym => {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}`, days: last };
  };
  W.MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  W.monthName = ym => { const [y, m] = ym.split('-'); return `${W.MONTHS[+m - 1]} de ${y}`; };

  const walkOf = s => s.walk || W.DEFAULT;
  /** Meta y factor de conversión de un mes: los guardados para ese mes o los actuales. */
  W.goalFor = (s, ym) => {
    const w = walkOf(s), h = w.history && w.history[ym];
    const g = h || w;
    return { unit: g.unit, goal: g.goal, stepsPerKm: g.stepsPerKm || W.DEFAULT.stepsPerKm, dest: W.isDest(g.dest) ? g.dest : W.DEFAULT.dest };
  };
  /** Kilómetros = pasos / pasos por kilómetro (sin redondear: se redondea solo al mostrar). */
  W.stepsToKm = (steps, stepsPerKm) => steps / stepsPerKm;

  /** Estado del viaje de un mes (AAAA-MM). */
  W.month = (s, ym) => {
    const { from, to, days } = W.monthRange(ym);
    const today = U.todayISO();
    let steps = 0, stepDays = 0;
    for (const a of s.activities) if (a.date >= from && a.date <= to && a.steps != null) { steps += a.steps; stepDays++; }
    const { unit, goal, stepsPerKm, dest } = W.goalFor(s, ym);
    const journey = W.journey(dest), STOPS = journey.stops;
    const km = W.stepsToKm(steps, stepsPerKm);
    const done = unit === 'km' ? km : steps;
    const progress = goal > 0 ? Math.min(1, done / goal) : 0;
    const reached = STOPS.filter(p => p.at <= progress + 1e-9);
    const next = STOPS.find(p => p.at > progress + 1e-9) || null;
    const past = to < today, current = from <= today && today <= to;
    const elapsed = past ? days : current ? U.diffDays(from, today) + 1 : 0;
    const left = current ? days - elapsed + 1 : 0; // incluye hoy
    const remaining = Math.max(0, goal - done);
    return {
      ym, from, to, days, elapsed, left, past, current, unit, goal, steps, km, stepsPerKm, dest, journey, stops: STOPS, stepDays, done, progress,
      complete: progress >= 1, reached, next, last: reached[reached.length - 1],
      toNext: next ? next.at * goal - done : 0, remaining,
      perDay: current && left > 0 && remaining > 0 ? remaining / left : 0,
    };
  };
  W.current = s => W.month(s, W.ym(U.todayISO()));

  /** Meses con pasos registrados (más el actual), del más reciente al más viejo. */
  W.months = (s, max = 12) => {
    const set = new Set([W.ym(U.todayISO())]);
    for (const a of s.activities) if (a.steps != null) set.add(W.ym(a.date));
    return [...set].sort().reverse().slice(0, max);
  };

  /** Fracción del recorrido en una parada: útil para dividir la ruta en tramos. */
  W.segmentAt = (progress, stops = W.STOPS) => {
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i].at, b = stops[i + 1].at;
      if (progress < b) return { i, t: (progress - a) / (b - a) };
    }
    return { i: stops.length - 2, t: 1 };
  };

  /** Cantidad en la unidad del mes: "45,2 km" o "58.400 pasos". */
  W.fmtAmount = (v, unit) => unit === 'km' ? `${U.fmtFixed(v, 2)} km` : `${U.fmt(Math.round(v), 0)} pasos`;

  root.W = W;
  if (typeof module !== 'undefined') module.exports = W;
})(typeof window !== 'undefined' ? window : globalThis);
