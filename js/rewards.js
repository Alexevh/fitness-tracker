/* Recompensas: puntuación semanal, saldo de puntos y niveles por peso.
   Funciones puras sobre el estado; la persistencia está en store.js. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const R = {};

  R.CATEGORIES = ['Pintura y arte', 'Tecnología', 'Videojuegos', 'Karate y entrenamiento', 'Libros', 'Entretenimiento', 'Otros'];
  // Umbral = peso máximo para estar en ese nivel. El nivel 1 es todo lo que está por encima del nivel 2.
  R.DEFAULT_LEVELS = [
    { name: 'Gordo mórbido', weight: null },
    { name: 'Gordo', weight: 98.99 },
    { name: 'Gordito', weight: 89.99 },
    { name: 'En forma', weight: 84.99 },
    { name: 'Flaco', weight: 79.99 },
  ];
  R.LEVEL_NAMES = R.DEFAULT_LEVELS.map(l => l.name);
  R.N_LEVELS = R.DEFAULT_LEVELS.length;
  R.defaultLevels = () => R.DEFAULT_LEVELS.map(l => ({ ...l }));
  R.EXAMPLE_REWARDS = [
    { name: 'Un libro', category: 'Libros', cost: 400, description: '' },
    { name: 'Un tubo de óleo', category: 'Pintura y arte', cost: 600, description: '' },
    { name: 'Un pincel de calidad', category: 'Pintura y arte', cost: 800, description: '' },
    { name: 'Un videojuego', category: 'Videojuegos', cost: 1500, description: '' },
    { name: 'Materiales de pintura', category: 'Pintura y arte', cost: 2500, description: '' },
    { name: 'Equipamiento de karate', category: 'Karate y entrenamiento', cost: 3000, description: '' },
    { name: 'Compra especial', category: 'Otros', cost: 5000, description: '' },
  ];

  // ---------- Puntuación semanal (semana de lunes a domingo) ----------
  R.ACTIONS = [
    { key: 'weight', label: 'Registrar peso semanal', pts: 10, auto: true },
    { key: 'measures', label: 'Registrar medidas corporales', pts: 10, auto: true },
    { key: 'diet', label: 'Cumplir el plan alimentario', pts: 50, auto: false },
    { key: 'water', label: 'Cumplir objetivo de hidratación', pts: 15, auto: false },
    { key: 'exercise', label: 'Realizar 3 sesiones de ejercicio', pts: 30, auto: true },
    { key: 'karate', label: 'Practicar karate', pts: 15, perSession: true, maxSessions: 3, auto: true },
    { key: 'activity', label: 'Cumplir objetivo de actividad física', pts: 20, auto: true },
  ];
  R.MANUAL = R.ACTIONS.filter(a => !a.auto).map(a => a.key);
  R.BONUS = { loss1: 35, loss05: 20, maintain: 10, waist: 30, streak4: 100 };
  R.MIN_STEP_DAYS = 4;    // días con pasos anotados para evaluar el objetivo de actividad
  R.MAINTAIN_KG = 0.2;    // subir hasta esto cuenta como mantener el peso
  const BODY = ['waist', 'back', 'legs', 'arms'];

  R.weekStart = iso => U.addDays(iso, -U.weekday(iso));
  const inWeek = (d, ws) => d >= ws && d <= U.addDays(ws, 6);
  const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
  const weekWeights = (s, ws) => s.measurements.filter(m => m.weight != null && inWeek(m.date, ws)).map(m => m.weight);
  const ses = n => `${n} ${n === 1 ? 'sesión' : 'sesiones'}`;

  /** Semanas seguidas con al menos un pesaje, terminando en la semana ws. */
  R.weighStreak = (s, ws) => {
    const set = new Set(s.measurements.filter(m => m.weight != null).map(m => R.weekStart(m.date)));
    let n = 0;
    for (let w = ws; set.has(w); w = U.addDays(w, -7)) n++;
    return n;
  };

  /**
   * Evalúa la semana que empieza el lunes ws. manual: { diet, water } confirmados por el usuario.
   * Devuelve las acciones (con puntos ganados y máximos), las bonificaciones y el total.
   */
  R.weekEval = (s, ws, manual = {}) => {
    ws = R.weekStart(ws);
    const we = U.addDays(ws, 6);
    const ms = s.measurements.filter(m => inWeek(m.date, ws));
    const acts = s.activities.filter(a => inWeek(a.date, ws));
    const wIn = ms.filter(m => m.weight != null);
    const bodyIn = ms.filter(m => BODY.some(k => m[k] != null));
    const gym = acts.filter(a => a.weightsMin > 0).length;
    const karate = acts.filter(a => a.karateHours > 0).length;
    const stepDays = acts.filter(a => a.steps != null);
    const stepsAvg = stepDays.length ? U.mean(stepDays.map(a => a.steps)) : null;
    const goal = s.goals.steps;

    const res = {};
    res.weight = [wIn.length > 0, wIn.length ? `${wIn.length} ${wIn.length === 1 ? 'pesaje' : 'pesajes'} en la semana` : 'Sin pesajes en la semana'];
    res.measures = [bodyIn.length > 0, bodyIn.length ? 'Perímetros registrados' : 'Sin cintura, espalda, piernas ni brazos en la semana'];
    res.diet = [!!manual.diet, 'Lo confirmás vos al cerrar la semana'];
    res.water = [!!manual.water, 'Lo confirmás vos al cerrar la semana'];
    res.exercise = [gym >= 3, `${ses(gym)} de pesas de 3`];
    res.karate = [karate > 0, `${ses(Math.min(karate, 3))} de 3 que suman puntos${karate > 3 ? ` (hiciste ${karate})` : ''}`];
    res.activity = !goal ? [false, 'Definí una meta de pasos diarios en Objetivos']
      : stepDays.length < R.MIN_STEP_DAYS ? [false, `Pasos anotados en ${stepDays.length} ${stepDays.length === 1 ? 'día' : 'días'}: hacen falta al menos ${R.MIN_STEP_DAYS}`]
      : [stepsAvg >= goal, `Promedio de ${U.fmt(Math.round(stepsAvg), 0)} pasos por día (meta ${U.fmt(goal, 0)})`];

    const items = R.ACTIONS.map(a => {
      const [done, detail] = res[a.key];
      const max = a.perSession ? a.pts * a.maxSessions : a.pts;
      const pts = !done ? 0 : a.perSession ? a.pts * Math.min(karate, a.maxSessions) : a.pts;
      return { key: a.key, label: a.label, auto: a.auto, done, pts, max, detail };
    });

    // Peso: promedio de la semana frente al de la última semana anterior con pesajes (hasta 4 semanas atrás).
    // Usar promedios suaviza las variaciones de un día para el otro.
    let ref = null;
    for (let k = 1; k <= 4 && !ref; k++) {
      const pw = U.addDays(ws, -7 * k), v = weekWeights(s, pw);
      if (v.length) ref = U.mean(v);
    }
    const bonuses = [];
    const wb = { key: 'weight', label: 'Bajar o mantener el peso', pts: 0, max: R.BONUS.loss1, done: false };
    if (!wIn.length) wb.detail = 'Sin pesajes en la semana';
    else if (ref == null) wb.detail = 'Sin pesajes en las 4 semanas anteriores para comparar';
    else {
      const cur = U.mean(wIn.map(m => m.weight)), d = round(cur - ref, 2);
      wb.detail = `Promedio de ${U.fmt(cur, 1)} kg frente a ${U.fmt(ref, 1)} kg (${U.signed(d, 2)} kg)`;
      if (d <= -1) Object.assign(wb, { label: 'Bajaste al menos 1 kg', pts: R.BONUS.loss1, done: true });
      else if (d <= -0.5) Object.assign(wb, { label: 'Bajaste al menos 0,5 kg', pts: R.BONUS.loss05, done: true });
      else if (d <= R.MAINTAIN_KG) Object.assign(wb, { label: 'Mantuviste el peso', pts: R.BONUS.maintain, done: true });
    }
    bonuses.push(wb);

    const waistIn = ms.filter(m => m.waist != null);
    const waistPrev = s.measurements.filter(m => m.waist != null && m.date < ws);
    const xb = { key: 'waist', label: 'Reducir la cintura al menos 1 cm', pts: 0, max: R.BONUS.waist, done: false };
    if (!waistIn.length) xb.detail = 'Sin medida de cintura en la semana';
    else if (!waistPrev.length) xb.detail = 'Sin una medida de cintura anterior para comparar';
    else {
      const a = waistPrev[waistPrev.length - 1].waist, b = waistIn[waistIn.length - 1].waist, d = round(b - a, 1);
      xb.detail = `${U.fmt(a, 1)} → ${U.fmt(b, 1)} cm (${U.signed(d, 1)} cm)`;
      if (d <= -1) Object.assign(xb, { pts: R.BONUS.waist, done: true });
    }
    bonuses.push(xb);

    const streak = R.weighStreak(s, ws);
    const sb = { key: 'streak', label: 'Completar 4 semanas de seguimiento', pts: 0, max: R.BONUS.streak4, done: false,
      detail: streak ? `${streak} ${streak === 1 ? 'semana seguida' : 'semanas seguidas'} con pesaje` : 'Esta semana no hubo pesaje' };
    if (streak > 0 && streak % 4 === 0) Object.assign(sb, { pts: R.BONUS.streak4, done: true });
    else if (streak) sb.detail += ` · ${4 - streak % 4} más para la bonificación`;
    bonuses.push(sb);

    const total = items.reduce((t, x) => t + x.pts, 0) + bonuses.reduce((t, x) => t + x.pts, 0);
    return { week: ws, end: we, items, bonuses, total, inProgress: we >= U.todayISO() };
  };

  // ---------- Saldo y semanas ----------
  R.balance = s => s.ledger.reduce((t, e) => t + (e.type === 'earn' ? e.amount : -e.amount), 0);
  R.earned = s => s.ledger.reduce((t, e) => t + (e.type === 'earn' ? e.amount : 0), 0);
  R.evaluation = (s, ws) => s.evaluations.find(e => e.week === ws) || null;
  /** Semana actual y las n anteriores, de la más reciente a la más vieja. */
  R.recentWeeks = (n = 8) => { const cur = R.weekStart(U.todayISO()); return Array.from({ length: n + 1 }, (_, i) => U.addDays(cur, -7 * i)); };
  /** Semanas terminadas, sin cerrar y con algún registro, de la más reciente a la más vieja. */
  R.pendingWeeks = (s, n = 8) => R.recentWeeks(n).slice(1).filter(ws => !R.evaluation(s, ws)
    && (s.measurements.some(m => inWeek(m.date, ws)) || s.activities.some(a => inWeek(a.date, ws))));

  // ---------- Niveles por peso ----------
  R.base = s => {
    const ws = s.measurements.filter(m => m.weight != null);
    const start = s.profile.startWeight != null ? s.profile.startWeight : (ws.length ? ws[0].weight : null);
    return { start, target: s.profile.targetWeight, cur: ws.length ? ws[ws.length - 1] : null, weights: ws };
  };
  /**
   * Umbral de cada nivel. El nivel 1 parte del peso inicial; el último usa el objetivo si no tiene uno fijo.
   * Los umbrales vacíos se reparten en línea recta entre los fijados vecinos.
   */
  R.thresholds = (levels, start, target) => {
    const n = levels.length;
    const fixed = levels.map((l, i) => i === 0 ? start : l.weight != null ? l.weight : i === n - 1 ? target : null);
    return fixed.map((v, i) => {
      if (v != null) return v;
      let a = i - 1; while (fixed[a] == null) a--;
      let b = i + 1; while (fixed[b] == null) b++;
      return round(fixed[a] + (fixed[b] - fixed[a]) * (i - a) / (b - a), 2);
    });
  };
  const reaches = (w, th, dir) => (w - th) * dir >= -1e-9;
  R.levelInfo = s => {
    const { start, target, cur, weights } = R.base(s);
    const names = s.levels.map(l => l.name);
    // Si todos los niveles tienen umbral fijo alcanza con el peso inicial; si no, hace falta el objetivo para repartirlos.
    const allFixed = s.levels.every((l, i) => i === 0 || l.weight != null);
    if (start == null || (!allFixed && (target == null || start === target))) return { ok: false, start, target, cur, names };
    const th = R.thresholds(s.levels, start, target);
    const dir = Math.sign(th[th.length - 1] - th[1]) || Math.sign((target != null ? target : th[1]) - start);
    if (!dir) return { ok: false, start, target, cur, names };
    let level = 0;
    if (cur) for (let i = 1; i < th.length; i++) if (reaches(cur.weight, th[i], dir)) level = i;
    const next = level < th.length - 1 ? level + 1 : null;
    const info = { ok: true, start, target, cur, names, dir, th, level, next, weights };
    if (cur && next != null) {
      const span = th[next] - th[level];
      info.progress = Math.max(0, Math.min(1, span ? (cur.weight - th[level]) / span : 1));
      info.toNext = round(Math.abs(th[next] - cur.weight), 2);
    } else info.progress = cur ? 1 : 0;
    return info;
  };
  /** Registra como hitos los niveles alcanzados por algún pesaje (la primera vez). Devuelve true si agregó alguno. */
  R.syncMilestones = s => {
    const info = R.levelInfo(s);
    if (!info.ok) return false;
    const have = new Set(s.milestones.map(m => m.level));
    let changed = false;
    for (const m of info.weights) {
      for (let i = 1; i < info.th.length; i++) {
        if (have.has(i) || !reaches(m.weight, info.th[i], info.dir)) continue;
        s.milestones.push({ level: i, name: info.names[i], threshold: info.th[i], weight: m.weight, date: m.date });
        have.add(i); changed = true;
      }
    }
    if (changed) s.milestones.sort((a, b) => a.level - b.level);
    return changed;
  };

  root.R = R;
  if (typeof module !== 'undefined') module.exports = R;
})(typeof window !== 'undefined' ? window : globalThis);
