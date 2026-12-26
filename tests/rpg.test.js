// Pruebas del módulo RPG (lógica pura + integración con Store).
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../js/utils.js');
const RPG = require('../js/rpg.js');
const Store = require('../js/store.js');

const T = U.todayISO();
const d = n => U.addDays(T, -n);
function base(extra = {}) {
  return {
    profile: { startWeight: 100, targetWeight: 80, height: 180, startDate: d(100), targetDate: null },
    measurements: [], activities: [], fasts: [], rpg: RPG.empty(), ...extra,
  };
}
const act = (date, o) => ({ id: U.uid(), date, steps: null, weightsMin: 0, karateHours: 0, sleepHours: null, situps: null, pushups: null, notes: '', ...o });

test('cinturones por defecto: orden Kyokushin del usuario, negro con franja dorada', () => {
  assert.deepEqual(RPG.DEFAULT_BELTS.map(b => b.id), ['blanco', 'naranja', 'azul', 'azul-amarilla', 'amarillo', 'amarillo-verde',
    'verde', 'verde-marron', 'marron', 'marron-negro', 'negro']);
  const negro = RPG.DEFAULT_BELTS.at(-1);
  assert.ok(negro.stripe, 'el negro (shodan) lleva franja');
});

test('estado vacío: no falla y no inventa datos', () => {
  const r = RPG.compute(base({ profile: {} }));
  assert.equal(r.constitution.hasData, false);
  assert.equal(r.appearance.fat, null);
  assert.equal(r.points.total, 0);
  assert.equal(r.points.level, 1);
  assert.equal(r.martial.belt.id, 'blanco');
  assert.deepEqual(r.milestones, []);
});

test('constitución: peso suavizado, progreso hacia el objetivo y grasa por IMC', () => {
  const s = base({ measurements: [
    { id: 'a', date: d(30), weight: 100 }, { id: 'b', date: d(5), weight: 91 }, { id: 'c', date: d(1), weight: 89 },
  ] });
  const c = RPG.compute(s).constitution;
  assert.equal(c.current, 90);                 // promedio de los últimos 7 días (91 y 89)
  assert.equal(c.progress, 0.5);               // 10 de 20 kg
  assert.ok(Math.abs(c.bmi - 90 / 1.8 / 1.8) < 1e-9);
  assert.ok(c.fat > 0.4 && c.fat < 0.5);
  // Hito del 50 %
  assert.ok(RPG.compute(s).milestones.some(m => m.id === 'constitucion-50'));
});

test('fuerza: horas acumuladas, hitos y meta semanal (la semana en curso no penaliza)', () => {
  const ws = RPG._internal.weekStart(T);
  const acts = [];
  // 3 semanas completas atrás con 3 sesiones de 40 min
  for (let w = 1; w <= 3; w++) for (const k of [0, 2, 4]) acts.push(act(U.addDays(ws, -7 * w + k), { weightsMin: 40 }));
  const s = base({ activities: acts });
  const r = RPG.compute(s);
  assert.equal(r.strength.minutes, 9 * 40);
  assert.equal(r.strength.metWeeks.length, 3);
  assert.equal(r.strength.week.met, false);     // semana actual sin sesiones: no cumplida, pero no resta nada
  assert.ok(r.strength.milestones.some(m => m.th === 5));
  // Una semana con solo 2 sesiones no cumple
  const s2 = base({ activities: [act(U.addDays(ws, -7), { weightsMin: 60 }), act(U.addDays(ws, -6), { weightsMin: 60 })] });
  assert.equal(RPG.compute(s2).strength.metWeeks.length, 0);
});

test('series al fallo: mejor serie, récords y mejora %, sin sumar series', () => {
  const s = base({ activities: [
    act(d(20), { pushups: 10 }), act(d(15), { pushups: 14 }), act(d(10), { pushups: 12 }), act(d(5), { pushups: 21 }),
  ] });
  const p = RPG.compute(s).strength.pushups;
  assert.equal(p.best.v, 21);
  assert.equal(p.records.length, 2);            // 14 y 21 (el primero no es récord)
  assert.equal(p.improvement, 1.1);
  assert.deepEqual(p.milestones.map(m => m.th), [10, 20]);
});

test('puntos: tope diario, récords, hitos y exámenes; nivel con curva', () => {
  const s = base({ activities: [act(d(3), { weightsMin: 300, karateHours: 5 })] });
  const cfg = RPG.DEFAULT_CONFIG.points;
  assert.equal(RPG.compute(s).points.training, cfg.weightsSession + cfg.karateSession); // 300 min no dan más que una sesión
  s.rpg.config = RPG.validateConfig({ points: { dailyCap: 15 } }).value;
  assert.equal(RPG.compute(s).points.training, 15);                                     // tope diario
  s.activities.push(act(d(2), { pushups: 10 }), act(d(1), { pushups: 12 }));
  const r = RPG.compute(s);
  assert.equal(r.points.performance, cfg.record);
  assert.equal(r.points.milestones, 2 * cfg.milestone); // hitos "5 h de pesas" y "10 flexiones"
  const lv = RPG.levelFor(100, RPG.DEFAULT_CONFIG);
  assert.equal(lv.level, 2);
  assert.equal(RPG.levelFor(0, RPG.DEFAULT_CONFIG).level, 1);
});

test('cinturón: solo cambia con un examen registrado y validado', () => {
  const s = base({ activities: [act(d(40), { karateHours: 2 })] });
  assert.equal(RPG.compute(s).martial.belt.id, 'blanco');   // horas de karate no cambian el cinturón
  assert.ok(RPG.validateExam(s, { date: U.fmtDate(d(10)), belt: 'naranja' }).ok);
  assert.ok(RPG.validateExam(s, { date: U.fmtDate(U.addDays(T, 3)), belt: 'naranja' }).errors.date);
  s.rpg.exams.push({ id: 'e1', date: d(10), belt: 'naranja', notes: '' });
  assert.ok(RPG.validateExam(s, { date: U.fmtDate(d(5)), belt: 'naranja' }).errors.belt);   // repetido
  assert.ok(RPG.validateExam(s, { date: U.fmtDate(d(5)), belt: 'blanco' }).errors.belt);    // anterior
  assert.ok(RPG.validateExam(s, { date: U.fmtDate(d(20)), belt: 'azul' }).errors.belt);     // fuera de orden
  const r = RPG.compute(s);
  assert.equal(r.martial.belt.id, 'naranja');
  assert.equal(r.points.exams, RPG.DEFAULT_CONFIG.points.exam);
  assert.equal(RPG.compute(s, d(11)).martial.belt.id, 'blanco'); // reconstruible a una fecha pasada
});

test('apariencia: músculo acumulativo que no baja con días de descanso', () => {
  const s = base({ activities: [act(d(60), { weightsMin: 60 }), act(d(59), { weightsMin: 60 })] });
  const before = RPG.compute(s, d(58)).appearance.muscle;
  const later = RPG.compute(s).appearance.muscle; // 58 días sin entrenar
  assert.equal(before, later);
  assert.ok(later > 0);
});

test('logros permanentes: no se pierden al borrar registros ni al cambiar la configuración (Store)', () => {
  Store.clear();
  Store.setGoals({ profile: { startWeight: 100, targetWeight: 80, height: 180 }, goals: {} });
  const m = Store.save('measurement', { date: d(2), weight: 89, waist: null, back: null, legs: null, arms: null, notes: '' });
  const a = Store.save('activity', { date: d(2), steps: null, weightsMin: 0, karateHours: 0, sleepHours: null, situps: null, pushups: 25, notes: '' });
  let ids = Store.get().rpg.achievements.map(x => x.id);
  assert.ok(ids.includes('constitucion-50'));
  assert.ok(ids.includes('flexiones-20'));
  Store.remove('measurement', m.id); Store.remove('activity', a.id);
  Store.setRpgConfig({ pushups: { milestones: '30 60' } });
  ids = Store.get().rpg.achievements.map(x => x.id);
  assert.ok(ids.includes('constitucion-50') && ids.includes('flexiones-20'));
  Store.clear();
});

test('configuración: valida y no acepta valores inválidos', () => {
  const r = RPG.validateConfig({ weights: { sessionsWeek: '4', minSession: '-5', milestonesH: '10 20 abc' } });
  assert.equal(r.ok, false);
  assert.equal(r.value.weights.sessionsWeek, 4);
  assert.equal(r.value.weights.minSession, 30);
  assert.ok(r.errors['weights.minSession'] && r.errors['weights.milestonesH']);
});

test('cinturones configurables: validación y no se puede quitar uno con examen', () => {
  assert.equal(RPG.validateBelts([]).ok, false);
  assert.equal(RPG.validateBelts([{ name: 'Blanco', color: 'rojo' }]).ok, false);
  Store.clear();
  Store.saveExam({ date: d(3), belt: 'naranja', notes: '' });
  const res = Store.setBelts([{ name: 'Blanco', color: '#FFFFFF' }, { name: 'Azul', color: '#0000FF' }], 'blanco');
  assert.equal(res.ok, false);
  assert.equal(Store.get().rpg.belts.length, 11);
  Store.clear();
});

test('exportar e importar conserva los datos del RPG', () => {
  Store.clear();
  Store.saveExam({ date: d(3), belt: 'naranja', notes: 'primer examen' });
  Store.setCharacter({ name: 'Kenji', preset: 'mujer' });
  const json = Store.exportJSON();
  Store.clear();
  assert.equal(Store.get().rpg.exams.length, 0);
  Store.importText(json, 'x.json', 'replace');
  const rpg = Store.get().rpg;
  assert.equal(rpg.exams[0].belt, 'naranja');
  assert.equal(rpg.character.name, 'Kenji');
  assert.equal(rpg.character.preset, 'mujer');
  Store.setCharacter({ preset: 'inexistente' });
  assert.equal(Store.get().rpg.character.preset, 'hombre');
  assert.ok(rpg.achievements.some(a => a.id === 'cinturon-naranja'));
  Store.clear();
});
