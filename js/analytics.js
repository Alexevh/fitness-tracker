/* Cálculos: tendencia, progreso al objetivo, periodos entre mediciones y correlaciones.
   Las correlaciones describen coincidencias temporales; no prueban causalidad. */
(function (root) {
  'use strict';
  const U = root.U;
  const A = {};

  A.weights = s => s.measurements.filter(m => m.weight != null).map(m => ({ date: m.date, v: m.weight }));

  /** Media móvil por ventana de días (incluye las mediciones de los últimos `win` días). */
  A.movingAvg = (pts, win = 7) => {
    const out = []; let j = 0, sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const d = U.dayNum(pts[i].date);
      sum += pts[i].v;
      while (U.dayNum(pts[j].date) <= d - win) { sum -= pts[j].v; j++; }
      out.push({ date: pts[i].date, v: sum / (i - j + 1) });
    }
    return out;
  };

  /** Tendencia lineal de las últimas `days` jornadas. Requiere ≥3 mediciones en ≥7 días. */
  A.trend = (pts, days = 28) => {
    if (pts.length < 3) return null;
    const last = U.dayNum(pts[pts.length - 1].date);
    const sel = pts.filter(p => U.dayNum(p.date) > last - days);
    if (sel.length < 3) return null;
    const xs = sel.map(p => U.dayNum(p.date)), ys = sel.map(p => p.v);
    const span = xs[xs.length - 1] - xs[0];
    if (span < 7) return null;
    const r = U.linreg(xs, ys);
    return { perWeek: r.slope * 7, slope: r.slope, n: sel.length, span, days };
  };

  /** Valor del plan lineal (inicio → objetivo) en una fecha; null fuera del rango. */
  A.planAt = (g, iso) => {
    if (!g || g.target == null || g.start == null || !g.startDate || !g.targetDate) return null;
    const tot = U.diffDays(g.startDate, g.targetDate);
    const t = U.diffDays(g.startDate, iso);
    if (tot <= 0 || t < 0 || t > tot) return null;
    return g.start + (g.target - g.start) * t / tot;
  };

  A.goal = s => {
    const pts = A.weights(s), p = s.profile;
    if (!pts.length && p.startWeight == null) return null;
    const cur = pts.length ? pts[pts.length - 1] : null;
    const start = p.startWeight != null ? p.startWeight : (pts[0] ? pts[0].v : null);
    const startDate = p.startDate || (pts[0] ? pts[0].date : null);
    const ma = A.movingAvg(pts);
    const g = {
      pts, ma, cur, start, startDate,
      smooth: ma.length ? ma[ma.length - 1].v : null,
      trend: A.trend(pts),
      target: p.targetWeight, targetDate: p.targetDate,
      min: pts.length ? Math.min(...pts.map(x => x.v)) : null,
    };
    if (cur && start != null) g.changeFromStart = cur.v - start;
    if (g.target != null && start != null && cur) {
      const total = g.target - start;
      g.dir = Math.sign(total);
      g.remaining = g.target - cur.v;
      g.progress = total === 0 ? 100 : Math.max(0, Math.min(100, (cur.v - start) / total * 100));
      g.reached = g.dir < 0 ? cur.v <= g.target : g.dir > 0 ? cur.v >= g.target : true;
    }
    const today = U.todayISO();
    if (g.targetDate) {
      g.daysLeft = U.diffDays(today, g.targetDate);
      if (g.remaining != null && g.daysLeft > 0 && !g.reached) g.neededPerWeek = g.remaining / g.daysLeft * 7;
      if (cur) {
        const plan = A.planAt(g, cur.date);
        if (plan != null) { g.planAtCur = plan; g.vsPlan = cur.v - plan; }
      }
    }
    if (g.trend && g.remaining != null && !g.reached && g.smooth != null) {
      const rem = g.target - g.smooth;
      g.projectionKnown = true;
      if (Math.sign(rem) === Math.sign(g.trend.slope) && Math.abs(g.trend.slope) > 1e-4) {
        const d = rem / g.trend.slope;
        g.projected = d < 3650 ? U.addDays(cur.date, Math.max(0, Math.round(d))) : null;
      } else g.projected = null;
    }
    if (s.profile.height && cur) g.bmi = cur.v / ((s.profile.height / 100) ** 2);
    return g;
  };

  A.METRICS = {
    steps: { key: 'stepsPerDay', label: 'Pasos por día', short: 'pasos/día', dec: 0, color: 'var(--c-steps)' },
    weights: { key: 'weightsPerWeek', label: 'Pesas por semana', short: 'min/sem', dec: 0, color: 'var(--c-weights)' },
    karate: { key: 'karatePerWeek', label: 'Karate por semana', short: 'h/sem', dec: 1, color: 'var(--c-karate)' },
    // El sueño usa su propia cobertura: noches con sueño anotado.
    sleep: { key: 'sleepPerNight', label: 'Sueño por noche', short: 'h/noche', dec: 1, color: 'var(--c-sleep)', covKey: 'sleepCoverage' },
    // El ayuno no depende del registro diario de actividad: cuenta desde el primer ayuno registrado.
    fasting: { key: 'fastingPerWeek', label: 'Ayuno por semana', short: 'h/sem', dec: 0, color: 'var(--c-fast)', ownCoverage: true },
  };

  // ---------- Ayunos ----------
  A.fastRange = (f, now = Date.now()) => [U.dtMs(f.start), f.end ? U.dtMs(f.end) : now];
  A.fastHours = (f, now = Date.now()) => { const [a, b] = A.fastRange(f, now); return Math.max(0, (b - a) / 36e5); };
  A.fastHit = f => !!f.end && A.fastHours(f) >= f.targetH - 1e-9;
  const dayStartMs = iso => U.isoToDate(iso).getTime();
  /** Horas de ayuno dentro de [desde 00:00, hasta 00:00). */
  A.fastHoursBetween = (s, fromISO, toISO, now = Date.now()) => {
    const a = dayStartMs(fromISO), b = dayStartMs(toISO);
    let h = 0;
    for (const f of s.fasts) {
      const [x, y] = A.fastRange(f, now);
      const lo = Math.max(a, x), hi = Math.min(b, y);
      if (hi > lo) h += (hi - lo) / 36e5;
    }
    return h;
  };
  /** Días seguidos (por fecha de fin, hasta hoy o ayer) con al menos un ayuno que cumplió su meta. */
  A.fastStreak = s => {
    const set = new Set(s.fasts.filter(A.fastHit).map(f => f.end.slice(0, 10)));
    let d = U.todayISO();
    if (!set.has(d)) d = U.addDays(d, -1);
    let n = 0;
    while (set.has(d)) { n++; d = U.addDays(d, -1); }
    return n;
  };
  /** Ayunos terminados en los últimos `days` días (por fecha de fin). */
  A.fastStats = (s, days = 30) => {
    const from = U.addDays(U.todayISO(), -(days - 1));
    const done = s.fasts.filter(f => f.end && f.end.slice(0, 10) >= from);
    const hrs = done.map(f => A.fastHours(f));
    return {
      days, list: done, count: done.length, avg: U.mean(hrs), longest: hrs.length ? Math.max(...hrs) : null,
      total: hrs.reduce((a, b) => a + b, 0), hit: done.filter(A.fastHit).length, streak: A.fastStreak(s),
    };
  };

  /**
   * Periodos entre mediciones de peso. Con minDays > 1 se agrupan mediciones consecutivas
   * hasta cubrir al menos ese lapso. La actividad se suma desde el día de la medición inicial
   * hasta el día anterior a la medición final.
   */
  A.periods = (s, minDays = 1) => {
    const pts = A.weights(s);
    if (pts.length < 2) return [];
    const act = new Map(s.activities.map(a => [a.date, a]));
    const fasts = s.fasts || [];
    const firstFast = fasts.length ? fasts[0].start.slice(0, 10) : null;
    const now = Date.now();
    const out = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = i + 1;
      while (j < pts.length && U.diffDays(pts[i].date, pts[j].date) < minDays) j++;
      if (j >= pts.length) break;
      const a = pts[i], b = pts[j], days = U.diffDays(a.date, b.date);
      let logged = 0, steps = 0, stepsDays = 0, wmin = 0, kh = 0, sleep = 0, sleepDays = 0;
      const base = U.dayNum(a.date);
      for (let d = 0; d < days; d++) {
        const x = act.get(U.fromDayNum(base + d));
        if (!x) continue;
        logged++;
        if (x.steps != null) { steps += x.steps; stepsDays++; }
        wmin += x.weightsMin || 0; kh += x.karateHours || 0;
        if (x.sleepHours != null) { sleep += x.sleepHours; sleepDays++; }
      }
      out.push({
        sleepPerNight: sleepDays ? sleep / sleepDays : null, sleepCoverage: sleepDays / days,
        from: a.date, to: b.date, days, w0: a.v, w1: b.v, dw: b.v - a.v, rate: (b.v - a.v) / days * 7,
        logged, coverage: logged / days, stepsTotal: steps, weightsTotal: wmin, karateTotal: kh,
        stepsPerDay: stepsDays ? steps / stepsDays : null,
        weightsPerWeek: logged ? wmin / logged * 7 : null,
        karatePerWeek: logged ? kh / logged * 7 : null,
        fastTotal: firstFast && a.date >= firstFast ? A.fastHoursBetween(s, a.date, b.date, now) : null,
      });
      const last = out[out.length - 1];
      last.fastingPerWeek = last.fastTotal != null ? last.fastTotal / days * 7 : null;
      i = j;
    }
    return out;
  };

  A.MIN_COVERAGE = 0.5;
  A.correlate = (periods, metric) => {
    const M = A.METRICS[metric], k = M.key;
    const sel = periods.filter(p => (M.ownCoverage || p[M.covKey || 'coverage'] >= A.MIN_COVERAGE) && p[k] != null);
    const n = sel.length;
    const r = n >= 4 ? U.pearson(sel.map(p => p[k]), sel.map(p => p.rate)) : null;
    let terc = null;
    if (n >= 6) {
      const sorted = [...sel].sort((a, b) => a[k] - b[k]);
      const t = Math.floor(n / 3);
      const part = arr => ({ x: U.mean(arr.map(p => p[k])), rate: U.mean(arr.map(p => p.rate)) });
      terc = { lo: part(sorted.slice(0, t)), hi: part(sorted.slice(n - t)), size: t };
    }
    return { n, r, sel, terc, excluded: periods.length - n };
  };
  A.strength = r => { const a = Math.abs(r); return a < 0.2 ? 'muy débil o nula' : a < 0.4 ? 'débil' : a < 0.6 ? 'moderada' : a < 0.8 ? 'fuerte' : 'muy fuerte'; };

  // ---------- Semanas y rachas (semana de lunes a domingo) ----------
  A.weekStart = iso => U.addDays(iso, -U.weekday(iso));
  A.weekStats = (s, ws, byDate) => {
    byDate = byDate || new Map(s.activities.map(a => [a.date, a]));
    const today = U.todayISO();
    let logged = 0, steps = 0, stepsDays = 0, wmin = 0, kh = 0, elapsed = 0, sleep = 0, sleepDays = 0;
    for (let i = 0; i < 7; i++) {
      const d = U.addDays(ws, i);
      if (d > today) break;
      elapsed++;
      const x = byDate.get(d);
      if (!x) continue;
      logged++;
      if (x.steps != null) { steps += x.steps; stepsDays++; }
      wmin += x.weightsMin || 0; kh += x.karateHours || 0;
      if (x.sleepHours != null) { sleep += x.sleepHours; sleepDays++; }
    }
    return { sleepAvg: sleepDays ? sleep / sleepDays : null, sleepDays, start: ws, end: U.addDays(ws, 6), elapsed, logged, steps, stepsAvg: stepsDays ? steps / stepsDays : null, wmin, kh };
  };
  A.weeks = (s, n) => {
    const byDate = new Map(s.activities.map(a => [a.date, a]));
    const cur = A.weekStart(U.todayISO());
    return Array.from({ length: n }, (_, i) => A.weekStats(s, U.addDays(cur, -7 * i), byDate));
  };
  A.streak = s => {
    const set = new Set(s.activities.map(a => a.date));
    let d = U.todayISO();
    if (!set.has(d)) d = U.addDays(d, -1);
    let n = 0;
    while (set.has(d)) { n++; d = U.addDays(d, -1); }
    return n;
  };

  // ---------- Series al fallo ----------
  /**
   * Progreso de una serie al fallo (situps o pushups): cada registro, el mejor, el último, el primero y
   * si el último es un récord nuevo (supera todo lo anterior).
   */
  A.maxSet = (s, key) => {
    const pts = s.activities.filter(a => a[key] != null && a[key] > 0).map(a => ({ date: a.date, v: a[key] }));
    if (!pts.length) return { pts, n: 0 };
    let best = pts[0];
    for (const p of pts) if (p.v > best.v) best = p;
    const last = pts[pts.length - 1], first = pts[0];
    const prevBest = pts.slice(0, -1).reduce((m, p) => Math.max(m, p.v), 0);
    return { pts, n: pts.length, best, last, first, isRecord: pts.length > 1 && last.v > prevBest, prevBest };
  };
  /** Mejor marca antes de una fecha (excluida): para saber si un registro nuevo es récord. */
  A.bestBefore = (s, key, iso, excludeId) =>
    s.activities.reduce((m, a) => a.id !== excludeId && a.date !== iso && a[key] != null && a[key] > m ? a[key] : m, 0);

  root.A = A;
  if (typeof module !== 'undefined') module.exports = A;
})(typeof window !== 'undefined' ? window : globalThis);
