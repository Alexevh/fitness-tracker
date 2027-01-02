/* Fitness Tracker — interfaz: navegación, formularios, vistas y gestión de datos. */
(function () {
  'use strict';
  const { U, Store, Charts, A, R, W, WM } = window;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = U.esc;
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- Preferencias de interfaz
  const UI_KEY = 'avance.ui.v1';
  const ui = { wRange: '3m', aRange: '3m', aMetric: 'steps', segMin: '7', scMetric: 'steps', mFilter: 'all', aFilter: '90',
    bodyMode: 'delta', mSeries: { waist: true, back: true, legs: true, arms: true }, mLimit: 40, aLimit: 40, pAll: false,
    fRange: '30', fFilter: '90', fTarget: null, fLimit: 40, rTab: 'resumen', rAll: false, vMonth: null, vStop: null };
  try { Object.assign(ui, JSON.parse(localStorage.getItem(UI_KEY) || '{}')); } catch (e) { /* sin preferencias */ }
  const saveUI = () => { try { localStorage.setItem(UI_KEY, JSON.stringify({ ...ui, mLimit: 40, aLimit: 40, fLimit: 40, pAll: false, rAll: false, rWeek: null, vMonth: null, vStop: null })); } catch (e) { /* ignorar */ } };

  const ROUTES = { dashboard: 'Dashboard', mediciones: 'Mediciones', actividad: 'Actividad', ayuno: 'Ayuno', viaje: 'Viaje', personaje: 'Personaje', recompensas: 'Recompensas', objetivos: 'Objetivos' };
  const RANGE_DAYS = { '1m': 30, '3m': 91, '6m': 182 };
  const rangeFrom = k => RANGE_DAYS[k] ? U.addDays(U.todayISO(), -RANGE_DAYS[k]) : null;
  const BODY = [
    { k: 'waist', label: 'Cintura', color: 'var(--c-waist)' },
    { k: 'back', label: 'Espalda', color: 'var(--c-back)' },
    { k: 'legs', label: 'Piernas', color: 'var(--c-legs)' },
    { k: 'arms', label: 'Brazos', color: 'var(--c-arms)' },
  ];

  // ---------------------------------------------------------------- Avisos y diálogos
  function toast(msg, opts = {}) {
    const t = document.createElement('div');
    t.className = 'toast';
    const span = document.createElement('span'); span.textContent = msg; t.appendChild(span);
    if (opts.action) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = opts.action;
      b.addEventListener('click', () => { t.remove(); opts.onAction(); });
      t.appendChild(b);
    }
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), opts.action ? 8000 : 3800);
  }

  const dlg = $('#dlg');
  /** Diálogo modal propio. buttons: [{label, value, kind}]. Devuelve el value elegido o 'cancel'. */
  function ask({ title, body, buttons }) {
    return new Promise(resolve => {
      $('#dlg-title').textContent = title;
      $('#dlg-body').innerHTML = body;
      $('#dlg-btns').innerHTML = buttons.map(b => `<button class="btn ${b.kind || ''}" value="${esc(b.value)}">${esc(b.label)}</button>`).join('');
      dlg.returnValue = '';
      const opener = document.activeElement;
      dlg.addEventListener('close', () => { resolve(dlg.returnValue || 'cancel'); if (opener && opener.focus) opener.focus(); }, { once: true });
      dlg.showModal();
      const def = $('#dlg-btns .primary') || $('#dlg-btns button');
      if (def) def.focus();
    });
  }
  const confirmDlg = (title, body, okLabel, danger) => ask({ title, body: `<p>${body}</p>`,
    buttons: [{ label: 'Cancelar', value: 'cancel' }, { label: okLabel, value: 'ok', kind: danger ? 'danger-solid' : 'primary' }] })
    .then(v => v === 'ok');
  // El módulo del personaje (js/rpgview.js) usa los mismos avisos y diálogos.
  window.AppUI = { toast, ask, confirmDlg, showErrors: (...a) => showErrors(...a) };

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ---------------------------------------------------------------- Campos de fecha DD/MM/AAAA
  function setupDateFields() {
    for (const w of $$('.date-field')) {
      const txt = w.querySelector('input[type=text]'), nat = w.querySelector('.native'), btn = w.querySelector('.pick');
      btn.addEventListener('click', () => {
        nat.value = U.parseDMY(txt.value) || U.todayISO();
        try { nat.showPicker(); } catch (e) { nat.style.pointerEvents = 'auto'; nat.focus(); nat.click(); }
      });
      nat.addEventListener('change', () => {
        if (!nat.value) return;
        txt.value = U.fmtDate(nat.value);
        nat.style.pointerEvents = '';
        txt.focus();
      });
      txt.addEventListener('input', e => {
        if (e.inputType === 'insertText' && /\d/.test(e.data || '') && /^(\d{2}|\d{2}\/\d{2})$/.test(txt.value)) txt.value += '/';
      });
      txt.addEventListener('blur', () => { const iso = U.parseDMY(txt.value); if (iso) txt.value = U.fmtDate(iso); });
    }
  }

  // ---------------------------------------------------------------- Errores de formulario
  function showErrors(form, prefix, errors, onDup) {
    let first = null;
    for (const el of form.elements) {
      if (!el.name) continue;
      const p = document.getElementById(`${prefix}-${el.name}-err`);
      if (!p) continue;
      const msg = errors[el.name];
      p.textContent = msg || '';
      if (msg) { el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', p.id); first = first || el; }
      else { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
    }
    const fe = $(`#${prefix}-form-err`);
    fe.hidden = !errors._form; fe.textContent = errors._form || '';
    if (errors._dupId && onDup) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn sm'; b.textContent = 'Editar ese registro';
      b.addEventListener('click', () => onDup(errors._dupId));
      ($(`#${prefix}-date-err`) || fe).append(' ', b);
    }
    if (first) first.focus();
    else if (errors._form) { const el = [...form.elements].find(x => x.name && x.name !== 'date'); if (el) el.focus(); }
  }
  const readForm = form => { const o = {}; for (const el of form.elements) if (el.name) o[el.name] = el.value; return o; };

  // ---------------------------------------------------------------- CRUD de mediciones y actividad
  function makeCrud(kind, prefix, txt) {
    const form = $(`#${prefix}-form`), title = $(`#${prefix}-form-title`), submit = $(`#${prefix}-submit`), cancel = $(`#${prefix}-cancel`);
    const listOf = () => kind === 'measurement' ? Store.get().measurements : Store.get().activities;
    const c = { editId: null };
    c.reset = date => {
      form.reset(); c.editId = null;
      form.elements.date.value = U.fmtDate(date || U.todayISO());
      title.textContent = txt.newTitle; submit.textContent = txt.save; cancel.hidden = true;
      showErrors(form, prefix, {});
    };
    c.edit = id => {
      const it = listOf().find(x => x.id === id);
      if (!it) return;
      c.editId = id;
      form.elements.date.value = U.fmtDate(it.date);
      for (const f of Store.FIELDS[kind]) form.elements[f.k].value = U.toInput(it[f.k]);
      form.elements.notes.value = it.notes || '';
      title.textContent = `Editar ${txt.one} del ${U.fmtDate(it.date)}`;
      submit.textContent = 'Guardar cambios'; cancel.hidden = false;
      showErrors(form, prefix, {});
      form.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      form.elements.date.focus({ preventScroll: true });
    };
    cancel.addEventListener('click', () => c.reset());
    form.addEventListener('keydown', e => { if (e.key === 'Escape' && c.editId) c.reset(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const r = Store.validate(kind, readForm(form), { excludeId: c.editId });
      showErrors(form, prefix, r.errors, c.edit);
      if (!r.ok) return;
      const before = A.goal(Store.get());
      const lvBefore = new Set(Store.get().milestones.map(m => m.level));
      const wBefore = kind === 'activity' && r.value.steps != null ? walkReached(r.value.date) : null;
      const wasEdit = !!c.editId;
      // Récords de series al fallo: superar la mejor marca de cualquier otro día.
      const records = kind !== 'activity' ? [] : MAX_SETS.filter(m => {
        const prev = A.bestBefore(Store.get(), m.k, r.value.date, c.editId);
        return r.value[m.k] != null && prev > 0 && r.value[m.k] > prev;
      }).map(m => `${m.label.toLowerCase()} (${r.value[m.k]})`);
      try { Store.save(kind, r.value, c.editId); }
      catch (err) { toast(err.message); return; }
      toast((wasEdit ? 'Cambios guardados.' : txt.saved) + (records.length ? ` ¡Récord nuevo de ${records.join(' y ')}!` : ''));
      if (kind === 'measurement' && r.value.weight != null) { celebrate(before, r.value); levelToast(lvBefore); }
      if (wBefore != null) walkToast(r.value.date, wBefore);
      c.reset();
    });
    return c;
  }

  function celebrate(before, value) {
    const after = A.goal(Store.get());
    if (!after || !after.cur || after.cur.date !== value.date) return;
    if (after.reached && before && !before.reached && after.target != null) toast('¡Llegaste a tu peso objetivo! Podés fijar uno nuevo en Objetivos.');
    else if (before && before.min != null && after.dir < 0 && value.weight < before.min) toast('Nueva marca: es tu peso más bajo registrado.');
    else if (before && before.min != null && after.dir > 0 && after.pts.length > 1 && value.weight > Math.max(...before.pts.map(p => p.v))) toast('Nueva marca: es tu peso más alto registrado.');
  }

  let mCrud, aCrud;

  async function deleteRecord(kind, id) {
    const list = kind === 'measurement' ? Store.get().measurements : Store.get().activities;
    const it = list.find(x => x.id === id);
    if (!it) return;
    const what = kind === 'measurement' ? 'la medición' : 'el registro de actividad';
    if (!await confirmDlg('¿Eliminar registro?', `Se eliminará ${what} del ${U.fmtDate(it.date)}.`, 'Eliminar', true)) return;
    const removed = Store.remove(kind, id);
    const crud = kind === 'measurement' ? mCrud : aCrud;
    if (crud.editId === id) crud.reset();
    toast(`Registro del ${U.fmtDate(removed.date)} eliminado.`, { action: 'Deshacer', onAction: () => {
      if (!Store.restore(kind, removed)) toast('No se pudo restaurar: ya hay otro registro en esa fecha.');
    } });
  }

  // ---------------------------------------------------------------- Navegación
  function route(focus) {
    let r = location.hash.slice(1);
    if (!ROUTES[r]) r = 'dashboard';
    ui.route = r;
    for (const v of $$('.view')) v.hidden = v.dataset.view !== r;
    for (const a of $$('[data-route]')) { if (a.dataset.route === r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    setTitle();
    if (r === 'objetivos') fillGoalsForm();
    render();
    if (focus) { const h = $(`#h-${r}`); if (h) h.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }

  function syncSegs() {
    for (const g of $$('[data-seg]')) for (const b of g.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(String(ui[g.dataset.seg]) === b.dataset.v));
  }

  function render() {
    $('#storage-warn').hidden = Store.available();
    syncSegs();
    const r = ui.route;
    if (r === 'dashboard') renderDashboard();
    else if (r === 'mediciones') renderMeasurements();
    else if (r === 'actividad') renderActivity();
    else if (r === 'ayuno') renderFasting();
    else if (r === 'viaje') renderViaje();
    else if (r === 'personaje') window.RPGView.render();
    else if (r === 'recompensas') renderRewards();
    else if (r === 'objetivos') renderGoals();
  }

  // ---------------------------------------------------------------- Dashboard
  function renderDashboard() {
    const s = Store.get();
    const empty = Store.isEmpty();
    $('#dash-empty').hidden = !empty;
    $('#dash-main').hidden = empty;
    if (empty) return;
    const g = A.goal(s);
    renderHero(g, s);
    renderWeightChart(g, s);
    renderKpis(s);
    renderBody(s);
    renderActChart(s);
    renderAnalysis(s);
  }

  const kgw = (n, dec = 2) => `${U.signed(n, dec)} kg/sem`;

  function renderHero(g, s) {
    const el = $('#hero-figures');
    if (!g || !g.cur) {
      el.innerHTML = `<p class="hero-label">Peso actual</p><p class="big">—</p>
        <p class="hero-note">Todavía no registraste tu peso. Con dos o más mediciones vas a ver tu tendencia y el progreso hacia el objetivo.</p>
        <div class="hero-cta"><a class="btn" href="#mediciones">Registrar peso</a></div>`;
      return;
    }
    const facts = [];
    let html = `<p class="hero-label">Peso actual · ${esc(U.fmtDate(g.cur.date))}</p>
      <p class="big">${esc(U.fmtFixed(g.cur.v, 1))}<span>kg</span></p>`;
    if (g.changeFromStart != null && g.startDate)
      html += `<p class="hero-delta">${esc(U.signed(g.changeFromStart, 1))} kg desde el inicio <span style="font-weight:500">(${esc(U.fmt(g.start, 1))} kg el ${esc(U.fmtDate(g.startDate))})</span></p>`;
    if (g.target != null) {
      const pct = Math.round(g.progress);
      html += `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progreso hacia el peso objetivo"><div style="width:${pct}%"></div></div>
        <p><b>${pct} %</b> del camino hacia ${esc(U.fmt(g.target, 1))} kg · ${g.reached ? '<b>objetivo alcanzado</b>' : `faltan ${esc(U.fmt(Math.abs(g.remaining), 1))} kg`}</p>`;
      if (g.targetDate) facts.push(['Fecha objetivo', g.daysLeft >= 0 ? `${U.fmtDate(g.targetDate)} · ${g.daysLeft} días` : `${U.fmtDate(g.targetDate)} (vencida)`]);
      if (g.neededPerWeek != null) facts.push(['Ritmo necesario', kgw(g.neededPerWeek)]);
    }
    facts.push(['Tendencia 4 semanas', g.trend ? kgw(g.trend.perWeek) : 'Faltan datos']);
    if (g.target != null && !g.reached && g.projectionKnown) facts.push(['Proyección', g.projected ? U.fmtDate(g.projected) : 'No converge']);
    if (g.vsPlan != null && !g.reached) {
      const ahead = g.vsPlan * g.dir > 0;
      facts.push(['Respecto al plan', Math.abs(g.vsPlan) < 0.1 ? 'En el plan' : `${U.fmt(Math.abs(g.vsPlan), 1)} kg ${ahead ? 'adelante' : 'atrás'}`]);
    }
    if (g.bmi) facts.push(['IMC', U.fmt(g.bmi, 1)]);
    html += `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;

    let note = '';
    if (g.target == null) note = 'Definí un peso y una fecha objetivo para ver tu progreso, el ritmo necesario y la proyección.';
    else if (g.reached) note = 'Llegaste a tu objetivo. Podés mantenerlo o fijar uno nuevo en Objetivos.';
    else if (g.trend && g.neededPerWeek != null) {
      const sameDir = Math.sign(g.trend.perWeek) === Math.sign(g.neededPerWeek);
      if (sameDir && Math.abs(g.trend.perWeek) >= Math.abs(g.neededPerWeek)) note = 'Al ritmo de las últimas cuatro semanas llegarías antes de la fecha objetivo.';
      else note = `Para llegar a tiempo, el ritmo semanal tendría que pasar de ${kgw(g.trend.perWeek)} a ${kgw(g.neededPerWeek)}.`;
    } else if (!g.trend) note = 'Con al menos tres pesajes en una semana vas a ver tu tendencia y la proyección.';
    if (g.cur.v === g.min && g.pts.length > 3 && g.dir < 0) note = 'Tu última medición es la más baja registrada. ' + note;
    if (note) html += `<p class="hero-note">${esc(note)}</p>`;
    if (g.target == null) html += '<div class="hero-cta"><a class="btn" href="#objetivos">Definir objetivo</a></div>';
    el.innerHTML = html;
  }

  function renderWeightChart(g, s) {
    const host = $('#ch-weight');
    const today = U.todayISO();
    const pts = g ? g.pts : [];
    let from = rangeFrom(ui.wRange);
    let to = today;
    if (!from) {
      from = pts.length ? pts[0].date : today;
      if (g && g.startDate && g.startDate < from) from = g.startDate;
      if (g && g.targetDate && g.targetDate > today) to = g.targetDate;
    }
    const vis = pts.filter(p => p.date >= from && p.date <= to);
    const ma = g ? g.ma.filter(p => p.date >= from && p.date <= to) : [];
    const series = [
      { name: 'Peso', color: 'var(--c-weight)', type: 'linedots', width: 1.2, opacity: .45, points: vis, fmt: v => `${U.fmt(v, 1)} kg` },
      { name: 'Promedio 7 días', color: 'var(--c-trend)', type: 'line', width: 3, points: ma, fmt: v => `${U.fmt(v, 2)} kg` },
    ];
    const hasPlan = g && g.target != null && g.startDate && g.targetDate && g.start != null;
    if (hasPlan) {
      const a = from > g.startDate ? from : g.startDate, b = to < g.targetDate ? to : g.targetDate;
      const pa = A.planAt(g, a), pb = A.planAt(g, b);
      if (a < b && pa != null && pb != null)
        series.push({ name: 'Plan', color: 'var(--c-plan)', type: 'line', dash: '7 6', width: 2, hover: false, points: [{ date: a, v: pa }, { date: b, v: pb }] });
    }
    $('#key-plan').hidden = !hasPlan;
    Charts.time(host, {
      series, from, to,
      refLines: g && g.target != null ? [{ v: g.target, label: `Objetivo ${U.fmt(g.target, 1)} kg`, color: 'var(--link)' }] : [],
      yFmt: v => U.fmt(v, 1),
      empty: pts.length ? 'No hay pesajes en este rango. Probá con un rango mayor.' : 'Registrá tu peso para ver la evolución.',
      extraTip: iso => { const v = hasPlan ? A.planAt(g, iso) : null; return v == null ? [] : [{ name: 'Plan', color: 'var(--c-plan)', val: `${U.fmt(v, 1)} kg` }]; },
      label: vis.length ? `Gráfico de peso: ${vis.length} mediciones entre ${U.fmtDate(vis[0].date)} y ${U.fmtDate(vis[vis.length - 1].date)}, de ${U.fmt(vis[0].v)} a ${U.fmt(vis[vis.length - 1].v)} kg. Usá las flechas para recorrer los valores.` : 'Gráfico de peso sin datos en este rango.',
    });
  }

  function renderKpis(s) {
    const [cur, prev] = A.weeks(s, 2);
    const goals = s.goals;
    $('#week-range').textContent = `Del lunes ${U.fmtDate(cur.start)} al domingo ${U.fmtDate(cur.end)}`;
    const cmp = (a, b, dec, unit) => {
      if (b == null || a == null) return b == null ? 'Sin datos la semana pasada' : `Semana pasada: ${U.fmt(b, dec)} ${unit}`;
      const d = a - b;
      return `Semana pasada: ${U.fmt(b, dec)} ${unit} (${U.signed(d, dec)})`;
    };
    const meter = (v, goal, color) => goal ? `<div class="meter" role="img" aria-label="${Math.round(Math.min(100, (v || 0) / goal * 100))} % de la meta"><div style="width:${Math.min(100, (v || 0) / goal * 100)}%;--c:${color}"></div></div>` : '';
    const cards = [
      { lbl: 'Pasos por día', c: 'var(--c-steps)', val: cur.stepsAvg != null ? U.fmt(Math.round(cur.stepsAvg), 0) : '—', unit: goals.steps ? `/ ${U.fmt(goals.steps, 0)}` : '',
        meter: meter(cur.stepsAvg, goals.steps, 'var(--c-steps)'), cmp: cmp(cur.stepsAvg, prev.stepsAvg, 0, 'pasos/día') },
      { lbl: 'Pesas', c: 'var(--c-weights)', val: U.fmt(cur.wmin, 0), unit: goals.weightsWeek ? `/ ${U.fmt(goals.weightsWeek, 0)} min` : 'min',
        meter: meter(cur.wmin, goals.weightsWeek, 'var(--c-weights)'), cmp: cmp(cur.wmin, prev.logged ? prev.wmin : null, 0, 'min') },
      { lbl: 'Karate', c: 'var(--c-karate)', val: U.fmt(cur.kh, 1), unit: goals.karateWeek ? `/ ${U.fmt(goals.karateWeek, 1)} h` : 'h',
        meter: meter(cur.kh, goals.karateWeek, 'var(--c-karate)'), cmp: cmp(cur.kh, prev.logged ? prev.kh : null, 1, 'h') },
      { lbl: 'Sueño por noche', c: 'var(--c-sleep)', val: cur.sleepAvg != null ? U.fmt(cur.sleepAvg, 1) : '—', unit: goals.sleepH ? `/ ${U.fmt(goals.sleepH, 1)} h` : 'h',
        meter: meter(cur.sleepAvg, goals.sleepH, 'var(--c-sleep)'), cmp: cmp(cur.sleepAvg, prev.sleepAvg, 1, 'h') },
      { lbl: 'Días registrados', c: 'var(--ink)', val: `${cur.logged}`, unit: `/ ${cur.elapsed}`,
        meter: meter(cur.logged, cur.elapsed, 'var(--ink)'), cmp: `Racha actual: ${A.streak(s)} días seguidos` },
      fastKpi(s, cur, meter),
    ];
    $('#kpis').innerHTML = cards.map(k => `<div class="card kpi">
      <span class="lbl"><span class="dot" style="--c:${k.c}"></span>${esc(k.lbl)}</span>
      <span class="val">${esc(k.val)}<small>${esc(k.unit)}</small></span>${k.meter}
      <span class="cmp">${esc(k.cmp)}</span></div>`).join('');
  }

  function fastKpi(s, cur, meter) {
    const f = Store.activeFast();
    const base = { lbl: 'Ayuno', c: 'var(--c-fast)' };
    if (f) {
      const h = A.fastHours(f);
      return { ...base, val: hhmm(h), unit: `h / ${U.fmt(f.targetH, 1)} h`, meter: meter(h, f.targetH, 'var(--c-fast)'),
        cmp: h >= f.targetH ? 'Meta cumplida: podés terminarlo en Ayuno' : `En curso desde ${when(f.start)}` };
    }
    const week = s.fasts.filter(x => x.end && x.end.slice(0, 10) >= cur.start);
    const hit = week.filter(A.fastHit).length;
    return { ...base, val: String(week.length), unit: week.length === 1 ? 'ayuno' : 'ayunos', meter: '',
      cmp: week.length ? `Promedio ${U.fmtDur(U.mean(week.map(x => A.fastHours(x))))} · ${hit} con la meta`
        : s.fasts.length ? 'Ninguno terminado esta semana' : 'Empezá uno desde la sección Ayuno' };
  }

  function renderBody(s) {
    const ms = s.measurements;
    $('#body-chips').innerHTML = BODY.map(b => `<button type="button" class="chip" data-body="${b.k}" aria-pressed="${!!ui.mSeries[b.k]}" style="--c:${b.color}"><span class="dot" style="--c:${b.color}"></span>${b.label}</button>`).join('');
    const delta = ui.bodyMode !== 'abs';
    const series = BODY.filter(b => ui.mSeries[b.k]).map(b => {
      const vals = ms.filter(m => m[b.k] != null);
      const base = vals.length ? vals[0][b.k] : 0;
      return {
        name: b.label, color: b.color, type: 'linedots', width: 2.5,
        points: vals.map(m => ({ date: m.date, v: delta ? m[b.k] - base : m[b.k] })),
        fmt: v => delta ? `${U.fmt(base + v, 1)} cm (${U.signed(v, 1)})` : `${U.fmt(v, 1)} cm`,
      };
    });
    const anyData = BODY.some(b => ms.some(m => m[b.k] != null));
    Charts.time($('#ch-body'), {
      series, yFmt: v => delta ? U.signed(v, 1).replace('±', '') : U.fmt(v, 0),
      empty: anyData ? 'Elegí al menos una medida para mostrar.' : 'Registrá cintura, espalda, piernas o brazos para ver su evolución.',
      label: (delta ? 'Gráfico del cambio de cada medida corporal respecto de su primera medición, en centímetros.' : 'Gráfico de medidas corporales en centímetros.') + ' Usá las flechas para recorrer las fechas.',
    });
    $('#body-changes').innerHTML = BODY.map(b => {
      const vals = ms.filter(m => m[b.k] != null);
      if (!vals.length) return '';
      const first = vals[0][b.k], last = vals[vals.length - 1][b.k];
      return `<li><span class="key"><span class="dot" style="--c:${b.color}"></span>${b.label}</span>
        <b>${esc(vals.length > 1 ? U.signed(last - first, 1) + ' cm' : U.fmt(last, 1) + ' cm')}</b>
        <span class="muted">${vals.length > 1 ? `${esc(U.fmt(first, 1))} → ${esc(U.fmt(last, 1))} cm` : 'una sola medición'}</span></li>`;
    }).join('');
  }

  function renderActChart(s) {
    const from = rangeFrom(ui.aRange), today = U.todayISO();
    const acts = s.activities.filter(a => a.date >= from && a.date <= today);
    const host = $('#ch-act');
    const sub = $('#act-sub');
    if (ui.aMetric === 'sleep') {
      const pts = acts.filter(a => a.sleepHours != null).map(a => ({ date: a.date, v: a.sleepHours }));
      const avg = pts.map((p, i) => {
        const d0 = U.addDays(p.date, -6); let sum = 0, n = 0;
        for (let j = i; j >= 0 && pts[j].date >= d0; j--) { sum += pts[j].v; n++; }
        return { date: p.date, v: sum / n };
      });
      sub.textContent = pts.length ? `Promedio del periodo: ${U.fmt(U.mean(pts.map(p => p.v)), 1)} h por noche` : '';
      Charts.time(host, {
        from, to: today, yZero: true,
        series: [
          { name: 'Sueño', color: 'var(--c-sleep)', type: 'bar', points: pts, fmt: v => U.fmtDur(v) },
          { name: 'Promedio 7 días', color: 'var(--c-trend)', type: 'line', width: 2.5, points: avg, fmt: v => U.fmtDur(v) },
        ],
        refLines: s.goals.sleepH ? [{ v: s.goals.sleepH, label: `Meta ${U.fmt(s.goals.sleepH, 1)} h`, color: 'var(--link)' }] : [],
        yFmt: v => U.fmt(v, 0),
        dateLabel: iso => `Noche anterior al ${U.fmtDate(iso)}`,
        empty: 'No hay horas de sueño registradas en este rango.',
        label: `Gráfico de horas de sueño por noche: ${pts.length} noches registradas. Usá las flechas para recorrer los valores.`,
      });
      return;
    }
    if (ui.aMetric === 'steps') {
      const pts = acts.filter(a => a.steps != null).map(a => ({ date: a.date, v: a.steps }));
      const avg = pts.map((p, i) => {
        const d0 = U.addDays(p.date, -6); let sum = 0, n = 0;
        for (let j = i; j >= 0 && pts[j].date >= d0; j--) { sum += pts[j].v; n++; }
        return { date: p.date, v: sum / n };
      });
      sub.textContent = pts.length ? `Promedio del periodo: ${U.fmt(Math.round(U.mean(pts.map(p => p.v))), 0)} pasos/día` : '';
      Charts.time(host, {
        from, to: today, yZero: true, yWidth: 52,
        series: [
          { name: 'Pasos', color: 'var(--c-steps)', type: 'bar', points: pts, fmt: v => U.fmt(v, 0) },
          { name: 'Promedio 7 días', color: 'var(--c-trend)', type: 'line', width: 2.5, points: avg, fmt: v => U.fmt(Math.round(v), 0) },
        ],
        refLines: s.goals.steps ? [{ v: s.goals.steps, label: `Meta ${U.fmt(s.goals.steps, 0)}`, color: 'var(--link)' }] : [],
        yFmt: v => v >= 1000 ? U.fmt(v / 1000, 1) + ' k' : U.fmt(v, 0),
        empty: 'No hay pasos registrados en este rango.',
        label: `Gráfico de pasos diarios: ${pts.length} días registrados. Usá las flechas para recorrer los valores.`,
      });
      return;
    }
    const isW = ui.aMetric === 'weights';
    const key = isW ? 'weightsMin' : 'karateHours', goal = isW ? s.goals.weightsWeek : s.goals.karateWeek;
    const unit = isW ? 'min' : 'h', dec = isW ? 0 : 1, color = isW ? 'var(--c-weights)' : 'var(--c-karate)';
    const byDate = new Map(acts.map(a => [a.date, a]));
    const pts = [];
    const curWeek = A.weekStart(today);
    for (let w = A.weekStart(from); w <= curWeek; w = U.addDays(w, 7)) {
      let tot = 0, any = false;
      for (let i = 0; i < 7; i++) { const a = byDate.get(U.addDays(w, i)); if (a) { any = true; tot += a[key] || 0; } }
      if (any) pts.push({ date: w, v: tot });
    }
    sub.textContent = pts.length ? `Total semanal · promedio ${U.fmt(U.mean(pts.map(p => p.v)), dec)} ${unit}/semana` : '';
    Charts.time(host, {
      from: A.weekStart(from), to: curWeek, yZero: true, barDays: 7,
      series: [{ name: isW ? 'Pesas' : 'Karate', color, type: 'bar', points: pts, fmt: v => `${U.fmt(v, dec)} ${unit}` }],
      refLines: goal ? [{ v: goal, label: `Meta ${U.fmt(goal, dec)} ${unit}`, color: 'var(--link)' }] : [],
      yFmt: v => U.fmt(v, dec),
      dateLabel: iso => `Semana del ${U.fmtDate(iso)}${iso === curWeek ? ' (en curso)' : ''}`,
      empty: `No hay ${isW ? 'pesas' : 'karate'} registrado en este rango.`,
      label: `Gráfico de ${isW ? 'minutos de pesas' : 'horas de karate'} por semana. Usá las flechas para recorrer las semanas.`,
    });
  }

  const THING = { steps: 'pasos', weights: 'pesas', karate: 'karate', sleep: 'sueño', fasting: 'ayuno' };
  function renderAnalysis(s) {
    const periods = A.periods(s, Number(ui.segMin));
    const body = $('#corr-body');
    if (!periods.length) {
      body.innerHTML = `<p class="chart-empty" style="height:auto;padding:28px">Necesitás al menos dos mediciones de peso${Number(ui.segMin) > 1 ? ` separadas por ${ui.segMin} días o más` : ''} para analizar la actividad entre ellas.</p>`;
      $('#periods-table').innerHTML = '';
      return;
    }
    const metric = A.METRICS[ui.scMetric] ? ui.scMetric : 'steps';
    const M = A.METRICS[metric];
    const corrs = Object.fromEntries(Object.keys(A.METRICS).map(k => [k, A.correlate(periods, k)]));
    const c = corrs[metric];

    const items = Object.entries(A.METRICS).map(([k, m]) => {
      const cr = corrs[k];
      const r = cr.r;
      const bar = r == null ? '' : `<span class="rbar" aria-hidden="true"><span style="--c:${m.color};left:${r >= 0 ? 50 : 50 + r * 50}%;width:${Math.abs(r) * 50}%"></span></span>`;
      return `<button type="button" class="corr-item" data-metric="${k}" aria-pressed="${k === metric}">
        <span class="key"><span class="dot" style="--c:${m.color}"></span><b>${esc(m.label)}</b></span>
        <span class="r">${r == null ? '—' : esc((r < 0 ? '−' : '+') + U.fmtFixed(Math.abs(r), 2))} <small>${r == null ? `faltan datos (${cr.n} de 4 periodos)` : `correlación ${esc(A.strength(r))} · ${cr.n} periodos`}</small></span>${bar}</button>`;
    }).join('');

    let insight = '';
    if (c.r != null) {
      insight = `Con ${c.n} periodos, la relación entre ${M.label.toLowerCase()} y el cambio de peso semanal es ${A.strength(c.r)} (r = ${U.fmtFixed(c.r, 2)}).`;
      if (Math.abs(c.r) >= 0.2) insight += c.r < 0
        ? ` Los periodos con más ${THING[metric]} coincidieron, en promedio, con bajadas de peso más marcadas o subidas menores.`
        : ` Los periodos con más ${THING[metric]} coincidieron, en promedio, con subidas mayores o bajadas menores.`;
    } else insight = M.ownCoverage
      ? `Para calcular la correlación hacen falta al menos 4 periodos desde tu primer ayuno registrado (hay ${c.n}).`
      : `Para calcular la correlación hacen falta al menos 4 periodos con actividad registrada en la mitad de sus días o más (hay ${c.n}).`;
    let terc = '';
    if (c.terc) terc = `En el tercio de periodos con más ${THING[metric]} (≈ ${U.fmt(c.terc.hi.x, M.dec)} ${M.short}) el peso cambió ${kgw(c.terc.hi.rate)}; en el tercio con menos (≈ ${U.fmt(c.terc.lo.x, M.dec)} ${M.short}), ${kgw(c.terc.lo.rate)}.`;
    const excl = !c.excluded ? '' : M.ownCoverage
      ? `${c.excluded} ${c.excluded === 1 ? 'periodo quedó' : 'periodos quedaron'} fuera por ser anteriores a tu primer ayuno registrado.`
      : `${c.excluded} ${c.excluded === 1 ? 'periodo quedó' : 'periodos quedaron'} fuera por tener actividad registrada en menos de la mitad de sus días.`;

    body.innerHTML = `<div class="analysis-grid">
      <div>
        <div class="chart" id="ch-scatter" style="--h:320px"></div>
        <p class="muted small" style="margin-top:6px">Cada punto es un periodo. Línea punteada: tendencia lineal. Debajo de cero, el peso bajó.</p>
      </div>
      <div class="corr">
        <p class="small muted">Elegí qué actividad comparar con el cambio de peso:</p>
        ${items}
        <p class="insight">${esc(insight)}</p>
        ${terc ? `<p>${esc(terc)}</p>` : ''}
        ${excl ? `<p class="muted small">${esc(excl)}</p>` : ''}
      </div></div>`;

    Charts.scatter($('#ch-scatter'), {
      points: c.sel.map(p => ({
        x: p[M.key], y: p.rate,
        tip: `<div class="t">${esc(U.fmtDate(p.from))} → ${esc(U.fmtDate(p.to))}</div>
          <div>${esc(M.label)}: <b>${esc(U.fmt(p[M.key], M.dec))} ${esc(M.short)}</b></div>
          <div>Peso: <b>${esc(kgw(p.rate))}</b> (${esc(U.signed(p.dw, 1))} kg en ${p.days} días)</div>`,
      })),
      color: M.color, xLabel: M.label, yLabel: 'Cambio de peso (kg/sem)',
      xFmt: v => metric === 'steps' && Math.abs(v) >= 1000 ? U.fmt(v / 1000, 1) + ' k' : U.fmt(v, M.dec),
      yFmt: v => U.signed(v, 1).replace('±', ''),
      empty: 'No hay periodos con suficiente actividad registrada.',
      label: `Dispersión: ${M.label} frente al cambio de peso semanal en ${c.n} periodos. Usá las flechas para recorrer los puntos.`,
    });

    const rows = [...periods].reverse();
    const shown = ui.pAll ? rows : rows.slice(0, 10);
    $('#periods-table').innerHTML = `<table><thead><tr><th>Periodo</th><th>Días</th><th>Peso</th><th>Cambio</th><th>kg/sem</th><th>Pasos/día</th><th>Pesas</th><th>Karate</th><th>Sueño/noche</th><th>Ayuno</th><th>Días con registro</th></tr></thead>
      <tbody>${shown.map(p => `<tr class="${p.coverage < A.MIN_COVERAGE ? 'low-cov' : ''}">
        <td>${esc(U.fmtDate(p.from))} → ${esc(U.fmtDate(p.to))}</td><td>${p.days}</td>
        <td>${esc(U.fmt(p.w0, 1))} → ${esc(U.fmt(p.w1, 1))} kg</td>
        <td>${esc(U.signed(p.dw, 1))} kg</td><td>${esc(U.signed(p.rate, 2))}</td>
        <td>${p.stepsPerDay != null ? esc(U.fmt(Math.round(p.stepsPerDay), 0)) : '—'}</td>
        <td>${esc(U.fmt(p.weightsTotal, 0))} min</td><td>${esc(U.fmt(p.karateTotal, 1))} h</td>
        <td>${p.sleepPerNight != null ? esc(U.fmt(p.sleepPerNight, 1)) + ' h' : '—'}</td>
        <td>${p.fastTotal != null ? esc(U.fmt(p.fastTotal, 0)) + ' h' : '—'}</td>
        <td>${p.logged} de ${p.days}${p.coverage < A.MIN_COVERAGE ? ' <span class="tag">poca info</span>' : ''}</td></tr>`).join('')}</tbody></table>
      ${rows.length > 10 ? `<div class="table-foot"><span class="muted small">Mostrando ${shown.length} de ${rows.length} periodos</span><button type="button" class="btn sm" data-action="toggle-periods">${ui.pAll ? 'Ver menos' : 'Ver todos'}</button></div>` : ''}`;
  }

  // ---------------------------------------------------------------- Mediciones
  function filterByDays(list, f) {
    if (f === 'all') return list;
    const from = U.addDays(U.todayISO(), -Number(f));
    return list.filter(x => x.date >= from);
  }
  const actions = (kind, it) => `<td class="acts"><button type="button" class="btn sm ghost" data-edit="${kind}" data-id="${esc(it.id)}" aria-label="Editar registro del ${U.fmtDate(it.date)}">Editar</button><button type="button" class="btn sm ghost danger" data-del="${kind}" data-id="${esc(it.id)}" aria-label="Eliminar registro del ${U.fmtDate(it.date)}">Eliminar</button></td>`;
  const cell = (v, dec = 1) => v == null ? '' : esc(U.fmt(v, dec));

  function renderMeasurements() {
    const s = Store.get();
    const g = A.goal(s);
    const dir = g && g.dir ? g.dir : -1;
    const delta = new Map(); let prev = null;
    for (const m of s.measurements) if (m.weight != null) { delta.set(m.id, prev == null ? null : m.weight - prev); prev = m.weight; }
    const all = filterByDays([...s.measurements].reverse(), ui.mFilter);
    const el = $('#m-list');
    if (!s.measurements.length) { el.innerHTML = '<p class="chart-empty" style="height:auto;padding:28px">Todavía no hay mediciones. Cargá la primera con el formulario.</p>'; return; }
    if (!all.length) { el.innerHTML = '<p class="muted">No hay mediciones en este rango.</p>'; return; }
    const rows = all.slice(0, ui.mLimit);
    el.innerHTML = `<div class="scroll"><table class="stack"><thead><tr><th>Fecha</th><th>Peso (kg)</th><th>Cambio</th><th>Cintura</th><th>Espalda</th><th>Piernas</th><th>Brazos</th><th>Notas</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>
      ${rows.map(m => {
        const d = delta.get(m.id);
        const cls = d == null || Math.abs(d) < 0.05 ? '' : (d * dir > 0 ? 'up' : 'down');
        return `<tr><td>${esc(U.fmtDate(m.date))}</td><td><b>${m.weight != null ? esc(U.fmtFixed(m.weight, 1)) : ''}</b></td>
          <td class="${cls}">${d != null ? esc(U.signed(d, 1)) : ''}</td>
          <td>${cell(m.waist)}</td><td>${cell(m.back)}</td><td>${cell(m.legs)}</td><td>${cell(m.arms)}</td>
          <td class="notes">${esc(m.notes || '')}</td>${actions('measurement', m)}</tr>`;
      }).join('')}</tbody></table></div>
      <div class="table-foot"><span class="muted small">${rows.length} de ${all.length} mediciones · perímetros en cm</span>
      ${all.length > rows.length ? '<button type="button" class="btn sm" data-action="more-m">Mostrar más</button>' : ''}</div>`;
  }

  // ---------------------------------------------------------------- Actividad
  function renderActivity() {
    const s = Store.get();
    renderHeat(s);
    renderMaxSets(s);
    const weeks = A.weeks(s, 8);
    $('#weeks-table').innerHTML = `<table><thead><tr><th>Semana</th><th>Pasos/día</th><th>Pesas</th><th>Karate</th><th>Sueño/noche</th><th>Días</th></tr></thead><tbody>
      ${weeks.map((w, i) => `<tr><td>${i === 0 ? 'Esta semana' : esc(U.fmtShort(w.start) + ' – ' + U.fmtShort(w.end))}</td>
        <td>${w.stepsAvg != null ? esc(U.fmt(Math.round(w.stepsAvg), 0)) : '—'}</td><td>${esc(U.fmt(w.wmin, 0))} min</td>
        <td>${esc(U.fmt(w.kh, 1))} h</td><td>${w.sleepAvg != null ? esc(U.fmt(w.sleepAvg, 1)) + ' h' : '—'}</td><td>${w.logged}/${w.elapsed}</td></tr>`).join('')}</tbody></table>`;

    const el = $('#a-list');
    const all = filterByDays([...s.activities].reverse(), ui.aFilter);
    if (!s.activities.length) { el.innerHTML = '<p class="chart-empty" style="height:auto;padding:28px">Todavía no hay actividad registrada. Empezá por el día de hoy.</p>'; return; }
    if (!all.length) { el.innerHTML = '<p class="muted">No hay registros en este rango.</p>'; return; }
    const rows = all.slice(0, ui.aLimit);
    const goal = s.goals.steps;
    el.innerHTML = `<div class="scroll"><table class="stack"><thead><tr><th>Fecha</th><th>Pasos</th><th>Pesas (min)</th><th>Karate (h)</th><th>Sueño (h)</th><th>Abdominales</th><th>Flexiones</th><th>Notas</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>
      ${rows.map(a => `<tr><td>${esc(U.fmtDate(a.date))} <span class="muted small">${['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'][U.weekday(a.date)]}</span></td>
        <td>${cell(a.steps, 0)}${goal && a.steps >= goal ? ' <span class="tag">meta</span>' : ''}</td>
        <td>${cell(a.weightsMin, 0)}</td><td>${cell(a.karateHours, 2)}</td><td>${cell(a.sleepHours, 2)}</td>
        <td>${cell(a.situps, 0)}</td><td>${cell(a.pushups, 0)}</td>
        <td class="notes">${esc(a.notes || '')}</td>${actions('activity', a)}</tr>`).join('')}</tbody></table></div>
      <div class="table-foot"><span class="muted small">${rows.length} de ${all.length} registros</span>
      ${all.length > rows.length ? '<button type="button" class="btn sm" data-action="more-a">Mostrar más</button>' : ''}</div>`;
  }

  const MAX_SETS = [
    { k: 'situps', label: 'Abdominales', color: 'var(--c-situps)' },
    { k: 'pushups', label: 'Flexiones', color: 'var(--c-pushups)' },
  ];
  /** Series al fallo: récord, última serie, cambio desde la primera y gráfico de la evolución. */
  function renderMaxSets(s) {
    const data = MAX_SETS.map(m => ({ ...m, ...A.maxSet(s, m.k) }));
    const host = $('#ch-maxsets');
    if (!data.some(d => d.n)) {
      $('#maxsets').innerHTML = '<p class="muted small">Anotá en el formulario cuántos abdominales o flexiones hiciste en una serie al fallo. Acá vas a ver tu récord y cómo progresás.</p>';
      host.hidden = true; return;
    }
    host.hidden = false;
    const rep = n => `${U.fmt(n, 0)} ${n === 1 ? 'repetición' : 'repeticiones'}`;
    $('#maxsets').innerHTML = `<div class="maxsets">${data.map(d => !d.n ? `<div class="ms" style="--c:${d.color}"><h3>${d.label}</h3><p class="muted small">Todavía sin series registradas.</p></div>` : `
      <div class="ms" style="--c:${d.color}"><h3>${d.label}</h3>
        <div class="big">${esc(U.fmt(d.best.v, 0))}</div><p class="muted small">récord, el ${esc(U.fmtDate(d.best.date))}</p>
        <p class="small">Última serie: <b>${esc(rep(d.last.v))}</b> (${esc(U.fmtShort(d.last.date))})${d.isRecord ? ' <span class="tag">récord</span>' : ''}</p>
        ${d.n > 1 ? `<p class="small">Desde la primera: <b>${esc(U.signed(d.last.v - d.first.v, 0))}</b> (${esc(U.fmt(d.first.v, 0))} → ${esc(U.fmt(d.last.v, 0))}) en ${d.n} series</p>` : '<p class="muted small">Primera serie registrada.</p>'}
      </div>`).join('')}</div>`;
    const from = data.filter(d => d.n).map(d => d.first.date).sort()[0];
    Charts.time(host, {
      from: from < U.addDays(U.todayISO(), -13) ? from : U.addDays(U.todayISO(), -13), to: U.todayISO(), yZero: true,
      series: data.filter(d => d.n).map(d => ({ name: d.label, color: d.color, type: 'linedots', width: 2.5, points: d.pts, fmt: v => rep(v) })),
      yFmt: v => U.fmt(v, 0),
      empty: 'Sin series al fallo registradas.',
      label: 'Gráfico de repeticiones por serie al fallo de abdominales y flexiones. Usá las flechas para recorrer los valores.',
    });
  }

  function renderHeat(s) {
    const today = U.todayISO();
    const goal = s.goals.steps || 10000;
    const by = new Map(s.activities.map(a => [a.date, a]));
    const start = U.addDays(A.weekStart(today), -7 * 19);
    let cells = '', logged = 0, hit = 0;
    for (let i = 0; i < 140; i++) {
      const d = U.addDays(start, i);
      if (d > today) { cells += '<span class="c future"></span>'; continue; }
      const a = by.get(d);
      let bg = 'var(--surface2)', label = 'sin registro';
      if (a) {
        logged++;
        const st = a.steps || 0, ratio = Math.min(1, st / goal);
        if (st >= goal) hit++;
        bg = `color-mix(in srgb, var(--c-steps) ${Math.round(18 + ratio * 82)}%, var(--surface2))`;
        label = a.steps != null ? `${U.fmt(a.steps, 0)} pasos` : 'sin pasos';
        if (a.weightsMin) label += `, ${a.weightsMin} min de pesas`;
        if (a.karateHours) label += `, ${U.fmt(a.karateHours, 2)} h de karate`;
        if (a.sleepHours != null) label += `, ${U.fmt(a.sleepHours, 2)} h de sueño`;
        if (a.situps) label += `, ${a.situps} abdominales`;
        if (a.pushups) label += `, ${a.pushups} flexiones`;
      }
      cells += `<button type="button" tabindex="-1" class="c" data-day="${d}" title="${esc(U.fmtDate(d) + ': ' + label)}" style="background:${bg}"></button>`;
    }
    $('#heat').innerHTML = `<p class="sr-only">Mapa de calor de pasos: ${logged} días registrados en las últimas 20 semanas, ${hit} alcanzaron la meta de ${U.fmt(goal, 0)} pasos. El detalle está en el historial.</p>
      <div class="heat-wrap" aria-hidden="true"><div class="heat-days"><span>L</span><span></span><span>X</span><span></span><span>V</span><span></span><span>D</span></div>
      <div class="heat">${cells}</div></div>
      <div class="heat-legend" aria-hidden="true">Menos <i style="background:var(--surface2)"></i>
        ${[0.25, 0.5, 0.75, 1].map(r => `<i style="background:color-mix(in srgb, var(--c-steps) ${Math.round(18 + r * 82)}%, var(--surface2))"></i>`).join('')}
        Meta de ${esc(U.fmt(goal, 0))} pasos · ${hit} de ${logged} días registrados la alcanzaron</div>`;
  }

  // ---------------------------------------------------------------- Ayuno
  const WD = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
  /** "hoy 20:30", "ayer 20:30", "mañana 12:30" o "mié 17/12 20:30". */
  function when(dt) {
    const d = dt.slice(0, 10), t = U.fmtTime(dt), diff = U.diffDays(U.todayISO(), d);
    if (diff === 0) return `hoy ${t}`;
    if (diff === -1) return `ayer ${t}`;
    if (diff === 1) return `mañana ${t}`;
    return `${WD[U.weekday(d)]} ${U.fmtShort(d)} ${t}`;
  }
  const hhmm = h => { const m = Math.floor(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const PRESETS = [12, 14, 16, 18, 20, 24, 36, 48, 72, 168];
  const fastLbl = h => h >= 48 && h % 24 === 0 ? `${h / 24} días` : `${U.fmt(h, 1)} h`;
  /** Atajos de meta + campo para cualquier meta de 1 a 168 h. kind: 'set' (ayuno en curso) o 'target' (próximo). */
  const targetPicker = (kind, current, extra, title) => {
    const opts = [...new Set([...PRESETS, ...extra])].sort((a, b) => a - b);
    const attr = kind === 'set' ? 'data-fast-set' : 'data-fast-target';
    return `<div class="fast-target"><span class="lab" id="lab-f${kind}">${title}</span>
      <div class="seg" role="group" aria-labelledby="lab-f${kind}">${opts.map(o => `<button type="button" ${attr}="${o}" aria-pressed="${o === current}">${esc(fastLbl(o))}</button>`).join('')}</div>
      <form class="fast-custom" data-fast-custom="${kind}" novalidate>
        <label for="fc-${kind}">Otra meta</label>
        <input id="fc-${kind}" name="h" type="text" inputmode="decimal" autocomplete="off" placeholder="horas, hasta 168">
        <button type="submit" class="btn sm">Usar</button>
      </form></div>`;
  };
  function applyFastTarget(kind, v) {
    if (kind === 'target') { ui.fTarget = String(v); saveUI(); rerenderKeepFocus(renderFastNow); return; }
    const f = Store.activeFast();
    if (!f || v === f.targetH) return;
    Store.saveFast({ targetH: v }, f.id); liveDone = null;
    const b = $(`[data-fast-set="${v}"]`); if (b) b.focus();
    toast(`Meta cambiada a ${fastLbl(v)}.`);
  }
  const fastTarget = () => { const t = Number(ui.fTarget); return t > 0 ? t : (Store.get().goals.fastH || 16); };
  const ringSvg = (pct, done) => `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle class="bg" cx="60" cy="60" r="52"/>${pct == null ? '' : `
      <circle class="fg${done ? ' done' : ''}" id="fast-ring" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 - Math.min(100, pct)}" stroke-opacity="${pct < 0.4 ? 0 : 1}" transform="rotate(-90 60 60)"/>`}</svg>`;
  const notifyBtn = () => {
    if (!('Notification' in window)) return '';
    if (Notification.permission === 'default') return '<button type="button" class="btn ghost sm" data-action="fast-notify">Avisarme al cumplir la meta</button>';
    if (Notification.permission === 'granted') return '<p class="muted small">Te avisamos al cumplir la meta mientras la app esté abierta, aunque sea en otra pestaña.</p>';
    return '';
  };

  function renderFasting() {
    const s = Store.get();
    renderFastNow();
    renderFastStats(s);
    renderFastList(s);
  }

  function renderFastNow() {
    const s = Store.get(), f = Store.activeFast(), el = $('#fast-now');
    if (f) {
      const h = A.fastHours(f), pct = h / f.targetH * 100, done = h >= f.targetH;
      const goalAt = U.dateToDT(new Date(U.dtMs(f.start) + f.targetH * 36e5));
      el.innerHTML = `<div class="ring-wrap" role="progressbar" id="fast-pb" aria-label="Progreso del ayuno" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(pct))}" aria-valuetext="${esc(U.fmtDur(h))} de ${esc(U.fmt(f.targetH, 1))} h">
          ${ringSvg(pct, done)}
          <div class="ring-in"><span class="lab">${done ? 'Meta cumplida' : 'En ayuno'}</span>
            <span class="clock" id="fast-clock">${U.fmtClock(Date.now() - U.dtMs(f.start))}</span>
            <span class="sub" id="fast-pct">de ${esc(fastLbl(f.targetH))} · ${Math.floor(pct)} %</span></div>
        </div>
        <dl class="fast-facts">
          <div><dt>Empezó</dt><dd>${esc(when(f.start))}</dd></div>
          <div><dt>Meta a las</dt><dd>${esc(when(goalAt))}</dd></div>
          <div><dt id="fast-left-lab">${done ? 'Superada por' : 'Falta'}</dt><dd id="fast-left">${esc(U.fmtDur(Math.abs(f.targetH - h)))}</dd></div>
        </dl>
        <div class="fast-actions"><button type="button" class="btn fast big" data-action="fast-end">Terminar ayuno</button></div>
        ${targetPicker('set', f.targetH, [f.targetH], 'Meta de este ayuno')}
        <div class="fast-actions">
          <button type="button" class="btn ghost sm" data-action="fast-edit">Corregir inicio</button>
          <button type="button" class="btn ghost sm danger" data-action="fast-discard">Descartar</button>
        </div>${notifyBtn()}`;
      return;
    }
    const target = fastTarget();
    const last = [...s.fasts].reverse().find(x => x.end);
    const center = last
      ? `<span class="lab">Desde tu último ayuno</span><span class="clock" id="fast-clock" style="font-size:clamp(28px,7vw,38px)">${esc(hhmm((Date.now() - U.dtMs(last.end)) / 36e5))} h</span>
         <span class="sub">Duró ${esc(U.fmtDur(A.fastHours(last)))} · terminó ${esc(when(last.end))}</span>`
      : '<span class="lab">Sin ayunos todavía</span><span class="clock" style="font-size:clamp(26px,6vw,34px)">Listo</span><span class="sub">Elegí una meta y empezá</span>';
    el.innerHTML = `<div class="ring-wrap">${ringSvg(null)}<div class="ring-in">${center}</div></div>
      ${targetPicker('target', target, [target, s.goals.fastH || 16], 'Meta del próximo ayuno')}
      <div class="fast-actions"><button type="button" class="btn fast big" data-action="fast-start">Empezar ayuno ahora</button></div>
      <div class="fast-actions"><button type="button" class="btn ghost sm" data-action="fast-earlier">Ya empecé antes…</button></div>`;
  }

  /** Actualiza solo los textos del cronómetro, para no perder el foco de los botones. */
  let liveDone = null;
  function updateFastLive() {
    const f = Store.activeFast();
    if (!$('#fast-clock') && !f) return;
    if (f) {
      if (!$('#fast-pb')) { renderFastNow(); return; }
      const ms = Date.now() - U.dtMs(f.start), h = ms / 36e5, pct = h / f.targetH * 100, done = h >= f.targetH;
      if (liveDone !== null && liveDone !== done) { liveDone = done; rerenderKeepFocus(renderFastNow); return; }
      liveDone = done;
      $('#fast-clock').textContent = U.fmtClock(ms);
      $('#fast-pct').textContent = `de ${fastLbl(f.targetH)} · ${Math.floor(pct)} %`;
      $('#fast-left').textContent = U.fmtDur(Math.abs(f.targetH - h));
      $('#fast-ring').setAttribute('stroke-dashoffset', String(100 - Math.min(100, pct)));
      $('#fast-ring').setAttribute('stroke-opacity', pct < 0.4 ? '0' : '1');
      const pb = $('#fast-pb');
      pb.setAttribute('aria-valuenow', String(Math.min(100, Math.round(pct))));
      pb.setAttribute('aria-valuetext', `${U.fmtDur(h)} de ${U.fmt(f.targetH, 1)} h`);
    } else if ($('#fast-pb')) renderFastNow();
    else {
      const last = [...Store.get().fasts].reverse().find(x => x.end);
      if (last) $('#fast-clock').textContent = `${hhmm((Date.now() - U.dtMs(last.end)) / 36e5)} h`;
    }
  }
  function rerenderKeepFocus(fn) {
    const a = document.activeElement, key = a && a.dataset ? (a.dataset.action || a.dataset.fastSet || a.dataset.fastTarget) : null;
    fn();
    if (key) { const b = $(`[data-action="${key}"], [data-fast-set="${key}"], [data-fast-target="${key}"]`); if (b) b.focus(); }
  }

  function renderFastStats(s) {
    const days = Number(ui.fRange) || 30;
    const st = A.fastStats(s, days);
    const items = [
      ['Ayunos terminados', String(st.count)],
      ['Duración promedio', st.count ? U.fmtDur(st.avg) : '—'],
      ['El más largo', st.count ? U.fmtDur(st.longest) : '—'],
      ['Metas cumplidas', st.count ? `${st.hit} de ${st.count}` : '—'],
      ['Racha con meta', `${st.streak} ${st.streak === 1 ? 'día' : 'días'}`],
      ['Horas en total', `${U.fmt(st.total, 0)} h`],
    ];
    $('#fast-stats').innerHTML = items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    const today = U.todayISO(), from = U.addDays(today, -(days - 1));
    const by = new Map();
    for (const f of st.list) { const d = f.end.slice(0, 10); by.set(d, (by.get(d) || 0) + A.fastHours(f)); }
    const pts = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, v }));
    const goal = s.goals.fastH;
    Charts.time($('#ch-fast'), {
      from, to: today, yZero: true,
      series: [{ name: 'Ayuno', color: 'var(--c-fast)', type: 'bar', points: pts, fmt: v => U.fmtDur(v) }],
      refLines: goal ? [{ v: goal, label: `Meta ${U.fmt(goal, 1)} h`, color: 'var(--link)' }] : [],
      yFmt: v => U.fmt(v, 0),
      empty: s.fasts.length ? 'No terminaste ayunos en este periodo.' : 'Cuando termines tu primer ayuno lo vas a ver acá.',
      label: `Gráfico de horas de ayuno por día en los últimos ${days} días: ${st.count} ayunos. Usá las flechas para recorrer los valores.`,
    });
  }

  function renderFastList(s) {
    const el = $('#f-list');
    if (!s.fasts.length) { el.innerHTML = '<p class="chart-empty" style="height:auto;padding:28px">Todavía no registraste ayunos. Empezá uno con el botón de arriba o cargá uno pasado con el formulario.</p>'; return; }
    const from = ui.fFilter === 'all' ? '' : U.addDays(U.todayISO(), -Number(ui.fFilter));
    const all = [...s.fasts].reverse().filter(f => f.start.slice(0, 10) >= from || !f.end);
    if (!all.length) { el.innerHTML = '<p class="muted">No hay ayunos en este rango.</p>'; return; }
    const rows = all.slice(0, ui.fLimit);
    el.innerHTML = `<div class="scroll"><table class="stack"><thead><tr><th>Inicio</th><th>Fin</th><th>Duración</th><th>Meta</th><th>Estado</th><th>Notas</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>
      ${rows.map(f => {
        const h = A.fastHours(f);
        const state = !f.end ? '<span class="tag live-tag">en curso</span>' : A.fastHit(f) ? '<span class="tag ok-tag">cumplida</span>' : `${Math.floor(h / f.targetH * 100)} %`;
        const lbl = `ayuno del ${U.fmtDT(f.start)}`;
        return `<tr><td>${esc(U.fmtDT(f.start))} <span class="muted small">${WD[U.weekday(f.start.slice(0, 10))]}</span></td>
          <td>${f.end ? esc(U.fmtDT(f.end)) : '—'}</td><td><b>${esc(U.fmtDur(h))}</b></td><td>${esc(U.fmt(f.targetH, 1))} h</td><td>${state}</td>
          <td class="notes">${esc(f.notes || '')}</td>
          <td class="acts"><button type="button" class="btn sm ghost" data-edit="fast" data-id="${esc(f.id)}" aria-label="Editar ${esc(lbl)}">Editar</button><button type="button" class="btn sm ghost danger" data-del="fast" data-id="${esc(f.id)}" aria-label="Eliminar ${esc(lbl)}">Eliminar</button></td></tr>`;
      }).join('')}</tbody></table></div>
      <div class="table-foot"><span class="muted small">${rows.length} de ${all.length} ayunos</span>
      ${all.length > rows.length ? '<button type="button" class="btn sm" data-action="more-f">Mostrar más</button>' : ''}</div>`;
  }

  function makeFastCrud() {
    const form = $('#f-form'), title = $('#f-form-title'), submit = $('#f-submit'), cancel = $('#f-cancel');
    const E = form.elements;
    const c = { editId: null };
    const setDT = (k, dt) => { E[k + 'Date'].value = dt ? U.fmtDate(dt.slice(0, 10)) : ''; E[k + 'Time'].value = dt ? U.fmtTime(dt) : ''; };
    const focusForm = el => { form.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); el.focus({ preventScroll: true }); };
    c.reset = () => {
      form.reset(); c.editId = null;
      E.startDate.value = U.fmtDate(U.addDays(U.todayISO(), -1));
      E.endDate.value = U.fmtDate(U.todayISO());
      E.targetH.value = U.toInput(Store.get().goals.fastH || 16);
      title.textContent = 'Registrar ayuno'; submit.textContent = 'Guardar ayuno'; cancel.hidden = true;
      showErrors(form, 'f', {});
    };
    c.edit = id => {
      const it = Store.get().fasts.find(x => x.id === id);
      if (!it) return;
      c.editId = id;
      setDT('start', it.start); setDT('end', it.end);
      E.targetH.value = U.toInput(it.targetH); E.notes.value = it.notes || '';
      title.textContent = it.end ? `Editar ayuno del ${U.fmtDT(it.start)}` : 'Editar ayuno en curso';
      submit.textContent = 'Guardar cambios'; cancel.hidden = false;
      showErrors(form, 'f', {});
      focusForm(it.end ? E.startDate : E.startTime);
    };
    c.earlier = () => {
      c.reset();
      const now = U.dateToDT(new Date());
      setDT('start', now); setDT('end', null);
      E.targetH.value = U.toInput(fastTarget());
      title.textContent = '¿Cuándo empezaste?'; submit.textContent = 'Empezar con ese horario'; cancel.hidden = false;
      focusForm(E.startTime);
    };
    cancel.addEventListener('click', () => c.reset());
    form.addEventListener('keydown', e => { if (e.key === 'Escape' && !cancel.hidden) c.reset(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const r = Store.validateFast(readForm(form), { excludeId: c.editId, allowOpen: true });
      showErrors(form, 'f', r.errors, c.edit);
      if (!r.ok) return;
      const orig = c.editId && Store.get().fasts.find(x => x.id === c.editId);
      if (orig) { // conservar los segundos si no se cambió la hora
        if (orig.start.slice(0, 16) === r.value.start) r.value.start = orig.start;
        if (orig.end && r.value.end && orig.end.slice(0, 16) === r.value.end) r.value.end = orig.end;
      }
      let item;
      try { item = Store.saveFast(r.value, c.editId); } catch (err) { toast(err.message); return; }
      toast(!item.end ? 'Ayuno en curso guardado. El cronómetro ya está corriendo.' : A.fastHit(item) ? `Ayuno guardado: ${U.fmtDur(A.fastHours(item))}, meta cumplida.` : orig ? 'Cambios guardados.' : 'Ayuno guardado.');
      c.reset();
      if (!item.end) { window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }); const b = $('[data-action="fast-end"]'); if (b) b.focus({ preventScroll: true }); }
    });
    return c;
  }
  let fCrud;

  async function deleteFast(id) {
    const it = Store.get().fasts.find(x => x.id === id);
    if (!it) return;
    const body = it.end ? `Se eliminará el ayuno del ${U.fmtDT(it.start)} al ${U.fmtDT(it.end)}.` : `Se eliminará el ayuno en curso que empezó ${when(it.start)}.`;
    if (!await confirmDlg('¿Eliminar ayuno?', esc(body), 'Eliminar', true)) return;
    const removed = Store.removeFast(id);
    if (fCrud.editId === id) fCrud.reset();
    toast('Ayuno eliminado.', { action: 'Deshacer', onAction: () => {
      if (!Store.restoreFast(removed)) toast('No se pudo restaurar: se superpone con otro ayuno.');
    } });
  }

  async function endFast() {
    const f = Store.activeFast();
    if (!f) return;
    const h = A.fastHours(f);
    if (h * 60 < 1) { Store.removeFast(f.id); toast('Ayuno descartado: duró menos de un minuto.'); return; }
    if (h < f.targetH && !await confirmDlg('¿Terminar el ayuno?', `Llevás ${esc(U.fmtDur(h))} y tu meta es de ${esc(U.fmt(f.targetH, 1))} h (faltan ${esc(U.fmtDur(f.targetH - h))}). Se guardará igual en tu historial.`, 'Terminar ayuno')) return;
    const end = U.dateToDT(new Date());
    Store.saveFast({ end }, f.id);
    const saved = Store.get().fasts.find(x => x.id === f.id);
    const hit = saved && A.fastHit(saved);
    toast(`Ayuno terminado: ${U.fmtDur(h)}${hit ? '. ¡Meta cumplida!' : '.'}`, { action: 'Deshacer', onAction: () => {
      if (Store.activeFast()) { toast('No se puede reabrir: ya hay otro ayuno en curso.'); return; }
      const cur = Store.get().fasts.find(x => x.id === f.id);
      if (cur) Store.saveFast({ end: null }, f.id);
    } });
    const b = $('[data-action="fast-start"]'); if (b) b.focus({ preventScroll: true });
  }

  function startFast() {
    if (Store.activeFast()) return;
    const target = fastTarget();
    const r = Store.validateFast({ start: U.dateToDT(new Date()), end: '', targetH: target }, { allowOpen: true });
    if (!r.ok) { toast(Object.entries(r.errors).filter(([k]) => k !== '_dupId').map(([, m]) => m)[0] || 'No se pudo empezar el ayuno.'); return; }
    Store.saveFast(r.value);
    toast(`Ayuno empezado. Meta: ${fastLbl(target)}, ${when(U.dateToDT(new Date(Date.now() + target * 36e5)))}.`);
    const b = $('[data-action="fast-end"]'); if (b) b.focus({ preventScroll: true });
  }

  function goalReached(f) {
    const msg = `Cumpliste tu meta de ${U.fmt(f.targetH, 1)} h de ayuno.`;
    toast(`¡${msg}`);
    if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
    const opts = { body: 'Podés terminarlo cuando quieras desde Fitness Tracker.', icon: 'icon.svg', tag: 'avance-ayuno-' + f.id };
    const fallback = () => { try { new Notification(msg, opts); } catch (e) { /* sin avisos */ } };
    if (navigator.serviceWorker && navigator.serviceWorker.controller)
      navigator.serviceWorker.ready.then(r => r.showNotification(msg, opts)).catch(fallback);
    else fallback();
  }

  function setTitle() {
    const f = Store.activeFast();
    const base = `${ROUTES[ui.route] || 'Fitness Tracker'} · Fitness Tracker`;
    document.title = f ? `${hhmm(A.fastHours(f))} h de ayuno · ${base}` : base;
  }

  let tickPrev = null, tickMin = -1;
  function tick() {
    const f = Store.activeFast();
    if (f) {
      const h = A.fastHours(f);
      if (tickPrev && tickPrev.id === f.id && tickPrev.h < f.targetH && h >= f.targetH) goalReached(f);
      tickPrev = { id: f.id, h };
    } else tickPrev = null;
    if (ui.route === 'ayuno') updateFastLive();
    const m = Math.floor(Date.now() / 60e3);
    if (m !== tickMin) {
      tickMin = m;
      setTitle();
      if (f && ui.route === 'dashboard' && !Store.isEmpty()) renderKpis(Store.get());
    }
  }

  // ---------------------------------------------------------------- Viaje mensual por la Tierra Media
  const fmtKm = km => `${U.fmtFixed(km, 2)} km`;
  const stopMark = (p, m) => W.fmtAmount(p.at * m.goal, m.unit);
  const map = { ready: false, vb: null, route: null, fitKey: null };
  const allPlaces = () => Object.entries(W.PLACES).map(([key, p]) => ({ key, ...p }));

  /** Encuadre del mapa: el viewBox sigue la proporción de la caja para que no queden márgenes raros. */
  function mapAspect() { const b = $('#wm-box'); return b.clientHeight / Math.max(1, b.clientWidth); }
  function setView(x, y, w) {
    const asp = mapAspect(), fitW = Math.max(WM.W, WM.H / asp);
    w = Math.max(240, Math.min(fitW, w));
    const h = w * asp;
    x = w >= WM.W ? (WM.W - w) / 2 : Math.max(0, Math.min(WM.W - w, x));
    y = h >= WM.H ? (WM.H - h) / 2 : Math.max(0, Math.min(WM.H - h, y));
    map.vb = { x, y, w, h };
    $('#wm-box svg').setAttribute('viewBox', `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }
  const fitView = () => setView(0, 0, Infinity);
  function zoomAt(f, cx, cy) {
    const v = map.vb, nw = v.w * f;
    if (cx == null) { cx = v.x + v.w / 2; cy = v.y + v.h / 2; }
    const asp = mapAspect(), nh = nw * asp;
    setView(cx - (cx - v.x) * (nw / v.w), cy - (cy - v.y) * (nh / v.h), nw);
  }
  function centerOn(px, py, w) { const asp = mapAspect(); setView(px - w / 2, py - w * asp / 2, w); }
  /** Punto del mapa (coordenadas del dibujo) bajo una posición de pantalla. */
  function toMap(clientX, clientY) {
    const r = $('#wm-box').getBoundingClientRect(), v = map.vb;
    return [v.x + (clientX - r.left) / r.width * v.w, v.y + (clientY - r.top) / r.height * v.h];
  }

  function setupMap() {
    const box = $('#wm-box');
    box.innerHTML = WM.svg(allPlaces());
    // Mientras cargan las teselas del tablero se ve un fondo de papel; una tesela que falla se quita.
    const svgEl = box.querySelector('svg');
    for (const bg of box.querySelectorAll('.wm-bg')) { bg.addEventListener('load', () => svgEl.classList.add('has-bg')); bg.addEventListener('error', () => bg.remove()); }
    map.ready = true;
    const ptrs = new Map();
    let drag = null, moved = 0;
    box.addEventListener('wheel', e => {
      e.preventDefault();
      const [cx, cy] = toMap(e.clientX, e.clientY);
      zoomAt(Math.exp(e.deltaY * 0.0015), cx, cy);
    }, { passive: false });
    box.addEventListener('pointerdown', e => {
      box.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
      drag = { vb: { ...map.vb }, pts: [...ptrs.values()].map(p => [...p]) };
      box.classList.add('grabbing');
    });
    box.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId) || !drag) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      const r = box.getBoundingClientRect(), k = drag.vb.w / r.width, now = [...ptrs.values()];
      if (now.length === 1 && drag.pts.length === 1) {
        const dx = now[0][0] - drag.pts[0][0], dy = now[0][1] - drag.pts[0][1];
        moved = Math.max(moved, Math.hypot(dx, dy));
        setView(drag.vb.x - dx * k, drag.vb.y - dy * k, drag.vb.w);
      } else if (now.length >= 2 && drag.pts.length >= 2) {
        const d0 = Math.hypot(drag.pts[0][0] - drag.pts[1][0], drag.pts[0][1] - drag.pts[1][1]);
        const d1 = Math.hypot(now[0][0] - now[1][0], now[0][1] - now[1][1]);
        const m0 = [(drag.pts[0][0] + drag.pts[1][0]) / 2, (drag.pts[0][1] + drag.pts[1][1]) / 2];
        const m1 = [(now[0][0] + now[1][0]) / 2, (now[0][1] + now[1][1]) / 2];
        moved = 99;
        const f = d0 / Math.max(1, d1), nw = drag.vb.w * f;
        const ax = drag.vb.x + (m0[0] - r.left) * k, ay = drag.vb.y + (m0[1] - r.top) * k; // punto del mapa bajo el centro inicial
        const k2 = nw / r.width;
        setView(ax - (m1[0] - r.left) * k2, ay - (m1[1] - r.top) * k2, nw);
      }
    });
    const end = e => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (moved < 6 && e.type === 'pointerup') {
        const el = document.elementFromPoint(e.clientX, e.clientY), st = el && el.closest('[data-stop]');
        if (st) selectStop(st.dataset.stop, false);
      }
      drag = ptrs.size ? { vb: { ...map.vb }, pts: [...ptrs.values()].map(p => [...p]) } : null;
      if (!ptrs.size) box.classList.remove('grabbing');
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('keydown', e => {
      const v = map.vb, s = v.w * 0.12;
      const k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
      if (k) { e.preventDefault(); setView(v.x + k[0], v.y + k[1], v.w); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(0.8); }
      else if (e.key === '-') { e.preventDefault(); zoomAt(1.25); }
      else if (e.key === '0') { e.preventDefault(); fitView(); }
    });
    if ('ResizeObserver' in window) new ResizeObserver(() => { if (map.vb) setView(map.vb.x, map.vb.y, map.vb.w); }).observe(box);
  }

  /** Tramos de la ruta del viaje y su largo (se miden con el mapa visible, una vez por destino). */
  function routeOf(j) {
    if (map.route && map.route.dest === j.dest) return map.route;
    const segs = WM.segments(j.route, j.dest), svg = $('#wm-box svg'), ns = 'http://www.w3.org/2000/svg';
    const lens = segs.map(d => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.appendChild(p); const L = p.getTotalLength(); p.remove(); return L; });
    return (map.route = { dest: j.dest, segs, lens });
  }
  /** Posición del viajero en el mapa según el progreso del mes. */
  function travelerAt(m) {
    const { segs, lens } = routeOf(m.journey), { i, t } = W.segmentAt(m.progress, m.stops);
    const ns = 'http://www.w3.org/2000/svg', p = document.createElementNS(ns, 'path');
    p.setAttribute('d', segs[i]); $('#wm-box svg').appendChild(p);
    const pt = p.getPointAtLength(lens[i] * Math.max(0, Math.min(1, t))); p.remove();
    return { i, t, x: pt.x, y: pt.y };
  }

  function renderRoute(m) {
    const { segs, lens } = routeOf(m.journey), pos = travelerAt(m), selKey = ui.vStop;
    let base = '', done = '';
    segs.forEach((d, i) => {
      base += `<path class="rt-base" d="${d}"/>`;
      if (i < pos.i || m.complete) done += `<path class="rt-halo" d="${d}"/><path class="rt-done" d="${d}"/>`;
      else if (i === pos.i && pos.t > 0) {
        const L = lens[i] * pos.t;
        done += `<path class="rt-halo" d="${d}" stroke-dasharray="${L.toFixed(1)} ${(lens[i] + 20).toFixed(1)}"/><path class="rt-done" d="${d}" stroke-dasharray="${L.toFixed(1)} ${(lens[i] + 20).toFixed(1)}"/>`;
      }
    });
    const reached = new Set(m.reached.map(p => p.key));
    const end = m.stops[m.stops.length - 1].key;
    const stops = m.stops.map(p => { const q = WM.pt(p.x, p.y); return `<g class="st${reached.has(p.key) ? ' v' : ' p'}${p.key === selKey ? ' sel' : ''}" data-stop="${p.key}">
      <circle class="st-hit" cx="${q.x}" cy="${q.y}" r="${22 * WM.K}"/><circle class="st-dot" cx="${q.x}" cy="${q.y}" r="${(p.key === end || p.key === 'hobbiton' ? 10 : 8) * WM.K}"/></g>`; }).join('');
    const ep = WM.pt(W.PLACES[end].x, W.PLACES[end].y);
    const embers = m.complete ? `<g class="embers${end === 'doom' ? '' : ' gold'}">${Array.from({ length: 12 }, (_, i) => `<circle cx="${ep.x + (-20 + (i * 37) % 44) * WM.K}" cy="${ep.y + (-50 + (i * 13) % 20) * WM.K}" r="${(1.5 + (i % 3)) * WM.K}" style="animation-delay:${(i * 0.37).toFixed(2)}s"/>`).join('')}</g>` : '';
    const ring = `<g class="traveler" transform="translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)}) scale(${WM.K})"><circle class="tv-pulse" r="16"/><circle class="tv-ring" r="9"/><circle class="tv-shine" r="9"/></g>`;
    $('#wm-dyn').innerHTML = base + done + stops + embers + ring;
    $('#wm-box svg').classList.toggle('complete', m.complete);
    map.pos = pos;
  }

  function selectStop(key, scroll) {
    ui.vStop = key;
    const m = W.month(Store.get(), ui.vMonth);
    renderJournal(m); renderStops(m);
    $('#wm-dyn .traveler') && $('#wm-dyn').appendChild($('#wm-dyn .traveler'));
    for (const g of $$('#wm-dyn .st')) g.classList.toggle('sel', g.dataset.stop === key);
    if (scroll) { const j = $('.v-journal'); j.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'nearest' }); }
  }

  function renderJournal(m) {
    const p = m.stops.find(x => x.key === ui.vStop) || m.last;
    const got = m.reached.some(x => x.key === p.key);
    const idx = m.stops.indexOf(p);
    $('#v-place').innerHTML = `<div class="journal${got ? '' : ' locked'}">
      <div class="art-frame">${WM.art(p.key, got ? `Ilustración de ${p.name}` : 'Ilustración bloqueada')}${got ? '' : '<span class="lock" aria-hidden="true"><svg><use href="#i-lock"/></svg></span>'}</div>
      <p class="j-region">${esc(p.region)} · parada ${idx + 1} de ${m.stops.length}</p>
      <h3 class="j-name">${esc(p.name)}</h3>
      ${got ? `<p class="j-story">${esc(p.story)}</p><p class="muted small">${p.at === 0 ? 'Punto de partida del viaje.' : `Llegaste a los ${esc(stopMark(p, m))}.`}</p>`
        : `<p class="muted">Este lugar se desbloquea a los <b>${esc(stopMark(p, m))}</b>. Te ${m.unit === 'km' ? 'faltan' : 'faltan'} ${esc(W.fmtAmount(Math.max(0, p.at * m.goal - m.done), m.unit))}.</p>`}
      <div class="j-nav"><button type="button" class="btn sm ghost" data-vstep="-1" ${idx === 0 ? 'disabled' : ''}>← Anterior</button><button type="button" class="btn sm ghost" data-vstep="1" ${idx === m.stops.length - 1 ? 'disabled' : ''}>Siguiente →</button></div>
    </div>`;
  }

  function renderStops(m) {
    const reached = new Set(m.reached.map(p => p.key)), cur = m.last && m.last.key;
    $('#v-stops').innerHTML = m.stops.map(p => {
      const v = reached.has(p.key), isNext = m.next && m.next.key === p.key;
      const st = p.key === cur && !m.complete ? 'Estás acá' : v ? 'Visitado' : isNext ? `Faltan ${W.fmtAmount(Math.max(0, p.at * m.goal - m.done), m.unit)}` : 'Pendiente';
      return `<li><button type="button" class="stop${v ? ' v' : ''}${p.key === ui.vStop ? ' sel' : ''}${isNext ? ' next' : ''}" data-vstop="${p.key}" aria-pressed="${p.key === ui.vStop}">
        <span class="stop-dot" aria-hidden="true">${v ? '✓' : ''}</span>
        <span class="stop-txt"><b>${esc(p.name)}</b><span class="muted small">${esc(p.region)}</span></span>
        <span class="stop-at">${esc(stopMark(p, m))}<span class="muted small">${esc(st)}</span></span></button></li>`;
    }).join('');
  }

  let walkDirty = false;
  function fillWalkForm(force) {
    if (walkDirty && !force) return;
    const w = Store.get().walk, f = $('#wv-form').elements;
    f.unit.value = w.unit; f.goal.value = U.toInput(w.goal); f.stepsPerKm.value = U.toInput(w.stepsPerKm); f.dest.value = W.isDest(w.dest) ? w.dest : W.DEFAULT.dest;
    $('#wv-goal-unit').textContent = w.unit === 'km' ? 'km' : 'pasos';
    showErrors($('#wv-form'), 'wv', {});
    walkDirty = false;
  }

  function stepsHint() {
    const f = $('#v-steps-form').elements, s = Store.get();
    const iso = U.parseDMY(f.date.value), n = U.parseNum(f.steps.value);
    const spk = iso ? W.goalFor(s, W.ym(iso)).stepsPerKm : s.walk.stepsPerKm;
    const ex = iso ? s.activities.find(a => a.date === iso) : null;
    const parts = [];
    if (n != null && !Number.isNaN(n) && n >= 0) parts.push(`${U.fmt(Math.round(n), 0)} pasos = ${fmtKm(W.stepsToKm(n, spk))} (a ${U.fmt(spk, 1)} pasos por km)`);
    if (ex && ex.steps != null) parts.push(`Ese día ya tiene ${U.fmt(ex.steps, 0)} pasos (${fmtKm(W.stepsToKm(ex.steps, spk))}): se van a reemplazar, no sumar.`);
    $('#v-steps-hint').textContent = parts.join(' · ');
  }

  function renderViaje() {
    const s = Store.get();
    if (!map.ready) setupMap();
    const months = W.months(s);
    if (!months.includes(ui.vMonth)) ui.vMonth = months[0];
    $('#v-month').innerHTML = months.map((ym, i) => `<option value="${ym}" ${ym === ui.vMonth ? 'selected' : ''}>${esc(W.monthName(ym))}${i === 0 ? ' (en curso)' : ''}</option>`).join('');
    const m = W.month(s, ui.vMonth), dest = m.journey.place;
    if (!m.stops.some(p => p.key === ui.vStop)) ui.vStop = m.last.key;
    $('#h-viaje').textContent = `Viaje a ${dest.name}`;
    // Encuadre: al abrir o al cambiar de mes o destino, la ruta completa (en pantallas angostas, la posición actual).
    if (!map.vb || map.fitKey !== m.ym + m.dest) {
      map.fitKey = m.ym + m.dest;
      if (!map.vb) fitView();
      // El tablero se mira de cerca, como en un juego: si la ruta entera no entra a buena escala, se centra en la posición actual.
      if ($('#wm-box').clientWidth < 700) { const pos = travelerAt(m); centerOn(pos.x, pos.y, Math.min(760, WM.H / mapAspect() * 0.95)); }
      else {
        const b = WM.bbox(m.journey.route, m.dest), pad = 160, asp = mapAspect(), MAXW = 1700;
        const w = Math.max(1100, b.x1 - b.x0 + pad * 2, (b.y1 - b.y0 + pad * 2) / asp);
        if (w <= MAXW) centerOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, w);
        else { const pos = travelerAt(m); centerOn(pos.x, pos.y, MAXW); }
      }
    }
    renderRoute(m);
    const pct = Math.floor(m.progress * 1000) / 10;
    $('#wm-hud').innerHTML = `<b>${esc(W.fmtAmount(m.done, m.unit))}</b> de ${esc(W.fmtAmount(m.goal, m.unit))} · ${esc(U.fmt(pct, 1))} %`;
    $('#v-month-lbl').textContent = W.monthName(m.ym);
    const facts = [
      ['Pasos del mes', `${U.fmt(m.steps, 0)}`],
      ['Kilómetros', fmtKm(m.km)],
      ['Meta', `${W.fmtAmount(m.goal, m.unit)} hasta ${dest.name}`],
      ['Días con pasos', `${m.stepDays} de ${m.elapsed || m.days}`],
    ];
    let next;
    if (m.complete) next = `<p class="insight">Llegaste a ${esc(dest.name)}. Todo lo que camines de acá a fin de mes es de regalo.</p>`;
    else {
      next = `<p class="insight">Próximo destino: <b>${esc(m.next.name)}</b>, a ${esc(W.fmtAmount(m.toNext, m.unit))}.</p>`;
      if (m.current && m.perDay) next += `<p class="muted small">Para llegar a ${esc(dest.name)} a fin de mes te faltan ${esc(W.fmtAmount(m.remaining, m.unit))}: unos ${esc(m.unit === 'km' ? `${U.fmtFixed(m.perDay, 2)} km (${U.fmt(Math.round(m.perDay * m.stepsPerKm), 0)} pasos)` : `${U.fmt(Math.round(m.perDay), 0)} pasos (${U.fmtFixed(m.perDay / m.stepsPerKm, 2)} km)`)} por día, contando hoy.</p>`;
      else if (m.past) next += '<p class="muted small">Este mes ya terminó. El viaje queda guardado tal como llegó.</p>';
    }
    $('#v-state').innerHTML = `<div class="progress v-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="Progreso del viaje del mes"><div style="width:${pct}%"></div></div>
      <p class="v-pct"><b>${esc(U.fmt(pct, 1))} %</b> del camino a ${esc(dest.name)} · ${m.reached.length - 1} de ${m.stops.length - 1} paradas</p>
      <dl class="plan-list">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${next}
      <p class="muted small" style="margin-top:8px">Factor de este mes: ${esc(U.fmt(m.stepsPerKm, 1))} pasos por kilómetro. Los pasos salen del registro diario de Actividad.</p>`;
    $('#v-steps-form').hidden = !m.current;
    $('#v-done').innerHTML = m.complete ? `<section class="card done-card" aria-labelledby="h-v-done"><div class="art-frame big">${WM.art(dest.key, dest.name)}</div>
      <div><p class="j-region">${esc(W.monthName(m.ym))} · ${esc(m.journey.routeName)}</p><h2 id="h-v-done">¡Llegaste a ${esc(dest.name)}!</h2>
      <p>${esc(W.fmtAmount(m.done, m.unit))} caminados${m.unit === 'km' ? ` (${U.fmt(m.steps, 0)} pasos)` : ` (${fmtKm(m.km)})`}, de Hobbiton a ${esc(dest.name)}, paso a paso. El viaje del mes está completo.</p></div></section>` : '';
    renderJournal(m);
    renderStops(m);
    fillWalkForm(false);
    stepsHint();
    if (m.complete && !s.walk.celebrated.includes(m.ym) && !dlg.open) {
      Store.markCelebrated(m.ym);
      ask({ title: `¡Llegaste a ${dest.name}!`, buttons: [{ label: 'Celebrar', value: 'ok', kind: 'primary' }],
        body: `<div class="art-frame big">${WM.art(dest.key, dest.name)}</div><p>Completaste el viaje de ${esc(W.monthName(m.ym))}: ${esc(W.fmtAmount(m.goal, m.unit))} desde Hobbiton hasta ${esc(dest.name)}. Cada día de caminata te trajo hasta acá.</p>` });
    }
  }

  /** Paradas alcanzadas en el mes de una fecha (para avisar al llegar a una nueva). */
  const walkReached = iso => W.month(Store.get(), W.ym(iso)).reached.length;
  function walkToast(iso, before) {
    const m = W.month(Store.get(), W.ym(iso));
    if (m.reached.length <= before) return;
    const p = m.reached[m.reached.length - 1];
    const go = () => { ui.vMonth = m.ym; ui.vStop = p.key; if (location.hash !== '#viaje') location.hash = 'viaje'; else render(); };
    toast(m.complete ? `¡Llegaste a ${m.journey.place.name}! El viaje del mes está completo.` : `Llegaste a ${p.name}. Hay una nueva historia en tu diario de viaje.`, { action: 'Ver', onAction: go });
  }

  function setupViaje() {
    const sf = $('#v-steps-form');
    sf.elements.date.value = U.fmtDate(U.todayISO());
    sf.addEventListener('input', stepsHint);
    sf.elements.date.addEventListener('blur', () => {
      const iso = U.parseDMY(sf.elements.date.value), ex = iso && Store.get().activities.find(a => a.date === iso);
      if (ex && ex.steps != null && !sf.elements.steps.value) sf.elements.steps.value = String(ex.steps);
      stepsHint();
    });
    sf.addEventListener('submit', e => {
      e.preventDefault();
      const raw = readForm(sf), iso = U.parseDMY(raw.date), errors = {};
      if (!raw.date.trim()) errors.date = 'Ingresá la fecha (DD/MM/AAAA).';
      else if (!iso) errors.date = 'Fecha inválida. Usá el formato DD/MM/AAAA.';
      else if (iso > U.todayISO()) errors.date = 'La fecha no puede ser futura.';
      if (!String(raw.steps).trim()) errors.steps = 'Ingresá los pasos del día.';
      if (Object.keys(errors).length) { showErrors(sf, 'v', errors); return; }
      const before = walkReached(iso);
      const r = Store.setDaySteps(iso, raw.steps);
      if (!r.ok) { showErrors(sf, 'v', { date: r.errors.date, steps: r.errors.steps, _form: r.errors._form }); return; }
      showErrors(sf, 'v', {});
      const spk = W.goalFor(Store.get(), W.ym(iso)).stepsPerKm;
      toast(`Pasos del ${U.fmtDate(iso)}: ${U.fmt(r.value.steps, 0)} (${fmtKm(W.stepsToKm(r.value.steps, spk))}).`);
      walkToast(iso, before);
      sf.elements.steps.value = ''; sf.elements.date.value = U.fmtDate(U.todayISO()); stepsHint();
    });
    const wf = $('#wv-form');
    wf.elements.dest.innerHTML = Object.entries(W.ROUTES).map(([rk, r]) => `<optgroup label="${esc(r.name)}">${W.DESTS.filter(d => d.route === rk)
      .map(d => `<option value="${d.key}">${esc(W.PLACES[d.key].name)}${W.PLACES[d.key].region !== W.PLACES[d.key].name ? ` (${esc(W.PLACES[d.key].region)})` : ''}: ${esc(W.fmtAmount(W.STEPS[d.key], 'steps'))}</option>`).join('')}</optgroup>`).join('');
    wf.addEventListener('input', () => { walkDirty = true; });
    // Elegir un destino propone su meta; cambiar la unidad convierte la que está escrita.
    wf.addEventListener('change', e => {
      const f = wf.elements, unit = f.unit.value, n = e.target.name;
      if (n !== 'dest' && n !== 'unit') return;
      walkDirty = true;
      const typed = U.parseNum(f.stepsPerKm.value), spk = typed > 0 ? typed : W.DEFAULT.stepsPerKm;
      if (n === 'dest') f.goal.value = U.toInput(W.defaultGoal(f.dest.value, unit, spk));
      else {
        $('#wv-goal-unit').textContent = unit === 'km' ? 'km' : 'pasos';
        const g = U.parseNum(f.goal.value);
        if (g > 0) {
          const same = g === W.defaultGoal(f.dest.value, unit === 'km' ? 'steps' : 'km', spk);
          f.goal.value = U.toInput(same ? W.defaultGoal(f.dest.value, unit, spk) : unit === 'km' ? Math.round(g / spk * 100) / 100 : Math.round(g * spk));
        }
      }
    });
    wf.addEventListener('submit', e => {
      e.preventDefault();
      const r = Store.validateWalk(readForm(wf));
      showErrors(wf, 'wv', r.errors);
      if (!r.ok) return;
      Store.setWalk(r.value);
      fillWalkForm(true);
      ui.vMonth = W.ym(U.todayISO()); ui.vStop = null;
      toast(`Meta del mes: ${W.PLACES[r.value.dest].name}, a ${W.fmtAmount(r.value.goal, r.value.unit)}, con ${U.fmt(r.value.stepsPerKm, 1)} pasos por kilómetro.`);
    });
  }

  // ---------------------------------------------------------------- Recompensas
  const R_TABS = ['resumen', 'semana', 'catalogo', 'progresion'];
  const pts = n => `${U.fmt(n, 0)} pts`;
  const manualDraft = {}; // confirmaciones de la semana que se está evaluando, hasta cerrarla
  const draftOf = ws => manualDraft[ws] || (manualDraft[ws] = Object.fromEntries(R.MANUAL.map(k => [k, false])));
  const weekLbl = ws => `${U.fmtShort(ws)} – ${U.fmtShort(U.addDays(ws, 6))}`;
  const goTab = tab => { ui.rTab = tab; saveUI(); render(); const b = $(`[data-seg="rTab"] [data-v="${tab}"]`); if (b) b.focus(); };

  function renderRewards() {
    const s = Store.get();
    if (!R_TABS.includes(ui.rTab)) ui.rTab = 'resumen';
    for (const p of $$('[data-rtab]')) p.hidden = p.dataset.rtab !== ui.rTab;
    if (ui.rTab === 'resumen') renderRSummary(s);
    else if (ui.rTab === 'semana') renderRWeek(s);
    else if (ui.rTab === 'catalogo') renderRCatalog(s);
    else renderRLevels(s);
  }

  /** Progreso hacia el siguiente nivel (resumen y progresión). */
  function levelNextHTML(info) {
    if (!info.ok) return `<p class="muted">Para ver tu nivel definí el peso inicial en <a href="#objetivos">Objetivos</a> o registrá un pesaje.</p>`;
    if (!info.cur) return '<p class="muted">Registrá tu peso en <a href="#mediciones">Mediciones</a> para saber en qué nivel estás.</p>';
    const now = `Nivel ${info.level + 1} · <b>${esc(info.names[info.level])}</b>`;
    if (info.next == null) return `<p class="lvl-line"><span>${now}</span></p><div class="meter lvl-meter"><div style="width:100%;--c:var(--ok)"></div></div><p>Llegaste al último nivel. Mantenerlo también es un logro.</p>`;
    const pct = Math.round(info.progress * 100), nx = info.next;
    return `<p class="lvl-line"><span>${now}</span><span>Nivel ${nx + 1} · <b>${esc(info.names[nx])}</b></span></p>
      <div class="meter lvl-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Progreso hacia el nivel ${nx + 1}"><div style="width:${pct}%;--c:var(--accent)"></div></div>
      <p>Te ${info.toNext === 1 ? 'falta' : 'faltan'} <b>${esc(U.fmt(info.toNext, 2))} kg</b>: el nivel ${nx + 1} se desbloquea con ${esc(U.fmt(info.th[nx], 2))} kg o ${info.dir < 0 ? 'menos' : 'más'}.</p>`;
  }

  function ledgerTable(list) {
    return `<div class="scroll"><table class="stack"><thead><tr><th>Fecha</th><th style="text-align:start">Motivo</th><th>Puntos</th></tr></thead><tbody>
      ${list.map(e => `<tr><td>${esc(U.fmtDate(e.date))}</td><td class="notes">${esc(e.description)}</td>
        <td class="${e.type === 'earn' ? 'up' : 'down'}"><b>${e.type === 'earn' ? '+' : '−'}${esc(U.fmt(e.amount, 0))}</b></td></tr>`).join('')}</tbody></table></div>`;
  }

  function renderRSummary(s) {
    const bal = R.balance(s), info = R.levelInfo(s), pend = R.pendingWeeks(s);
    const cur = info.cur, target = info.target;
    const cards = [
      { lbl: 'Puntos disponibles', c: 'var(--accent)', val: U.fmt(bal, 0), unit: 'pts', cmp: `${U.fmt(R.earned(s), 0)} ganados en total` },
      { lbl: 'Nivel actual', c: 'var(--c-weights)', val: info.ok && cur ? String(info.level + 1) : '—', unit: info.ok && cur ? `/ ${R.N_LEVELS}` : '',
        cmp: info.ok && cur ? info.names[info.level] : 'Sin datos suficientes' },
      { lbl: 'Peso actual', c: 'var(--c-weight)', val: cur ? U.fmtFixed(cur.weight, 1) : '—', unit: 'kg', cmp: cur ? `Registrado el ${U.fmtDate(cur.date)}` : 'Todavía sin pesajes' },
      { lbl: 'Peso objetivo', c: 'var(--link)', val: target != null ? U.fmt(target, 1) : '—', unit: 'kg',
        cmp: target == null ? 'Definilo en Objetivos' : cur ? `${(cur.weight - target) * (info.dir || -1) >= 0 ? 'Alcanzado' : `Faltan ${U.fmt(Math.abs(cur.weight - target), 1)} kg`}` : '' },
    ];
    const affordable = s.rewards.filter(r => r.cost <= bal).sort((a, b) => b.cost - a.cost);
    const nextR = s.rewards.filter(r => r.cost > bal).sort((a, b) => a.cost - b.cost)[0];
    let avail;
    if (!s.rewards.length) avail = '<p class="muted">Todavía no cargaste recompensas.</p><div class="row-btns" style="margin-top:12px"><button type="button" class="btn sm" data-rgo="catalogo">Ir al catálogo</button></div>';
    else {
      avail = affordable.length ? `<ul class="rw-list">${affordable.slice(0, 5).map(rewardRow).join('')}</ul>` : '<p class="muted">Con tu saldo actual todavía no alcanza para ninguna recompensa.</p>';
      if (nextR) avail += `<p class="muted small" style="margin-top:10px">Próxima: <b>${esc(nextR.name)}</b>, te faltan ${esc(pts(nextR.cost - bal))}.</p>`;
    }
    const all = [...s.ledger].reverse(), shown = ui.rAll ? all : all.slice(0, 6);
    $('#r-summary').innerHTML = `
      ${pend.length ? `<p class="callout r-pend">Tenés ${pend.length === 1 ? 'una semana terminada' : `${pend.length} semanas terminadas`} sin cerrar. <button type="button" class="btn sm" data-rgo="semana">Evaluar ${pend.length === 1 ? 'la semana' : 'semanas'}</button></p>` : ''}
      <div class="kpis">${cards.map(k => `<div class="card kpi"><span class="lbl"><span class="dot" style="--c:${k.c}"></span>${esc(k.lbl)}</span>
        <span class="val">${esc(k.val)}<small>${esc(k.unit)}</small></span><span class="cmp">${esc(k.cmp)}</span></div>`).join('')}</div>
      <div class="block grid2">
        <section class="card" aria-labelledby="h-r-nx"><div class="card-head"><h2 id="h-r-nx">Próximo nivel</h2><button type="button" class="btn sm ghost" data-rgo="progresion">Ver niveles</button></div>${levelNextHTML(info)}</section>
        <section class="card" aria-labelledby="h-r-av"><div class="card-head"><h2 id="h-r-av">Recompensas disponibles</h2>${s.rewards.length ? '<button type="button" class="btn sm ghost" data-rgo="catalogo">Ver catálogo</button>' : ''}</div>${avail}</section>
      </div>
      <section class="card block" aria-labelledby="h-r-led"><div class="card-head"><h2 id="h-r-led">Últimos movimientos</h2></div>
        ${all.length ? ledgerTable(shown) + (all.length > 6 ? `<div class="table-foot"><span class="muted small">Mostrando ${shown.length} de ${all.length} movimientos</span><button type="button" class="btn sm" data-action="r-toggle-ledger">${ui.rAll ? 'Ver menos' : 'Ver todo el historial'}</button></div>` : '')
          : '<p class="muted">Todavía no hay movimientos. Los puntos llegan al cerrar cada semana en la pestaña Semana.</p>'}
      </section>`;
  }

  function renderRWeek(s) {
    const weeks = R.recentWeeks(8), pend = R.pendingWeeks(s);
    if (!weeks.includes(ui.rWeek)) ui.rWeek = pend[0] || weeks[1];
    const ws = ui.rWeek;
    $('#r-week-sel').innerHTML = weeks.map((w, i) => {
      const ev = R.evaluation(s, w);
      const st = i === 0 ? 'en curso' : ev ? `cerrada · ${pts(ev.total)}` : 'sin cerrar';
      return `<option value="${w}" ${w === ws ? 'selected' : ''}>${i === 0 ? 'Esta semana' : weekLbl(w)} · ${st}</option>`;
    }).join('');
    const rec = R.evaluation(s, ws);
    const ev = rec || R.weekEval(s, ws, draftOf(ws));
    const live = !rec;
    const row = it => {
      const manual = live && R.MANUAL.includes(it.key);
      const ptsTxt = it.pts ? `+${U.fmt(it.pts, 0)}` : `${U.fmt(it.max, 0)} pts`;
      return `<li class="act${it.done ? ' done' : ''}"><span class="mark" aria-hidden="true">${it.done ? '✓' : ''}</span>
        <div class="act-body"><b>${esc(it.label)}</b>${it.detail && !manual ? `<span class="muted small">${esc(it.detail)}</span>` : ''}
          ${manual ? `<label class="chk"><input type="checkbox" data-manual="${it.key}" ${it.done ? 'checked' : ''}> Lo cumplí esta semana</label>` : ''}</div>
        <span class="act-pts${it.pts ? '' : ' muted'}" aria-label="${it.pts ? `${it.pts} puntos ganados` : `hasta ${it.max} puntos`}">${esc(ptsTxt)}</span></li>`;
    };
    const done = ev.items.filter(x => x.done), todo = ev.items.filter(x => !x.done);
    const actPts = ev.items.reduce((t, x) => t + x.pts, 0), bonPts = ev.bonuses.reduce((t, x) => t + x.pts, 0);
    let foot;
    if (rec) foot = `<p class="muted">Semana cerrada${rec.evaluatedAt ? ` el ${esc(U.fmtDate(U.dateToISO(new Date(rec.evaluatedAt))))}` : ''}. Cada semana se cuenta una sola vez.</p>`;
    else if (ev.inProgress) foot = `<p class="muted">La semana termina el domingo ${esc(U.fmtDate(ev.end))}. Podés cerrarla desde el lunes; mientras tanto, esto es una vista previa.</p>`;
    else foot = `<button type="button" class="btn primary big" data-action="r-close-week">Cerrar semana y sumar ${esc(pts(ev.total))}</button>
      <p class="muted small">Las acciones automáticas salen de tus mediciones y tu actividad. Al cerrar, los puntos quedan guardados y la semana no se vuelve a evaluar.</p>`;
    $('#r-week').innerHTML = `<p class="small muted" style="margin-bottom:14px">Del lunes ${esc(U.fmtDate(ws))} al domingo ${esc(U.fmtDate(ev.end || U.addDays(ws, 6)))}</p>
      <div class="week-grid">
        <div><h3>Cumplidas <span class="muted">(${done.length})</span></h3>${done.length ? `<ul class="acts">${done.map(row).join('')}</ul>` : '<p class="muted small">Ninguna todavía.</p>'}</div>
        <div><h3>Pendientes <span class="muted">(${todo.length})</span></h3>${todo.length ? `<ul class="acts">${todo.map(row).join('')}</ul>` : '<p class="muted small">¡Cumpliste todas!</p>'}</div>
      </div>
      <h3 style="margin-top:20px">Bonificaciones</h3>
      <ul class="acts">${ev.bonuses.map(b => row({ ...b, key: 'bonus-' + b.key })).join('')}</ul>
      <p class="muted small" style="margin-top:6px">El peso se compara con el promedio de la semana anterior con pesajes, para que una variación de un día no cuente. Solo se aplica la mayor bonificación de peso.</p>
      <dl class="plan-list week-total">
        <div><dt>Acciones</dt><dd>${esc(pts(actPts))}</dd></div><div><dt>Bonificaciones</dt><dd>${esc(pts(bonPts))}</dd></div><div class="tot"><dt>Total semanal</dt><dd>${esc(pts(ev.total))}</dd></div>
      </dl>
      <div class="week-foot">${foot}</div>`;
  }

  function closeWeek() {
    const ws = ui.rWeek;
    let rec;
    try { rec = Store.closeWeek(ws, draftOf(ws)); } catch (err) { toast(err.message); return; }
    delete manualDraft[ws];
    const next = R.pendingWeeks(Store.get())[0];
    toast(rec.total ? `Semana cerrada: +${pts(rec.total)}.` : 'Semana cerrada, sin puntos esta vez.', { action: 'Deshacer', onAction: () => {
      if (Store.reopenWeek(ws)) { ui.rWeek = ws; render(); } else toast('No se puede deshacer: esos puntos ya se usaron en un canje.');
    } });
    if (next) { ui.rWeek = next; render(); }
    const b = $('[data-action="r-close-week"]') || $('#r-week-sel'); if (b) b.focus({ preventScroll: true });
  }

  const rwThumb = r => r.image ? `<button type="button" class="rw-img" data-rwimg="${esc(r.id)}" aria-label="Ver imagen de ${esc(r.name)}"><img src="${esc(r.image)}" alt="" loading="lazy"></button>` : '';
  function showRewardImage(id) {
    const r = Store.get().rewards.find(x => x.id === id);
    if (!r || !r.image) return;
    const d = document.createElement('dialog');
    d.className = 'rw-lightbox';
    d.innerHTML = `<figure><img src="${esc(r.image)}" alt="${esc(r.name)}"><figcaption>${esc(r.name)}</figcaption></figure><button type="button" class="btn sm" autofocus>Cerrar</button>`;
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('button')) d.close(); });
    d.addEventListener('close', () => d.remove());
    document.body.appendChild(d); d.showModal();
  }
  const rewardRow = r => {
    const bal = R.balance(Store.get()), short = r.cost - bal;
    return `<li class="rw">${rwThumb(r)}<div class="rw-main"><b>${esc(r.name)}</b>${r.description ? `<span class="muted small">${esc(r.description)}</span>` : ''}</div>
      <span class="rw-cost">${esc(pts(r.cost))}</span>
      <button type="button" class="btn sm primary" data-redeem="${esc(r.id)}" ${short > 0 ? 'disabled' : ''} aria-label="Canjear ${esc(r.name)} por ${esc(pts(r.cost))}">Canjear</button></li>`;
  };

  function renderRCatalog(s) {
    const bal = R.balance(s);
    $('#r-balance').innerHTML = `Saldo: <b>${esc(pts(bal))}</b>`;
    const el = $('#r-catalog');
    if (!s.rewards.length) {
      el.innerHTML = `<p class="chart-empty" style="height:auto;padding:28px">Todavía no hay recompensas. Creá la primera con el formulario, o empezá con algunos ejemplos que después podés cambiar.</p>
        <div class="row-btns" style="margin-top:12px"><button type="button" class="btn" data-action="r-examples">Agregar recompensas de ejemplo</button></div>`;
      return;
    }
    // Todo el catálogo junto, de menor a mayor costo; la categoría queda como etiqueta.
    const list = [...s.rewards].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
    el.innerHTML = `<ul class="rw-list">${list.map(r => {
        const short = r.cost - bal;
        return `<li class="rw">${rwThumb(r)}<div class="rw-main"><b>${esc(r.name)}</b><span class="rw-tag">${esc(r.category)}</span>${r.description ? `<span class="muted small">${esc(r.description)}</span>` : ''}
            ${short > 0 ? `<span class="muted small">Te faltan ${esc(pts(short))}</span>` : ''}</div>
          <span class="rw-cost">${esc(pts(r.cost))}</span>
          <div class="rw-acts"><button type="button" class="btn sm primary" data-redeem="${esc(r.id)}" ${short > 0 ? 'disabled' : ''} aria-label="Canjear ${esc(r.name)} por ${esc(pts(r.cost))}">Canjear</button>
            <button type="button" class="btn sm ghost" data-edit="reward" data-id="${esc(r.id)}" aria-label="Editar ${esc(r.name)}">Editar</button>
            <button type="button" class="btn sm ghost danger" data-del="reward" data-id="${esc(r.id)}" aria-label="Eliminar ${esc(r.name)}">Eliminar</button></div></li>`;
      }).join('')}</ul>`;
  }

  async function redeemReward(id) {
    const s = Store.get(), r = s.rewards.find(x => x.id === id);
    if (!r) return;
    const bal = R.balance(s);
    if (bal < r.cost) { toast(`Te faltan ${pts(r.cost - bal)} para canjear «${r.name}».`); return; }
    if (!await confirmDlg('¿Canjear recompensa?', `Vas a canjear <b>${esc(r.name)}</b> por ${esc(pts(r.cost))}. Tu saldo va a quedar en ${esc(pts(bal - r.cost))}.`, 'Canjear')) return;
    let e;
    try { e = Store.redeem(id); } catch (err) { toast(err.message); return; }
    toast(`¡Disfrutá ${r.name}! Se descontaron ${pts(r.cost)}.`, { action: 'Deshacer', onAction: () => { Store.undoRedeem(e.id); } });
  }

  // Imagen de recompensa: si ya es liviana se guarda tal cual; si no, se achica y recomprime en el navegador.
  const IMG_KEEP_BYTES = 150 * 1024, IMG_TARGET_BYTES = 120 * 1024, IMG_MAX_SIDE = 800;
  const fmtKB = n => n >= 1024 * 1024 ? `${U.fmt(n / 1048576, 1)} MB` : `${U.fmt(Math.max(1, Math.round(n / 1024)), 0)} KB`;
  const dataURLBytes = d => Math.floor((d.length - d.indexOf(',') - 1) * 3 / 4);
  const readAsDataURL = file => new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ko(fr.error); fr.readAsDataURL(file); });
  const loadImg = src => new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error('decode')); im.src = src; });
  async function processRewardImage(file) {
    if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.');
    if (file.size > 40 * 1024 * 1024) throw new Error('La imagen supera los 40 MB.');
    const url = URL.createObjectURL(file);
    let im;
    try { im = await loadImg(url); } catch (e) { throw new Error('No se pudo leer la imagen. Probá con un JPG o PNG.'); } finally { URL.revokeObjectURL(url); }
    const w = im.naturalWidth, h = im.naturalHeight;
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.type) && file.size <= IMG_KEEP_BYTES && Math.max(w, h) <= IMG_MAX_SIDE * 1.5)
      return { data: await readAsDataURL(file), original: file.size, size: file.size, w, h, reduced: false };
    let side = Math.min(IMG_MAX_SIDE, Math.max(w, h)), best = null;
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    for (let pass = 0; pass < 4 && !(best && best.size <= IMG_TARGET_BYTES); pass++) {
      const k = side / Math.max(w, h);
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(im, 0, 0, cv.width, cv.height);
      for (const q of [0.85, 0.75, 0.62]) {
        let d = cv.toDataURL('image/webp', q);
        if (!d.startsWith('data:image/webp')) {   // navegador sin WebP: JPEG sobre fondo blanco
          ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalCompositeOperation = 'source-over';
          d = cv.toDataURL('image/jpeg', q);
        }
        best = { data: d, size: dataURLBytes(d), w: cv.width, h: cv.height };
        if (best.size <= IMG_TARGET_BYTES) break;
      }
      side = Math.round(side * 0.75);
    }
    return { ...best, original: file.size, reduced: true };
  }

  function makeRewardCrud() {
    const form = $('#r-form'), E = form.elements, title = $('#r-form-title'), submit = $('#r-submit'), cancel = $('#r-cancel');
    const prev = $('#r-image-prev'), clearImg = $('#r-image-clear'), info = $('#r-image-info'), INFO0 = info.textContent;
    E.category.innerHTML = R.CATEGORIES.map(c => `<option>${esc(c)}</option>`).join('');
    const c = { editId: null, image: '', busy: false };
    const setImage = (data, msg) => {
      c.image = data || '';
      prev.hidden = !c.image; clearImg.hidden = !c.image; $('#r-image-pick').textContent = c.image ? 'Cambiar imagen' : 'Elegir imagen';
      prev.innerHTML = c.image ? `<img src="${esc(c.image)}" alt="Vista previa de la imagen">` : '';
      info.textContent = msg || (c.image ? `Imagen de ${fmtKB(dataURLBytes(c.image))}.` : INFO0);
    };
    E.image.addEventListener('change', async () => {
      const file = E.image.files && E.image.files[0];
      if (!file) return;
      showErrors(form, 'r', {});
      c.busy = true; submit.disabled = true; info.textContent = 'Procesando imagen…';
      try {
        const r = await processRewardImage(file);
        setImage(r.data, r.reduced ? `Imagen reducida de ${fmtKB(r.original)} a ${fmtKB(r.size)} (${r.w}×${r.h}).` : `Imagen de ${fmtKB(r.size)}, no hizo falta achicarla.`);
      } catch (err) {
        setImage(c.image);
        showErrors(form, 'r', { image: err.message });
      } finally { c.busy = false; submit.disabled = false; E.image.value = ''; }
    });
    clearImg.addEventListener('click', () => { setImage(''); E.image.focus(); });
    c.reset = () => {
      form.reset(); c.editId = null; setImage('');
      title.textContent = 'Nueva recompensa'; submit.textContent = 'Guardar recompensa'; cancel.hidden = true;
      showErrors(form, 'r', {});
    };
    c.edit = id => {
      const it = Store.get().rewards.find(x => x.id === id);
      if (!it) return;
      if (ui.rTab !== 'catalogo') goTab('catalogo');
      c.editId = id;
      E.name.value = it.name; E.category.value = it.category; E.cost.value = String(it.cost); E.description.value = it.description || '';
      setImage(it.image || '');
      title.textContent = `Editar «${it.name}»`; submit.textContent = 'Guardar cambios'; cancel.hidden = false;
      showErrors(form, 'r', {});
      form.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      E.name.focus({ preventScroll: true });
    };
    cancel.addEventListener('click', () => c.reset());
    form.addEventListener('keydown', e => { if (e.key === 'Escape' && c.editId) c.reset(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (c.busy) return;
      const r = Store.validateReward({ ...readForm(form), image: c.image });
      showErrors(form, 'r', r.errors);
      if (!r.ok) return;
      const wasEdit = !!c.editId;
      try { Store.saveReward(r.value, c.editId); } catch (err) { toast(err.message); return; }
      toast(wasEdit ? 'Recompensa actualizada.' : `Recompensa «${r.value.name}» agregada.`);
      c.reset();
      E.name.focus();
    });
    return c;
  }
  let rCrud;

  async function deleteReward(id) {
    const it = Store.get().rewards.find(x => x.id === id);
    if (!it) return;
    if (!await confirmDlg('¿Eliminar recompensa?', `Se eliminará «${esc(it.name)}» del catálogo. Los canjes que ya hiciste quedan en el historial.`, 'Eliminar', true)) return;
    const removed = Store.removeReward(id);
    if (rCrud.editId === id) rCrud.reset();
    toast('Recompensa eliminada.', { action: 'Deshacer', onAction: () => Store.restoreReward(removed) });
  }

  // Progresión
  let levelsDirty = false;
  function buildLevelRows() {
    $('#lv-rows').innerHTML = Array.from({ length: R.N_LEVELS }, (_, i) => `<div class="lv-row"><span class="lvl-n" aria-hidden="true">${i + 1}</span>
      <div class="field"><label for="lv-name${i}">Nombre<span class="sr-only"> del nivel ${i + 1}</span></label><input id="lv-name${i}" name="name${i}" type="text" maxlength="40" autocomplete="off"><p class="err" id="lv-name${i}-err"></p></div>
      <div class="field"><label for="lv-weight${i}">${i === 0 ? 'Peso inicial' : 'Umbral'} <span class="unit">kg</span><span class="sr-only"> del nivel ${i + 1}</span></label><input id="lv-weight${i}" name="weight${i}" type="text" inputmode="decimal" autocomplete="off" ${i === 0 ? 'disabled' : ''}><p class="err" id="lv-weight${i}-err"></p></div></div>`).join('');
  }
  function fillLevelsForm(force) {
    const s = Store.get(), f = $('#lv-form').elements, info = R.levelInfo(s);
    for (let i = 0; i < R.N_LEVELS; i++) {
      if (!levelsDirty || force) {
        f['name' + i].value = s.levels[i].name;
        if (i > 0) f['weight' + i].value = U.toInput(s.levels[i].weight);
      }
      f['weight' + i].placeholder = info.ok ? U.fmt(info.th[i], 2) : '';
    }
    f.weight0.value = info.start != null ? U.toInput(info.start) : '';
    if (force) { levelsDirty = false; showErrors($('#lv-form'), 'lv', {}); }
    $('#lv-base').innerHTML = `Peso inicial: <b>${info.start != null ? esc(U.fmt(info.start, 1)) + ' kg' : 'sin definir'}</b> · Peso objetivo: <b>${info.target != null ? esc(U.fmt(info.target, 1)) + ' kg' : 'sin definir'}</b> · <a href="#objetivos">Cambiarlos en Objetivos</a>`;
  }

  function renderRLevels(s) {
    const info = R.levelInfo(s);
    $('#r-next').innerHTML = levelNextHTML(info);
    const got = new Map(s.milestones.map(m => [m.level, m]));
    $('#r-levels').innerHTML = !info.ok ? '' : info.names.map((name, i) => {
      const ms = got.get(i), isNow = !!info.cur && i === info.level;
      const reached = !!info.cur && i <= info.level;
      const cls = isNow ? 'now' : reached || ms ? 'got' : 'locked';
      let st;
      if (isNow) st = '<span class="tag now-tag">Nivel actual</span>';
      else if (ms) st = `<span class="tag ok-tag">Desbloqueado el ${esc(U.fmtDate(ms.date))}</span>`;
      else if (reached) st = '<span class="tag ok-tag">Punto de partida</span>';
      else if (i === info.next && info.cur) st = `<span class="tag">Faltan ${esc(U.fmt(info.toNext, 2))} kg</span>`;
      else st = '<span class="tag">Bloqueado</span>';
      const req = i === 0 ? `${info.dir < 0 ? 'Más' : 'Menos'} de ${U.fmt(info.th[1], 2)} kg` : `${U.fmt(info.th[i], 2)} kg o ${info.dir < 0 ? 'menos' : 'más'}`;
      return `<li class="lvl ${cls}"${isNow ? ' aria-current="step"' : ''}><span class="lvl-n">${i + 1}</span>
        <div class="lvl-body"><b>${esc(name)}</b><span class="muted small">${esc(req)}${ms && !isNow ? ` · con ${esc(U.fmt(ms.weight, 1))} kg` : ''}</span></div>${st}</li>`;
    }).join('');
    fillLevelsForm(false);
  }

  function setupLevels() {
    buildLevelRows();
    const form = $('#lv-form');
    form.addEventListener('input', () => { levelsDirty = true; });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const r = Store.validateLevels(readForm(form));
      showErrors(form, 'lv', r.errors);
      if (!r.ok) return;
      const before = Store.get().milestones.length;
      Store.setLevels(r.value);
      fillLevelsForm(true);
      toast('Niveles guardados.' + (Store.get().milestones.length > before ? ' Desbloqueaste nuevos niveles con tus pesajes.' : ''));
    });
  }

  /** Aviso al desbloquear un nivel nuevo con un pesaje. */
  function levelToast(beforeLevels) {
    const add = Store.get().milestones.filter(m => !beforeLevels.has(m.level));
    if (!add.length) return;
    const top = add[add.length - 1];
    toast(`¡Nivel ${top.level + 1} desbloqueado: ${top.name}!`, { action: 'Ver', onAction: () => { ui.rTab = 'progresion'; saveUI(); location.hash = 'recompensas'; render(); } });
  }

  // ---------------------------------------------------------------- Objetivos
  let goalsDirty = false;
  function fillGoalsForm(force) {
    if (goalsDirty && !force) return;
    const s = Store.get(), f = $('#g-form').elements;
    const p = s.profile, g = s.goals;
    f.startWeight.value = U.toInput(p.startWeight); f.startDate.value = U.fmtDate(p.startDate);
    f.targetWeight.value = U.toInput(p.targetWeight); f.targetDate.value = U.fmtDate(p.targetDate);
    f.height.value = U.toInput(p.height);
    f.steps.value = U.toInput(g.steps); f.weightsWeek.value = U.toInput(g.weightsWeek); f.karateWeek.value = U.toInput(g.karateWeek);
    f.fastH.value = U.toInput(g.fastH); f.sleepH.value = U.toInput(g.sleepH);
    showErrors($('#g-form'), 'g', {});
    goalsDirty = false;
  }

  function renderGoals() {
    const s = Store.get();
    const g = A.goal(s);
    const p = s.profile;
    const el = $('#plan-body');
    if (p.targetWeight == null || !p.targetDate) {
      el.innerHTML = '<p class="muted" style="margin-top:8px">Completá el peso objetivo y la fecha para ver el ritmo semanal que implica tu plan.</p>';
    } else {
      const start = g && g.start != null ? g.start : null;
      const startDate = g && g.startDate;
      const items = [];
      let warn = '';
      if (start != null && startDate) {
        const days = U.diffDays(startDate, p.targetDate), total = p.targetWeight - start;
        const perWeek = total / days * 7;
        items.push(['Cambio total', `${U.signed(total, 1)} kg`], ['Duración', `${U.fmt(days / 7, 1)} semanas`], ['Ritmo planificado', kgw(perWeek)]);
        if (Math.abs(perWeek) > start * 0.01) warn = `El plan implica más del 1 % de tu peso por semana (${U.fmt(Math.abs(perWeek), 2)} kg). Es un ritmo exigente: considerá extender la fecha o consultarlo con un profesional de la salud.`;
      }
      if (g && g.neededPerWeek != null) items.push(['Ritmo necesario desde hoy', kgw(g.neededPerWeek)]);
      if (g && g.daysLeft != null) items.push(['Días restantes', g.daysLeft >= 0 ? String(g.daysLeft) : 'Fecha vencida']);
      if (p.height) items.push(['IMC con el peso objetivo', U.fmt(p.targetWeight / ((p.height / 100) ** 2), 1)]);
      el.innerHTML = `<dl class="plan-list">${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        ${warn ? `<p class="warn">${esc(warn)}</p>` : ''}
        ${start == null ? '<p class="muted small" style="margin-top:10px">Indicá el peso inicial o registrá una medición para calcular el ritmo.</p>' : ''}`;
    }
    const upd = s.updatedAt ? new Date(s.updatedAt) : null;
    $('#data-stats').textContent = `${s.measurements.length} mediciones, ${s.activities.length} registros de actividad, ${s.fasts.length} ayunos y ${s.rewards.length} recompensas guardados` +
      (upd ? ` · último cambio ${U.fmtDate(U.dateToISO(upd))} ${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')}` : '') + '.';
  }

  function setupGoals() {
    const form = $('#g-form');
    form.addEventListener('input', () => { goalsDirty = true; });
    form.addEventListener('submit', e => {
      e.preventDefault();
      const r = Store.validateGoals(readForm(form));
      showErrors(form, 'g', r.errors);
      if (!r.ok) return;
      const g = r.value.goals;
      if (g.fastH == null) delete g.fastH; // se mantiene la meta anterior
      for (const k in g) if (g[k] == null) g[k] = 0;
      Store.setGoals(r.value);
      goalsDirty = false;
      fillGoalsForm(true);
      toast('Objetivos guardados.');
    });
    $('#g-fill').addEventListener('click', () => {
      const w = A.weights(Store.get());
      if (!w.length) { toast('Todavía no hay mediciones de peso.'); return; }
      form.elements.startWeight.value = U.toInput(w[0].v);
      form.elements.startDate.value = U.fmtDate(w[0].date);
      goalsDirty = true;
      form.elements.startWeight.focus();
    });
  }

  // ---------------------------------------------------------------- Datos: exportar, importar, ejemplo, borrar
  const stamp = () => U.todayISO();
  async function importFile(file) {
    let text;
    try { text = await file.text(); } catch (e) { toast('No se pudo leer el archivo.'); return; }
    const mode = await ask({
      title: 'Importar datos',
      body: `<p>Archivo: <b>${esc(file.name)}</b></p><p class="muted">Combinar agrega los días nuevos y actualiza los que coinciden por fecha. Reemplazar borra los datos actuales antes de importar.</p>`,
      buttons: [{ label: 'Cancelar', value: 'cancel' }, { label: 'Reemplazar todo', value: 'replace', kind: 'danger' }, { label: 'Combinar', value: 'merge', kind: 'primary' }],
    });
    if (mode === 'cancel') return;
    let sum;
    try { sum = Store.importText(text, file.name, mode); }
    catch (e) {
      await ask({ title: 'No se pudo importar', body: `<p>${esc(e.message)}</p><p class="muted">Tus datos no se modificaron.</p>`, buttons: [{ label: 'Entendido', value: 'ok', kind: 'primary' }] });
      return;
    }
    fillGoalsForm(true);
    fillLevelsForm(true); fillWalkForm(true);
    toast(`Importados: ${sum.measurements} mediciones, ${sum.activities} registros de actividad y ${sum.fasts} ayunos${sum.rewards ? ', con puntos y recompensas' : ''}.`, { action: 'Deshacer', onAction: () => { Store.replaceAll(sum.snapshot); fillGoalsForm(true); toast('Importación deshecha.'); } });
    if (sum.skipped.length) {
      await ask({ title: `${sum.skipped.length} filas omitidas`, buttons: [{ label: 'Entendido', value: 'ok', kind: 'primary' }],
        body: `<p class="muted">Estas filas tenían datos inválidos y no se importaron:</p><ul class="small">${sum.skipped.slice(0, 12).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${sum.skipped.length > 12 ? `<p class="small muted">…y ${sum.skipped.length - 12} más.</p>` : ''}` });
    }
  }

  const ACTIONS = {
    'export-json': () => {
      const name = `fitness-tracker-respaldo-${stamp()}.json`;
      download(name, Store.exportJSON(), 'application/json');
      window.Hub.backedUp(name);
      toast('Respaldo JSON descargado.');
    },
    'export-csv-m': () => { download(`fitness-tracker-mediciones-${stamp()}.csv`, Store.exportCSV('measurement'), 'text/csv;charset=utf-8'); toast('CSV de mediciones descargado.'); },
    'export-csv-f': () => { download(`fitness-tracker-ayunos-${stamp()}.csv`, Store.exportCSV('fast'), 'text/csv;charset=utf-8'); toast('CSV de ayunos descargado.'); },
    'fast-start': startFast,
    'fast-end': endFast,
    'fast-earlier': () => fCrud.earlier(),
    'fast-edit': () => { const f = Store.activeFast(); if (f) fCrud.edit(f.id); },
    'fast-discard': () => { const f = Store.activeFast(); if (f) deleteFast(f.id); },
    'fast-notify': async () => {
      try { await Notification.requestPermission(); } catch (e) { /* navegador sin soporte */ }
      toast(Notification.permission === 'granted' ? 'Listo: te vamos a avisar al cumplir la meta.' : 'Sin permiso para avisos. Podés activarlo desde la configuración del navegador.');
      renderFastNow();
    },
    'more-f': () => { ui.fLimit += 40; renderFastList(Store.get()); },
    'export-csv-a': () => { download(`fitness-tracker-actividad-${stamp()}.csv`, Store.exportCSV('activity'), 'text/csv;charset=utf-8'); toast('CSV de actividad descargado.'); },
    sample: async () => {
      if (!Store.isEmpty() && !await confirmDlg('¿Cargar datos de ejemplo?', 'Se reemplazarán tus datos actuales por 20 semanas de datos de ejemplo. Podés deshacerlo enseguida o exportar un respaldo antes.', 'Reemplazar', true)) return;
      const snap = JSON.parse(JSON.stringify(Store.get()));
      const hadData = !Store.isEmpty();
      Store.sample();
      fillGoalsForm(true);
      if (location.hash !== '#dashboard') location.hash = 'dashboard';
      toast('Datos de ejemplo cargados.', hadData ? { action: 'Deshacer', onAction: () => { Store.replaceAll(snap); fillGoalsForm(true); } } : {});
    },
    clear: async () => {
      if (!await confirmDlg('¿Borrar todos los datos?', 'Se eliminarán todas las mediciones, la actividad, los ayunos, los objetivos, los puntos, las recompensas y los niveles guardados en este navegador.', 'Borrar todo', true)) return;
      const snap = Store.clear();
      fillGoalsForm(true); fillLevelsForm(true); fillWalkForm(true);
      toast('Datos borrados.', { action: 'Deshacer', onAction: () => { Store.replaceAll(snap); fillGoalsForm(true); } });
    },
    'more-m': () => { ui.mLimit += 40; renderMeasurements(); },
    'more-a': () => { ui.aLimit += 40; renderActivity(); },
    'toggle-periods': () => { ui.pAll = !ui.pAll; renderAnalysis(Store.get()); },
    'r-close-week': closeWeek,
    'r-toggle-ledger': () => { ui.rAll = !ui.rAll; renderRSummary(Store.get()); const b = $('[data-action="r-toggle-ledger"]'); if (b) b.focus(); },
    'r-examples': () => { const n = Store.addExampleRewards(); toast(`${n} recompensas de ejemplo agregadas. Editalas a tu gusto.`); },
    'lv-reset': async () => {
      if (!await confirmDlg('¿Volver a los valores sugeridos?', 'Los nombres vuelven a los originales y los umbrales se reparten en partes iguales entre tu peso inicial y el objetivo. Los niveles ya desbloqueados siguen registrados.', 'Restablecer')) return;
      const prev = JSON.parse(JSON.stringify(Store.get().levels));
      Store.setLevels(R.defaultLevels()); fillLevelsForm(true);
      toast('Niveles restablecidos.', { action: 'Deshacer', onAction: () => { Store.setLevels(prev); fillLevelsForm(true); } });
    },
  };

  // ---------------------------------------------------------------- Eventos globales
  function bindEvents() {
    document.addEventListener('click', e => {
      const t = e.target.closest('button, [data-action]');
      if (!t) return;
      if (t.dataset.action && ACTIONS[t.dataset.action]) { ACTIONS[t.dataset.action](); return; }
      const seg = t.closest('[data-seg]');
      if (seg && t.dataset.v != null) {
        ui[seg.dataset.seg] = t.dataset.v;
        if (seg.dataset.seg === 'mFilter') ui.mLimit = 40;
        if (seg.dataset.seg === 'aFilter') ui.aLimit = 40;
        if (seg.dataset.seg === 'fFilter') ui.fLimit = 40;
        saveUI(); render(); return;
      }
      if (t.dataset.body) { ui.mSeries[t.dataset.body] = !ui.mSeries[t.dataset.body]; saveUI(); renderBody(Store.get()); $(`[data-body="${t.dataset.body}"]`).focus(); return; }
      if (t.dataset.metric) { ui.scMetric = t.dataset.metric; saveUI(); renderAnalysis(Store.get()); $(`[data-metric="${t.dataset.metric}"]`).focus(); return; }
      if (t.dataset.fastTarget) { applyFastTarget('target', Number(t.dataset.fastTarget)); return; }
      if (t.dataset.fastSet) { applyFastTarget('set', Number(t.dataset.fastSet)); return; }
      if (t.dataset.edit) { ({ measurement: mCrud, activity: aCrud, fast: fCrud, reward: rCrud })[t.dataset.edit].edit(t.dataset.id); return; }
      if (t.dataset.del) { if (t.dataset.del === 'fast') deleteFast(t.dataset.id); else if (t.dataset.del === 'reward') deleteReward(t.dataset.id); else deleteRecord(t.dataset.del, t.dataset.id); return; }
      if (t.dataset.redeem) { redeemReward(t.dataset.redeem); return; }
      if (t.dataset.rwimg) { showRewardImage(t.dataset.rwimg); return; }
      if (t.dataset.rgo) { goTab(t.dataset.rgo); return; }
      if (t.dataset.vstop) { selectStop(t.dataset.vstop, true); $(`[data-vstop="${t.dataset.vstop}"]`).focus({ preventScroll: true }); return; }
      if (t.dataset.vstep) {
        const st = W.month(Store.get(), ui.vMonth).stops, i = st.findIndex(p => p.key === ui.vStop) + Number(t.dataset.vstep);
        if (st[i]) { selectStop(st[i].key, false); const b = $(`[data-vstep="${t.dataset.vstep}"]`); if (b && !b.disabled) b.focus(); else $('[data-vstep]:not([disabled])')?.focus(); }
        return;
      }
      if (t.dataset.wm) {
        const a = t.dataset.wm;
        if (a === 'in') zoomAt(0.75); else if (a === 'out') zoomAt(1.35); else if (a === 'fit') fitView();
        else if (map.pos) centerOn(map.pos.x, map.pos.y, Math.min(map.vb.w, 1100));
        return;
      }
      if (t.dataset.day) {
        const a = Store.get().activities.find(x => x.date === t.dataset.day);
        if (a) aCrud.edit(a.id);
        else { aCrud.reset(t.dataset.day); const f = $('#a-form'); f.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); f.elements.steps.focus({ preventScroll: true }); }
      }
    });
    document.addEventListener('submit', e => {
      const form = e.target.closest('[data-fast-custom]');
      if (!form) return;
      e.preventDefault();
      const v = U.parseNum(form.elements.h.value);
      if (v == null || Number.isNaN(v) || v < 1 || v > Store.FAST_MAX_TARGET_H) {
        toast('La meta tiene que ser un número de horas entre 1 y 168 (una semana).');
        form.elements.h.focus(); return;
      }
      applyFastTarget(form.dataset.fastCustom, Math.round(v * 10) / 10);
    });
    document.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'v-month') { ui.vMonth = t.value; ui.vStop = null; renderViaje(); $('#v-month').focus(); return; }
      if (t.id === 'r-week-sel') { ui.rWeek = t.value; renderRWeek(Store.get()); $('#r-week-sel').focus(); return; }
      if (t.dataset && t.dataset.manual) {
        draftOf(ui.rWeek)[t.dataset.manual] = t.checked;
        renderRWeek(Store.get());
        const b = $(`[data-manual="${t.dataset.manual}"]`); if (b) b.focus();
      }
    });
    $('#import-file').addEventListener('change', e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) importFile(f);
    });
    window.addEventListener('hashchange', () => route(true));
    window.addEventListener('storage', e => { if (e.key === Store.KEY) { Store.reloadFromStorage(); fillGoalsForm(); } });
    // Al cambiar de día con la app abierta, refrescar fechas por defecto y la semana actual.
    let day = U.todayISO();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || U.todayISO() === day) return;
      day = U.todayISO();
      if (!mCrud.editId && !$('#m-form').elements.weight.value) mCrud.reset();
      if (!aCrud.editId && !$('#a-form').elements.steps.value) aCrud.reset();
      if (!fCrud.editId && $('#f-cancel').hidden && !$('#f-form').elements.startTime.value) fCrud.reset();
      if (!$('#v-steps-form').elements.steps.value) $('#v-steps-form').elements.date.value = U.fmtDate(day);
      render();
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
    setInterval(tick, 1000);
  }

  // ---------------------------------------------------------------- Inicio
  /** En móvil, las tablas .stack muestran cada celda con el nombre de su columna. */
  function labelStackedTables() {
    const run = () => {
      for (const c of $$('.stack td:not([data-l])')) {
        let i = 0, p = c;
        while ((p = p.previousElementSibling)) i += p.colSpan;
        const h = c.closest('table').rows[0].cells[i];
        c.dataset.l = h ? h.textContent : '';
      }
    };
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
    run();
  }

  function init() {
    labelStackedTables();
    Store.load();
    setupDateFields();
    mCrud = makeCrud('measurement', 'm', { newTitle: 'Nueva medición', save: 'Guardar medición', one: 'medición', saved: 'Medición guardada.' });
    aCrud = makeCrud('activity', 'a', { newTitle: 'Nuevo registro', save: 'Guardar actividad', one: 'actividad', saved: 'Actividad guardada.' });
    fCrud = makeFastCrud();
    rCrud = makeRewardCrud();
    mCrud.reset(); aCrud.reset(); fCrud.reset(); rCrud.reset();
    setupGoals();
    setupLevels();
    setupViaje();
    window.RPGView.setup();
    bindEvents();
    Store.subscribe(() => { render(); setTitle(); });
    fillGoalsForm(true);
    route(false);
    window.Hub.start(Store, () => ACTIONS['export-json']());
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol))
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker no registrado', err));
  }
  init();
})();
