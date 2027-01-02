/* Almacenamiento local (localStorage), validación, CRUD, import/export JSON y CSV, datos de ejemplo.
   Ningún dato sale del navegador. */
(function (root) {
  'use strict';
  const U = root.U;
  const R = root.R || (typeof require !== 'undefined' ? require('./rewards.js') : null);
  const W = root.W || (typeof require !== 'undefined' ? require('./walk.js') : null);
  const RPG = root.RPG || (typeof require !== 'undefined' ? require('./rpg.js') : null);
  const KEY = 'avance.data.v1';

  const FIELDS = {
    measurement: [
      { k: 'weight', label: 'Peso', unit: 'kg', min: 20, max: 400, dec: 2, csv: 'peso_kg' },
      { k: 'waist', label: 'Cintura', unit: 'cm', min: 30, max: 250, dec: 1, csv: 'cintura_cm' },
      { k: 'back', label: 'Espalda', unit: 'cm', min: 30, max: 250, dec: 1, csv: 'espalda_cm' },
      { k: 'legs', label: 'Piernas', unit: 'cm', min: 20, max: 150, dec: 1, csv: 'piernas_cm' },
      { k: 'arms', label: 'Brazos', unit: 'cm', min: 10, max: 100, dec: 1, csv: 'brazos_cm' },
    ],
    activity: [
      { k: 'steps', label: 'Pasos', unit: 'pasos', min: 0, max: 100000, int: true, csv: 'pasos' },
      { k: 'weightsMin', label: 'Pesas', unit: 'min', min: 0, max: 600, int: true, csv: 'pesas_min' },
      { k: 'karateHours', label: 'Karate', unit: 'h', min: 0, max: 12, dec: 2, csv: 'karate_h' },
      { k: 'sleepHours', label: 'Sueño', unit: 'h', min: 0, max: 24, dec: 2, csv: 'sueno_h' },
      // Series al fallo: repeticiones de una sola serie hasta no poder más (sin meta, para ver el progreso).
      { k: 'situps', label: 'Abdominales', unit: 'repeticiones', min: 0, max: 2000, int: true, csv: 'abdominales' },
      { k: 'pushups', label: 'Flexiones', unit: 'repeticiones', min: 0, max: 2000, int: true, csv: 'flexiones' },
    ],
  };
  const LIST = { measurement: 'measurements', activity: 'activities' };
  const DEFAULT_GOALS = { steps: 10000, weightsWeek: 150, karateWeek: 3, fastH: 16, sleepH: 8 };
  const FAST_MAX_TARGET_H = 168; // la meta puede ser de hasta una semana
  const FAST_MAX_H = 240;        // la duración puede pasarse de la meta (hasta 10 días)

  const empty = () => ({
    version: 1,
    profile: { startWeight: null, startDate: null, targetWeight: null, targetDate: null, height: null },
    goals: { ...DEFAULT_GOALS },
    measurements: [],
    activities: [],
    fasts: [],
    rewards: [],      // { id, name, description, category, cost, createdAt }
    ledger: [],       // movimientos de puntos: { id, type: 'earn'|'spend', amount, date, week, rewardId, description, createdAt }
    evaluations: [],  // semanas cerradas: { week, items, bonuses, total, evaluatedAt }
    levels: R.defaultLevels(), // { name, weight|null (automático) }
    milestones: [],   // niveles desbloqueados: { level, name, threshold, weight, date }
    // Viaje mensual: meta actual, factor pasos→km, meta y factor usados en meses anteriores y meses ya celebrados.
    walk: { ...W.DEFAULT, history: {}, celebrated: [] },
    // RPG: solo lo que no existe en otros registros (config, cinturones, exámenes, apariencia, logros permanentes).
    rpg: RPG.empty(),
    updatedAt: null,
  });

  let state = empty();
  let available = true;
  const subs = new Set();
  const hasLS = () => { try { return typeof root.localStorage !== 'undefined' && root.localStorage !== null; } catch (e) { return false; } };

  // ---------- Validación ----------
  function num(f, raw, errors) {
    const n = U.parseNum(raw);
    if (n === null) return null;
    if (Number.isNaN(n)) { errors[f.k] = `${f.label}: ingresá un número válido.`; return null; }
    if (f.int && !Number.isInteger(n)) { errors[f.k] = `${f.label}: debe ser un número entero.`; return null; }
    if (n < f.min || n > f.max) { errors[f.k] = `${f.label}: debe estar entre ${U.fmt(f.min, 2)} y ${U.fmt(f.max, 2)} ${f.unit}.`; return null; }
    return f.dec != null ? Number(n.toFixed(f.dec)) : n;
  }
  const hasErrors = e => Object.keys(e).some(k => k !== '_dupId');

  /** Valida un registro. opts.excludeId: id en edición; opts.importing: no controla duplicados. */
  function validate(kind, raw, opts = {}) {
    const errors = {}, v = {};
    const dateRaw = raw.date == null ? '' : String(raw.date).trim();
    const date = U.parseDMY(dateRaw);
    if (!dateRaw) errors.date = 'Ingresá la fecha (DD/MM/AAAA).';
    else if (!date) errors.date = 'Fecha inválida. Usá el formato DD/MM/AAAA.';
    else if (date > U.todayISO()) errors.date = 'La fecha no puede ser futura.';
    else if (!opts.importing) {
      const dup = state[LIST[kind]].find(x => x.date === date && x.id !== opts.excludeId);
      if (dup) { errors.date = `Ya hay un registro el ${U.fmtDate(date)}.`; errors._dupId = dup.id; }
    }
    v.date = date;
    let any = false;
    for (const f of FIELDS[kind]) { const n = num(f, raw[f.k], errors); v[f.k] = n; if (n !== null) any = true; }
    if (!any && !FIELDS[kind].some(f => errors[f.k])) {
      errors._form = kind === 'measurement' ? 'Completá al menos una medida (peso o perímetros).' : 'Completá al menos un dato: pasos, pesas, karate, sueño, abdominales o flexiones (pueden ser ceros).';
    }
    const notes = String(raw.notes == null ? '' : raw.notes).trim();
    if (notes.length > 500) errors.notes = 'Las notas pueden tener hasta 500 caracteres.';
    v.notes = notes.slice(0, 500);
    return { value: v, errors, ok: !hasErrors(errors) };
  }

  function validateGoals(raw) {
    const errors = {};
    const W = { label: '', unit: 'kg', min: 20, max: 400, dec: 2 };
    const p = {
      startWeight: num({ ...W, k: 'startWeight', label: 'Peso inicial' }, raw.startWeight, errors),
      targetWeight: num({ ...W, k: 'targetWeight', label: 'Peso objetivo' }, raw.targetWeight, errors),
      height: num({ k: 'height', label: 'Altura', unit: 'cm', min: 100, max: 250, dec: 1 }, raw.height, errors),
      startDate: null, targetDate: null,
    };
    for (const k of ['startDate', 'targetDate']) {
      const s = raw[k] == null ? '' : String(raw[k]).trim();
      if (!s) continue;
      const d = U.parseDMY(s);
      if (!d) errors[k] = 'Fecha inválida. Usá el formato DD/MM/AAAA.'; else p[k] = d;
    }
    if (p.startDate && p.startDate > U.todayISO()) errors.startDate = 'La fecha inicial no puede ser futura.';
    if (p.startDate && p.targetDate && p.targetDate <= p.startDate) errors.targetDate = 'La fecha objetivo debe ser posterior a la inicial.';
    if (p.targetWeight != null && !p.targetDate && !errors.targetDate) errors.targetDate = 'Indicá para qué fecha querés llegar al objetivo.';
    if (p.targetDate && p.targetWeight == null && !errors.targetWeight) errors.targetWeight = 'Indicá el peso objetivo.';
    if (p.startWeight != null && p.targetWeight != null && p.startWeight === p.targetWeight) errors.targetWeight = 'El objetivo debe ser distinto del peso inicial.';
    const g = {
      steps: num({ k: 'steps', label: 'Pasos diarios', unit: 'pasos', min: 0, max: 100000, int: true }, raw.steps, errors),
      weightsWeek: num({ k: 'weightsWeek', label: 'Pesas', unit: 'min', min: 0, max: 3000, int: true }, raw.weightsWeek, errors),
      karateWeek: num({ k: 'karateWeek', label: 'Karate', unit: 'h', min: 0, max: 60, dec: 2 }, raw.karateWeek, errors),
      fastH: num({ k: 'fastH', label: 'Meta de ayuno', unit: 'h', min: 1, max: FAST_MAX_TARGET_H, dec: 1 }, raw.fastH, errors),
      sleepH: num({ k: 'sleepH', label: 'Sueño', unit: 'h', min: 0, max: 14, dec: 2 }, raw.sleepH, errors),
    };
    return { value: { profile: p, goals: g }, errors, ok: !hasErrors(errors) };
  }

  // ---------- Ayunos ----------
  // { id, start: 'AAAA-MM-DDTHH:MM[:SS]', end: igual o null si está en curso, targetH, notes }
  const sortFasts = a => a.sort((x, y) => x.start.localeCompare(y.start));
  const fastEnd = (f, now) => f.end ? U.dtMs(f.end) : now;

  /** Lee fecha y hora de inicio o fin: del formulario (xDate + xTime) o de un texto único (x). */
  function dtField(raw, which, errors, label) {
    const kd = which + 'Date', kt = which + 'Time';
    if (raw[kd] === undefined && raw[kt] === undefined) {
      const s = raw[which] == null ? '' : String(raw[which]).trim();
      if (!s) return { empty: true };
      const dt = U.parseDT(s);
      if (!dt) errors[kd] = `${label}: fecha y hora inválidas (DD/MM/AAAA HH:MM).`;
      return { dt };
    }
    const d = String(raw[kd] == null ? '' : raw[kd]).trim(), t = String(raw[kt] == null ? '' : raw[kt]).trim();
    if (!d && !t) return { empty: true };
    const iso = U.parseDMY(d), hm = U.parseTime(t);
    if (!d) errors[kd] = 'Ingresá la fecha (DD/MM/AAAA).';
    else if (!iso) errors[kd] = 'Fecha inválida. Usá el formato DD/MM/AAAA.';
    if (!t) errors[kt] = 'Ingresá la hora (HH:MM).';
    else if (!hm) errors[kt] = 'Hora inválida. Usá el formato HH:MM.';
    return { dt: iso && hm ? `${iso}T${hm}` : null };
  }

  /**
   * Valida un ayuno. opts.excludeId: id en edición; opts.allowOpen: se permite sin fin (en curso);
   * opts.importing: no controla superposiciones; opts.now: hora actual en ms (para pruebas).
   */
  function validateFast(raw, opts = {}) {
    const errors = {}, v = {};
    const now = opts.now != null ? opts.now : Date.now();
    raw = raw || {};
    const s = dtField(raw, 'start', errors, 'Inicio'), e = dtField(raw, 'end', errors, 'Fin');
    if (s.empty) errors.startDate = 'Ingresá cuándo empezó el ayuno.';
    if (e.empty && !opts.allowOpen) errors.endDate = 'Ingresá cuándo terminó el ayuno.';
    v.start = s.dt || null; v.end = e.dt || null;
    const sm = v.start ? U.dtMs(v.start) : null, em = v.end ? U.dtMs(v.end) : null;
    if (sm != null && sm > now + 60e3) errors.startDate = 'El inicio no puede ser en el futuro.';
    if (em != null) {
      if (em > now + 60e3) errors.endDate = 'El fin no puede ser en el futuro.';
      else if (sm != null && em <= sm) errors.endDate = 'El fin debe ser posterior al inicio.';
      else if (sm != null && em - sm > FAST_MAX_H * 36e5) errors.endDate = 'Un ayuno no puede durar más de 10 días (240 h).';
    } else if (sm != null && !errors.startDate && now - sm > FAST_MAX_H * 36e5) {
      errors.startDate = 'Con ese inicio el ayuno llevaría más de 10 días. Indicá también el fin.';
    }
    v.targetH = num({ k: 'targetH', label: 'Meta', unit: 'h', min: 1, max: FAST_MAX_TARGET_H, dec: 1 }, raw.targetH, errors);
    if (v.targetH == null && !errors.targetH) errors.targetH = 'Indicá la meta en horas.';
    const notes = String(raw.notes == null ? '' : raw.notes).trim();
    if (notes.length > 500) errors.notes = 'Las notas pueden tener hasta 500 caracteres.';
    v.notes = notes.slice(0, 500);
    if (!opts.importing && sm != null && !hasErrors(errors)) {
      const end = em != null ? em : now;
      for (const f of state.fasts) {
        if (f.id === opts.excludeId) continue;
        if (!v.end && !f.end) { errors._form = `Ya hay un ayuno en curso (empezó el ${U.fmtDT(f.start)}). Terminalo antes de registrar otro sin fin.`; break; }
        if (sm < fastEnd(f, now) && end > U.dtMs(f.start)) {
          errors._form = `Se superpone con el ayuno que empezó el ${U.fmtDT(f.start)}.`; errors._dupId = f.id; break;
        }
      }
    }
    return { value: v, errors, ok: !hasErrors(errors) };
  }

  /** Ordena, quita inicios repetidos y deja como mucho un ayuno en curso (el más reciente). */
  function tidyFasts(list) {
    const by = new Map(); for (const f of list) by.set(f.start, f);
    const out = sortFasts([...by.values()]);
    const open = out.filter(f => !f.end);
    return open.length > 1 ? out.filter(f => f.end || f === open[open.length - 1]) : out;
  }

  // ---------- Recompensas, puntos y niveles ----------
  const arr = v => Array.isArray(v) ? v : [];
  const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
  const idOf = r => (r && typeof r.id === 'string' && r.id) || U.uid();
  const posInt = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 1e7 ? n : null; };

  function validateReward(raw) {
    const errors = {}, v = {};
    raw = raw || {};
    const name = String(raw.name == null ? '' : raw.name).trim();
    if (!name) errors.name = 'Ingresá el nombre de la recompensa.';
    else if (name.length > 80) errors.name = 'El nombre puede tener hasta 80 caracteres.';
    v.name = name.slice(0, 80);
    const d = String(raw.description == null ? '' : raw.description).trim();
    if (d.length > 300) errors.description = 'La descripción puede tener hasta 300 caracteres.';
    v.description = d.slice(0, 300);
    v.category = R.CATEGORIES.includes(raw.category) ? raw.category : null;
    if (!v.category) errors.category = 'Elegí una categoría.';
    v.cost = num({ k: 'cost', label: 'Costo', unit: 'puntos', min: 1, max: 1000000, int: true }, raw.cost, errors);
    if (v.cost == null && !errors.cost) errors.cost = 'Indicá el costo en puntos.';
    const img = raw.image == null ? '' : String(raw.image);
    if (img && !IMAGE_RE.test(img)) errors.image = 'La imagen no tiene un formato válido.';
    else if (img.length > IMAGE_MAX) errors.image = 'La imagen es demasiado pesada.';
    v.image = errors.image ? '' : img;
    return { value: v, errors, ok: !hasErrors(errors) };
  }
  // Imagen opcional de una recompensa: data URL ya reducida en el navegador (se guarda junto al resto de los datos).
  const IMAGE_RE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
  const IMAGE_MAX = 400 * 1024;

  /** Valida nombres y umbrales del formulario de niveles (name0…name7, weight1…weight7). */
  function validateLevels(raw) {
    const errors = {}, levels = [];
    for (let i = 0; i < R.N_LEVELS; i++) {
      const name = String(raw['name' + i] == null ? '' : raw['name' + i]).trim();
      if (!name) errors['name' + i] = 'Poné un nombre.';
      else if (name.length > 40) errors['name' + i] = 'Hasta 40 caracteres.';
      const weight = i === 0 ? null : num({ k: 'weight' + i, label: 'Umbral', unit: 'kg', min: 20, max: 400, dec: 2 }, raw['weight' + i], errors);
      levels.push({ name: name.slice(0, 40), weight });
    }
    const { start, target } = R.base(state);
    const allFixed = levels.every((l, i) => i === 0 || l.weight != null);
    if (!allFixed && (target == null || start == null || start === target) && !errors.weight1)
      errors._form = 'Para dejar umbrales vacíos (automáticos) definí el peso inicial y el objetivo en Objetivos, o completá todos los umbrales.';
    else if (!Object.keys(errors).some(k => k.startsWith('weight'))) {
      const th = R.thresholds(levels, start != null ? start : 0, target);
      const dir = Math.sign(th[th.length - 1] - th[1]) || Math.sign(target - start) || -1;
      for (let i = 2; i < th.length; i++) {
        if ((th[i] - th[i - 1]) * dir > 0) continue;
        const k = levels[i].weight != null || i === th.length - 1 ? i : levels.findIndex((l, j) => j > i && l.weight != null);
        errors['weight' + (k > 0 ? k : i)] = `Cada nivel tiene que pedir un peso ${dir < 0 ? 'menor' : 'mayor'} que el anterior (nivel ${i}: ${U.fmt(th[i - 1], 2)} kg).`;
        break;
      }
    }
    return { value: levels, errors, ok: !hasErrors(errors) };
  }

  function cleanEntry(e) {
    if (!e || (e.type !== 'earn' && e.type !== 'spend')) return null;
    const amount = posInt(e.amount), date = U.parseDMY(e.date);
    if (!amount || !date) return null;
    return { id: idOf(e), type: e.type, amount, date, week: U.parseDMY(e.week) || null,
      rewardId: typeof e.rewardId === 'string' ? e.rewardId : null, description: str(e.description, 200),
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : new Date(date).toISOString() };
  }
  const cleanRow = x => ({ key: str(x && x.key, 30), label: str(x && x.label, 120), detail: str(x && x.detail, 200),
    pts: Math.max(0, Math.round(Number(x && x.pts) || 0)), max: Math.max(0, Math.round(Number(x && x.max) || 0)), done: !!(x && x.done) });
  function cleanEval(e) {
    const week = e && U.parseDMY(e.week);
    if (!week || U.weekday(week) !== 0) return null;
    return { week, items: arr(e.items).map(cleanRow), bonuses: arr(e.bonuses).map(cleanRow),
      total: Math.max(0, Math.round(Number(e.total) || 0)), evaluatedAt: typeof e.evaluatedAt === 'string' ? e.evaluatedAt : null };
  }
  function cleanLevels(l) {
    const def = R.defaultLevels();
    if (!Array.isArray(l) || l.length !== R.N_LEVELS) return def;
    return l.map((x, i) => {
      const w = x && typeof x.weight === 'number' && x.weight >= 20 && x.weight <= 400 && i > 0 ? Number(x.weight.toFixed(2)) : null;
      return { name: str(x && x.name, 40) || def[i].name, weight: w };
    });
  }
  function cleanMilestone(m) {
    const level = m && Number(m.level), date = m && U.parseDMY(m.date);
    if (!Number.isInteger(level) || level < 1 || level >= R.N_LEVELS || !date) return null;
    return { level, name: str(m.name, 40), threshold: Number(m.threshold) || null, weight: Number(m.weight) || null, date };
  }
  const uniqBy = (list, key) => [...new Map(list.map(x => [key(x), x])).values()];
  /** Toma rewards, ledger, evaluations, levels y milestones de un objeto (guardado o importado) y los valida. */
  function sanitizeRewards(obj) {
    return {
      rewards: uniqBy(arr(obj.rewards).map(r => {
        const image = r && typeof r.image === 'string' && IMAGE_RE.test(r.image) && r.image.length <= IMAGE_MAX ? r.image : '';
        const res = validateReward({ ...(r || {}), image, category: r && R.CATEGORIES.includes(r.category) ? r.category : 'Otros' });
        return res.ok ? { id: idOf(r), ...res.value, createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString() } : null;
      }).filter(Boolean), x => x.id),
      ledger: uniqBy(arr(obj.ledger).map(cleanEntry).filter(Boolean), x => x.id),
      evaluations: uniqBy(arr(obj.evaluations).map(cleanEval).filter(Boolean), x => x.week).sort((a, b) => a.week.localeCompare(b.week)),
      levels: cleanLevels(obj.levels),
      // Con otra cantidad de niveles (versión anterior) los hitos no corresponden: se regeneran desde los pesajes.
      milestones: Array.isArray(obj.levels) && obj.levels.length !== R.N_LEVELS ? []
        : uniqBy(arr(obj.milestones).map(cleanMilestone).filter(Boolean), x => x.level).sort((a, b) => a.level - b.level),
    };
  }
  const REWARD_KEYS = ['rewards', 'ledger', 'evaluations', 'levels', 'milestones'];

  function saveReward(value, id) {
    let item, before = null;
    if (id) {
      item = state.rewards.find(x => x.id === id);
      if (!item) throw new Error('La recompensa ya no existe.');
      before = { ...item };
      Object.assign(item, value);
    } else {
      item = { id: U.uid(), ...value, createdAt: new Date().toISOString() };
      state.rewards.push(item);
    }
    if (!commit() && hasLS() && value.image) {
      // Probablemente se llenó el almacenamiento del navegador: se deshace para no perder nada.
      if (before) { for (const k of Object.keys(item)) delete item[k]; Object.assign(item, before); }
      else state.rewards.splice(state.rewards.indexOf(item), 1);
      commit();
      throw new Error('No hay espacio en el almacenamiento del navegador para esta imagen. Probá con otra más chica o quitá imágenes de otras recompensas.');
    }
    return item;
  }
  function removeReward(id) {
    const i = state.rewards.findIndex(x => x.id === id);
    if (i < 0) return null;
    const [item] = state.rewards.splice(i, 1);
    commit();
    return item;
  }
  function restoreReward(item) {
    if (state.rewards.some(x => x.id === item.id)) return false;
    state.rewards.push(item); commit(); return true;
  }
  function addExampleRewards() {
    const have = new Set(state.rewards.map(r => r.name.toLowerCase()));
    const add = R.EXAMPLE_REWARDS.filter(r => !have.has(r.name.toLowerCase()))
      .map(r => ({ id: U.uid(), ...r, createdAt: new Date().toISOString() }));
    state.rewards.push(...add);
    commit();
    return add.length;
  }

  /** Canjea una recompensa: verifica el saldo, descuenta los puntos y registra el movimiento. */
  function redeem(rewardId) {
    const r = state.rewards.find(x => x.id === rewardId);
    if (!r) throw new Error('La recompensa ya no existe.');
    const bal = R.balance(state);
    if (bal < r.cost) throw new Error(`Te faltan ${U.fmt(r.cost - bal, 0)} puntos para canjear «${r.name}».`);
    const e = { id: U.uid(), type: 'spend', amount: r.cost, date: U.todayISO(), week: null, rewardId: r.id,
      description: `Canje: ${r.name}`, createdAt: new Date().toISOString() };
    state.ledger.push(e);
    commit();
    return e;
  }
  function undoRedeem(entryId) {
    const i = state.ledger.findIndex(e => e.id === entryId && e.type === 'spend');
    if (i < 0) return false;
    state.ledger.splice(i, 1); commit(); return true;
  }

  /** Cierra una semana terminada: guarda la evaluación y suma sus puntos una sola vez. */
  function closeWeek(ws, manual = {}) {
    ws = R.weekStart(ws);
    if (R.evaluation(state, ws) || state.ledger.some(e => e.type === 'earn' && e.week === ws)) throw new Error('Esa semana ya fue evaluada.');
    const ev = R.weekEval(state, ws, manual);
    if (ev.inProgress) throw new Error('La semana todavía no terminó.');
    const pick = ({ key, label, detail, pts, max, done }) => ({ key, label, detail, pts, max, done });
    const rec = { week: ws, items: ev.items.map(pick), bonuses: ev.bonuses.map(pick), total: ev.total, evaluatedAt: new Date().toISOString() };
    state.evaluations.push(rec);
    state.evaluations.sort((a, b) => a.week.localeCompare(b.week));
    if (ev.total > 0) state.ledger.push({ id: U.uid(), type: 'earn', amount: ev.total, date: U.todayISO(), week: ws, rewardId: null,
      description: `Semana del ${U.fmtDate(ws)} al ${U.fmtDate(ev.end)}`, createdAt: rec.evaluatedAt });
    commit();
    return rec;
  }
  /** Deshace el cierre de una semana, salvo que esos puntos ya se hayan gastado. */
  function reopenWeek(ws) {
    const rec = R.evaluation(state, ws);
    if (!rec) return false;
    const earn = state.ledger.find(e => e.type === 'earn' && e.week === ws);
    if (earn && R.balance(state) < earn.amount) return false;
    state.evaluations = state.evaluations.filter(e => e !== rec);
    if (earn) state.ledger = state.ledger.filter(e => e !== earn);
    commit();
    return true;
  }
  function setLevels(levels) { state.levels = cleanLevels(levels); commit(); }

  // ---------- Viaje mensual ----------
  const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
  const walkField = (unit) => unit === 'km'
    ? { k: 'goal', label: 'Meta', unit: 'km', min: W.LIMITS.km[0], max: W.LIMITS.km[1], dec: 2 }
    : { k: 'goal', label: 'Meta', unit: 'pasos', min: W.LIMITS.steps[0], max: W.LIMITS.steps[1], int: true };
  const SPK = { k: 'stepsPerKm', label: 'Pasos por kilómetro', unit: 'pasos', min: W.LIMITS.stepsPerKm[0], max: W.LIMITS.stepsPerKm[1], dec: 1 };
  function validateWalk(raw) {
    const errors = {};
    const unit = raw.unit === 'steps' ? 'steps' : 'km';
    const goal = num(walkField(unit), raw.goal, errors);
    if (goal == null && !errors.goal) errors.goal = 'Indicá la meta del mes.';
    const stepsPerKm = num(SPK, raw.stepsPerKm, errors);
    if (stepsPerKm == null && !errors.stepsPerKm) errors.stepsPerKm = 'Indicá cuántos pasos equivalen a un kilómetro.';
    const dest = W.isDest(raw.dest) ? raw.dest : W.DEFAULT.dest;
    return { value: { unit, goal, stepsPerKm, dest }, errors, ok: !hasErrors(errors) };
  }
  function cleanGoal(g) {
    if (!g || typeof g !== 'object') return null;
    const r = validateWalk(g);
    return r.ok ? r.value : null;
  }
  function sanitizeWalk(w, activities) {
    const out = { ...W.DEFAULT, history: {}, celebrated: [] };
    if (!w || typeof w !== 'object') return out;
    const cur = cleanGoal(w);
    if (cur) Object.assign(out, cur);
    if (w.history && typeof w.history === 'object')
      for (const [ym, g] of Object.entries(w.history)) { const c = YM.test(ym) && cleanGoal(g); if (c) out.history[ym] = c; }
    out.celebrated = [...new Set(arr(w.celebrated).filter(x => typeof x === 'string' && YM.test(x)))];
    // Quien nunca cambió la meta tenía 120 km: pasa a la meta nueva. Los meses anteriores y los ya celebrados conservan la vieja.
    const old = W.OLD_DEFAULT;
    if (cur && !Object.keys(out.history).length && Object.keys(old).every(k => cur[k] === old[k])) {
      const now = W.ym(U.todayISO());
      for (const ym of W.months({ activities }, 1200)) if (ym < now || out.celebrated.includes(ym)) out.history[ym] = { ...old };
      Object.assign(out, W.DEFAULT);
    }
    return out;
  }
  /**
   * Cambia la meta y el factor. Los meses anteriores sin meta guardada conservan la que tenían;
   * el mes actual (y los siguientes) usan la nueva.
   */
  function setWalk(value) {
    const w = state.walk, cur = W.ym(U.todayISO()), old = { unit: w.unit, goal: w.goal, stepsPerKm: w.stepsPerKm, dest: w.dest };
    for (const ym of W.months(state, 1200)) if (ym < cur && !w.history[ym]) w.history[ym] = { ...old };
    Object.assign(w, value);
    w.history[cur] = { ...value };
    commit();
  }
  function markCelebrated(ym) {
    if (state.walk.celebrated.includes(ym)) return false;
    state.walk.celebrated.push(ym); commit(); return true;
  }
  /**
   * Pasos de un día: actualiza el registro de actividad de esa fecha (o lo crea). Hay un solo registro por día,
   * así que corregir los pasos reemplaza el valor anterior y nunca lo suma dos veces.
   */
  function setDaySteps(date, steps) {
    const ex = state.activities.find(a => a.date === date);
    const raw = ex ? { ...ex, date: U.fmtDate(date), steps } : { date: U.fmtDate(date), steps, notes: '' };
    const r = validate('activity', raw, { excludeId: ex ? ex.id : undefined });
    if (!r.ok) return r;
    save('activity', r.value, ex ? ex.id : undefined);
    return r;
  }

  // ---------- RPG ----------
  /** Examen aprobado: única forma de cambiar de cinturón (acción explícita del usuario). */
  function saveExam(value, id) {
    const list = state.rpg.exams;
    let item;
    if (id) { item = list.find(e => e.id === id); if (!item) throw new Error('El examen ya no existe.'); Object.assign(item, value); }
    else { item = { id: U.uid(), ...value }; list.push(item); }
    list.sort((a, b) => a.date.localeCompare(b.date));
    commit(); return item;
  }
  function removeExam(id) {
    const i = state.rpg.exams.findIndex(e => e.id === id);
    if (i < 0) return null;
    const [item] = state.rpg.exams.splice(i, 1);
    // Borrar un examen corrige un registro equivocado: se quita también el logro de ese cinturón.
    state.rpg.achievements = state.rpg.achievements.filter(a => a.id !== `cinturon-${item.belt}`);
    commit(); return item;
  }
  function restoreExam(item) {
    if (state.rpg.exams.some(e => e.belt === item.belt)) return false;
    state.rpg.exams.push(item); state.rpg.exams.sort((a, b) => a.date.localeCompare(b.date)); commit(); return true;
  }
  /** Cambia el sistema de cinturones. No se puede quitar un cinturón que tenga un examen registrado. */
  function setBelts(list, startBelt) {
    const r = RPG.validateBelts(list);
    if (!r.ok) return r;
    const ids = new Set(r.value.map(b => b.id));
    const orphan = state.rpg.exams.find(e => !ids.has(e.belt));
    if (orphan) return { ok: false, errors: [`No se puede quitar un cinturón con examen registrado (${U.fmtDate(orphan.date)}).`] };
    state.rpg.belts = r.value;
    state.rpg.startBelt = ids.has(startBelt) ? startBelt : (ids.has(state.rpg.startBelt) ? state.rpg.startBelt : r.value[0].id);
    commit(); return r;
  }
  /** Cambiar la configuración no borra logros: ya obtenidos quedan guardados. */
  function setRpgConfig(raw) {
    const r = RPG.validateConfig(raw);
    if (r.ok) { state.rpg.config = r.value; commit(); }
    return r;
  }
  function setCharacter(obj) { state.rpg.character = RPG.sanitize({ character: { ...state.rpg.character, ...obj } }).character; commit(); }

  // ---------- Persistencia ----------
  const sortList = a => a.sort((x, y) => x.date.localeCompare(y.date));
  function sanitizeState(obj) {
    const s = empty();
    if (!obj || typeof obj !== 'object') return s;
    for (const kind of ['measurement', 'activity']) {
      const seen = new Map();
      for (const r of (Array.isArray(obj[LIST[kind]]) ? obj[LIST[kind]] : [])) {
        const res = validate(kind, r || {}, { importing: true });
        if (res.ok) seen.set(res.value.date, { id: (r && typeof r.id === 'string' && r.id) || U.uid(), ...res.value });
      }
      s[LIST[kind]] = sortList([...seen.values()]);
    }
    s.fasts = tidyFasts((Array.isArray(obj.fasts) ? obj.fasts : []).map(r => {
      const res = validateFast(r || {}, { importing: true, allowOpen: true });
      return res.ok ? { id: (r && typeof r.id === 'string' && r.id) || U.uid(), ...res.value } : null;
    }).filter(Boolean));
    if (obj.profile || obj.goals) {
      const pr = obj.profile || {}, go = obj.goals || {};
      const res = validateGoals({ ...pr, ...go });
      // Se toman los valores válidos aunque otros fallen.
      for (const k in res.value.profile) if (res.value.profile[k] != null && !res.errors[k]) s.profile[k] = res.value.profile[k];
      for (const k in res.value.goals) if (res.value.goals[k] != null && !res.errors[k]) s.goals[k] = res.value.goals[k];
    }
    Object.assign(s, sanitizeRewards(obj));
    s.walk = sanitizeWalk(obj.walk, s.activities);
    s.rpg = RPG.sanitize(obj.rpg);
    s.updatedAt = obj.updatedAt || null;
    return s;
  }

  function load() {
    if (!hasLS()) { available = false; return; }
    try {
      const raw = root.localStorage.getItem(KEY);
      if (raw) state = sanitizeState(JSON.parse(raw));
      const a = R.syncMilestones(state), b = RPG.syncAchievements(state);
      if (a || b) persist();
    } catch (e) { available = false; console.warn('No se pudo leer el almacenamiento local', e); }
  }
  function persist() {
    state.updatedAt = new Date().toISOString();
    if (!hasLS()) { available = false; return false; }
    try { root.localStorage.setItem(KEY, JSON.stringify(state)); available = true; return true; }
    catch (e) { available = false; console.warn('No se pudo guardar', e); return false; }
  }
  const emit = () => subs.forEach(f => { try { f(state); } catch (e) { console.error(e); } });
  const commit = () => { R.syncMilestones(state); RPG.syncAchievements(state); const ok = persist(); emit(); return ok; };

  // ---------- CRUD ----------
  function save(kind, value, id) {
    const list = state[LIST[kind]];
    let item;
    if (id) {
      item = list.find(x => x.id === id);
      if (!item) throw new Error('El registro ya no existe.');
      Object.assign(item, value);
    } else {
      item = { id: U.uid(), ...value };
      list.push(item);
    }
    sortList(list);
    commit();
    return item;
  }
  function remove(kind, id) {
    const list = state[LIST[kind]];
    const i = list.findIndex(x => x.id === id);
    if (i < 0) return null;
    const [item] = list.splice(i, 1);
    commit();
    return item;
  }
  function restore(kind, item) {
    const list = state[LIST[kind]];
    if (list.some(x => x.date === item.date)) return false;
    list.push(item); sortList(list); commit(); return true;
  }
  const activeFast = () => state.fasts.find(f => !f.end) || null;
  function saveFast(value, id) {
    let item;
    if (id) {
      item = state.fasts.find(x => x.id === id);
      if (!item) throw new Error('El ayuno ya no existe.');
      Object.assign(item, value);
    } else {
      item = { id: U.uid(), ...value };
      state.fasts.push(item);
    }
    sortFasts(state.fasts);
    commit();
    return item;
  }
  function removeFast(id) {
    const i = state.fasts.findIndex(x => x.id === id);
    if (i < 0) return null;
    const [item] = state.fasts.splice(i, 1);
    commit();
    return item;
  }
  function restoreFast(item) {
    const r = validateFast(item, { allowOpen: true });
    if (!r.ok) return false;
    state.fasts.push(item); sortFasts(state.fasts); commit(); return true;
  }

  function setGoals({ profile, goals }) {
    state.profile = { ...state.profile, ...profile };
    state.goals = { ...state.goals, ...goals };
    commit();
  }

  // ---------- Exportación ----------
  function exportJSON() {
    return JSON.stringify({
      app: 'avance', formato: 1, exportedAt: new Date().toISOString(),
      profile: state.profile, goals: state.goals,
      measurements: state.measurements, activities: state.activities, fasts: state.fasts,
      rewards: state.rewards, ledger: state.ledger, evaluations: state.evaluations, levels: state.levels, milestones: state.milestones,
      walk: state.walk, rpg: state.rpg,
    }, null, 2);
  }
  const csvCell = v => {
    const s = v == null ? '' : String(v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csvNum = v => v == null ? '' : String(v).replace('.', ',');
  function exportCSV(kind) {
    if (kind === 'fast') {
      const head = ['inicio', 'fin', 'horas', 'meta_h', 'notas'];
      const rows = state.fasts.map(f => [U.fmtDT(f.start), U.fmtDT(f.end),
        f.end ? csvNum(((U.dtMs(f.end) - U.dtMs(f.start)) / 36e5).toFixed(2)) : '', csvNum(f.targetH), f.notes || '']);
      return '\ufeff' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
    }
    const fields = FIELDS[kind];
    const head = ['fecha', ...fields.map(f => f.csv), 'notas'];
    const rows = state[LIST[kind]].map(r => [U.fmtDate(r.date), ...fields.map(f => csvNum(r[f.k])), r.notes || '']);
    return '\ufeff' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }

  // ---------- Importación ----------
  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const count = ch => first.split(ch).length - 1;
    const realDelim = [';', ',', '\t'].map(d => [d, count(d)]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === realDelim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)/g, '').trim();
  const HEADER_MAP = [
    [/^(fecha|date|dia)/, 'date'], [/^(peso|weight)/, 'weight'], [/^(cintura|waist)/, 'waist'],
    [/^(espalda|back)/, 'back'], [/^(pierna|legs?|muslo)/, 'legs'], [/^(brazo|arms?)/, 'arms'],
    [/^(pasos|steps)/, 'steps'], [/^(pesas|weights|gym)/, 'weightsMin'], [/^karate/, 'karateHours'], [/^(sueno|sleep|dormi)/, 'sleepHours'],
    [/^(abdominal|situps?|sit-ups?|crunch)/, 'situps'], [/^(flexion|lagartija|pushups?|push-ups?)/, 'pushups'],
    [/^(notas?|notes?|comentario)/, 'notes'], [/^(tipo|type)$/, 'type'],
    [/^(inicio|start)/, 'start'], [/^(fin|end)\b/, 'end'], [/^(meta|target)/, 'targetH'],
  ];
  function csvToRecords(text) {
    const rows = parseCSV(text);
    if (rows.length < 1) throw new Error('El CSV está vacío.');
    const keys = rows[0].map(h => { const n = norm(h); const m = HEADER_MAP.find(([re]) => re.test(n)); return m ? m[1] : null; });
    if (keys.includes('start')) { // CSV de ayunos
      const fasts = rows.slice(1).map(r => { const o = {}; keys.forEach((k, i) => { if (k) o[k] = r[i] != null ? r[i].trim() : ''; }); return o; });
      return { measurements: [], activities: [], fasts };
    }
    if (!keys.includes('date')) throw new Error('El CSV necesita una columna "fecha" (o "inicio" y "fin" para ayunos).');
    const mKeys = ['weight', 'waist', 'back', 'legs', 'arms'], aKeys = ['steps', 'weightsMin', 'karateHours', 'sleepHours', 'situps', 'pushups'];
    const hasM = keys.some(k => mKeys.includes(k)), hasA = keys.some(k => aKeys.includes(k));
    if (!hasM && !hasA) throw new Error('No se reconocieron columnas de mediciones (peso, cintura…) ni de actividad (pasos, pesas, karate, sueño, abdominales, flexiones).');
    const out = { measurements: [], activities: [] };
    for (const r of rows.slice(1)) {
      const o = {}; keys.forEach((k, i) => { if (k) o[k] = r[i] != null ? r[i].trim() : ''; });
      const t = o.type ? norm(o.type) : '';
      const wantM = t ? t.startsWith('med') : hasM;
      const wantA = t ? t.startsWith('act') : hasA;
      if (wantM && mKeys.some(k => o[k])) out.measurements.push(o);
      if (wantA && aKeys.some(k => o[k] !== undefined && o[k] !== '')) out.activities.push(o);
    }
    return out;
  }

  /** Importa texto JSON o CSV. mode: 'merge' (actualiza por fecha) o 'replace'. */
  function importText(text, filename, mode) {
    const isJSON = /\.json$/i.test(filename || '') || /^\s*[{[]/.test(text);
    let data;
    if (isJSON) {
      try { data = JSON.parse(text); } catch (e) { throw new Error('El archivo no es un JSON válido.'); }
      if (Array.isArray(data)) throw new Error('El JSON debe ser un objeto con "measurements" y/o "activities".');
      if (!data || (!Array.isArray(data.measurements) && !Array.isArray(data.activities) && !Array.isArray(data.fasts) && !Array.isArray(data.rewards) && !Array.isArray(data.ledger)))
        throw new Error('El JSON no tiene el formato esperado: faltan "measurements", "activities" o "fasts".');
    } else data = csvToRecords(text);

    const summary = { measurements: 0, activities: 0, fasts: 0, skipped: [], profile: false, rewards: false };
    const parsed = { measurement: new Map(), activity: new Map() };
    for (const kind of ['measurement', 'activity']) {
      (data[LIST[kind]] || []).forEach((r, i) => {
        const res = validate(kind, r || {}, { importing: true });
        if (!res.ok) {
          const msg = Object.entries(res.errors).filter(([k]) => k !== '_dupId').map(([, m]) => m).join(' ');
          summary.skipped.push(`${kind === 'measurement' ? 'Medición' : 'Actividad'} ${i + 1}: ${msg}`);
          return;
        }
        parsed[kind].set(res.value.date, { id: (typeof r.id === 'string' && r.id) || U.uid(), ...res.value });
      });
    }
    const fasts = [];
    (data.fasts || []).forEach((r, i) => {
      const res = validateFast(r || {}, { importing: true, allowOpen: true });
      if (!res.ok) {
        const msg = Object.entries(res.errors).filter(([k]) => k !== '_dupId').map(([, m]) => m).join(' ');
        summary.skipped.push(`Ayuno ${i + 1}: ${msg}`);
        return;
      }
      fasts.push({ id: (r && typeof r.id === 'string' && r.id) || U.uid(), ...res.value });
    });
    const snapshot = JSON.parse(JSON.stringify(state));
    if (mode === 'replace') { state.measurements = []; state.activities = []; state.fasts = []; }
    if (fasts.length) {
      const by = new Map(state.fasts.map(f => [f.start, f]));
      for (const f of fasts) { const ex = by.get(f.start); by.set(f.start, ex ? Object.assign(ex, f, { id: ex.id }) : f); }
      state.fasts = tidyFasts([...by.values()]);
      summary.fasts = fasts.length;
    }
    for (const kind of ['measurement', 'activity']) {
      const list = state[LIST[kind]];
      for (const item of parsed[kind].values()) {
        const ex = list.find(x => x.date === item.date);
        if (ex) Object.assign(ex, item, { id: ex.id }); else list.push(item);
        summary[LIST[kind]]++;
      }
      sortList(list);
    }
    if (isJSON && (data.profile || data.goals)) {
      const clean = sanitizeState({ profile: data.profile, goals: data.goals });
      const curEmpty = Object.values(state.profile).every(v => v == null);
      if (mode === 'replace' || curEmpty) { state.profile = clean.profile; state.goals = clean.goals; summary.profile = true; }
    }
    // Recompensas, puntos y niveles: solo si el JSON los trae. Reemplazar los toma tal cual; combinar une por id o semana.
    if (isJSON && REWARD_KEYS.some(k => data[k] !== undefined)) {
      const inc = sanitizeRewards(data);
      if (mode === 'replace') Object.assign(state, inc);
      else {
        const merge = (cur, add, key) => uniqBy([...cur, ...add.filter(x => !cur.some(c => key(c) === key(x)))], key);
        state.rewards = merge(state.rewards, inc.rewards, x => x.id);
        state.ledger = merge(state.ledger, inc.ledger, x => x.id);
        state.evaluations = merge(state.evaluations, inc.evaluations, x => x.week).sort((a, b) => a.week.localeCompare(b.week));
        state.milestones = merge(state.milestones, inc.milestones, x => x.level).sort((a, b) => a.level - b.level);
        if (Array.isArray(data.levels) && JSON.stringify(state.levels) === JSON.stringify(R.defaultLevels())) state.levels = inc.levels;
      }
      summary.rewards = true;
    }
    if (isJSON && data.rpg) {
      const inc = RPG.sanitize(data.rpg);
      if (mode === 'replace') state.rpg = inc;
      else {
        // Combinar: los logros se unen (nunca se pierden); config, cinturones y exámenes solo si los actuales están sin tocar.
        const cur = state.rpg, def = RPG.empty();
        const pristine = JSON.stringify({ c: cur.config, b: cur.belts, e: cur.exams }) === JSON.stringify({ c: def.config, b: def.belts, e: [] });
        if (pristine) { cur.config = inc.config; cur.belts = inc.belts; cur.startBelt = inc.startBelt; cur.exams = inc.exams; cur.character = inc.character; }
        cur.achievements = uniqBy([...cur.achievements, ...inc.achievements], x => x.id).sort((a, b) => a.date.localeCompare(b.date));
      }
      summary.rpg = true;
    }
    if (isJSON && data.walk && (mode === 'replace' || JSON.stringify(state.walk) === JSON.stringify(empty().walk))) state.walk = sanitizeWalk(data.walk, state.activities);
    commit();
    summary.snapshot = snapshot;
    return summary;
  }

  function replaceAll(obj) { state = sanitizeState(obj); commit(); }
  function clear() { const snap = JSON.parse(JSON.stringify(state)); state = empty(); commit(); return snap; }

  // ---------- Datos de ejemplo ----------
  function sample() {
    const rnd = U.rng(20261218);
    const gauss = () => { let u = 0; while (!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
    const today = U.todayISO(), days = 140, start = U.addDays(today, -(days - 1));
    let w = 94.2;
    const ms = [], as = [], fs = [];
    const frnd = U.rng(1612);
    const hm = mins => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(Math.round(mins) % 60).padStart(2, '0')}`;
    for (let i = 0; i < days; i++) {
      const date = U.addDays(start, i), wd = U.weekday(date);
      const lazy = i >= 56 && i < 70; // dos semanas de vacaciones con menos actividad
      const steps = Math.round(Math.max(1500, (lazy ? 5200 : 8800) + (wd >= 5 ? 1400 : 0) + gauss() * 2200) / 10) * 10;
      let wmin = 0; if ([0, 2, 4].includes(wd) && rnd() < (lazy ? 0.25 : 0.82)) wmin = Math.round((40 + rnd() * 30) / 5) * 5;
      let kh = 0; if ((wd === 1 || wd === 3) && rnd() < (lazy ? 0.3 : 0.88)) kh = 1.5; if (wd === 5 && rnd() < 0.35) kh = 2;
      const sleep = Math.round(Math.min(9.5, Math.max(4.5, (lazy ? 7.9 : 7) + (wd >= 5 ? 0.6 : 0) + gauss() * 0.75)) * 4) / 4;
      let fastH = 0;
      if (i >= 70 && i < days - 1 && frnd() < 0.62) { // ayuno que empieza la noche anterior y termina este día
        const target = frnd() < 0.15 ? 18 : 16;
        const startMin = 19 * 60 + 30 + Math.round(frnd() * 150 / 5) * 5; // 19:30 a 22:00
        fastH = Math.round((target - 2.2 + frnd() * 4.4) * 12) / 12;
        const endMin = startMin + fastH * 60 - 24 * 60;
        fs.push({ id: U.uid(), start: `${U.addDays(date, -1)}T${hm(startMin)}`, end: `${date}T${hm(endMin)}`, targetH: target, notes: '' });
      }
      w -= 0.03 + (steps - 8500) * 0.00003 + wmin * 0.0003 + kh * 0.015 - (lazy ? 0.02 : 0) + fastH * 0.0015 + (sleep - 7) * 0.012;
      // Series al fallo dos veces por semana desde el segundo mes, con progreso gradual.
      let situps = null, pushups = null;
      if (i >= 30 && (wd === 1 || wd === 4) && !lazy) {
        const t = (i - 30) / (days - 30);
        situps = Math.max(5, Math.round(22 + t * 24 + gauss() * 2.5));
        pushups = Math.max(3, Math.round(11 + t * 15 + gauss() * 1.8));
      }
      if (rnd() < 0.93 || i === days - 1 || situps != null) as.push({ id: U.uid(), date, steps, weightsMin: wmin, karateHours: kh, sleepHours: sleep, situps, pushups, notes: '' });
      if (([0, 2, 4].includes(wd) && rnd() < 0.85) || i === 0 || i === days - 1) {
        const f = 94.2 - w;
        const m = { id: U.uid(), date, weight: Number((w + gauss() * 0.25).toFixed(1)), waist: null, back: null, legs: null, arms: null, notes: '' };
        if (wd === 0 || i === 0) {
          m.waist = Number((104 - f * 0.85 + gauss() * 0.4).toFixed(1));
          m.back = Number((118 - f * 0.55 + gauss() * 0.5).toFixed(1));
          m.legs = Number((63 - f * 0.25 + gauss() * 0.3).toFixed(1));
          m.arms = Number((37.5 - f * 0.08 + gauss() * 0.25).toFixed(1));
        }
        ms.push(m);
      }
    }
    const firstVac = ms.find(m => U.diffDays(start, m.date) >= 70);
    if (firstVac) firstVac.notes = 'Vuelta de vacaciones';
    const exam = as.find(a => a.karateHours === 2 && U.diffDays(start, a.date) > 90);
    if (exam) exam.notes = 'Examen de cinturón';
    const rpg = RPG.empty();
    if (exam) rpg.exams.push({ id: U.uid(), date: exam.date, belt: 'naranja', notes: 'Ejemplo' });
    if (fs.length) fs[0].notes = 'Primer ayuno 16:8';
    // Un ayuno en curso que empezó hace 13 h 20 min, para ver el cronómetro.
    const nowD = new Date(), began = new Date(nowD.getTime() - (13 * 60 + 20) * 60e3);
    began.setSeconds(0, 0);
    const lastEnd = fs.length ? U.dtMs(fs[fs.length - 1].end) : 0;
    if (began.getTime() > lastEnd) fs.push({ id: U.uid(), start: U.dateToDT(began).slice(0, 16), end: null, targetH: 16, notes: '' });
    state = {
      ...empty(),
      profile: { startWeight: ms[0].weight, startDate: start, targetWeight: 83, targetDate: U.addDays(today, 84), height: 178 },
      measurements: ms, activities: as, fasts: fs, rpg,
    };
    // Viaje: la meta por defecto este mes (en curso) y 180 km el mes anterior (completo).
    const prevYM = W.ym(U.addDays(`${W.ym(today)}-01`, -1));
    state.walk = { ...W.DEFAULT, history: { [prevYM]: { unit: 'km', goal: 180, stepsPerKm: 1300 } }, celebrated: [] };
    // Recompensas de ejemplo y las últimas seis semanas cerradas.
    state.rewards = R.EXAMPLE_REWARDS.map(r => ({ id: U.uid(), ...r, createdAt: new Date().toISOString() }));
    const prnd = U.rng(77);
    for (const ws of R.recentWeeks(6).slice(1).reverse()) {
      const ev = R.weekEval(state, ws, { diet: prnd() < 0.7, water: prnd() < 0.6 });
      state.evaluations.push({ week: ws, items: ev.items, bonuses: ev.bonuses, total: ev.total, evaluatedAt: `${U.addDays(ws, 7)}T09:00:00.000Z` });
      if (ev.total) state.ledger.push({ id: U.uid(), type: 'earn', amount: ev.total, date: U.addDays(ws, 7), week: ws, rewardId: null,
        description: `Semana del ${U.fmtDate(ws)} al ${U.fmtDate(ev.end)}`, createdAt: `${U.addDays(ws, 7)}T09:00:00.000Z` });
    }
    commit();
  }

  const Store = {
    KEY, FIELDS, DEFAULT_GOALS,
    get: () => state,
    available: () => available,
    isEmpty: () => !state.measurements.length && !state.activities.length && !state.fasts.length,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    load, reloadFromStorage() { load(); emit(); },
    validate, validateGoals, save, remove, restore, setGoals,
    FAST_MAX_H, FAST_MAX_TARGET_H, validateFast, activeFast, saveFast, removeFast, restoreFast,
    exportJSON, exportCSV, importText, parseCSV, replaceAll, clear, sample,
    validateWalk, setWalk, markCelebrated, setDaySteps,
    validateReward, saveReward, removeReward, restoreReward, addExampleRewards, redeem, undoRedeem,
    closeWeek, reopenWeek, validateLevels, setLevels,
    saveExam, removeExam, restoreExam, setBelts, setRpgConfig, setCharacter,
  };
  root.Store = Store;
  if (typeof module !== 'undefined') module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
