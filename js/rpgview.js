/* Personaje (RPG): interfaz. La lógica está en js/rpg.js y los datos en Store (state.rpg).
   Las imágenes del personaje están pre-renderizadas (tools/character): un cuerpo por nivel de grasa
   y músculo, con el cinturón en gris y una máscara (R = cinturón, G = barra) para teñirlo acá. */
(function () {
  'use strict';
  const { U, Store, RPG } = window;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = U.esc;
  const UI = () => window.AppUI;
  const IMG = 'css/images/rpg/';

  const KEY = 'avance.rpgui.v1';
  const ui = { tab: 'ficha', cmpA: null, cmpB: null };
  try { Object.assign(ui, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* sin preferencias */ }
  const saveUI = () => { try { localStorage.setItem(KEY, JSON.stringify({ tab: ui.tab })); } catch (e) { /* ignorar */ } };

  const FAT = ['muy liviana', 'liviana', 'media', 'robusta', 'muy robusta'];
  const MUS = ['inicial', 'en desarrollo', 'tonificada', 'fuerte', 'muy fuerte'];
  const nf = (x, d = 0) => x == null ? '—' : x.toLocaleString('es-UY', { minimumFractionDigits: d, maximumFractionDigits: d });
  const hrs = h => `${nf(h, h < 10 && h % 1 ? 1 : 0)} h`;
  const pct = x => x == null ? '—' : `${Math.round(x * 100)} %`;

  // ---------------------------------------------------------------- Figura del personaje
  const loadImg = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const figCache = new Map();

  /** Tiñe el cinturón gris con el color elegido conservando sombreado y tinta (la luminosidad relativa). */
  function tint(base, mask, belt) {
    const w = base.naturalWidth, h = base.naturalHeight;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(base, 0, 0);
    if (!mask) return c;
    try {
      const id = x.getImageData(0, 0, w, h), d = id.data;
      x.drawImage(mask, 0, 0);
      const md = x.getImageData(0, 0, w, h).data;
      const hist = new Uint32Array(256); let n = 0;
      for (let i = 0; i < d.length; i += 4) if (md[i] > 128) { hist[(d[i] + d[i + 1] + d[i + 2]) / 3 | 0]++; n++; }
      let acc = 0, ref = 255;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= 0.85 * n) { ref = Math.max(v, 1); break; } }
      const bc = hex(belt.color), sc = hex(belt.stripe || belt.color);
      for (let i = 0; i < d.length; i += 4) {
        const a = md[i] / 255, s = md[i + 1] / 255;
        if (!a && !s) continue;
        const k = (d[i] + d[i + 1] + d[i + 2]) / 3 / ref;
        for (let ch = 0; ch < 3; ch++) {
          let v = d[i + ch];
          v = v * (1 - a) + Math.min(255, bc[ch] * k) * a;
          v = v * (1 - s) + Math.min(255, sc[ch] * k) * s;
          d[i + ch] = v;
        }
      }
      x.putImageData(id, 0, 0);
    } catch (e) {
      // Abierta como archivo local (file://) el navegador no deja leer píxeles: se muestra sin teñir.
      x.drawImage(base, 0, 0);
    }
    return c;
  }

  function figKey(preset, ap) {
    const f = ap.fatLevel == null ? 2 : ap.fatLevel, m = ap.muscleLevel == null ? 0 : ap.muscleLevel;
    return { key: `${preset}|${f}|${m}|${ap.belt.id}|${ap.belt.color}|${ap.belt.stripe}`, src: `${IMG}${preset}/f${f}_m${m}`, belt: ap.belt };
  }
  function figure(preset, ap, label, cls = '') {
    const k = figKey(preset, ap);
    return `<div class="rpg-fig ${cls}" data-fig="${esc(k.key)}" data-src="${esc(k.src)}" data-belt="${esc(JSON.stringify(k.belt))}" role="img" aria-label="${esc(label)}"><span class="rpg-fig-load">Cargando…</span></div>`;
  }
  function drawFigures(root) {
    for (const el of $$('.rpg-fig[data-fig]', root)) {
      const key = el.dataset.fig;
      if (!figCache.has(key)) {
        const src = el.dataset.src, belt = JSON.parse(el.dataset.belt);
        figCache.set(key, Promise.all([loadImg(src + '.webp'), loadImg(src + '.mask.png').catch(() => null)])
          .then(([b, m]) => tint(b, m, belt)).catch(() => null));
      }
      figCache.get(key).then(c => {
        if (!el.isConnected || el.dataset.fig !== key) return;
        el.textContent = '';
        if (!c) { el.innerHTML = '<span class="rpg-fig-load">Imagen no disponible</span>'; return; }
        const img = document.createElement('img');
        img.src = c.toDataURL('image/webp', 0.9); img.alt = ''; img.width = c.width; img.height = c.height;
        el.appendChild(img);
      });
    }
  }

  const swatch = b => `<span class="rpg-belt-sw" style="--b:${esc(b.color)};--s:${esc(b.stripe || b.color)}" aria-hidden="true"></span>`;
  const presetOf = s => RPG.PRESETS.find(p => p.id === s.rpg.character.preset) || RPG.PRESETS[0];
  const appearanceText = ap => `Contextura ${ap.fatLevel == null ? 'sin datos' : FAT[ap.fatLevel]}, musculatura ${MUS[ap.muscleLevel]}, cinturón ${ap.belt.name.toLowerCase()}`;

  // ---------------------------------------------------------------- Ficha
  function nextOf(list, v) { return list.find(x => x > v + 1e-9); }

  function renderFicha(s) {
    const r = RPG.compute(s);
    const c = r.constitution, st = r.strength, ma = r.martial, P = r.points, ap = r.appearance;
    const ch = s.rpg.character, pre = presetOf(s);
    const hasAny = c.hasData || st.sessions || ma.sessions || st.pushups.n || st.situps.n || ma.exams.length;
    const wk = st.week;
    const nW = nextOf(r.cfg.weights.milestonesH, st.hours), nK = nextOf(r.cfg.karate.milestonesH, ma.hours);
    const maxset = (lbl, x) => x.n ? `<li><span>${lbl}</span><b>${x.best.v}</b><small>récord del ${U.fmtDate(x.best.date)}${x.improvement ? ` · ${x.improvement > 0 ? '+' : ''}${Math.round(x.improvement * 100)} % desde la primera serie` : ''}</small></li>` : `<li><span>${lbl}</span><b class="muted">—</b><small>sin series registradas</small></li>`;
    const recent = s.rpg.achievements.slice(-5).reverse();
    $('#rpg-ficha').innerHTML = `
      ${hasAny ? '' : `<div class="callout block">Todavía no hay registros. Cargá tu peso en <a href="#mediciones">Mediciones</a> y tu entrenamiento en <a href="#actividad">Actividad</a>: el personaje cambia con esos datos, sin cargar nada dos veces.</div>`}
      <div class="rpg-sheet">
        <section class="card rpg-hero" aria-labelledby="h-rpg-name">
          ${figure(pre.id, ap, appearanceText(ap))}
          <div class="rpg-id">
            <h2 id="h-rpg-name">${esc(ch.name || pre.name)}</h2>
            <p class="rpg-belt-line">${swatch(ma.belt)} Cinturón ${esc(ma.belt.name.toLowerCase())}</p>
            <p class="muted small">${esc(appearanceText(ap))}.${c.hasData ? '' : ' Registrá tu peso para definir la contextura.'}</p>
          </div>
        </section>
        <div class="rpg-side">
          <section class="card" aria-labelledby="h-rpg-lvl">
            <div class="lvl-line"><h2 id="h-rpg-lvl">Nivel ${P.level}</h2><span class="muted">${nf(P.total)} puntos · faltan ${nf(P.levelTo - P.total)} para el nivel ${P.level + 1}</span></div>
            <div class="meter lvl-meter" role="progressbar" aria-label="Progreso al siguiente nivel" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(P.levelProgress * 100)}"><div style="width:${(P.levelProgress * 100).toFixed(1)}%;--c:var(--accent)"></div></div>
            <dl class="rpg-pts">
              <div><dt>Entrenamiento</dt><dd>${nf(P.training)}</dd></div><div><dt>Rendimiento</dt><dd>${nf(P.performance)}</dd></div>
              <div><dt>Hitos</dt><dd>${nf(P.milestones)}</dd></div><div><dt>Exámenes</dt><dd>${nf(P.exams)}</dd></div>
            </dl>
          </section>
          <div class="rpg-stats">
            <section class="card rpg-stat" style="--c:var(--c-weight)" aria-labelledby="h-rpg-con">
              <div class="rpg-stat-head"><h3 id="h-rpg-con">Constitución</h3><b>${r.stats.constitucion == null ? '—' : r.stats.constitucion + ' %'}</b></div>
              <div class="meter"><div style="width:${r.stats.constitucion || 0}%"></div></div>
              <ul class="rpg-facts">
                <li><span>Peso</span><b>${c.current == null ? '—' : nf(c.current, 1) + ' kg'}</b></li>
                <li><span>Inicio → meta</span><b>${c.start == null ? '—' : nf(c.start, 1)} → ${c.target == null ? '—' : nf(c.target, 1)} kg</b></li>
                <li><span>IMC</span><b>${c.bmi == null ? '—' : nf(c.bmi, 1)}</b></li>
              </ul>
              ${c.target == null ? '<p class="hint">Definí tu peso objetivo en <a href="#objetivos">Objetivos</a> para medir el progreso.</p>' : ''}
            </section>
            <section class="card rpg-stat" style="--c:var(--c-weights)" aria-labelledby="h-rpg-str">
              <div class="rpg-stat-head"><h3 id="h-rpg-str">Fuerza</h3><b>${r.stats.fuerza} %</b></div>
              <div class="meter"><div style="width:${r.stats.fuerza}%"></div></div>
              <ul class="rpg-facts">
                <li><span>Pesas en total</span><b>${hrs(st.hours)}</b><small>${st.sessions} sesiones${nW ? ` · próximo hito ${nW} h` : ''}</small></li>
                <li><span>Semana</span><b>${wk.minutes} min</b><small>${wk.sessions} de ${wk.goalSessions} sesiones · meta ${wk.goalMin} min${wk.met ? ' · <span class="ok-tag tag">Cumplida</span>' : ''}</small></li>
                ${maxset('Flexiones', st.pushups)}
                ${maxset('Abdominales', st.situps)}
              </ul>
            </section>
            <section class="card rpg-stat" style="--c:var(--c-karate)" aria-labelledby="h-rpg-mar">
              <div class="rpg-stat-head"><h3 id="h-rpg-mar">Dominio marcial</h3><b>${r.stats.marcial} %</b></div>
              <div class="meter"><div style="width:${r.stats.marcial}%"></div></div>
              <ul class="rpg-facts">
                <li><span>Karate en total</span><b>${hrs(ma.hours)}</b><small>${ma.sessions} entrenamientos${nK ? ` · próximo hito ${nK} h` : ''}</small></li>
                <li><span>Cinturón</span><b>${esc(ma.belt.name)}</b></li>
                <li><span>Siguiente</span>${ma.next ? `<b>${esc(ma.next.name)}</b><button type="button" class="btn sm" data-rpggo="cinturones">Registrar examen</button>` : '<b>Última graduación del sistema</b>'}</li>
              </ul>
            </section>
          </div>
          <section class="card" aria-labelledby="h-rpg-last">
            <div class="card-head"><h2 id="h-rpg-last">Últimos logros</h2><button type="button" class="btn sm ghost" data-rpggo="historia">Ver todos (${s.rpg.achievements.length})</button></div>
            ${recent.length ? `<ol class="rpg-ach">${recent.map(achItem).join('')}</ol>` : '<p class="muted">Los logros aparecen a medida que alcanzás hitos.</p>'}
          </section>
        </div>
      </div>`;
    drawFigures($('#rpg-ficha'));
  }
  const KIND = { fuerza: ['Fuerza', 'var(--c-weights)'], marcial: ['Marcial', 'var(--c-karate)'], constitucion: ['Constitución', 'var(--c-weight)'] };
  const achItem = a => { const k = KIND[a.kind] || ['Logro', 'var(--muted)']; return `<li><span class="rpg-ach-dot" style="--c:${k[1]}" aria-hidden="true"></span><span>${esc(a.title)}</span><span class="muted small">${k[0]} · ${U.fmtDate(a.date)}</span></li>`; };

  // ---------------------------------------------------------------- Historia
  function historyDates(s) {
    const all = [...s.measurements.map(m => m.date), ...s.activities.map(a => a.date), ...s.rpg.exams.map(e => e.date)].sort();
    const today = U.todayISO();
    if (!all.length) return [today];
    const out = [all[0]];
    let d = all[0].slice(0, 7) + '-01';
    for (;;) {
      d = U.addDays(d, 32).slice(0, 7) + '-01';
      const end = U.addDays(d, -1);
      if (end >= today) break;
      if (end > all[0]) out.push(end);
    }
    out.push(today);
    return [...new Set(out)];
  }
  function renderHistoria(s) {
    const dates = historyDates(s);
    if (!dates.includes(ui.cmpA)) ui.cmpA = dates[0];
    if (!dates.includes(ui.cmpB)) ui.cmpB = dates[dates.length - 1];
    const opt = (d, sel) => `<option value="${d}"${d === sel ? ' selected' : ''}>${d === U.todayISO() ? 'Hoy' : U.fmtDate(d)}</option>`;
    $('#rpg-cmp-a').innerHTML = dates.map(d => opt(d, ui.cmpA)).join('');
    $('#rpg-cmp-b').innerHTML = dates.map(d => opt(d, ui.cmpB)).join('');
    const pre = presetOf(s).id;
    const col = d => {
      const r = RPG.compute(s, d), ap = r.appearance;
      return { r, html: `<figure class="rpg-cmp-col">${figure(pre, ap, `${d === U.todayISO() ? 'Hoy' : U.fmtDate(d)}: ${appearanceText(ap)}`, 'sm')}
        <figcaption><b>${d === U.todayISO() ? 'Hoy' : U.fmtDate(d)}</b> · Nivel ${r.points.level}</figcaption></figure>` };
    };
    const A = col(ui.cmpA), B = col(ui.cmpB);
    const row = (lbl, f, fmt, better) => {
      const a = f(A.r), b = f(B.r);
      const dlt = a != null && b != null && typeof a === 'number' ? b - a : null;
      const cls = dlt == null || !dlt ? '' : ((better === 'down' ? dlt < 0 : dlt > 0) ? 'up' : 'down');
      return `<tr><th scope="row">${lbl}</th><td>${fmt(a)}</td><td>${fmt(b)}</td><td class="${cls}">${dlt == null || !dlt ? '' : (dlt > 0 ? '+' : '−') + fmt(Math.abs(dlt))}</td></tr>`;
    };
    $('#rpg-cmp').innerHTML = `<div class="rpg-cmp-figs">${A.html}<span class="rpg-cmp-arrow" aria-hidden="true">→</span>${B.html}</div>
      <div class="scroll"><table class="rpg-cmp-t"><thead><tr><th></th><th>Desde</th><th>Hasta</th><th>Cambio</th></tr></thead><tbody>
      ${row('Peso (promedio)', r => r.constitution.current, v => v == null ? '—' : nf(v, 1) + ' kg', 'down')}
      ${row('Fuerza', r => r.stats.fuerza, v => v + ' %')}
      ${row('Pesas acumuladas', r => r.strength.hours, v => hrs(v))}
      ${row('Mejor serie de flexiones', r => r.strength.pushups.best ? r.strength.pushups.best.v : null, v => v == null ? '—' : String(v))}
      ${row('Mejor serie de abdominales', r => r.strength.situps.best ? r.strength.situps.best.v : null, v => v == null ? '—' : String(v))}
      ${row('Karate acumulado', r => r.martial.hours, v => hrs(v))}
      ${row('Nivel', r => r.points.level, v => String(v))}
      <tr><th scope="row">Cinturón</th><td>${swatch(A.r.martial.belt)} ${esc(A.r.martial.belt.name)}</td><td>${swatch(B.r.martial.belt)} ${esc(B.r.martial.belt.name)}</td><td></td></tr>
      </tbody></table></div>`;
    drawFigures($('#rpg-cmp'));
    const ach = s.rpg.achievements.slice().reverse();
    $('#rpg-ach').innerHTML = ach.length ? ach.map(achItem).join('') : '<li class="muted">Todavía no hay logros.</li>';
  }

  // ---------------------------------------------------------------- Cinturones
  function renderCinturones(s) {
    const r = RPG.compute(s), belts = RPG.beltsOf(s), cur = r.martial.beltIndex;
    const examOf = id => s.rpg.exams.find(e => e.belt === id);
    $('#rpg-belt-now').textContent = `Actual: ${r.martial.belt.name}`;
    $('#rpg-belts').innerHTML = belts.map((b, i) => {
      const ex = examOf(b.id);
      const state = i === cur ? 'now' : (i < cur ? 'got' : '');
      const info = ex ? `Aprobado el ${U.fmtDate(ex.date)}${ex.notes ? ' · ' + esc(ex.notes) : ''}` : (b.id === s.rpg.startBelt ? 'Cinturón inicial' : (i < cur ? 'Sin examen registrado' : 'Pendiente'));
      return `<li class="rpg-belt ${state}">${swatch(b)}<span class="rpg-belt-body"><b>${esc(b.name)}</b><span class="muted small">${info}</span></span>
        ${i === cur ? '<span class="tag now-tag">Actual</span>' : ''}${ex ? `<button type="button" class="btn sm ghost" data-rpg-del-exam="${esc(ex.id)}" aria-label="Borrar el examen de ${esc(b.name.toLowerCase())}">Borrar</button>` : ''}</li>`;
    }).join('');
    const sel = $('#rpg-exam-belt'), prev = sel.value;
    const opts = belts.slice(cur + 1).filter(b => !examOf(b.id));
    sel.innerHTML = opts.length ? opts.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('') : '<option value="">Ya tenés la última graduación</option>';
    if (opts.some(b => b.id === prev)) sel.value = prev;
    const f = $('#rpg-exam-form');
    if (!f.elements.date.value) f.elements.date.value = U.fmtDate(U.todayISO());
  }

  // ---------------------------------------------------------------- Configuración
  const CFG_FIELDS = [
    ['Pesas', [['weights', 'sessionsWeek', 'Sesiones por semana'], ['weights', 'minSession', 'Minutos por sesión'], ['weights', 'milestonesH', 'Hitos (horas acumuladas)']]],
    ['Series al fallo', [['pushups', 'milestones', 'Hitos de flexiones (en una serie)'], ['situps', 'milestones', 'Hitos de abdominales (en una serie)']]],
    ['Karate', [['karate', 'milestonesH', 'Hitos (horas acumuladas)']]],
    ['Constitución', [['constitution', 'smoothDays', 'Días para promediar el peso'], ['constitution', 'steps', 'Hitos (% del camino al peso objetivo)']]],
    ['Puntos', [['points', 'weightsSession', 'Por sesión de pesas'], ['points', 'karateSession', 'Por entrenamiento de karate'], ['points', 'weightsWeekGoal', 'Por semana con la meta de pesas'],
      ['points', 'record', 'Por récord en series al fallo'], ['points', 'milestone', 'Por hito'], ['points', 'exam', 'Por examen aprobado'], ['points', 'dailyCap', 'Tope de entrenamiento por día']]],
    ['Niveles', [['levels', 'base', 'Puntos para llegar al nivel 2'], ['levels', 'exp', 'Curva (1 = lineal, más alto = más exigente)']]],
  ];
  let cfgShown = null, bsShown = null, bsDraft = null;
  const fmtCfg = v => Array.isArray(v) ? v.join(' ') : String(v).replace('.', ',');
  function fillConfig(s, force) {
    const snap = JSON.stringify(s.rpg.config);
    if (force || snap !== cfgShown) {
      cfgShown = snap;
      const c = RPG.cfgOf(s);
      $('#rpg-cfg-fields').innerHTML = CFG_FIELDS.map(([title, fs]) => `<fieldset class="rpg-cfg-set"><legend>${title}</legend><div class="fgrid">${fs.map(([g, k, lbl]) => {
        const id = `rpg-cfg-${g}.${k}`;
        return `<div class="field"><label for="${id}">${lbl}</label><input id="${id}" name="${g}.${k}" type="text" inputmode="decimal" autocomplete="off" value="${esc(fmtCfg(c[g][k]))}"><p class="err" id="${id}-err"></p></div>`;
      }).join('')}</div></fieldset>`).join('');
    }
    const ch = s.rpg.character;
    $('#rpg-pick').innerHTML = RPG.PRESETS.map((p, i) => `<label class="rpg-pick-opt"><input type="radio" name="rpg-preset" value="${p.id}"${p.id === ch.preset ? ' checked' : ''}>
      <img src="${IMG}${p.id}/f2_m2.webp" alt="" loading="lazy" width="104" height="160"><span>${esc(p.name)}${i === 0 ? ' <span class="muted small">(por defecto)</span>' : ''}</span></label>`).join('');
    const nm = $('#rpg-name'); if (document.activeElement !== nm) nm.value = ch.name;
    const bsnap = JSON.stringify([s.rpg.belts, s.rpg.startBelt]);
    if (force || bsnap !== bsShown) { bsShown = bsnap; bsDraft = s.rpg.belts.map(b => ({ ...b })); renderBeltRows(s.rpg.startBelt); }
  }
  function renderBeltRows(startBelt) {
    const sb = $('#rpg-start-belt'), keep = startBelt || sb.value;
    sb.innerHTML = bsDraft.map(b => `<option value="${esc(b.id || '')}">${esc(b.name || 'Sin nombre')}</option>`).join('');
    if (bsDraft.some(b => b.id === keep)) sb.value = keep;
    $('#rpg-beltsys-rows').innerHTML = bsDraft.map((b, i) => `<div class="rpg-bs-row" data-i="${i}">
      <span class="rpg-bs-n">${i + 1}</span>
      <input type="text" data-bs="name" value="${esc(b.name)}" maxlength="40" aria-label="Nombre del cinturón ${i + 1}">
      <input type="color" data-bs="color" value="${esc(b.color || '#ffffff')}" aria-label="Color del cinturón ${i + 1}">
      <label class="chk small"><input type="checkbox" data-bs="hasStripe"${b.stripe ? ' checked' : ''}> Barra</label>
      <input type="color" data-bs="stripe" value="${esc(b.stripe || '#DAA63C')}" aria-label="Color de la barra del cinturón ${i + 1}"${b.stripe ? '' : ' disabled'}>
      <span class="row-btns"><button type="button" class="icon-btn" data-bsmove="-1" aria-label="Subir"${i ? '' : ' disabled'}>↑</button><button type="button" class="icon-btn" data-bsmove="1" aria-label="Bajar"${i < bsDraft.length - 1 ? '' : ' disabled'}>↓</button><button type="button" class="icon-btn" data-bsdel aria-label="Quitar ${esc(b.name)}">✕</button></span>
    </div>`).join('');
  }

  // ---------------------------------------------------------------- Render y eventos
  function render() {
    const s = Store.get();
    for (const b of $$('[data-rpgtab]')) b.setAttribute('aria-pressed', String(b.dataset.rpgtab === ui.tab));
    for (const p of $$('[data-rpgpane]')) p.hidden = p.dataset.rpgpane !== ui.tab;
    if (ui.tab === 'ficha') renderFicha(s);
    else if (ui.tab === 'historia') renderHistoria(s);
    else if (ui.tab === 'cinturones') renderCinturones(s);
    else fillConfig(s);
  }
  const go = tab => { ui.tab = tab; saveUI(); render(); const b = $(`[data-rpgtab="${tab}"]`); if (b) b.focus(); };

  function setup() {
    const view = $('#view-personaje');
    view.addEventListener('click', async e => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.rpgtab) { go(t.dataset.rpgtab); return; }
      if (t.dataset.rpggo) { go(t.dataset.rpggo); return; }
      if (t.dataset.rpgDelExam) {
        const ex = Store.get().rpg.exams.find(x => x.id === t.dataset.rpgDelExam);
        if (!ex) return;
        const b = RPG.beltsOf(Store.get()).find(x => x.id === ex.belt);
        if (!await UI().confirmDlg('¿Borrar el examen?', `Se borra el examen de ${esc(b ? b.name.toLowerCase() : ex.belt)} del ${U.fmtDate(ex.date)} y el logro de ese cinturón. Usalo para corregir un registro equivocado.`, 'Borrar', true)) return;
        const item = Store.removeExam(ex.id);
        UI().toast('Examen borrado.', { action: 'Deshacer', onAction: () => { if (!Store.restoreExam(item)) UI().toast('No se pudo restaurar el examen.'); } });
        return;
      }
      const row = t.closest('.rpg-bs-row');
      if (row && (t.dataset.bsmove || t.hasAttribute('data-bsdel'))) {
        const i = Number(row.dataset.i);
        if (t.hasAttribute('data-bsdel')) bsDraft.splice(i, 1);
        else { const j = i + Number(t.dataset.bsmove); [bsDraft[i], bsDraft[j]] = [bsDraft[j], bsDraft[i]]; }
        renderBeltRows(); return;
      }
      if (t.id === 'rpg-bs-add') { bsDraft.push({ name: '', color: '#888888', stripe: null }); renderBeltRows(); $$('#rpg-beltsys-rows [data-bs="name"]').pop().focus(); return; }
      if (t.id === 'rpg-bs-reset') { bsDraft = RPG.DEFAULT_BELTS.map(b => ({ ...b })); renderBeltRows(); UI().toast('Sistema Kyokushin cargado. Guardá para aplicarlo.'); return; }
      if (t.id === 'rpg-cfg-reset') {
        if (!await UI().confirmDlg('¿Volver a los valores sugeridos?', 'Las metas, los hitos y los puntos vuelven a los valores originales. Los logros ya obtenidos se conservan.', 'Restablecer')) return;
        const prev = JSON.parse(JSON.stringify(Store.get().rpg.config));
        Store.setRpgConfig(RPG.DEFAULT_CONFIG); fillConfig(Store.get(), true);
        UI().toast('Configuración restablecida.', { action: 'Deshacer', onAction: () => { Store.setRpgConfig(prev); fillConfig(Store.get(), true); } });
      }
    });
    view.addEventListener('input', e => {
      const t = e.target, row = t.closest('.rpg-bs-row');
      if (!row) return;
      const b = bsDraft[Number(row.dataset.i)], k = t.dataset.bs;
      if (k === 'name') { b.name = t.value; if (!s0(b)) b.id = undefined; }
      else if (k === 'color') b.color = t.value;
      else if (k === 'stripe') b.stripe = t.value;
    });
    const s0 = b => Store.get().rpg.belts.some(x => x.id === b.id); // los cinturones existentes conservan su id al renombrarlos
    view.addEventListener('change', e => {
      const t = e.target;
      if (t.name === 'rpg-preset') { Store.setCharacter({ preset: t.value }); UI().toast('Personaje elegido.'); return; }
      if (t.id === 'rpg-name') { Store.setCharacter({ name: t.value.trim() }); return; }
      if (t.id === 'rpg-cmp-a' || t.id === 'rpg-cmp-b') { ui[t.id === 'rpg-cmp-a' ? 'cmpA' : 'cmpB'] = t.value; renderHistoria(Store.get()); $('#' + t.id).focus(); return; }
      if (t.dataset.bs === 'hasStripe') {
        const row = t.closest('.rpg-bs-row'), b = bsDraft[Number(row.dataset.i)];
        b.stripe = t.checked ? (row.querySelector('[data-bs="stripe"]').value || '#DAA63C') : null;
        row.querySelector('[data-bs="stripe"]').disabled = !t.checked;
      }
    });
    $('#rpg-exam-form').addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target, s = Store.get();
      const res = RPG.validateExam(s, { date: f.elements.date.value, belt: f.elements.belt.value, notes: f.elements.notes.value });
      UI().showErrors(f, 'rpg-exam', res.errors);
      if (!res.ok) return;
      const before = RPG.compute(s).martial.belt;
      const item = Store.saveExam(res.value);
      const now = RPG.compute(Store.get()).martial.belt;
      f.elements.notes.value = '';
      const b = RPG.beltsOf(Store.get()).find(x => x.id === item.belt);
      UI().toast(now.id !== before.id ? `¡Felicitaciones! Ahora tenés cinturón ${now.name.toLowerCase()}.` : `Examen de ${b.name.toLowerCase()} registrado.`,
        { action: 'Deshacer', onAction: () => Store.removeExam(item.id) });
    });
    $('#rpg-cfg-form').addEventListener('submit', e => {
      e.preventDefault();
      const raw = {};
      for (const el of e.target.elements) if (el.name && el.name.includes('.')) { const [g, k] = el.name.split('.'); (raw[g] = raw[g] || {})[k] = el.value; }
      const res = RPG.validateConfig(raw);
      UI().showErrors(e.target, 'rpg-cfg', res.ok ? {} : { ...res.errors, _form: 'Revisá los valores marcados.' });
      if (!res.ok) return;
      Store.setRpgConfig(raw); fillConfig(Store.get(), true);
      UI().toast('Configuración guardada. Los logros obtenidos se conservan.');
    });
    $('#rpg-beltsys-form').addEventListener('submit', e => {
      e.preventDefault();
      const res = Store.setBelts(bsDraft.map(b => ({ id: b.id, name: b.name, color: b.color, stripe: b.stripe })), $('#rpg-start-belt').value);
      const fe = $('#rpg-beltsys-form-err');
      fe.hidden = res.ok; fe.textContent = res.ok ? '' : res.errors.join(' ');
      if (res.ok) { fillConfig(Store.get(), true); UI().toast('Sistema de cinturones guardado.'); }
    });
  }

  window.RPGView = { setup, render, _tint: tint };
})();
