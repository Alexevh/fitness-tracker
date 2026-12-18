/* Almacenamiento local (localStorage), validación, CRUD, import/export JSON y CSV, datos de ejemplo.
   Ningún dato sale del navegador. */
(function (root) {
  'use strict';
  const U = root.U;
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
    ],
  };
  const LIST = { measurement: 'measurements', activity: 'activities' };
  const DEFAULT_GOALS = { steps: 10000, weightsWeek: 150, karateWeek: 3 };

  const empty = () => ({
    version: 1,
    profile: { startWeight: null, startDate: null, targetWeight: null, targetDate: null, height: null },
    goals: { ...DEFAULT_GOALS },
    measurements: [],
    activities: [],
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
      errors._form = kind === 'measurement' ? 'Completá al menos una medida (peso o perímetros).' : 'Completá al menos un dato de actividad (pueden ser ceros).';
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
    };
    return { value: { profile: p, goals: g }, errors, ok: !hasErrors(errors) };
  }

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
    if (obj.profile || obj.goals) {
      const pr = obj.profile || {}, go = obj.goals || {};
      const res = validateGoals({ ...pr, ...go });
      // Se toman los valores válidos aunque otros fallen.
      for (const k in res.value.profile) if (res.value.profile[k] != null && !res.errors[k]) s.profile[k] = res.value.profile[k];
      for (const k in res.value.goals) if (res.value.goals[k] != null && !res.errors[k]) s.goals[k] = res.value.goals[k];
    }
    s.updatedAt = obj.updatedAt || null;
    return s;
  }

  function load() {
    if (!hasLS()) { available = false; return; }
    try {
      const raw = root.localStorage.getItem(KEY);
      if (raw) state = sanitizeState(JSON.parse(raw));
    } catch (e) { available = false; console.warn('No se pudo leer el almacenamiento local', e); }
  }
  function persist() {
    state.updatedAt = new Date().toISOString();
    if (!hasLS()) { available = false; return false; }
    try { root.localStorage.setItem(KEY, JSON.stringify(state)); available = true; return true; }
    catch (e) { available = false; console.warn('No se pudo guardar', e); return false; }
  }
  const emit = () => subs.forEach(f => { try { f(state); } catch (e) { console.error(e); } });
  const commit = () => { const ok = persist(); emit(); return ok; };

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
      measurements: state.measurements, activities: state.activities,
    }, null, 2);
  }
  const csvCell = v => {
    const s = v == null ? '' : String(v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csvNum = v => v == null ? '' : String(v).replace('.', ',');
  function exportCSV(kind) {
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
    [/^(pasos|steps)/, 'steps'], [/^(pesas|weights|gym)/, 'weightsMin'], [/^karate/, 'karateHours'],
    [/^(notas?|notes?|comentario)/, 'notes'], [/^(tipo|type)$/, 'type'],
  ];
  function csvToRecords(text) {
    const rows = parseCSV(text);
    if (rows.length < 1) throw new Error('El CSV está vacío.');
    const keys = rows[0].map(h => { const n = norm(h); const m = HEADER_MAP.find(([re]) => re.test(n)); return m ? m[1] : null; });
    if (!keys.includes('date')) throw new Error('El CSV necesita una columna "fecha".');
    const mKeys = ['weight', 'waist', 'back', 'legs', 'arms'], aKeys = ['steps', 'weightsMin', 'karateHours'];
    const hasM = keys.some(k => mKeys.includes(k)), hasA = keys.some(k => aKeys.includes(k));
    if (!hasM && !hasA) throw new Error('No se reconocieron columnas de mediciones (peso, cintura…) ni de actividad (pasos, pesas, karate).');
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
      if (!data || (!Array.isArray(data.measurements) && !Array.isArray(data.activities)))
        throw new Error('El JSON no tiene el formato esperado: faltan "measurements" y "activities".');
    } else data = csvToRecords(text);

    const summary = { measurements: 0, activities: 0, skipped: [], profile: false };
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
    const snapshot = JSON.parse(JSON.stringify(state));
    if (mode === 'replace') { state.measurements = []; state.activities = []; }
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
    const ms = [], as = [];
    for (let i = 0; i < days; i++) {
      const date = U.addDays(start, i), wd = U.weekday(date);
      const lazy = i >= 56 && i < 70; // dos semanas de vacaciones con menos actividad
      const steps = Math.round(Math.max(1500, (lazy ? 5200 : 8800) + (wd >= 5 ? 1400 : 0) + gauss() * 2200) / 10) * 10;
      let wmin = 0; if ([0, 2, 4].includes(wd) && rnd() < (lazy ? 0.25 : 0.82)) wmin = Math.round((40 + rnd() * 30) / 5) * 5;
      let kh = 0; if ((wd === 1 || wd === 3) && rnd() < (lazy ? 0.3 : 0.88)) kh = 1.5; if (wd === 5 && rnd() < 0.35) kh = 2;
      w -= 0.03 + (steps - 8500) * 0.00003 + wmin * 0.0003 + kh * 0.015 - (lazy ? 0.02 : 0);
      if (rnd() < 0.93 || i === days - 1) as.push({ id: U.uid(), date, steps, weightsMin: wmin, karateHours: kh, notes: '' });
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
    state = {
      version: 1,
      profile: { startWeight: ms[0].weight, startDate: start, targetWeight: 83, targetDate: U.addDays(today, 84), height: 178 },
      goals: { ...DEFAULT_GOALS },
      measurements: ms, activities: as, updatedAt: null,
    };
    commit();
  }

  const Store = {
    KEY, FIELDS, DEFAULT_GOALS,
    get: () => state,
    available: () => available,
    isEmpty: () => !state.measurements.length && !state.activities.length,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    load, reloadFromStorage() { load(); emit(); },
    validate, validateGoals, save, remove, restore, setGoals,
    exportJSON, exportCSV, importText, parseCSV, replaceAll, clear, sample,
  };
  root.Store = Store;
  if (typeof module !== 'undefined') module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
