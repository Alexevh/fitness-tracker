/* Gráficos SVG propios (sin librerías, funcionan offline): series temporales y dispersión.
   Interactivos con mouse, toque y teclado (flechas, Inicio, Fin). */
(function (root) {
  'use strict';
  const U = root.U;
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  function niceTicks(min, max, count) {
    if (min === max) { min -= 1; max += 1; }
    const raw = (max - min) / count;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const e = raw / mag;
    const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
    return { lo, hi, step, ticks };
  }

  /** Registra el gráfico y lo redibuja cuando cambia el ancho del contenedor. */
  function mount(host, opts, draw) {
    host._opts = opts; host._draw = draw;
    if (!host._ro) {
      host._ro = new ResizeObserver(() => { if (host.clientWidth && host.clientWidth !== host._w) host._draw(host, host._opts); });
      host._ro.observe(host);
    }
    draw(host, opts);
  }

  function tooltip(host) {
    const t = document.createElement('div');
    t.className = 'tip'; t.hidden = true; t.setAttribute('aria-hidden', 'true');
    host.appendChild(t);
    return t;
  }
  function placeTip(host, tip, x, y) {
    tip.hidden = false;
    const W = host.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = x + 14; if (left + tw > W) left = x - tw - 14; if (left < 0) left = Math.max(0, Math.min(W - tw, x - tw / 2));
    let top = y - th - 10; if (top < 0) top = y + 14;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  const row = (color, name, val) => `<div><span class="sw" style="background:${color}"></span>${U.esc(name)}: <b>${U.esc(val)}</b></div>`;

  // ---------------------------------------------------------------- Series temporales
  function drawTime(host, o) {
    const W = host.clientWidth; if (!W) return;
    host._w = W;
    const H = host.clientHeight || 260;
    host.innerHTML = '';
    const all = o.series.flatMap(s => s.points);
    if (!all.length) { host.innerHTML = `<div class="chart-empty">${U.esc(o.empty || 'Sin datos en este rango.')}</div>`; return; }

    const hasBars = o.series.some(s => s.type === 'bar');
    const m = { t: 14, r: 16, b: 28, l: o.yWidth || 46 };
    const pw = Math.max(10, W - m.l - m.r), ph = Math.max(10, H - m.t - m.b);
    const dn = all.map(p => U.dayNum(p.date));
    let x0 = o.from ? U.dayNum(o.from) : Math.min(...dn);
    let x1 = o.to ? U.dayNum(o.to) : Math.max(...dn);
    if (x1 - x0 < 1) { x0 -= 1; x1 += 1; }
    const pad = hasBars ? (o.barDays || 1) / 2 : 0;
    const sx = d => m.l + (d - x0 + pad) / (x1 - x0 + 2 * pad) * pw;

    const yv = o.series.filter(s => s.domain !== false).flatMap(s => s.points.map(p => p.v));
    (o.refLines || []).forEach(r => yv.push(r.v));
    let ymin = Math.min(...yv), ymax = Math.max(...yv);
    if (o.yZero) ymin = Math.min(0, ymin);
    else { const padY = (ymax - ymin) * 0.08 || 1; ymin -= padY; ymax += padY; }
    const nt = niceTicks(ymin, ymax, Math.max(3, Math.round(ph / 55)));
    const sy = v => m.t + (1 - (v - nt.lo) / (nt.hi - nt.lo)) * ph;
    const yFmt = o.yFmt || (v => U.fmt(v, 1));

    const svg = svgEl('svg', { width: W, height: H, 'aria-hidden': 'true' }, host);
    const grid = svgEl('g', { class: 'grid' }, svg);
    for (const t of nt.ticks) {
      const y = sy(t);
      svgEl('line', { x1: m.l, x2: W - m.r, y1: y, y2: y }, grid);
      svgEl('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg).textContent = yFmt(t);
    }
    // Eje X
    const span = x1 - x0;
    const maxTicks = Math.max(2, Math.floor(pw / 78));
    if (span > 120) {
      const d0 = U.fromDayNum(x0); let [y, mo] = d0.split('-').map(Number);
      const months = Math.ceil(span / 30.4), stepM = Math.max(1, Math.ceil(months / maxTicks));
      mo += 1; if (mo > 12) { mo = 1; y++; }
      for (let k = 0; k < 60; k++) {
        const iso = `${y}-${String(mo).padStart(2, '0')}-01`, d = U.dayNum(iso);
        if (d > x1) break;
        svgEl('text', { x: sx(d), y: H - 8, 'text-anchor': 'middle' }, svg).textContent = U.fmtMonth(iso);
        mo += stepM; while (mo > 12) { mo -= 12; y++; }
      }
    } else {
      const step = Math.max(1, Math.ceil(span / maxTicks));
      for (let d = x1; d >= x0; d -= step)
        svgEl('text', { x: sx(d), y: H - 8, 'text-anchor': 'middle' }, svg).textContent = U.fmtShort(U.fromDayNum(d));
    }
    // Líneas de referencia
    for (const r of o.refLines || []) {
      const y = sy(r.v);
      svgEl('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, style: `stroke:${r.color};stroke-width:1.5;stroke-dasharray:6 4` }, svg);
      const t = svgEl('text', { x: W - m.r, y: y - 6, 'text-anchor': 'end', class: 'ref-label', style: `fill:${r.color};font-weight:700;stroke:var(--surface);stroke-width:4px;paint-order:stroke;stroke-linejoin:round` }, svg);
      t.textContent = r.label;
    }
    // Series
    const bw = Math.max(1.5, pw / (span + 2 * pad) * (o.barDays || 1) * 0.72);
    for (const s of o.series) {
      const pts = s.points;
      if (s.type === 'bar') {
        const g = svgEl('g', { style: `fill:${s.color}` }, svg);
        for (const p of pts) {
          const y = sy(Math.max(0, p.v)), y0 = sy(0);
          svgEl('rect', { x: sx(U.dayNum(p.date)) - bw / 2, y, width: bw, height: Math.max(0, y0 - y), rx: Math.min(3, bw / 3) }, g);
        }
        continue;
      }
      if (s.type !== 'dots' && pts.length > 1) {
        const d = pts.map((p, i) => (i ? 'L' : 'M') + sx(U.dayNum(p.date)).toFixed(1) + ' ' + sy(p.v).toFixed(1)).join('');
        svgEl('path', { d, fill: 'none', style: `stroke:${s.color};stroke-width:${s.width || 2};stroke-linejoin:round;stroke-linecap:round;${s.dash ? 'stroke-dasharray:' + s.dash : ''};opacity:${s.opacity || 1}` }, svg);
      }
      if ((s.type === 'dots' || s.type === 'linedots') && pts.length <= 400) {
        const g = svgEl('g', { style: `fill:${s.color}` }, svg);
        const r = pts.length > 120 ? 2 : 3;
        for (const p of pts) svgEl('circle', { cx: sx(U.dayNum(p.date)), cy: sy(p.v), r }, g);
      }
    }

    for (const t of svg.querySelectorAll('.ref-label')) svg.appendChild(t); // etiquetas por encima de las series
    // Interacción
    const hoverSeries = o.series.filter(s => s.hover !== false);
    const maps = hoverSeries.map(s => new Map(s.points.map(p => [p.date, p.v])));
    const days = [...new Set(hoverSeries.flatMap(s => s.points.map(p => p.date)))].sort();
    if (!days.length) return;
    const guide = svgEl('line', { y1: m.t, y2: m.t + ph, style: 'stroke:var(--muted);stroke-width:1', visibility: 'hidden' }, svg);
    const marks = svgEl('g', {}, svg);
    const tip = tooltip(host);
    let idx = -1;
    const show = i => {
      idx = i; const iso = days[i], x = sx(U.dayNum(iso));
      guide.setAttribute('x1', x); guide.setAttribute('x2', x); guide.setAttribute('visibility', 'visible');
      marks.innerHTML = '';
      let html = `<div class="t">${U.esc(o.dateLabel ? o.dateLabel(iso) : U.fmtDate(iso))}</div>`, ys = [];
      hoverSeries.forEach((s, k) => {
        const v = maps[k].get(iso); if (v == null) return;
        const y = sy(v); ys.push(y);
        if (s.type !== 'bar') svgEl('circle', { cx: x, cy: y, r: 5, style: `fill:${s.color};stroke:var(--surface);stroke-width:2` }, marks);
        html += row(s.color, s.name, (s.fmt || yFmt)(v));
      });
      for (const e of (o.extraTip ? o.extraTip(iso) : [])) html += row(e.color, e.name, e.val);
      tip.innerHTML = html;
      placeTip(host, tip, x, ys.length ? Math.min(...ys) : m.t + ph / 2);
    };
    const hide = () => { idx = -1; guide.setAttribute('visibility', 'hidden'); marks.innerHTML = ''; tip.hidden = true; };
    const nearest = px => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < days.length; i++) { const dd = Math.abs(sx(U.dayNum(days[i])) - px); if (dd < bd) { bd = dd; best = i; } }
      return best;
    };
    const onMove = e => { const r = svg.getBoundingClientRect(); show(nearest(e.clientX - r.left)); };
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerdown', onMove);
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    host._key = e => {
      const k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'Home' || k === 'End') {
        e.preventDefault();
        const i = idx < 0 ? days.length - 1 : k === 'ArrowRight' ? Math.min(days.length - 1, idx + 1) : k === 'ArrowLeft' ? Math.max(0, idx - 1) : k === 'Home' ? 0 : days.length - 1;
        show(i);
      } else if (k === 'Escape') hide();
    };
    host._hide = hide;
  }

  // ---------------------------------------------------------------- Dispersión
  function drawScatter(host, o) {
    const W = host.clientWidth; if (!W) return;
    host._w = W;
    const H = host.clientHeight || 300;
    host.innerHTML = '';
    const pts = o.points;
    if (!pts.length) { host.innerHTML = `<div class="chart-empty">${U.esc(o.empty || 'Sin datos suficientes.')}</div>`; return; }
    const m = { t: 14, r: 16, b: 46, l: 54 };
    const pw = Math.max(10, W - m.l - m.r), ph = Math.max(10, H - m.t - m.b);
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y).concat([0]);
    const padX = (Math.max(...xs) - Math.min(...xs)) * 0.06 || 1;
    const tx = niceTicks(Math.min(...xs) - padX, Math.max(...xs) + padX, Math.max(3, Math.floor(pw / 90)));
    const ty = niceTicks(Math.min(...ys), Math.max(...ys), Math.max(3, Math.round(ph / 55)));
    const sx = v => m.l + (v - tx.lo) / (tx.hi - tx.lo) * pw;
    const sy = v => m.t + (1 - (v - ty.lo) / (ty.hi - ty.lo)) * ph;
    const svg = svgEl('svg', { width: W, height: H, 'aria-hidden': 'true' }, host);
    const grid = svgEl('g', { class: 'grid' }, svg);
    for (const t of ty.ticks) {
      svgEl('line', { x1: m.l, x2: W - m.r, y1: sy(t), y2: sy(t) }, grid);
      svgEl('text', { x: m.l - 8, y: sy(t) + 4, 'text-anchor': 'end' }, svg).textContent = o.yFmt(t);
    }
    for (const t of tx.ticks) svgEl('text', { x: sx(t), y: m.t + ph + 18, 'text-anchor': 'middle' }, svg).textContent = o.xFmt(t);
    if (ty.lo < 0 && ty.hi > 0) svgEl('line', { class: 'zero', x1: m.l, x2: W - m.r, y1: sy(0), y2: sy(0) }, svg);
    svgEl('text', { x: m.l + pw / 2, y: H - 4, 'text-anchor': 'middle', style: 'font-weight:600' }, svg).textContent = o.xLabel;
    const yl = svgEl('text', { x: 0, y: 0, 'text-anchor': 'middle', style: 'font-weight:600', transform: `translate(12 ${m.t + ph / 2}) rotate(-90)` }, svg);
    yl.textContent = o.yLabel;
    if (pts.length >= 3) {
      const r = U.linreg(xs, pts.map(p => p.y));
      const a = tx.lo, b = tx.hi;
      svgEl('line', { x1: sx(a), y1: sy(r.intercept + r.slope * a), x2: sx(b), y2: sy(r.intercept + r.slope * b),
        style: `stroke:${o.color};stroke-width:2;stroke-dasharray:6 5;opacity:.7` }, svg);
    }
    const g = svgEl('g', {}, svg);
    pts.forEach(p => svgEl('circle', { cx: sx(p.x), cy: sy(p.y), r: 6, style: `fill:${o.color};fill-opacity:.75;stroke:var(--surface);stroke-width:1.5` }, g));
    const ring = svgEl('circle', { r: 10, style: `fill:none;stroke:var(--ink);stroke-width:2`, visibility: 'hidden' }, svg);
    const tip = tooltip(host);
    const order = pts.map((p, i) => i).sort((a, b) => pts[a].x - pts[b].x);
    let cur = -1;
    const show = i => {
      cur = i; const p = pts[i];
      ring.setAttribute('cx', sx(p.x)); ring.setAttribute('cy', sy(p.y)); ring.setAttribute('visibility', 'visible');
      tip.innerHTML = p.tip;
      placeTip(host, tip, sx(p.x), sy(p.y));
    };
    const hide = () => { cur = -1; ring.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    const onMove = e => {
      const r = svg.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = -1, bd = 900;
      pts.forEach((p, i) => { const d = (sx(p.x) - x) ** 2 + (sy(p.y) - y) ** 2; if (d < bd) { bd = d; best = i; } });
      if (best >= 0) show(best); else hide();
    };
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerdown', onMove);
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    host._key = e => {
      const k = e.key;
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(k)) {
        e.preventDefault();
        let pos = order.indexOf(cur);
        pos = pos < 0 ? 0 : k === 'ArrowRight' ? Math.min(order.length - 1, pos + 1) : k === 'ArrowLeft' ? Math.max(0, pos - 1) : k === 'Home' ? 0 : order.length - 1;
        show(order[pos]);
      } else if (k === 'Escape') hide();
    };
    host._hide = hide;
  }

  function a11y(host) {
    if (host._a11y) return;
    host._a11y = true;
    host.tabIndex = 0;
    host.setAttribute('role', 'img');
    host.addEventListener('keydown', e => host._key && host._key(e));
    host.addEventListener('blur', () => host._hide && host._hide());
  }

  root.Charts = {
    time(host, opts) { a11y(host); host.setAttribute('aria-label', opts.label || 'Gráfico'); mount(host, opts, drawTime); },
    scatter(host, opts) { a11y(host); host.setAttribute('aria-label', opts.label || 'Gráfico de dispersión'); mount(host, opts, drawScatter); },
  };
})(window);
