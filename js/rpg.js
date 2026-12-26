/* RPG de evolución física y marcial: lógica pura (sin interfaz ni almacenamiento).
   Todo se calcula a partir de los registros que ya existen en la app:
     - Constitución: mediciones de peso (+ peso inicial/objetivo y altura de Objetivos).
     - Fuerza: minutos de pesas por día; series al fallo de flexiones y abdominales (un valor por día = mejor serie).
     - Dominio marcial: horas de karate por día + exámenes de cinturón (lo único que se carga en este módulo).
   Lo único que se guarda aparte (state.rpg) es lo que no existe en otro lado: configuración, sistema de
   cinturones, exámenes aprobados, apariencia del personaje y logros desbloqueados (permanentes).
   Así los indicadores se pueden reconstruir desde los registros originales en cualquier fecha. */
(function (root) {
  'use strict';
  const U = root.U || (typeof require !== 'undefined' ? require('./utils.js') : null);

  // ---------- Configuración por defecto (todo es configurable) ----------
  const DEFAULT_CONFIG = {
    weights: { sessionsWeek: 3, minSession: 30, milestonesH: [5, 15, 30, 60, 100, 200] },
    pushups: { milestones: [10, 20, 30, 40, 50, 75, 100] },
    situps: { milestones: [20, 30, 40, 50, 75, 100, 150] },
    karate: { milestonesH: [10, 25, 50, 100, 200, 400, 800] },
    constitution: { smoothDays: 7, steps: [25, 50, 75, 100] }, // % del camino entre peso inicial y objetivo
    points: { weightsSession: 10, weightsWeekGoal: 25, karateSession: 10, record: 15, milestone: 50, exam: 200, dailyCap: 30 },
    levels: { base: 100, exp: 1.5 },
  };

  // Sistema de cinturones por defecto (Kyokushin, orden del usuario). Colores sRGB para la interfaz.
  const DEFAULT_BELTS = [
    { id: 'blanco', name: 'Blanco', color: '#EDEDEA', stripe: null },
    { id: 'naranja', name: 'Naranja', color: '#AF2910', stripe: null },
    { id: 'azul', name: 'Azul', color: '#161990', stripe: null },
    { id: 'azul-amarilla', name: 'Azul barra amarilla', color: '#161990', stripe: '#F9E43F' },
    { id: 'amarillo', name: 'Amarillo', color: '#F9E43F', stripe: null },
    { id: 'amarillo-verde', name: 'Amarillo barra verde', color: '#F9E43F', stripe: '#0D592B' },
    { id: 'verde', name: 'Verde', color: '#0D592B', stripe: null },
    { id: 'verde-marron', name: 'Verde barra marrón', color: '#0D592B', stripe: '#502D14' },
    { id: 'marron', name: 'Marrón', color: '#502D14', stripe: null },
    { id: 'marron-negro', name: 'Marrón barra negro', color: '#502D14', stripe: '#272727' },
    { id: 'negro', name: 'Negro (shodan)', color: '#272727', stripe: '#DAA63C' },
  ];

  // Personaje elegido entre los predefinidos (imágenes pre-renderizadas en css/images/rpg/<preset>/).
  const PRESETS = [
    { id: 'hombre', name: 'Hombre' }, { id: 'hombre-barba', name: 'Hombre con barba' },
    { id: 'mujer', name: 'Mujer' }, { id: 'mujer-2', name: 'Mujer 2' },
  ];
  const DEFAULT_CHARACTER = { preset: 'hombre', name: '' };

  const empty = () => ({
    config: clone(DEFAULT_CONFIG),
    belts: clone(DEFAULT_BELTS),
    startBelt: 'blanco',  // cinturón con el que se empieza (antes del primer examen registrado)
    exams: [],            // { id, date, belt, notes } — solo por acción explícita del usuario
    character: { ...DEFAULT_CHARACTER },
    achievements: [],     // { id, kind, title, date, unlockedAt } — nunca se borran
  });

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = x => Math.round(x * 10) / 10;

  // Config efectiva: mezcla lo guardado con los valores por defecto (claves nuevas quedan con su default).
  function cfgOf(s) {
    const c = clone(DEFAULT_CONFIG);
    const saved = s.rpg && s.rpg.config;
    if (saved && typeof saved === 'object')
      for (const k of Object.keys(c)) if (saved[k] && typeof saved[k] === 'object') Object.assign(c[k], saved[k]);
    return c;
  }
  const beltsOf = s => (s.rpg && Array.isArray(s.rpg.belts) && s.rpg.belts.length) ? s.rpg.belts : DEFAULT_BELTS;

  // ---------- Semanas (lunes a domingo) ----------
  const weekStart = iso => U.addDays(iso, -U.weekday(iso));

  // ---------- Constitución (peso) ----------
  /** Peso suavizado: promedio de las mediciones de los últimos `days` días hasta `asOf` (o la última anterior). */
  function smoothWeight(s, asOf, days) {
    const ms = s.measurements.filter(m => m.weight != null && m.date <= asOf);
    if (!ms.length) return null;
    const from = U.addDays(asOf, -(days - 1));
    const win = ms.filter(m => m.date >= from);
    const use = win.length ? win : [ms[ms.length - 1]];
    return U.mean(use.map(m => m.weight));
  }
  // Grasa visual 0..1 a partir del IMC (aprox. 20 → delgado, 36+ → obesidad marcada).
  const fatFromBMI = bmi => clamp((bmi - 20) / 16, 0, 1);

  function constitution(s, cfg, asOf) {
    const p = s.profile || {};
    const ms = s.measurements.filter(m => m.weight != null && m.date <= asOf);
    const current = smoothWeight(s, asOf, cfg.constitution.smoothDays);
    const start = p.startWeight != null ? p.startWeight : (ms[0] ? ms[0].weight : null);
    const target = p.targetWeight;
    const out = { hasData: current != null, current, start, target, progress: null, fat: null, bmi: null };
    if (current == null) return out;
    if (start != null && target != null && start !== target)
      out.progress = clamp((start - current) / (start - target), 0, 1.25);
    const hM = p.height ? p.height / 100 : null;
    if (hM) { out.bmi = current / (hM * hM); out.fat = fatFromBMI(out.bmi); }
    else out.fat = out.progress != null ? clamp(0.9 - 0.7 * out.progress, 0, 1) : 0.6;
    return out;
  }

  // ---------- Fuerza ----------
  function maxSetInfo(s, key, asOf, milestones) {
    const pts = s.activities.filter(a => a.date <= asOf && a[key] != null && a[key] > 0).map(a => ({ date: a.date, v: a[key] }));
    if (!pts.length) return { n: 0, best: null, first: null, last: null, improvement: null, records: [], milestones: [] };
    let best = 0; const records = [];
    for (const p of pts) { if (p.v > best) { if (best > 0) records.push(p); best = p.v; } }
    const first = pts[0], last = pts[pts.length - 1];
    const bestPt = pts.reduce((m, p) => p.v > m.v ? p : m, pts[0]);
    const reached = [];
    for (const th of milestones) { const hit = pts.find(p => p.v >= th); if (hit) reached.push({ th, date: hit.date }); }
    return { n: pts.length, best: bestPt, first, last, improvement: first.v ? (bestPt.v - first.v) / first.v : null, records, milestones: reached };
  }

  function strength(s, cfg, asOf) {
    const w = cfg.weights;
    const acts = s.activities.filter(a => a.date <= asOf && a.weightsMin > 0);
    let total = 0; const reached = []; let ti = 0;
    for (const a of acts) {
      total += a.weightsMin;
      while (ti < w.milestonesH.length && total >= w.milestonesH[ti] * 60) { reached.push({ th: w.milestonesH[ti], date: a.date }); ti++; }
    }
    // Semanas: la semana en curso solo cuenta si ya cumplió (no se penaliza mientras transcurre).
    const goalMin = w.sessionsWeek * w.minSession;
    const weeks = new Map();
    for (const a of acts) { const k = weekStart(a.date); const e = weeks.get(k) || { min: 0, sessions: 0 }; e.min += a.weightsMin; e.sessions++; weeks.set(k, e); }
    const metWeeks = [...weeks.entries()].filter(([, e]) => e.sessions >= w.sessionsWeek && e.min >= goalMin).map(([k]) => k);
    const cur = weeks.get(weekStart(asOf)) || { min: 0, sessions: 0 };
    const push = maxSetInfo(s, 'pushups', asOf, cfg.pushups.milestones);
    const sit = maxSetInfo(s, 'situps', asOf, cfg.situps.milestones);
    return {
      minutes: total, hours: total / 60, sessions: acts.length, milestones: reached,
      week: { minutes: cur.min, sessions: cur.sessions, goalMin, goalSessions: w.sessionsWeek, met: cur.sessions >= w.sessionsWeek && cur.min >= goalMin },
      metWeeks, pushups: push, situps: sit,
    };
  }

  // ---------- Dominio marcial ----------
  function martial(s, cfg, asOf) {
    const acts = s.activities.filter(a => a.date <= asOf && a.karateHours > 0);
    let total = 0; const reached = []; let ti = 0; const ms = cfg.karate.milestonesH;
    for (const a of acts) {
      total += a.karateHours;
      while (ti < ms.length && total >= ms[ti] - 1e-9) { reached.push({ th: ms[ti], date: a.date }); ti++; }
    }
    const belts = beltsOf(s);
    const exams = ((s.rpg && s.rpg.exams) || []).filter(e => e.date <= asOf).slice().sort((a, b) => a.date.localeCompare(b.date));
    const startId = (s.rpg && s.rpg.startBelt) || belts[0].id;
    const curId = exams.length ? exams[exams.length - 1].belt : startId;
    const idx = Math.max(0, belts.findIndex(b => b.id === curId));
    return { hours: total, sessions: acts.length, milestones: reached, exams, belt: belts[idx], beltIndex: idx, next: belts[idx + 1] || null };
  }

  // ---------- Hitos (todos, con la fecha en que se alcanzaron) ----------
  function milestones(s, cfg, asOf, parts) {
    const { con, str, mar } = parts;
    const out = [];
    for (const m of str.milestones) out.push({ id: `pesas-${m.th}h`, kind: 'fuerza', title: `${m.th} h de pesas`, date: m.date });
    for (const m of str.pushups.milestones) out.push({ id: `flexiones-${m.th}`, kind: 'fuerza', title: `${m.th} flexiones en una serie`, date: m.date });
    for (const m of str.situps.milestones) out.push({ id: `abdominales-${m.th}`, kind: 'fuerza', title: `${m.th} abdominales en una serie`, date: m.date });
    for (const m of mar.milestones) out.push({ id: `karate-${m.th}h`, kind: 'marcial', title: `${m.th} h de karate`, date: m.date });
    for (const e of mar.exams) {
      const b = beltsOf(s).find(x => x.id === e.belt);
      out.push({ id: `cinturon-${e.belt}`, kind: 'marcial', title: `Cinturón ${b ? b.name.toLowerCase() : e.belt}`, date: e.date });
    }
    // Constitución: primera fecha en que el peso suavizado recorrió cada % del camino.
    const p = s.profile || {};
    if (p.startWeight != null && p.targetWeight != null && p.startWeight !== p.targetWeight) {
      const days = [...new Set(s.measurements.filter(m => m.weight != null && m.date <= asOf).map(m => m.date))];
      const steps = cfg.constitution.steps.slice().sort((a, b) => a - b); let si = 0;
      for (const d of days) {
        const w = smoothWeight(s, d, cfg.constitution.smoothDays);
        const prog = (p.startWeight - w) / (p.startWeight - p.targetWeight) * 100;
        while (si < steps.length && prog >= steps[si]) {
          out.push({ id: `constitucion-${steps[si]}`, kind: 'constitucion', title: steps[si] >= 100 ? 'Peso objetivo alcanzado' : `${steps[si]} % del camino al peso objetivo`, date: d });
          si++;
        }
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  }

  // ---------- Puntos y nivel ----------
  function points(s, cfg, asOf, parts) {
    const P = cfg.points, w = cfg.weights;
    let training = 0;
    for (const a of s.activities) {
      if (a.date > asOf) continue;
      let day = 0;
      if (a.weightsMin > 0) day += P.weightsSession * Math.min(1, a.weightsMin / w.minSession);
      if (a.karateHours > 0) day += P.karateSession;
      training += Math.min(day, P.dailyCap); // un día con muchos registros no da puntos desproporcionados
    }
    training += parts.str.metWeeks.length * P.weightsWeekGoal;
    const performance = (parts.str.pushups.records.length + parts.str.situps.records.length) * P.record;
    const ms = parts.ms.filter(m => !m.id.startsWith('cinturon-'));
    const milestonesPts = ms.length * P.milestone;
    const exams = parts.mar.exams.length * P.exam;
    const total = Math.round(training + performance + milestonesPts + exams);
    return { training: Math.round(training), performance, milestones: milestonesPts, exams, total, ...levelFor(total, cfg) };
  }
  /** Nivel L se alcanza con base·(L−1)^exp puntos acumulados. */
  function levelFor(total, cfg) {
    const { base, exp } = cfg.levels;
    const level = Math.floor(Math.pow(total / base, 1 / exp)) + 1;
    const cur = base * Math.pow(level - 1, exp), nxt = base * Math.pow(level, exp);
    return { level, levelFrom: Math.round(cur), levelTo: Math.round(nxt), levelProgress: (total - cur) / (nxt - cur) };
  }

  // ---------- Apariencia (ejes visuales del personaje) ----------
  /** Músculo visual 0..1: horas de pesas acumuladas (curva que se satura) y mejora en las series al fallo.
      Es acumulativo: los días de descanso no lo bajan. */
  function muscleOf(str) {
    const hComp = str.hours / (str.hours + 40);           // 40 h → 0,5 · 200 h → 0,83
    const imp = x => x == null ? null : clamp(x, 0, 1.5) / 1.5; // +150 % de mejora = tope
    const imps = [imp(str.pushups.improvement), imp(str.situps.improvement)].filter(x => x != null);
    const iComp = imps.length ? U.mean(imps) : 0;
    return clamp(0.8 * hComp + 0.2 * iComp, 0, 1);
  }
  const LEVELS5 = x => x == null ? null : Math.min(4, Math.floor(x * 5));

  // ---------- Cálculo completo a una fecha ----------
  function compute(s, asOf) {
    asOf = asOf || U.todayISO();
    const cfg = cfgOf(s);
    const con = constitution(s, cfg, asOf), str = strength(s, cfg, asOf), mar = martial(s, cfg, asOf);
    const parts = { con, str, mar };
    parts.ms = milestones(s, cfg, asOf, parts);
    const pts = points(s, cfg, asOf, parts);
    const muscle = muscleOf(str);
    return {
      asOf, cfg, constitution: con, strength: str, martial: mar, milestones: parts.ms, points: pts,
      appearance: { fat: con.fat, muscle, fatLevel: LEVELS5(con.fat), muscleLevel: LEVELS5(muscle), belt: mar.belt },
      stats: {
        constitucion: con.progress != null ? Math.round(clamp(con.progress, 0, 1) * 100) : null,
        fuerza: Math.round(muscle * 100),
        marcial: Math.round(clamp(mar.hours / (mar.hours + 100) * 0.6 + (mar.beltIndex / Math.max(1, beltsOf(s).length - 1)) * 0.4, 0, 1) * 100),
      },
    };
  }

  /** Agrega los logros nuevos (con su fecha real). Nunca borra: los logros obtenidos son permanentes. */
  function syncAchievements(s) {
    if (!s.rpg) return false;
    const have = new Set(s.rpg.achievements.map(a => a.id));
    let changed = false;
    for (const m of compute(s).milestones) {
      if (have.has(m.id)) continue;
      s.rpg.achievements.push({ id: m.id, kind: m.kind, title: m.title, date: m.date, unlockedAt: new Date().toISOString() });
      have.add(m.id); changed = true;
    }
    if (changed) s.rpg.achievements.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    return changed;
  }

  // ---------- Validación / saneamiento de lo que guarda el módulo ----------
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const posInt = x => Number.isFinite(x) && x > 0;
  function sanitize(obj) {
    const out = empty();
    if (!obj || typeof obj !== 'object') return out;
    if (obj.config && typeof obj.config === 'object') {
      const r = validateConfig(obj.config);
      out.config = r.value; // lo inválido vuelve al valor por defecto
    }
    if (Array.isArray(obj.belts)) {
      const r = validateBelts(obj.belts);
      if (r.ok) out.belts = r.value;
    }
    if (out.belts.some(b => b.id === obj.startBelt)) out.startBelt = obj.startBelt;
    else out.startBelt = out.belts[0].id;
    const ids = new Set(out.belts.map(b => b.id));
    out.exams = (Array.isArray(obj.exams) ? obj.exams : [])
      .filter(e => e && ISO.test(e.date) && ids.has(e.belt))
      .map(e => ({ id: typeof e.id === 'string' && e.id ? e.id : U.uid(), date: e.date, belt: e.belt, notes: typeof e.notes === 'string' ? e.notes.slice(0, 500) : '' }))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (obj.character && typeof obj.character === 'object')
      for (const k of Object.keys(DEFAULT_CHARACTER)) if (obj.character[k] != null && typeof obj.character[k] === typeof DEFAULT_CHARACTER[k]) out.character[k] = obj.character[k].slice(0, 40);
    if (!PRESETS.some(p => p.id === out.character.preset)) out.character.preset = DEFAULT_CHARACTER.preset;
    out.achievements = (Array.isArray(obj.achievements) ? obj.achievements : [])
      .filter(a => a && typeof a.id === 'string' && ISO.test(a.date))
      .map(a => ({ id: a.id, kind: String(a.kind || ''), title: String(a.title || a.id), date: a.date, unlockedAt: a.unlockedAt || null }));
    return out;
  }

  /** Valida la configuración: devuelve value (completo, con defaults donde falte o sea inválido) y errores por clave "grupo.campo". */
  function validateConfig(raw) {
    const value = clone(DEFAULT_CONFIG), errors = {};
    for (const [g, fields] of Object.entries(DEFAULT_CONFIG)) {
      const src = raw && raw[g];
      if (!src || typeof src !== 'object') continue;
      for (const [k, def] of Object.entries(fields)) {
        const v = src[k];
        if (v == null) continue;
        if (Array.isArray(def)) {
          const list = (Array.isArray(v) ? v : String(v).split(/[;\s]+/)).map(x => U.parseNum(String(x))).filter(x => x != null);
          if (!list.length || list.some(x => !posInt(x))) { errors[`${g}.${k}`] = 'Usá números positivos separados por espacios.'; continue; }
          value[g][k] = [...new Set(list)].sort((a, b) => a - b);
        } else {
          const n = typeof v === 'number' ? v : U.parseNum(String(v));
          if (n == null || !Number.isFinite(n) || n <= 0 || n > 100000) { errors[`${g}.${k}`] = 'Tiene que ser un número positivo.'; continue; }
          value[g][k] = n;
        }
      }
    }
    return { value, errors, ok: !Object.keys(errors).length };
  }

  const HEX = /^#[0-9a-fA-F]{6}$/;
  function validateBelts(list) {
    const errors = [];
    if (!Array.isArray(list) || !list.length) return { value: null, errors: ['El sistema necesita al menos un cinturón.'], ok: false };
    const seen = new Set();
    const value = list.map((b, i) => {
      const name = String((b && b.name) || '').trim();
      if (!name) errors.push(`El cinturón ${i + 1} no tiene nombre.`);
      const id = String((b && b.id) || name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) || `c${i + 1}`;
      if (seen.has(id)) errors.push(`Hay dos cinturones con el mismo nombre (${name}).`);
      seen.add(id);
      const color = HEX.test(b && b.color) ? b.color.toUpperCase() : null;
      if (!color) errors.push(`Color inválido en ${name || 'el cinturón ' + (i + 1)}.`);
      const stripe = b && b.stripe ? (HEX.test(b.stripe) ? b.stripe.toUpperCase() : (errors.push(`Color de barra inválido en ${name}.`), null)) : null;
      return { id, name, color, stripe };
    });
    return { value: errors.length ? null : value, errors, ok: !errors.length };
  }

  /** Valida un examen aprobado. El cinturón tiene que existir y ser posterior al actual a esa fecha. */
  function validateExam(s, raw, excludeId) {
    const errors = {};
    const date = U.parseDMY(String(raw.date || '').trim());
    if (!date) errors.date = 'Fecha inválida (DD/MM/AAAA).';
    else if (date > U.todayISO()) errors.date = 'La fecha no puede ser futura.';
    const belts = beltsOf(s);
    const idx = belts.findIndex(b => b.id === raw.belt);
    if (idx < 0) errors.belt = 'Elegí un cinturón del sistema.';
    const exams = ((s.rpg && s.rpg.exams) || []).filter(e => e.id !== excludeId);
    if (date && idx >= 0) {
      if (exams.some(e => e.belt === raw.belt)) errors.belt = 'Ese cinturón ya tiene un examen registrado.';
      const before = exams.filter(e => e.date <= date).sort((a, b) => a.date.localeCompare(b.date)).pop();
      const prevId = before ? before.belt : ((s.rpg && s.rpg.startBelt) || belts[0].id);
      const prevIdx = belts.findIndex(b => b.id === prevId);
      if (!errors.belt && idx <= prevIdx) errors.belt = `A esa fecha ya tenías ${belts[prevIdx].name.toLowerCase()}: el examen tiene que ser de un cinturón posterior.`;
      const after = exams.filter(e => e.date > date).sort((a, b) => a.date.localeCompare(b.date))[0];
      if (!errors.belt && after && belts.findIndex(b => b.id === after.belt) <= idx) errors.belt = `Después rendiste ${belts.find(b => b.id === after.belt).name.toLowerCase()}: revisá el orden.`;
    }
    const notes = String(raw.notes || '').trim().slice(0, 500);
    return { value: { date, belt: raw.belt, notes }, errors, ok: !Object.keys(errors).length };
  }

  const RPG = {
    DEFAULT_CONFIG, DEFAULT_BELTS, DEFAULT_CHARACTER, PRESETS, empty, sanitize, cfgOf, beltsOf,
    compute, syncAchievements, levelFor, validateConfig, validateBelts, validateExam,
    _internal: { smoothWeight, fatFromBMI, muscleOf, weekStart },
  };
  root.RPG = RPG;
  if (typeof module !== 'undefined') module.exports = RPG;
})(typeof window !== 'undefined' ? window : globalThis);
