const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../js/utils.js');
const Store = require('../js/store.js');
const Hub = require('../js/hub.js');

test('hub: con la app vacía publica un resumen sin eventos', () => {
  Store.clear();
  const s = Hub.summary(Store.get());
  assert.equal(s.appId, 'fitness-tracker');
  assert.deepEqual(s.recentEvents, []);
  assert.ok(Number.isFinite(s.level) && Number.isFinite(s.xp));
});

test('hub: un evento por tipo de registro, sin datos personales', () => {
  Store.clear();
  const date = U.todayISO();
  Store.save('measurement', { date, weight: 87.3, waist: 95, notes: 'nota privada' });
  Store.save('activity', { date, steps: 9000, sleepHours: 7.5, weightsMin: 45, pushups: 20, karateHours: 1.5, notes: '' });
  Store.saveFast({ start: `${U.addDays(date, -2)}T20:00`, end: `${U.addDays(date, -1)}T12:00`, targetH: 16, notes: '' });
  Store.saveFast({ start: `${date}T00:00`, end: null, targetH: 16, notes: '' });
  const s = Hub.summary(Store.get());
  assert.deepEqual(s.recentEvents.map(e => e.category).sort(), ['ayuno', 'bienestar', 'entrenamiento', 'karate', 'medidas', 'peso']);
  assert.equal(s.recentEvents.find(e => e.category === 'ayuno').date, U.addDays(date, -1));
  assert.equal(s.goals.find(g => g.id === 'pesas-semana').current, 45);
  assert.doesNotMatch(JSON.stringify(s), /87\.3|nota privada/);
  // Editar conserva el id.
  const a = Store.get().activities[0], ids = s.recentEvents.map(e => e.id);
  Store.save('activity', { ...a, weightsMin: 60 }, a.id);
  assert.deepEqual(Hub.summary(Store.get()).recentEvents.map(e => e.id), ids);
  Store.clear();
});
