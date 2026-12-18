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
