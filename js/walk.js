/* Viaje mensual por la Tierra Media: progreso del mes a partir de los pasos ya registrados.
   El recorrido completo equivale a la meta del mes; las paradas se reparten en proporción. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const W = {};

  W.DEFAULT = { unit: 'km', goal: 120, stepsPerKm: 1300 };
  W.LIMITS = { km: [1, 3000], steps: [1000, 5000000], stepsPerKm: [500, 3000] };

  /** Paradas del viaje: fracción del recorrido (at), posición en el mapa (x, y) y texto al llegar. */
  W.STOPS = [
    { key: 'hobbiton', name: 'Hobbiton', region: 'La Comarca', at: 0, x: 330, y: 400,
      story: 'Todo empieza en una colina de la Comarca, frente a una puerta redonda pintada de verde. El camino sale por el portón del jardín y ya no se detiene: cada paso de este mes te aleja de los huertos y te acerca a la montaña de fuego.' },
    { key: 'bree', name: 'Bree', region: 'Tierras de Bree', at: 0.125, x: 560, y: 420,
      story: 'Una posada de techo bajo, fuego en la chimenea y voces de viajeros que vienen de todas partes. En un rincón, alguien con capa gastada te observa sin decir nada. Desde aquí los caminos se vuelven menos amables.' },
    { key: 'amonsul', name: 'Amon Sûl', region: 'Colinas del Viento', at: 0.19, x: 700, y: 400,
      story: 'En la cima de la colina solo quedan piedras de una torre antigua, ordenadas en círculo. El viento sopla fuerte y la noche es larga, pero el fuego encendido entre las ruinas alcanza para seguir adelante al amanecer.' },
    { key: 'rivendell', name: 'Rivendel', region: 'Valle del Bruinen', at: 0.25, x: 900, y: 370,
      story: 'Un valle escondido entre barrancos, con cascadas que no paran de cantar. Aquí se descansa, se come bien y se escuchan historias viejas. Ya hiciste un cuarto del camino: el resto del viaje se decide en este lugar.' },
    { key: 'caradhras', name: 'Caradhras', region: 'Montañas Nubladas', at: 0.33, x: 915, y: 460,
      story: 'La montaña no quiere visitas: la nieve llega a la cintura y el viento borra las huellas apenas se marcan. A veces avanzar es saber cuándo cambiar de ruta, y por eso el camino sigue por debajo de las rocas.' },
    { key: 'moria', name: 'Moria', region: 'Montañas Nubladas', at: 0.4167, x: 882, y: 505,
      story: 'Salones de piedra tan grandes que la luz de una antorcha no llega al techo. Los pasos resuenan en la oscuridad durante horas. Al otro lado espera la luz del día, y llegar hasta ella es mérito de cada paso dado.' },
    { key: 'lorien', name: 'Lothlórien', region: 'El Bosque Dorado', at: 0.5417, x: 1010, y: 525,
      story: 'Árboles de corteza plateada y hojas doradas que no caen en invierno. Se duerme en plataformas entre las ramas y el tiempo parece andar más despacio. Pasaste la mitad del viaje: date un respiro antes de seguir río abajo.' },
    { key: 'edoras', name: 'Edoras', region: 'Rohan', at: 0.7083, x: 955, y: 790,
      story: 'Una colina verde en medio de la llanura, coronada por un salón de techo dorado que brilla desde lejos. Por aquí los caballos corren más rápido que las noticias. Las montañas blancas marcan el camino hacia el este.' },
    { key: 'minastirith', name: 'Minas Tirith', region: 'Gondor', at: 0.8333, x: 1105, y: 815,
      story: 'La ciudad blanca sube por la ladera en siete anillos de murallas, uno sobre otro. Desde la torre más alta se ve, al otro lado del río, la sombra de las montañas de Mordor. Queda poco, pero es la parte más dura.' },
    { key: 'cirithungol', name: 'Cirith Ungol', region: 'Mordor', at: 0.92, x: 1235, y: 815,
      story: 'Una escalera interminable tallada en la roca y un paso estrecho entre las montañas. Del otro lado la tierra es gris y el aire pesa. Cada paso cuenta doble cuando las piernas ya no quieren más.' },
    { key: 'doom', name: 'Monte del Destino', region: 'Mordor', at: 1, x: 1360, y: 820,
      story: 'La montaña de fuego por fin está a tus pies. Llegaste caminando, día tras día, sin atajos. Lo que hay que dejar acá queda atrás: el viaje de este mes está completo.' },
  ];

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
    return { unit: g.unit, goal: g.goal, stepsPerKm: g.stepsPerKm || W.DEFAULT.stepsPerKm };
  };
  /** Kilómetros = pasos / pasos por kilómetro (sin redondear: se redondea solo al mostrar). */
  W.stepsToKm = (steps, stepsPerKm) => steps / stepsPerKm;

  /** Estado del viaje de un mes (AAAA-MM). */
  W.month = (s, ym) => {
    const { from, to, days } = W.monthRange(ym);
    const today = U.todayISO();
    let steps = 0, stepDays = 0;
    for (const a of s.activities) if (a.date >= from && a.date <= to && a.steps != null) { steps += a.steps; stepDays++; }
    const { unit, goal, stepsPerKm } = W.goalFor(s, ym);
    const km = W.stepsToKm(steps, stepsPerKm);
    const done = unit === 'km' ? km : steps;
    const progress = goal > 0 ? Math.min(1, done / goal) : 0;
    const reached = W.STOPS.filter(p => p.at <= progress + 1e-9);
    const next = W.STOPS.find(p => p.at > progress + 1e-9) || null;
    const past = to < today, current = from <= today && today <= to;
    const elapsed = past ? days : current ? U.diffDays(from, today) + 1 : 0;
    const left = current ? days - elapsed + 1 : 0; // incluye hoy
    const remaining = Math.max(0, goal - done);
    return {
      ym, from, to, days, elapsed, left, past, current, unit, goal, steps, km, stepsPerKm, stepDays, done, progress,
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
  W.segmentAt = progress => {
    for (let i = 0; i < W.STOPS.length - 1; i++) {
      const a = W.STOPS[i].at, b = W.STOPS[i + 1].at;
      if (progress < b) return { i, t: (progress - a) / (b - a) };
    }
    return { i: W.STOPS.length - 2, t: 1 };
  };

  /** Cantidad en la unidad del mes: "45,2 km" o "58.400 pasos". */
  W.fmtAmount = (v, unit) => unit === 'km' ? `${U.fmtFixed(v, 2)} km` : `${U.fmt(Math.round(v), 0)} pasos`;

  root.W = W;
  if (typeof module !== 'undefined') module.exports = W;
})(typeof window !== 'undefined' ? window : globalThis);
