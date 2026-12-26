/* Utilidades: fechas (siempre locales, formato DD/MM/AAAA), números en español y estadística básica. */
(function (root) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const U = {};

  // ---------- Fechas ----------
  // Internamente se guardan como 'AAAA-MM-DD' (fecha local, sin hora).
  U.dateToISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  U.todayISO = () => U.dateToISO(new Date());
  U.isoToDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  U.dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  U.fromDayNum = n => { const d = new Date(n * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  U.addDays = (iso, n) => U.fromDayNum(U.dayNum(iso) + n);
  U.diffDays = (a, b) => U.dayNum(b) - U.dayNum(a); // b − a
  U.weekday = iso => (new Date(U.dayNum(iso) * 864e5).getUTCDay() + 6) % 7; // 0 = lunes
  U.fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  U.fmtShort = iso => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };
  U.MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  U.fmtMonth = iso => { const [y, m] = iso.split('-'); return `${U.MONTHS[+m - 1]} ${y.slice(2)}`; };

  /** Acepta DD/MM/AAAA (también con - o .) y AAAA-MM-DD. Devuelve ISO o null. */
  U.parseDMY = s => {
    s = String(s == null ? '' : s).trim();
    let m, y, mo, d;
    if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else return null;
    if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return null;
    const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    if (d > dim) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  };

  // ---------- Fecha y hora (ayunos) ----------
  // Se guardan como 'AAAA-MM-DDTHH:MM' o 'AAAA-MM-DDTHH:MM:SS', en hora local.
  /** Acepta H:MM, HH:MM, HH.MM o 20h30. Devuelve 'HH:MM' o null. */
  U.parseTime = s => {
    const m = String(s == null ? '' : s).trim().match(/^(\d{1,2})[:.h](\d{2})$/);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return `${pad(+m[1])}:${m[2]}`;
  };
  /** Acepta 'DD/MM/AAAA HH:MM' o 'AAAA-MM-DDTHH:MM(:SS)'. Devuelve el formato interno o null. */
  U.parseDT = s => {
    const m = String(s == null ? '' : s).trim().match(/^(\S+?)[ T](\d{1,2}[:.h]\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const d = U.parseDMY(m[1]), t = U.parseTime(m[2]);
    if (!d || !t || (m[3] != null && +m[3] > 59)) return null;
    return `${d}T${t}${m[3] != null ? ':' + m[3] : ''}`;
  };
  U.dtToDate = s => {
    const [d, t] = s.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi, se] = t.split(':').map(Number);
    return new Date(y, mo - 1, da, h, mi, se || 0);
  };
  U.dtMs = s => U.dtToDate(s).getTime();
  U.dateToDT = d => `${U.dateToISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  U.fmtTime = s => s.slice(11, 16);
  U.fmtDT = s => s ? `${U.fmtDate(s.slice(0, 10))} ${U.fmtTime(s)}` : '';
  /** Duración en horas → "16 h 05 min", "45 min". */
  U.fmtDur = h => {
    if (h == null || Number.isNaN(h)) return '—';
    const tot = Math.max(0, Math.floor(h * 60 + 1e-6)), hh = Math.floor(tot / 60), mm = tot % 60;
    if (hh >= 48) return `${Math.floor(hh / 24)} d ${hh % 24} h ${pad(mm)} min`;
    return hh ? `${hh} h ${pad(mm)} min` : `${mm} min`;
  };
  /** Milisegundos → "HH:MM:SS" (las horas pueden pasar de 24). */
  U.fmtClock = ms => {
    const t = Math.max(0, Math.floor(ms / 1000));
    return `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`;
  };

  // ---------- Números ----------
  /** Interpreta "82,5", "82.5", "8.500" (miles) o números. null si vacío, NaN si inválido. */
  U.parseNum = v => {
    if (v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    let s = String(v).trim().replace(/\s/g, '');
    if (s === '') return null;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
  };
  const nfCache = {};
  const nf = (min, max) => nfCache[min + ':' + max] || (nfCache[min + ':' + max] =
    new Intl.NumberFormat('es-UY', { minimumFractionDigits: min, maximumFractionDigits: max }));
  U.fmt = (n, dec = 1) => (n == null || Number.isNaN(n)) ? '—' : nf(0, dec).format(n);
  U.fmtFixed = (n, dec = 1) => (n == null || Number.isNaN(n)) ? '—' : nf(dec, dec).format(n);
  U.signed = (n, dec = 1) => {
    if (n == null || Number.isNaN(n)) return '—';
    const r = Number(n.toFixed(dec));
    return (r > 0 ? '+' : r < 0 ? '−' : '±') + nf(0, dec).format(Math.abs(r));
  };
  /** Valor para poner en un campo de formulario (coma decimal, sin separador de miles). */
  U.toInput = n => n == null ? '' : String(n).replace('.', ',');

  // ---------- Varios ----------
  U.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  U.uid = () => (root.crypto && root.crypto.randomUUID) ? root.crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  U.rng = seed => () => { // mulberry32, determinista
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---------- Estadística ----------
  U.mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  U.linreg = (xs, ys) => {
    const n = xs.length; const mx = U.mean(xs), my = U.mean(ys);
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
    const slope = sxx ? sxy / sxx : 0;
    return { slope, intercept: my - slope * mx };
  };
  U.pearson = (xs, ys) => {
    const n = xs.length; if (n < 3) return null;
    const mx = U.mean(xs), my = U.mean(ys);
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxx += a * a; syy += b * b; sxy += a * b; }
    if (!sxx || !syy) return null;
    return sxy / Math.sqrt(sxx * syy);
  };

  root.U = U;
  if (typeof module !== 'undefined') module.exports = U;
})(typeof window !== 'undefined' ? window : globalThis);
