// Pruebas de la lógica sin interfaz (fechas, números, validación, import/export y análisis).
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../js/utils.js');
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
  assert.match(csv, /fecha;pasos;pesas_min;karate_h;sueno_h;notas/);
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
