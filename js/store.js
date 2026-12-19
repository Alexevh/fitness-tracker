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
      { k: 'sleepHours', label: 'Sueño', unit: 'h', min: 0, max: 24, dec: 2, csv: 'sueno_h' },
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
      errors._form = kind === 'measurement' ? 'Completá al menos una medida (peso o perímetros).' : 'Completá al menos un dato: pasos, pesas, karate o sueño (pueden ser ceros).';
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
    const mKeys = ['weight', 'waist', 'back', 'legs', 'arms'], aKeys = ['steps', 'weightsMin', 'karateHours', 'sleepHours'];
    const hasM = keys.some(k => mKeys.includes(k)), hasA = keys.some(k => aKeys.includes(k));
    if (!hasM && !hasA) throw new Error('No se reconocieron columnas de mediciones (peso, cintura…) ni de actividad (pasos, pesas, karate, sueño).');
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
      if (!data || (!Array.isArray(data.measurements) && !Array.isArray(data.activities) && !Array.isArray(data.fasts)))
        throw new Error('El JSON no tiene el formato esperado: faltan "measurements", "activities" o "fasts".');
    } else data = csvToRecords(text);

    const summary = { measurements: 0, activities: 0, fasts: 0, skipped: [], profile: false };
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
      if (rnd() < 0.93 || i === days - 1) as.push({ id: U.uid(), date, steps, weightsMin: wmin, karateHours: kh, sleepHours: sleep, notes: '' });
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
    if (fs.length) fs[0].notes = 'Primer ayuno 16:8';
    // Un ayuno en curso que empezó hace 13 h 20 min, para ver el cronómetro.
    const nowD = new Date(), began = new Date(nowD.getTime() - (13 * 60 + 20) * 60e3);
    began.setSeconds(0, 0);
    const lastEnd = fs.length ? U.dtMs(fs[fs.length - 1].end) : 0;
    if (began.getTime() > lastEnd) fs.push({ id: U.uid(), start: U.dateToDT(began).slice(0, 16), end: null, targetH: 16, notes: '' });
    state = {
      version: 1,
      profile: { startWeight: ms[0].weight, startDate: start, targetWeight: 83, targetDate: U.addDays(today, 84), height: 178 },
      goals: { ...DEFAULT_GOALS },
      measurements: ms, activities: as, fasts: fs, updatedAt: null,
    };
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
  };
  root.Store = Store;
  if (typeof module !== 'undefined') module.exports = Store;
})(typeof window !== 'undefined' ? window : globalThis);
