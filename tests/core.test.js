// Pruebas de la lógica sin interfaz (fechas, números, validación, import/export y análisis).
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../js/utils.js');
const R = require('../js/rewards.js');
const W = require('../js/walk.js');
const WM = require('../js/walkmap.js');
const Store = require('../js/store.js');
const A = require('../js/analytics.js');

test('fechas DD/MM/AAAA', () => {
  assert.equal(U.parseDMY('05/03/2026'), '2026-03-05');
  assert.equal(U.parseDMY('5/3/2026'), '2026-03-05');
  assert.equal(U.parseDMY('2026-03-05'), '2026-03-05');
  assert.equal(U.parseDMY('31/02/2026'), null);
  assert.equal(U.parseDMY('29/02/2028'), '2028-02-29');
  assert.equal(U.parseDMY('hola'), null);
  assert.equal(U.fmtDate('2026-03-05'), '05/03/2026');
  assert.equal(U.addDays('2026-03-28', 3), '2026-03-31');
  assert.equal(U.diffDays('2026-02-27', '2026-03-02'), 3);
  assert.equal(U.weekday('2026-12-14'), 0); // lunes
});

test('números con coma decimal', () => {
  assert.equal(U.parseNum('82,5'), 82.5);
  assert.equal(U.parseNum('82.5'), 82.5);
  assert.equal(U.parseNum('8.500'), 8500);
  assert.equal(U.parseNum(''), null);
  assert.ok(Number.isNaN(U.parseNum('abc')));
});

test('validación de mediciones y actividad', () => {
  Store.clear();
  const ok = Store.validate('measurement', { date: '01/12/2026', weight: '85,3' });
  assert.ok(ok.ok); assert.equal(ok.value.weight, 85.3);
  assert.ok(Store.validate('measurement', { date: '01/12/2026' }).errors._form);
  assert.ok(Store.validate('measurement', { date: '01/12/2026', weight: '1000' }).errors.weight);
  assert.ok(Store.validate('measurement', { date: '01/01/2999', weight: '80' }).errors.date);
  assert.ok(Store.validate('activity', { date: '01/12/2026', steps: '10,5' }).errors.steps);
  assert.ok(Store.validate('activity', { date: '01/12/2026', steps: '0', weightsMin: '0', karateHours: '0' }).ok);
  Store.save('measurement', ok.value);
  const dup = Store.validate('measurement', { date: '01/12/2026', weight: '84' });
  assert.ok(dup.errors.date && dup.errors._dupId);
});

test('CRUD, export e import CSV/JSON', () => {
  Store.clear();
  Store.save('measurement', Store.validate('measurement', { date: '01/11/2026', weight: '90', waist: '100' }).value);
  const m = Store.save('measurement', Store.validate('measurement', { date: '08/11/2026', weight: '89,4', notes: 'con; punto y coma' }).value);
  Store.save('activity', Store.validate('activity', { date: '02/11/2026', steps: '9000', karateHours: '1,5' }).value);
  Store.save('measurement', { ...m, weight: 89.2 }, m.id);
  assert.equal(Store.get().measurements[1].weight, 89.2);

  const csv = Store.exportCSV('measurement');
  assert.match(csv, /fecha;peso_kg;cintura_cm/);
  assert.match(csv, /08\/11\/2026;89,2/);
  assert.match(csv, /"con; punto y coma"/);
  const json = Store.exportJSON();

  Store.clear();
  const r1 = Store.importText(csv, 'm.csv', 'merge');
  assert.equal(r1.measurements, 2);
  assert.equal(Store.get().measurements[1].notes, 'con; punto y coma');
  const r2 = Store.importText(json, 'r.json', 'replace');
  assert.equal(r2.activities, 1);
  assert.equal(Store.get().activities[0].karateHours, 1.5);

  const removed = Store.remove('activity', Store.get().activities[0].id);
  assert.equal(Store.get().activities.length, 0);
  assert.ok(Store.restore('activity', removed));
  assert.throws(() => Store.importText('{"x":1}', 'a.json', 'merge'));
  const r3 = Store.importText('date,steps\n2026-11-03,7000\nmal,1', 'a.csv', 'merge');
  assert.equal(r3.activities, 1); assert.equal(r3.skipped.length, 1);
});

test('análisis: tendencia, objetivo y periodos', () => {
  Store.sample();
  const s = Store.get();
  const g = A.goal(s);
  assert.ok(g.cur && g.trend && g.trend.perWeek < 0, 'la tendencia de ejemplo baja');
  assert.ok(g.progress > 0 && g.progress <= 100);
  const p7 = A.periods(s, 7);
  assert.ok(p7.length > 10);
  assert.ok(p7.every(p => p.days >= 7));
  const c = A.correlate(p7, 'steps');
  assert.ok(c.n >= 4 && c.r >= -1 && c.r <= 1);
  assert.equal(A.weeks(s, 2).length, 2);
});

test('fecha y hora de ayunos', () => {
  assert.equal(U.parseTime('7:05'), '07:05');
  assert.equal(U.parseTime('20h30'), '20:30');
  assert.equal(U.parseTime('24:00'), null);
  assert.equal(U.parseDT('17/12/2026 20:30'), '2026-12-17T20:30');
  assert.equal(U.parseDT('2026-12-17T20:30:15'), '2026-12-17T20:30:15');
  assert.equal(U.parseDT('17/12/2026'), null);
  assert.equal(U.fmtDT('2026-12-17T20:30:15'), '17/12/2026 20:30');
  assert.equal(U.fmtDur(16.5), '16 h 30 min');
  assert.equal(U.fmtDur(0.75), '45 min');
  assert.equal(U.fmtClock((25 * 3600 + 61) * 1000), '25:01:01');
});

test('ayunos: validación, en curso, superposición, export/import y análisis', () => {
  Store.clear();
  const now = Date.now();
  const ago = h => U.dateToDT(new Date(now - h * 36e5)).slice(0, 16); // hace h horas, sin segundos
  const parts = (k, dt) => ({ [k + 'Date']: U.fmtDate(dt.slice(0, 10)), [k + 'Time']: U.fmtTime(dt) });
  const v = (raw, o = {}) => Store.validateFast(raw, { now, ...o });
  const S = ago(40), E = ago(23.75); // 16 h 15 min
  const ok = v({ ...parts('start', S), ...parts('end', E), targetH: '16' });
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  assert.equal(ok.value.start, S);
  assert.ok(v({ ...parts('start', S), targetH: '16' }).errors.endDate, 'sin fin requiere allowOpen');
  assert.ok(v({ ...parts('start', S), targetH: '16' }, { allowOpen: true }).ok);
  assert.ok(v({ ...parts('start', S), ...parts('end', ago(41)), targetH: '16' }).errors.endDate, 'fin antes del inicio');
  assert.ok(v({ ...parts('start', S), startTime: '25:00', ...parts('end', E), targetH: '16' }).errors.startTime);
  assert.ok(v({ ...parts('start', ago(300)), ...parts('end', E), targetH: '16' }).errors.endDate, 'más de 10 días');
  assert.ok(v({ ...parts('start', ago(300)), targetH: '16' }, { allowOpen: true }).errors.startDate, 'en curso hace más de 10 días');
  assert.ok(v({ ...parts('start', ago(200)), targetH: '168' }, { allowOpen: true }).ok, 'meta de una semana, pasada de largo');
  assert.ok(v({ ...parts('start', S), ...parts('end', E), targetH: '169' }).errors.targetH, 'meta mayor a una semana');
  assert.ok(v({ ...parts('start', ago(-2)), targetH: '16' }, { allowOpen: true }).errors.startDate, 'inicio futuro');
  assert.ok(v({ ...parts('start', S), ...parts('end', ago(-2)), targetH: '16' }).errors.endDate, 'fin futuro');
  assert.ok(v({ ...parts('start', S), ...parts('end', E), targetH: '0' }).errors.targetH);
  assert.equal(U.parseTime('7:05'), '07:05');

  const f1 = Store.saveFast(ok.value);
  const over = v({ ...parts('start', ago(30)), ...parts('end', ago(26)), targetH: '12' });
  assert.ok(over.errors._form && over.errors._dupId === f1.id, 'se superpone');
  const open = v({ start: ago(3), targetH: '14' }, { allowOpen: true });
  assert.ok(open.ok, JSON.stringify(open.errors));
  Store.saveFast(open.value);
  const open2 = v({ start: ago(1), targetH: '14' }, { allowOpen: true });
  assert.ok(open2.errors._form, 'solo un ayuno en curso');
  assert.equal(Store.activeFast().targetH, 14);
  assert.ok(Math.abs(A.fastHours(f1) - 16.25) < 1e-9);
  assert.ok(A.fastHit(f1));

  const csv = Store.exportCSV('fast');
  assert.match(csv, /inicio;fin;horas;meta_h;notas/);
  assert.ok(csv.includes(`${U.fmtDT(S)};${U.fmtDT(E)};16,25;16;`));
  assert.ok(csv.includes(`${U.fmtDT(open.value.start)};;;14;`));
  const json = Store.exportJSON();
  Store.clear();
  const r1 = Store.importText(csv, 'ayunos.csv', 'merge');
  assert.equal(r1.fasts, 2, JSON.stringify(r1.skipped));
  assert.equal(Store.get().fasts.filter(f => !f.end).length, 1);
  Store.clear();
  const r2 = Store.importText(json, 'r.json', 'replace');
  assert.equal(r2.fasts, 2);
  // Al combinar otro ayuno abierto (más antiguo) queda en curso solo el más reciente.
  Store.importText(`inicio;fin;meta_h\n${U.fmtDT(ago(60))};;16`, 'b.csv', 'merge');
  assert.equal(Store.get().fasts.filter(f => !f.end).length, 1);
  assert.equal(Store.activeFast().start, open.value.start);

  const p = Store.get();
  const fromISO = S.slice(0, 10), toISO = U.addDays(U.todayISO(), 1);
  assert.ok(A.fastHoursBetween(p, fromISO, toISO) >= 16.25 + 2.9);

  const removed = Store.removeFast(f1.id);
  assert.ok(Store.restoreFast(removed));
});

test('ayunos en los datos de ejemplo y en el análisis por periodos', () => {
  Store.sample();
  const s = Store.get();
  assert.ok(s.fasts.length > 20);
  assert.ok(Store.activeFast(), 'el ejemplo trae un ayuno en curso');
  const st = A.fastStats(s, 30);
  assert.ok(st.count > 5 && st.avg > 12 && st.hit <= st.count);
  const p7 = A.periods(s, 7);
  assert.ok(p7.some(p => p.fastingPerWeek > 0));
  assert.ok(p7.some(p => p.fastingPerWeek == null), 'periodos previos al primer ayuno');
  const c = A.correlate(p7, 'fasting');
  assert.ok(c.n >= 4 && c.r != null);
});

test('sueño en el registro diario, CSV y análisis', () => {
  Store.clear();
  const ok = Store.validate('activity', { date: '02/11/2026', sleepHours: '7,5' });
  assert.ok(ok.ok); assert.equal(ok.value.sleepHours, 7.5);
  assert.ok(Store.validate('activity', { date: '02/11/2026', sleepHours: '25' }).errors.sleepHours);
  Store.save('activity', ok.value);
  const csv = Store.exportCSV('activity');
  assert.match(csv, /fecha;pasos;pesas_min;karate_h;sueno_h;abdominales;flexiones;notas/);
  assert.match(csv, /02\/11\/2026;;;;7,5;/);
  Store.clear();
  assert.equal(Store.importText('Fecha;Sueño (h)\n03/11/2026;6,25', 's.csv', 'merge').activities, 1);
  assert.equal(Store.get().activities[0].sleepHours, 6.25);
  assert.equal(U.fmtDur(170), '7 d 2 h 00 min');
  Store.sample();
  const s = Store.get();
  assert.ok(s.activities.filter(a => a.sleepHours != null).length > 100);
  assert.ok(A.weeks(s, 2)[1].sleepAvg > 4);
  const c = A.correlate(A.periods(s, 7), 'sleep');
  assert.ok(c.n >= 4 && c.r != null);
  assert.ok(Store.validateGoals({ sleepH: '7,5', fastH: '168' }).ok);
  assert.ok(Store.validateGoals({ fastH: '200' }).errors.fastH);
});

// ---------- Recompensas ----------
const lastMonday = k => U.addDays(R.weekStart(U.todayISO()), -7 * k);
const addM = (date, v) => Store.save('measurement', Store.validate('measurement', { date: U.fmtDate(date), ...v }, { importing: true }).value);
const addA = (date, v) => Store.save('activity', Store.validate('activity', { date: U.fmtDate(date), ...v }, { importing: true }).value);

test('evaluación semanal: acciones automáticas, manuales y bonificaciones', () => {
  Store.clear();
  Store.setGoals({ profile: {}, goals: { steps: 8000 } });
  const prev = lastMonday(2), ws = lastMonday(1);
  addM(prev, { weight: '90', waist: '100' });
  addM(ws, { weight: '89', waist: '99' });
  addM(U.addDays(ws, 3), { weight: '88,8' });
  [0, 1, 2, 3].forEach(i => addA(U.addDays(ws, i), { steps: '9000', weightsMin: i < 3 ? '45' : '0', karateHours: i === 3 ? '1,5' : '0' }));
  const ev = R.weekEval(Store.get(), ws, { diet: true });
  const by = Object.fromEntries(ev.items.map(x => [x.key, x]));
  assert.equal(by.weight.pts, 10); assert.equal(by.measures.pts, 10);
  assert.equal(by.diet.pts, 50); assert.equal(by.water.pts, 0);
  assert.equal(by.exercise.pts, 30); assert.equal(by.karate.pts, 15); assert.equal(by.activity.pts, 20);
  const b = Object.fromEntries(ev.bonuses.map(x => [x.key, x]));
  assert.equal(b.weight.pts, 35, 'bajó 1,1 kg en promedio: solo la mayor bonificación de peso');
  assert.equal(b.waist.pts, 30);
  assert.equal(b.streak.pts, 0);
  assert.equal(ev.total, 10 + 10 + 50 + 30 + 15 + 20 + 35 + 30);
  assert.ok(!ev.inProgress);
});

test('karate suma por sesión hasta 3 y el peso estable da la bonificación de mantener', () => {
  Store.clear();
  const prev = lastMonday(2), ws = lastMonday(1);
  addM(prev, { weight: '80' }); addM(ws, { weight: '80,1' });
  for (let i = 0; i < 5; i++) addA(U.addDays(ws, i), { karateHours: '1' });
  const ev = R.weekEval(Store.get(), ws);
  assert.equal(ev.items.find(x => x.key === 'karate').pts, 45);
  assert.equal(ev.bonuses.find(x => x.key === 'weight').pts, 10);
});

test('4 semanas seguidas con pesaje dan la bonificación de seguimiento', () => {
  Store.clear();
  for (let k = 4; k >= 1; k--) addM(lastMonday(k), { weight: String(90 - k) });
  assert.equal(R.weighStreak(Store.get(), lastMonday(1)), 4);
  assert.equal(R.weekEval(Store.get(), lastMonday(1)).bonuses.find(x => x.key === 'streak').pts, 100);
});

test('cerrar semana una sola vez, canjes con saldo y deshacer', () => {
  Store.clear();
  const ws = lastMonday(1);
  addM(ws, { weight: '85' });
  const rec = Store.closeWeek(ws, { diet: true, water: true });
  assert.equal(rec.total, 10 + 50 + 15);
  assert.equal(R.balance(Store.get()), 75);
  assert.throws(() => Store.closeWeek(ws, { diet: true }), /ya fue evaluada/);
  assert.throws(() => Store.closeWeek(R.weekStart(U.todayISO())), /no terminó/);
  assert.equal(R.balance(Store.get()), 75, 'repetir no duplica puntos');

  const bad = Store.validateReward({ name: '', category: 'X', cost: '0' });
  assert.ok(bad.errors.name && bad.errors.category && bad.errors.cost);
  const cheap = Store.saveReward(Store.validateReward({ name: 'Libro', category: 'Libros', cost: '50' }).value);
  const pricey = Store.saveReward(Store.validateReward({ name: 'Videojuego', category: 'Videojuegos', cost: '1.500' }).value);
  assert.equal(pricey.cost, 1500);
  assert.throws(() => Store.redeem(pricey.id), /Te faltan/);
  const e = Store.redeem(cheap.id);
  assert.equal(R.balance(Store.get()), 25);
  assert.throws(() => Store.redeem(cheap.id), /Te faltan/);
  assert.equal(Store.reopenWeek(ws), false, 'no se deshace si los puntos ya se gastaron');
  assert.ok(Store.undoRedeem(e.id));
  assert.ok(Store.reopenWeek(ws));
  assert.equal(R.balance(Store.get()), 0);
  Store.saveReward({ ...cheap, cost: 60 }, cheap.id);
  assert.equal(Store.get().rewards.find(r => r.id === cheap.id).cost, 60);
  assert.ok(Store.removeReward(cheap.id));
  assert.equal(Store.get().rewards.length, 1);
});

test('niveles por peso: umbrales, nivel actual, retroceso e hitos permanentes', () => {
  Store.clear();
  Store.setGoals({ profile: { startWeight: 110, targetWeight: 75, startDate: lastMonday(6), targetDate: U.addDays(U.todayISO(), 300) }, goals: {} });
  assert.deepEqual(R.thresholds(Store.get().levels, 110, 75), [110, 98.99, 89.99, 84.99, 79.99]);
  addM(lastMonday(4), { weight: '99' });
  assert.equal(R.levelInfo(Store.get()).level, 0, '99 kg sigue siendo el nivel 1');
  addM(lastMonday(3), { weight: '89,99' });
  let info = R.levelInfo(Store.get());
  assert.equal(info.level, 2); assert.equal(info.names[2], 'Gordito'); assert.equal(info.toNext, 5);
  assert.deepEqual(Store.get().milestones.map(m => m.level), [1, 2]);
  addM(lastMonday(2), { weight: '91' }); // sube de peso: el nivel actual retrocede, los hitos quedan
  info = R.levelInfo(Store.get());
  assert.equal(info.level, 1);
  assert.deepEqual(Store.get().milestones.map(m => m.level), [1, 2]);
  addM(lastMonday(1), { weight: '79,99' });
  assert.equal(R.levelInfo(Store.get()).level, 4);
  assert.equal(R.levelInfo(Store.get()).next, null);

  // Umbrales vacíos: se reparten entre los fijados vecinos.
  const f = { name0: 'A', name1: 'B', name2: 'C', name3: 'D', name4: 'E', weight1: '100', weight3: '', weight2: '90', weight4: '70' };
  const ok = Store.validateLevels(f);
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  assert.deepEqual(R.thresholds(ok.value, 110, 75), [110, 100, 90, 80, 70]);
  assert.ok(Store.validateLevels({ ...f, weight3: '95' }).errors.weight3, 'los umbrales tienen que bajar');
  assert.ok(Store.validateLevels({ ...f, name3: '' }).errors.name3);
  Store.setLevels(ok.value);
  assert.equal(Store.get().levels[1].name, 'B');
});

test('niveles guardados con la versión de 8 se reemplazan por los nuevos', () => {
  Store.replaceAll({ levels: Array.from({ length: 8 }, (_, i) => ({ name: 'N' + i, weight: null })),
    milestones: [{ level: 6, name: 'Flaco', threshold: 84.7, weight: 84.6, date: '2026-12-01' }] });
  assert.equal(Store.get().levels.length, 5);
  assert.equal(Store.get().levels[4].name, 'Flaco');
  assert.equal(Store.get().milestones.length, 0);
});

test('recompensas y puntos viajan en el respaldo JSON', () => {
  Store.sample();
  const s = Store.get();
  assert.ok(s.rewards.length && s.evaluations.length && s.ledger.length);
  const bal = R.balance(s), json = Store.exportJSON();
  Store.clear();
  Store.importText(json, 'r.json', 'replace');
  assert.equal(R.balance(Store.get()), bal);
  assert.equal(Store.get().rewards.length, s.rewards.length);
  Store.importText(json, 'r.json', 'merge');
  assert.equal(R.balance(Store.get()), bal, 'combinar no duplica movimientos');
});

// ---------- Viaje mensual ----------
test('viaje: pasos a km, progreso proporcional a la meta y paradas', () => {
  Store.clear();
  const ym = W.ym(U.todayISO()), d1 = `${ym}-01`;
  assert.equal(W.current(Store.get()).stepsPerKm, 1300);
  assert.equal(W.current(Store.get()).goal, 360000);
  assert.equal(W.current(Store.get()).unit, 'steps');
  Store.setWalk({ unit: 'km', goal: 120, stepsPerKm: 1300, dest: 'doom' });
  Store.setDaySteps(d1, '13.000');
  let m = W.month(Store.get(), ym);
  assert.equal(m.km, 10);
  assert.equal(m.goal, 120);
  assert.ok(Math.abs(m.progress - 10 / 120) < 1e-12);
  assert.deepEqual(m.reached.map(p => p.key), ['hobbiton']);
  assert.equal(m.next.key, 'bree');
  assert.ok(Math.abs(m.toNext - 5) < 1e-9, 'Bree está a 15 km de 120');
  // Corregir los pasos del mismo día reemplaza el valor: no se cuentan dos veces.
  Store.setDaySteps(d1, '19500');
  m = W.month(Store.get(), ym);
  assert.equal(m.steps, 19500); assert.equal(m.km, 15);
  assert.equal(Store.get().activities.length, 1);
  assert.equal(m.last.key, 'bree');
  // Los demás datos del día se conservan.
  const a = Store.get().activities[0];
  Store.save('activity', { ...a, weightsMin: 40 }, a.id);
  Store.setDaySteps(d1, '20000');
  assert.equal(Store.get().activities[0].weightsMin, 40);
  assert.equal(W.fmtAmount(W.stepsToKm(10000, 1300), 'km'), '7,69 km');
});

test('viaje: cambiar meta o factor no altera los meses anteriores y la meta se completa', () => {
  Store.clear();
  const ym = W.ym(U.todayISO()), prev = W.ym(U.addDays(`${ym}-01`, -1));
  Store.setDaySteps(`${prev}-10`, '26000'); // 20 km
  Store.setDaySteps(`${ym}-01`, '26000');
  assert.ok(Store.validateWalk({ unit: 'km', goal: '0', stepsPerKm: '1300' }).errors.goal);
  assert.ok(Store.validateWalk({ unit: 'km', goal: '50', stepsPerKm: '10' }).errors.stepsPerKm);
  const v = Store.validateWalk({ unit: 'km', goal: '20', stepsPerKm: '1000' });
  assert.ok(v.ok);
  Store.setWalk(v.value);
  const p = W.month(Store.get(), prev), c = W.month(Store.get(), ym);
  assert.equal(p.goal, 360000); assert.equal(p.stepsPerKm, 1300); assert.equal(p.km, 20);
  assert.equal(c.goal, 20); assert.equal(c.km, 26);
  assert.ok(c.complete); assert.equal(c.progress, 1); assert.equal(c.last.key, 'doom');
  assert.ok(Store.markCelebrated(ym)); assert.ok(!Store.markCelebrated(ym));
  const steps = W.month(Store.get(), ym);
  Store.setWalk(Store.validateWalk({ unit: 'steps', goal: '52000', stepsPerKm: '1300' }).value);
  assert.equal(W.month(Store.get(), ym).progress, 0.5);
  assert.ok(steps.complete);
  const json = Store.exportJSON();
  Store.clear();
  Store.importText(json, 'r.json', 'replace');
  assert.equal(Store.get().walk.unit, 'steps');
  assert.equal(W.month(Store.get(), prev).goal, 360000);
});

test('viaje: meta por destino con Mordor en 360.000 pasos', () => {
  assert.equal(W.defaultGoal('doom', 'steps'), 360000);
  assert.equal(W.defaultGoal('doom', 'km', 1300), 276.92);
  for (const k of Object.keys(W.PLACES)) assert.ok(k === 'hobbiton' || W.STEPS[k] > 0, k);
  for (const d of W.DESTS) for (const unit of ['steps', 'km'])
    assert.ok(Store.validateWalk({ unit, goal: W.defaultGoal(d.key, unit), stepsPerKm: 1300, dest: d.key }).ok, d.key);
});

test('viaje: la meta vieja sin tocar pasa a 360.000 y los meses anteriores no cambian', () => {
  const ym = W.ym(U.todayISO()), prev = W.ym(U.addDays(`${ym}-01`, -1));
  const activities = [{ date: `${prev}-10`, steps: 26000 }, { date: `${ym}-01`, steps: 26000 }];
  const old = { unit: 'km', goal: 120, stepsPerKm: 1300, dest: 'doom' };
  const load = walk => { Store.replaceAll({ activities, walk }); return [prev, ym].map(m => W.month(Store.get(), m).goal); };
  assert.deepEqual(load({ ...old, history: {}, celebrated: [] }), [120, 360000]);
  assert.deepEqual(load({ ...old, history: {}, celebrated: [ym] }), [120, 120], 'un mes ya celebrado sigue completo');
  assert.deepEqual(load({ ...old, history: { [ym]: old }, celebrated: [] }), [120, 120], 'una meta elegida se respeta');
  Store.clear();
});

test('mapa: SVG con todas las paradas, un tramo por parada e ilustraciones', () => {
  const svg = WM.svg(Object.entries(W.PLACES).map(([key, p]) => ({ key, ...p })));
  assert.match(svg, /^<svg class="wm[ "]/);
  for (const p of W.STOPS) assert.ok(svg.includes(p.name.replace('ô', 'ô')), p.name);
  assert.equal(WM.segments().length, W.STOPS.length - 1);
  for (const [rk, r] of Object.entries(W.ROUTES)) assert.deepEqual(WM.ROUTES[rk].filter(p => p[2]).map(p => p[2]), r.stops.map(s => s[0]), rk);
  for (const d of W.DESTS) assert.equal(WM.segments(d.route, d.key).length, W.journey(d.key).stops.length - 1, d.key);
  for (const k of Object.keys(W.PLACES)) assert.ok(svg.includes(W.PLACES[k].name), k);
  for (const p of W.STOPS) assert.match(WM.art(p.key, p.name), WM.PHOTOS[p.key] ? /<img class="art photo" src="css\/images\// : /<svg class="art"/);
  assert.deepEqual(W.segmentAt(0), { i: 0, t: 0 });
  assert.deepEqual(W.segmentAt(1), { i: W.STOPS.length - 2, t: 1 });
});

test('viaje: destino elegible por mes, con paradas reescaladas', () => {
  Store.clear();
  const ym = W.ym(U.todayISO()), prev = W.ym(U.addDays(`${ym}-01`, -1));
  Store.setDaySteps(`${prev}-05`, '13000');
  Store.setDaySteps(`${ym}-01`, '39000'); // 30 km
  const r = Store.validateWalk({ unit: 'km', goal: '60', stepsPerKm: '1300', dest: 'erebor' });
  assert.ok(r.ok); assert.equal(r.value.dest, 'erebor');
  assert.equal(Store.validateWalk({ unit: 'km', goal: '60', stepsPerKm: '1300', dest: 'xx' }).value.dest, 'doom');
  Store.setWalk(r.value);
  const m = W.month(Store.get(), ym);
  assert.equal(m.dest, 'erebor');
  assert.equal(m.stops[m.stops.length - 1].key, 'erebor');
  assert.equal(m.progress, 0.5);
  assert.equal(m.next.key, 'carrock');
  assert.equal(W.month(Store.get(), prev).dest, 'doom', 'el mes anterior conserva su destino');
  const g = W.journey('minastirith');
  assert.equal(g.stops[g.stops.length - 1].at, 1);
  assert.ok(Math.abs(g.stops.find(s => s.key === 'rivendell').at - 0.3) < 1e-3);
  assert.equal(W.journey('havens').stops.length, 4);
});

test('viaje: todos los lugares menos Hobbiton son destinos, con ilustración propia', () => {
  const keys = Object.keys(W.PLACES).filter(k => k !== 'hobbiton');
  assert.deepEqual(W.DESTS.map(d => d.key).sort(), keys.sort());
  for (const k of keys) {
    const j = W.journey(k);
    assert.equal(j.stops[0].key, 'hobbiton', k);
    assert.equal(j.stops[j.stops.length - 1].at, 1, k);
    assert.ok(j.stops.every((s, i) => i === 0 || s.at > j.stops[i - 1].at), `${k}: paradas en orden`);
    assert.notEqual(WM.art(k), WM.art('nada'), `${k}: ilustración`);
  }
});

test('series al fallo: abdominales y flexiones, récord y progreso sin meta', () => {
  Store.clear();
  const d = k => U.fmtDate(U.addDays(U.todayISO(), -k));
  // Solo series al fallo también es un registro válido.
  const r = Store.validate('activity', { date: d(10), situps: '20', pushups: '10' });
  assert.ok(r.ok, JSON.stringify(r.errors));
  Store.save('activity', r.value);
  assert.equal(Store.validate('activity', { date: d(9), pushups: '12,5' }).ok, false, 'entero');
  assert.equal(Store.validate('activity', { date: d(9), situps: '-1' }).ok, false, 'no negativo');
  Store.save('activity', Store.validate('activity', { date: d(6), steps: '8000', situps: '26', pushups: '9' }).value);
  Store.save('activity', Store.validate('activity', { date: d(2), situps: '24', pushups: '14' }).value);
  const su = A.maxSet(Store.get(), 'situps'), pu = A.maxSet(Store.get(), 'pushups');
  assert.equal(su.n, 3); assert.equal(su.best.v, 26); assert.equal(su.last.v, 24); assert.equal(su.isRecord, false);
  assert.equal(pu.best.v, 14); assert.equal(pu.isRecord, true); assert.equal(pu.last.v - pu.first.v, 4);
  // Un día sin series no cuenta, y el registro de otro día no se compara consigo mismo.
  assert.equal(A.bestBefore(Store.get(), 'pushups', U.addDays(U.todayISO(), -2)), 10);
  // El CSV exporta e importa las columnas nuevas.
  const csv = Store.exportCSV('activity');
  assert.match(csv.split('\r\n')[0], /abdominales;flexiones/);
  Store.clear();
  Store.importText(csv, 'a.csv', 'merge');
  assert.equal(A.maxSet(Store.get(), 'pushups').best.v, 14);
});

test('recompensas: imagen opcional validada y conservada al exportar/importar', () => {
  Store.clear();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const ok = Store.validateReward({ name: 'Pincel', category: 'Libros', cost: '10', image: png });
  assert.ok(ok.ok); assert.equal(ok.value.image, png);
  assert.equal(Store.validateReward({ name: 'Pincel', category: 'Libros', cost: '10' }).value.image, '');
  const bad = Store.validateReward({ name: 'X', category: 'Libros', cost: '10', image: 'javascript:alert(1)' });
  assert.ok(!bad.ok); assert.ok(bad.errors.image);
  const big = Store.validateReward({ name: 'X', category: 'Libros', cost: '10', image: 'data:image/png;base64,' + 'A'.repeat(500 * 1024) });
  assert.ok(big.errors.image);
  const it = Store.saveReward(ok.value);
  const json = Store.exportJSON();
  const data = JSON.parse(json);
  data.rewards.push({ ...data.rewards[0], id: 'otro', name: 'Con imagen rota', image: 'data:text/html;base64,PGI+' });
  Store.clear();
  Store.importText(JSON.stringify(data), 'json', 'replace');
  const rs = Store.get().rewards;
  assert.equal(rs.find(r => r.id === it.id).image, png);
  const broken = rs.find(r => r.id === 'otro');
  assert.ok(broken, 'una imagen inválida no descarta la recompensa');
  assert.equal(broken.image, '');
});
