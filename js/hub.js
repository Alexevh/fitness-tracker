/* Publica en Personal Hub (misma dirección, otro sitio) un resumen de la actividad: qué se registró y cuándo.
   No incluye peso, medidas ni notas. Si el hub no existe o falla, la app sigue igual. */
(function (root) {
  'use strict';
  const need = (name, file) => root[name] || (typeof require !== 'undefined' ? require(file) : null);
  const U = need('U', './utils.js'), RPG = need('RPG', './rpg.js'), A = need('A', './analytics.js');
  const APP_ID = 'fitness-tracker';

  /** Un evento por tipo de registro y por día. Los ids salen de los registros: editar corrige, no duplica. */
  function events(s) {
    const out = [];
    const add = (id, date, description, category) => out.push({ id, date, description, category });
    for (const m of s.measurements) {
      if (m.weight != null) add(`peso-${m.id}`, m.date, 'Pesaje registrado', 'peso');
      if ([m.waist, m.back, m.legs, m.arms].some(v => v != null)) add(`medidas-${m.id}`, m.date, 'Medidas corporales registradas', 'medidas');
    }
    for (const a of s.activities) {
      if (a.weightsMin || a.situps || a.pushups) add(`fuerza-${a.id}`, a.date, 'Entrenamiento de fuerza', 'entrenamiento');
      if (a.karateHours) add(`karate-${a.id}`, a.date, 'Entrenamiento de karate', 'karate');
      if (a.steps || a.sleepHours) add(`dia-${a.id}`, a.date, a.steps && a.sleepHours ? 'Pasos y sueño registrados' : a.steps ? 'Pasos registrados' : 'Sueño registrado', 'bienestar');
    }
    for (const f of s.fasts) if (f.end) add(`ayuno-${f.id}`, f.end.slice(0, 10), 'Ayuno completado', 'ayuno');
    return out;
  }

  /** Aviso de objetivo de peso cumplido, sin decir cuál es. Si después se fija otro, el anterior queda como hito. */
  function project(s, milestones) {
    const ID = 'constitucion-100';
    const now = milestones.find(m => m.id === ID), before = s.rpg.achievements.find(a => a.id === ID);
    const event = (date, category) => ({ id: `objetivo-${date}`, date, description: 'Objetivo de peso alcanzado', category });
    return [
      ...(before && before.date !== (now && now.date) ? [event(before.date, 'hito')] : []),
      ...(now ? [event(now.date, 'proyecto')] : []),
    ];
  }

  function summary(s) {
    const { points, milestones } = RPG.compute(s), week = A.weekStats(s, A.weekStart(U.todayISO()));
    const round = v => Math.round(v * 100) / 100;
    const goal = (id, name, current, target, unit) => target > 0 ? [{ id, name, current: round(current), target, unit, completed: current >= target }] : [];
    return {
      appId: APP_ID, appName: 'Fitness Tracker', appDescription: 'Peso, medidas, entrenamiento, sueño y ayunos.',
      appUrl: 'https://alexevh.github.io/fitness-tracker/', icon: 'dumbbell',
      level: points.level, xp: points.total,
      stats: { 'Días seguidos con registro': A.streak(s), 'Ayunos completados': s.fasts.filter(f => f.end).length },
      goals: [
        ...goal('pesas-semana', 'Pesas de la semana', s.activities.filter(a => a.date >= week.start && a.date <= week.end).reduce((t, a) => t + (a.weightsMin || 0), 0), s.goals.weightsWeek, 'min'),
        ...goal('karate-semana', 'Karate de la semana', s.activities.filter(a => a.date >= week.start && a.date <= week.end).reduce((t, a) => t + (a.karateHours || 0), 0), s.goals.karateWeek, 'h'),
      ],
      recentEvents: [...events(s), ...project(s, milestones)],
    };
  }

  const client = () => root.PersonalHubClient;
  const Hub = {
    summary,
    /** Al abrir y después de cada cambio. */
    start(store, onBackup) {
      if (!client()) return;
      const sync = () => client().scheduleHubSync(() => store.available() ? summary(store.get()) : null);
      store.subscribe(sync);
      client().offerHubBackup(APP_ID, onBackup);
      sync();
    },
    /** Deja constancia de que se descargó un respaldo. El archivo no pasa por el hub. */
    backedUp(fileName) {
      const now = new Date().toISOString();
      if (client()) client().publishHubBackup(APP_ID, { id: now, date: now, format: 'avance-json', formatVersion: '1', fileName });
    },
  };
  root.Hub = Hub;
  if (typeof module !== 'undefined') module.exports = Hub;
})(typeof window !== 'undefined' ? window : globalThis);
