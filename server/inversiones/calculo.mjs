// Motor cuantitativo: todo número sale de acá, nunca de un LLM. Funciones puras y probadas (ver pruebas/inversiones.mjs).
export const MOTOR_VERSION = 'motor-1.0';

// ─── Indicadores (series del mismo largo que la entrada; null mientras no hay datos) ───
export function sma(x, n) {
  const out = new Array(x.length).fill(null); let s = 0;
  for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
export function ema(x, n) {
  const out = new Array(x.length).fill(null), k = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < x.length; i++) {
    if (x[i] == null) continue;
    if (prev === null) { if (i >= n - 1) { let s = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (x[j] == null) { ok = false; break; } s += x[j]; } if (ok) prev = s / n; } }
    else prev = x[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
/** Media de Wilder (RSI, ATR, ADX). */
function wilder(x, n, desde = 0) {
  const out = new Array(x.length).fill(null); let s = 0, prev = null;
  for (let i = desde; i < x.length; i++) {
    if (prev === null) { s += x[i]; if (i - desde === n - 1) prev = s / n; else continue; }
    else prev = (prev * (n - 1) + x[i]) / n;
    out[i] = prev;
  }
  return out;
}
export function rsi(c, n = 14) {
  const up = [0], dn = [0];
  for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; up.push(Math.max(d, 0)); dn.push(Math.max(-d, 0)); }
  const au = wilder(up, n, 1), ad = wilder(dn, n, 1);
  return c.map((_, i) => au[i] == null ? null : ad[i] === 0 ? 100 : 100 - 100 / (1 + au[i] / ad[i]));
}
export function macd(c, f = 12, s = 26, g = 9) {
  const a = ema(c, f), b = ema(c, s);
  const line = c.map((_, i) => a[i] == null || b[i] == null ? null : a[i] - b[i]);
  const first = line.findIndex(v => v != null);
  const sig = first < 0 ? line.map(() => null) : [...new Array(first).fill(null), ...ema(line.slice(first), g)];
  return { line, signal: sig, hist: line.map((v, i) => v == null || sig[i] == null ? null : v - sig[i]) };
}
const trueRange = (h, l, c) => h.map((_, i) => i === 0 ? h[0] - l[0] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
export const atr = (h, l, c, n = 14) => wilder(trueRange(h, l, c), n);
export function adx(h, l, c, n = 14) {
  const pdm = [0], ndm = [0];
  for (let i = 1; i < h.length; i++) { const u = h[i] - h[i - 1], d = l[i - 1] - l[i]; pdm.push(u > d && u > 0 ? u : 0); ndm.push(d > u && d > 0 ? d : 0); }
  const tr = wilder(trueRange(h, l, c), n, 1), p = wilder(pdm, n, 1), m = wilder(ndm, n, 1);
  const dx = h.map((_, i) => { if (tr[i] == null || !tr[i]) return null; const pdi = 100 * p[i] / tr[i], mdi = 100 * m[i] / tr[i]; return pdi + mdi === 0 ? 0 : 100 * Math.abs(pdi - mdi) / (pdi + mdi); });
  const first = dx.findIndex(v => v != null);
  return first < 0 ? dx : [...new Array(first).fill(null), ...wilder(dx.slice(first), n)];
}
export function bollinger(c, n = 20, k = 2) {
  const m = sma(c, n);
  const sd = c.map((_, i) => { if (m[i] == null) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (c[j] - m[i]) ** 2; return Math.sqrt(s / n); });
  return { mid: m, up: m.map((v, i) => v == null ? null : v + k * sd[i]), lo: m.map((v, i) => v == null ? null : v - k * sd[i]), ancho: m.map((v, i) => v == null || !v ? null : (2 * k * sd[i]) / v) };
}
export function obv(c, v) { let s = 0; return c.map((x, i) => (i === 0 ? 0 : (s += x > c[i - 1] ? v[i] : x < c[i - 1] ? -v[i] : 0))); }
export const roc = (c, n) => c.map((x, i) => i < n ? null : x / c[i - n] - 1);
export function estocastico(h, l, c, n = 14, d = 3) {
  const k = c.map((x, i) => { if (i < n - 1) return null; let hh = -Infinity, ll = Infinity; for (let j = i - n + 1; j <= i; j++) { hh = Math.max(hh, h[j]); ll = Math.min(ll, l[j]); } return hh === ll ? 50 : 100 * (x - ll) / (hh - ll); });
  const first = k.findIndex(v => v != null);
  return { k, d: [...new Array(Math.max(first, 0)).fill(null), ...sma(k.slice(Math.max(first, 0)), d)] };
}
/** Pendiente relativa de una serie en n barras. */
const pend = (x, i, n) => x[i] == null || x[i - n] == null ? 0 : x[i] / x[i - n] - 1;
/** Volatilidad anualizada de retornos diarios en n barras. */
export function volatilidad(c, n = 60, anual = 252) {
  const r = []; for (let i = Math.max(1, c.length - n); i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  if (r.length < 5) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1) * anual);
}

/** Soportes y resistencias por máximos y mínimos de giro, agrupados si están a menos de 1,5 %. */
export function niveles(b, ventana = 5, mirar = 250) {
  const desde = Math.max(ventana, b.length - mirar), puntos = [];
  for (let i = desde; i < b.length - ventana; i++) {
    let alto = true, bajo = true;
    for (let j = i - ventana; j <= i + ventana; j++) { if (b[j].h > b[i].h) alto = false; if (b[j].l < b[i].l) bajo = false; }
    if (alto) puntos.push(b[i].h); if (bajo) puntos.push(b[i].l);
  }
  const grupos = [];
  for (const p of puntos.sort((x, y) => x - y)) { const g = grupos.at(-1); if (g && p / g.m - 1 < 0.015) { g.n++; g.s += p; g.m = g.s / g.n; } else grupos.push({ m: p, s: p, n: 1 }); }
  const precio = b.at(-1).c;
  const lv = grupos.map(g => ({ precio: +g.m.toPrecision(6), toques: g.n }));
  return { soportes: lv.filter(x => x.precio < precio).sort((x, y) => y.precio - x.precio).slice(0, 3), resistencias: lv.filter(x => x.precio > precio).sort((x, y) => x.precio - y.precio).slice(0, 3) };
}

/** Calcula todas las series de una vez: el puntaje de cualquier día sale de acá (sirve para la prueba histórica). */
export function series(b) {
  const o = b.map(x => x.o), h = b.map(x => x.h), l = b.map(x => x.l), c = b.map(x => x.c), v = b.map(x => x.v);
  return { o, h, l, c, v, e20: ema(c, 20), e50: ema(c, 50), e200: ema(c, 200), s50: sma(c, 50), s200: sma(c, 200), rsi: rsi(c), macd: macd(c), atr: atr(h, l, c), adx: adx(h, l, c), bb: bollinger(c), obv: obv(c, v), roc63: roc(c, 63), roc20: roc(c, 20), st: estocastico(h, l, c), vm20: sma(v, 20), max20: c.map((_, i) => i < 21 ? null : Math.max(...h.slice(i - 21, i))), min20: c.map((_, i) => i < 21 ? null : Math.min(...l.slice(i - 21, i))) };
}

/**
 * Puntaje técnico (-100 a +100) del día i, con la evidencia que lo explica.
 * sem: series semanales (opcional) para alinear temporalidades.
 */
export function tecnicoEn(s, i, sem = null) {
  const c = s.c[i], ev = [], add = (pts, campo, txt) => { ev.push({ pts: Math.round(pts), campo, txt }); return pts; };
  if (s.e200[i] == null) return { score: 0, regimen: 'sin_dato', evidencia: [{ pts: 0, campo: 'barras', txt: 'Menos de 200 velas: no hay tendencia de largo plazo' }] };
  const adxv = s.adx[i] ?? 0, fuerza = adxv < 18 ? 0.6 : adxv > 25 ? 1 : 0.8;
  let t = 0;
  t += add((c > s.e200[i] ? 10 : -10) * fuerza, 'ema200', c > s.e200[i] ? 'Precio sobre la EMA 200' : 'Precio bajo la EMA 200');
  t += add((s.e50[i] > s.e200[i] ? 10 : -10) * fuerza, 'ema50_200', s.e50[i] > s.e200[i] ? 'EMA 50 sobre EMA 200 (tendencia de fondo alcista)' : 'EMA 50 bajo EMA 200 (tendencia de fondo bajista)');
  t += add((s.e20[i] > s.e50[i] ? 5 : -5) * fuerza, 'ema20_50', s.e20[i] > s.e50[i] ? 'EMA 20 sobre EMA 50' : 'EMA 20 bajo EMA 50');
  const p50 = pend(s.e50, i, 10);
  t += add(Math.max(-5, Math.min(5, p50 * 250)) * fuerza, 'pendiente_ema50', `Pendiente de la EMA 50 en 10 velas: ${(p50 * 100).toFixed(1)} %`);
  if (s.s50[i - 1] != null && s.s200[i - 1] != null) {
    if (s.s50[i - 1] <= s.s200[i - 1] && s.s50[i] > s.s200[i]) ev.push({ pts: 0, campo: 'cruce', txt: 'Cruce dorado hoy (SMA 50 cruza arriba de SMA 200)' });
    if (s.s50[i - 1] >= s.s200[i - 1] && s.s50[i] < s.s200[i]) ev.push({ pts: 0, campo: 'cruce', txt: 'Cruce de la muerte hoy (SMA 50 cruza abajo de SMA 200)' });
  }
  let semanal = null;
  if (sem) {
    const j = sem.c.length - 1, ok = sem.e20[j] != null;
    semanal = !ok ? 'sin_dato' : sem.c[j] > sem.e20[j] && pend(sem.e20, j, 4) > 0 ? 'alcista' : sem.c[j] < sem.e20[j] && pend(sem.e20, j, 4) < 0 ? 'bajista' : 'lateral';
    if (ok) t += add(semanal === 'alcista' ? 10 : semanal === 'bajista' ? -10 : 0, 'semanal', `Semanal ${semanal} (precio vs EMA 20 semanal)`);
  }
  const r = s.rsi[i], tendUp = c > s.e200[i] && s.e50[i] > s.e200[i];
  if (r != null) {
    if (r > 75) t += add(-5, 'rsi', `RSI ${r.toFixed(0)}: sobrecompra, entrada cara`);
    else if (r >= 50) t += add(10, 'rsi', `RSI ${r.toFixed(0)}: impulso a favor`);
    else if (r < 30 && tendUp) t += add(5, 'rsi', `RSI ${r.toFixed(0)}: sobreventa dentro de tendencia alcista (posible retroceso para comprar)`);
    else if (r < 30) t += add(-10, 'rsi', `RSI ${r.toFixed(0)}: sobreventa en tendencia bajista (no atrapar el cuchillo)`);
    else t += add(-5, 'rsi', `RSI ${r.toFixed(0)}: impulso flojo`);
  }
  const hi = s.macd.hist[i], hp = s.macd.hist[i - 1];
  if (hi != null && hp != null) t += add(hi > 0 ? (hi > hp ? 10 : 5) : (hi < hp ? -10 : -5), 'macd', `MACD ${hi > 0 ? 'positivo' : 'negativo'} y ${hi > hp ? 'subiendo' : 'bajando'}`);
  if (s.roc63[i] != null) t += add(Math.max(-10, Math.min(10, s.roc63[i] * 40)), 'roc63', `Variación en 3 meses: ${(s.roc63[i] * 100).toFixed(1)} %`);
  const vr = s.vm20[i] ? s.v[i] / s.vm20[i] : null;
  if (s.max20[i] != null && c > s.max20[i]) t += add(vr != null && vr > 1.5 ? 10 : 4, 'ruptura', `Rompe el máximo de 20 velas${vr != null && vr > 1.5 ? ` con volumen ${vr.toFixed(1)} veces el promedio` : ' sin volumen que la confirme'}`);
  if (s.min20[i] != null && c < s.min20[i]) t += add(vr != null && vr > 1.5 ? -10 : -4, 'ruptura', `Pierde el mínimo de 20 velas${vr != null && vr > 1.5 ? ' con volumen alto' : ''}`);
  const ob = pend(s.obv.map(x => x + 1e12), i, 20); // corrido para que no divida por cero
  if (s.v[i] > 0) t += add(ob > 0 ? 5 : -5, 'obv', `Volumen acumulado (OBV) ${ob > 0 ? 'en suba' : 'en baja'} en 20 velas`);
  const anchos = s.bb.ancho.slice(Math.max(0, i - 120), i + 1).filter(x => x != null);
  if (anchos.length > 60 && s.bb.ancho[i] <= Math.min(...anchos) * 1.1) ev.push({ pts: 0, campo: 'bollinger', txt: 'Bandas de Bollinger muy angostas: se viene un movimiento fuerte (dirección sin confirmar)' });
  const regimen = adxv < 18 ? 'lateral' : tendUp ? 'alcista' : c < s.e200[i] && s.e50[i] < s.e200[i] ? 'bajista' : 'lateral';
  return { score: Math.max(-100, Math.min(100, Math.round(t))), regimen, semanal, adx: adxv, rsi: r, evidencia: ev };
}

/** Puntaje fundamental (-100 a +100) con calidad y valuación por separado. */
export function fundamental(f, tipo) {
  if (tipo === 'cripto' || tipo === 'indice' || tipo === 'etf') return { score: null, falta: ['fundamentales (no aplica a ' + tipo + ')'], evidencia: [] };
  if (!f || f.error) return { score: null, falta: ['fundamentales'], evidencia: [] };
  const ev = [], falta = [];
  const q = (v, campo, fn) => { if (v == null) { falta.push(campo); return 0; } const [p, txt] = fn(v); ev.push({ pts: p, campo, txt }); return p; };
  const pc = v => (v * 100).toFixed(1) + ' %';
  let cal = 0, val = 0;
  cal += q(f.roe, 'roe', v => [v > 0.2 ? 20 : v > 0.12 ? 10 : v > 0.05 ? 0 : -15, `ROE ${pc(v)}`]);
  cal += q(f.margen, 'margen', v => [v > 0.2 ? 15 : v > 0.08 ? 5 : v > 0 ? -5 : -20, `Margen neto ${pc(v)}`]);
  cal += q(f.deuda_patrimonio, 'deuda_patrimonio', v => [v < 50 ? 10 : v < 120 ? 0 : v < 250 ? -10 : -20, `Deuda / patrimonio ${v.toFixed(0)} %`]);
  cal += q(f.crec_ingresos, 'crec_ingresos', v => [v > 0.15 ? 15 : v > 0.03 ? 5 : v > -0.05 ? -5 : -15, `Ingresos ${v >= 0 ? '+' : ''}${pc(v)} interanual`]);
  val += q(f.pe, 'pe', v => [v <= 0 ? -15 : v < 12 ? 20 : v < 20 ? 10 : v < 35 ? -5 : -20, `P/E ${v.toFixed(1)}`]);
  val += q(f.ev_ebitda, 'ev_ebitda', v => [v <= 0 ? -10 : v < 8 ? 15 : v < 15 ? 5 : v < 25 ? -5 : -15, `EV/EBITDA ${v.toFixed(1)}`]);
  if (f.fcf != null && f.cap) { const y = f.fcf / f.cap; val += q(y, 'fcf_yield', v => [v > 0.06 ? 15 : v > 0.03 ? 5 : v > 0 ? 0 : -15, `Rendimiento del flujo de caja libre ${pc(v)}`]); }
  else falta.push('fcf_yield');
  const calidad = Math.max(-100, Math.min(100, Math.round(cal * 100 / 60))), valuacion = Math.max(-100, Math.min(100, Math.round(val * 100 / 50)));
  if (tipo === 'accion_ar') falta.push('balances ajustados por inflación (Yahoo no lo garantiza)');
  if (ev.length < 3) return { score: null, calidad, valuacion, falta, evidencia: ev };
  return { score: Math.round(calidad * 0.5 + valuacion * 0.5), calidad, valuacion, falta, evidencia: ev };
}

/** Régimen macro por clase de activo (-100 a +100) a partir de los datos ya traídos. */
export function regimenMacro(m) {
  const ev = { ar: [], global: [] }, add = (k, pts, txt) => { ev[k].push({ pts, txt }); return pts; };
  let g = 0, ar = 0;
  if (m.vix != null) g += add('global', m.vix < 16 ? 25 : m.vix < 22 ? 5 : m.vix < 30 ? -20 : -40, `VIX ${m.vix.toFixed(1)}`);
  if (m.spx_sobre_200 != null) g += add('global', m.spx_sobre_200 ? 25 : -25, `S&P 500 ${m.spx_sobre_200 ? 'sobre' : 'bajo'} su EMA 200`);
  if (m.tnx_tendencia != null) g += add('global', m.tnx_tendencia > 0.03 ? -15 : m.tnx_tendencia < -0.03 ? 10 : 0, `Tasa a 10 años de EE. UU. ${m.tnx_tendencia >= 0 ? 'sube' : 'baja'} ${(Math.abs(m.tnx_tendencia) * 100).toFixed(1)} % en 1 mes`);
  if (m.dxy_tendencia != null) g += add('global', m.dxy_tendencia > 0.02 ? -10 : m.dxy_tendencia < -0.02 ? 10 : 0, `Dólar global (DXY) ${m.dxy_tendencia >= 0 ? '+' : ''}${(m.dxy_tendencia * 100).toFixed(1)} % en 1 mes`);
  if (m.riesgo_pais != null) ar += add('ar', m.riesgo_pais < 600 ? 20 : m.riesgo_pais < 900 ? 5 : m.riesgo_pais < 1300 ? -15 : -35, `Riesgo país ${m.riesgo_pais}`);
  if (m.riesgo_pais_30d != null) ar += add('ar', m.riesgo_pais_30d < -0.05 ? 20 : m.riesgo_pais_30d > 0.08 ? -25 : 0, `Riesgo país ${m.riesgo_pais_30d >= 0 ? '+' : ''}${(m.riesgo_pais_30d * 100).toFixed(0)} % en 30 días`);
  if (m.brecha != null) ar += add('ar', m.brecha < 0.1 ? 15 : m.brecha < 0.3 ? 0 : -25, `Brecha CCL vs. oficial ${(m.brecha * 100).toFixed(0)} %`);
  if (m.inflacion_tendencia != null) ar += add('ar', m.inflacion_tendencia < -0.2 ? 10 : m.inflacion_tendencia > 0.3 ? -15 : 0, `Inflación mensual ${m.inflacion_tendencia <= 0 ? 'bajando' : 'subiendo'} (${m.inflacion_ultima ?? '?'} % el último mes)`);
  if (m.reservas_tendencia != null) ar += add('ar', m.reservas_tendencia > 0.02 ? 10 : m.reservas_tendencia < -0.03 ? -15 : 0, `Reservas ${m.reservas_tendencia >= 0 ? '+' : ''}${(m.reservas_tendencia * 100).toFixed(1)} % en el período`);
  const cl = v => Math.max(-100, Math.min(100, Math.round(v)));
  const G = ev.global.length ? cl(g * 100 / 75) : null, A = ev.ar.length ? cl(ar * 100 / 85) : null;
  const nombre = v => v == null ? 'sin_dato' : v >= 20 ? 'risk-on' : v <= -20 ? 'risk-off' : 'neutral';
  const mix = (a, b, wa) => a == null ? b : b == null ? a : Math.round(a * wa + b * (1 - wa));
  return {
    global: { score: G, regimen: nombre(G), evidencia: ev.global },
    argentina: { score: A, regimen: nombre(A), evidencia: ev.ar },
    por_tipo: { accion_ar: mix(A, G, 0.7), cedear: mix(G, A, 0.8), accion_us: G, etf: G, cripto: G, indice: G },
  };
}

/** Riesgo y valuación relativa (-100 a +100): volatilidad, caída desde el máximo y lugar respecto del objetivo de analistas. */
export function riesgoRelativo(b, f, regimen) {
  const c = b.map(x => x.c), vol = volatilidad(c, 60), ev = [];
  let s = 0;
  if (vol != null) { const p = vol < 0.25 ? 20 : vol < 0.45 ? 0 : vol < 0.7 ? -20 : -35; s += p; ev.push({ pts: p, txt: `Volatilidad anualizada ${(vol * 100).toFixed(0)} %` }); }
  const max = Math.max(...c.slice(-252)), dd = c.at(-1) / max - 1;
  const p = dd > -0.1 ? 10 : dd > -0.3 ? 0 : regimen === 'bajista' ? -25 : 5;
  s += p; ev.push({ pts: p, txt: `A ${(dd * 100).toFixed(0)} % del máximo de 1 año` });
  if (f?.objetivo_analistas && f.n_analistas >= 3) { const up = f.objetivo_analistas / c.at(-1) - 1; const q = up > 0.2 ? 15 : up > 0.05 ? 5 : up > -0.05 ? -5 : -15; s += q; ev.push({ pts: q, txt: `Objetivo promedio de ${f.n_analistas} analistas: ${up >= 0 ? '+' : ''}${(up * 100).toFixed(0)} % (dato de terceros, no garantía)` }); }
  return { score: Math.max(-100, Math.min(100, Math.round(s * 100 / 45))), vol, caida_max: dd, evidencia: ev };
}

// ─── Decisión ───
export const PESOS_DEFAULT = {
  // Sentimiento en 0 hasta conectar un proveedor de noticias con puntaje (ver plan): así no resta convicción a todo.
  swing: { t: 0.55, f: 0.1, m: 0.15, s: 0, r: 0.2 },
  medio: { t: 0.35, f: 0.3, m: 0.15, s: 0, r: 0.2 },
  largo: { t: 0.15, f: 0.5, m: 0.15, s: 0, r: 0.2 },
};
/** Combina los componentes; los que faltan no cuentan y bajan la convicción. */
export function combinar(comp, pesos) {
  let suma = 0, w = 0; const falta = [];
  for (const [k, nombre] of [['t', 'técnico'], ['f', 'fundamental'], ['m', 'macro'], ['s', 'sentimiento'], ['r', 'riesgo']]) {
    if (comp[k] == null) { if (pesos[k] > 0) falta.push(nombre); continue; }
    suma += comp[k] * pesos[k]; w += pesos[k];
  }
  return { score: w ? Math.round(suma / w) : 0, cobertura: w, falta };
}

/**
 * Acción con histéresis: entrar cuesta más que quedarse (umbral de salida 10 puntos más bajo)
 * y la señal no cambia antes de `min_dias` salvo que toque el stop.
 */
export const RUEDAS_MINIMAS = 120;
export function decidir({ score, tenencia, previa, cfg, bloqueo, stopTocado, sobrepeso, ruedas, ahora = Date.now() }) {
  if (ruedas < RUEDAS_MINIMAS && !stopTocado) return { accion: tenencia ? 'MANTENER' : 'EVITAR', razones: [`Sólo ${ruedas} ruedas de historia (hacen falta ${RUEDAS_MINIMAS}): todavía no hay señal`] };
  const ent = cfg.umbral_compra, sal = ent - cfg.histeresis;
  const antes = previa?.accion, alcista = antes === 'COMPRAR' || antes === 'ACUMULAR';
  let a;
  if (tenencia) {
    if (stopTocado) a = 'VENDER';
    else if (score >= (alcista ? sal : ent) && !sobrepeso) a = 'ACUMULAR';
    else if (score >= cfg.umbral_reducir) a = 'MANTENER';
    else if (score >= cfg.umbral_vender) a = 'REDUCIR';
    else a = 'VENDER';
  } else a = score >= (alcista ? sal : ent) ? 'COMPRAR' : 'EVITAR';
  const razones = [];
  if (bloqueo && (a === 'COMPRAR' || a === 'ACUMULAR')) { razones.push(bloqueo); a = tenencia ? 'MANTENER' : 'EVITAR'; }
  const mismoEstado = previa && (['COMPRAR', 'EVITAR'].includes(previa.accion) === !tenencia); // comprar o vender cambia el estado: no hay que esperar
  if (mismoEstado && previa.accion !== a && !stopTocado && ahora - (previa.desde || 0) < cfg.min_dias_cambio * 86400000) {
    razones.push(`La señal anterior (${previa.accion}) tiene menos de ${cfg.min_dias_cambio} días: no se cambia por ruido`);
    a = previa.accion;
  }
  return { accion: a, razones };
}

/** Convicción 0-100 y por qué no es más alta. */
export function conviccion({ score, faltan, tec, fund, regimen, stale, evento }) {
  let c = Math.min(90, Math.abs(score) * 1.2 + 10); const porque = [];
  for (const f of faltan) { c -= 10; porque.push(`Falta ${f}`); }
  if (tec != null && fund != null && Math.sign(tec) !== Math.sign(fund) && Math.abs(tec) > 15 && Math.abs(fund) > 15) { c -= 15; porque.push('Técnico y fundamental no coinciden'); }
  if (regimen === 'lateral') { c -= 10; porque.push('Mercado lateral: las tendencias fallan más'); }
  if (stale) { c -= 30; porque.push('Dato desactualizado'); }
  if (evento) { c -= 10; porque.push(evento); }
  if (!porque.length) porque.push('Ningún modelo ve el futuro: siempre hay margen de error');
  return { valor: Math.max(0, Math.min(100, Math.round(c))), porque };
}

/** Entrada, stop (ATR o estructura, lo que esté más cerca sin pasar 3 ATR) y objetivos escalonados. */
export function plan(precio, atrv, nv) {
  const sop = nv.soportes[0]?.precio, res = nv.resistencias[0]?.precio;
  let stop = precio - 2 * atrv;
  if (sop && sop < precio && sop - 0.25 * atrv > precio - 3 * atrv) stop = Math.max(stop, sop - 0.25 * atrv);
  stop = Math.min(stop, precio - atrv);
  const r = precio - stop;
  const objetivos = [precio + 1.5 * r, precio + 3 * r];
  if (res && res > precio + 0.5 * r && res < objetivos[1] && Math.abs(res / objetivos[0] - 1) > 0.01) objetivos.push(res);
  objetivos.sort((x, y) => x - y);
  const fx = v => +v.toPrecision(6);
  return { entrada: [fx(precio - 0.5 * atrv), fx(precio)], stop: fx(stop), objetivos: objetivos.map(fx), riesgo_pct: r / precio, metodo: sop && stop > precio - 2 * atrv ? 'soporte' : 'ATR' };
}

/** Tamaño = capital × riesgo por operación / distancia al stop, recortado por topes. Montos en USD. */
export function tamano({ capitalUsd, cfg, precioUsd, stopUsd, tipo, volumenDiarioUsd, defensivo, evento }) {
  const dist = precioUsd - stopUsd;
  if (!(dist > 0) || !(capitalUsd > 0)) return { usd: 0, unidades: 0, recortes: ['Sin capital cargado o stop inválido'] };
  const riesgo = capitalUsd * cfg.riesgo_operacion;
  let usd = riesgo / dist * precioUsd; const recortes = [];
  const tope = capitalUsd * (tipo === 'cripto' ? cfg.max_cripto_activo : cfg.max_por_activo);
  if (usd > tope) { usd = tope; recortes.push(`Tope por activo ${(tope / capitalUsd * 100).toFixed(0)} % del capital`); }
  if (volumenDiarioUsd > 0 && usd > volumenDiarioUsd * 0.02) { usd = volumenDiarioUsd * 0.02; recortes.push('Liquidez: no más del 2 % del volumen diario'); }
  if (defensivo) { usd /= 2; recortes.push('Modo defensivo: tamaño a la mitad'); }
  if (evento) { usd /= 2; recortes.push('Evento cercano: tamaño a la mitad'); }
  return { usd: Math.round(usd), unidades: +(usd / precioUsd).toFixed(4), riesgo_usd: Math.round(usd / precioUsd * dist), recortes };
}

/** Escenarios por la historia del propio activo: percentiles de retornos a h días. Las probabilidades se inclinan con el puntaje. */
export function escenarios(c, h, score) {
  const r = []; for (let i = Math.max(0, c.length - 756); i + h < c.length; i++) r.push(c[i + h] / c[i] - 1);
  if (r.length < 60) return null;
  r.sort((a, b) => a - b);
  const p = q => r[Math.floor(q * (r.length - 1))];
  const alc = Math.max(10, Math.min(45, Math.round(25 + score * 0.15))), baj = Math.max(10, Math.min(45, Math.round(25 - score * 0.15)));
  return { dias: h, alcista: { prob: alc, ret: p(0.8) }, base: { prob: 100 - alc - baj, ret: p(0.5) }, bajista: { prob: baj, ret: p(0.2) }, esperado: (alc * p(0.8) + (100 - alc - baj) * p(0.5) + baj * p(0.2)) / 100, metodo: `Percentiles 20/50/80 de los retornos a ${h} días de los últimos 3 años; probabilidades inclinadas por el puntaje. Es estadística, no una predicción.` };
}

// ─── Prueba histórica de la regla técnica, con costos ───
export function pruebaHistorica(b, cfg, costoLado) {
  const s = series(b), n = b.length, ent = cfg.umbral_compra, sal = ent - cfg.histeresis;
  let dentro = false, entrada = 0, stop = 0, cap = 1, max = 1, dd = 0, dias = 0;
  const trades = [], diarios = [];
  for (let i = 201; i < n - 1; i++) {
    const prev = cap;
    if (dentro) {
      const salidaStop = b[i].l <= stop;
      const r = salidaStop ? Math.min(b[i].o, stop) / b[i - 1].c : b[i].c / b[i - 1].c;
      cap *= r; dias++;
      if (salidaStop) { cap *= 1 - costoLado; trades.push(Math.min(b[i].o, stop) / entrada - 1 - 2 * costoLado); dentro = false; }
      else stop = Math.max(stop, b[i].c - 2 * s.atr[i]);
    }
    const sc = tecnicoEn(s, i).score;
    if (!dentro && sc >= ent) { dentro = true; entrada = b[i + 1].o; stop = entrada - 2 * s.atr[i]; cap *= (1 - costoLado) * b[i + 1].c / b[i + 1].o; i++; dias++; }
    else if (dentro && sc < sal) { cap *= b[i + 1].o / b[i].c * (1 - costoLado); trades.push(b[i + 1].o / entrada - 1 - 2 * costoLado); dentro = false; i++; }
    max = Math.max(max, cap); dd = Math.min(dd, cap / max - 1); diarios.push(cap / prev - 1);
  }
  if (dentro) trades.push(b[n - 1].c / entrada - 1 - costoLado);
  const anios = (b[n - 1].t - b[201].t) / (365.25 * 86400);
  const bh = b[n - 1].c / b[201].c;
  let mbh = 1, ddbh = 0; for (let i = 201; i < n; i++) { mbh = Math.max(mbh, b[i].c / b[201].c); ddbh = Math.min(ddbh, b[i].c / b[201].c / mbh - 1); }
  const m = diarios.reduce((a, x) => a + x, 0) / (diarios.length || 1), sd = Math.sqrt(diarios.reduce((a, x) => a + (x - m) ** 2, 0) / (diarios.length || 1));
  const gan = trades.filter(x => x > 0), per = trades.filter(x => x <= 0);
  return {
    desde: b[201].t * 1000, hasta: b[n - 1].t * 1000, anios: +anios.toFixed(1),
    retorno: cap - 1, cagr: anios > 0 ? cap ** (1 / anios) - 1 : null, max_caida: dd,
    comprar_y_mantener: bh - 1, cagr_cym: anios > 0 ? bh ** (1 / anios) - 1 : null, max_caida_cym: ddbh,
    operaciones: trades.length, aciertos: trades.length ? gan.length / trades.length : null,
    factor_ganancia: per.length ? gan.reduce((a, x) => a + x, 0) / Math.abs(per.reduce((a, x) => a + x, 0) || 1e-9) : null,
    exposicion: dias / Math.max(1, n - 202), sharpe: sd ? m / sd * Math.sqrt(252) : null, costo_por_lado: costoLado,
  };
}
/** Misma regla en dos tramos (60 % / 40 %): si el segundo se derrumba, la regla no es estable. */
export function pruebaEnTramos(b, cfg, costo) {
  if (b.length < 600) return null;
  const corte = Math.floor(b.length * 0.6);
  return { dentro_muestra: pruebaHistorica(b.slice(0, corte), cfg, costo), fuera_muestra: pruebaHistorica(b.slice(corte - 201), cfg, costo) };
}

// ─── Cartera y rebalanceo ───
export function retornos(c) { const r = []; for (let i = 1; i < c.length; i++) r.push(c[i] / c[i - 1] - 1); return r; }
export function correlacion(a, b) {
  const n = Math.min(a.length, b.length); if (n < 30) return null;
  const x = a.slice(-n), y = b.slice(-n), mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : null;
}
/** Alinea dos series de velas por fecha (día) y devuelve sus retornos diarios en común. */
export function retornosAlineados(ba, bb, dias = 120) {
  const d = t => Math.floor(t / 86400), mb = new Map(bb.map(x => [d(x.t), x.c]));
  const comunes = ba.filter(x => mb.has(d(x.t))).slice(-(dias + 1));
  return [retornos(comunes.map(x => x.c)), retornos(comunes.map(x => mb.get(d(x.t))))];
}

/** Costo de ida y vuelta de vender A y comprar B, como fracción del monto. */
export function costos(cfg, a, b) {
  const lado = x => cfg.comision + cfg.derechos + (x.tipo === 'cripto' ? cfg.spread_cripto : cfg.spread) + cfg.slippage;
  const fx = a.moneda !== b.moneda ? cfg.costo_cambio : 0;
  const imp = a.ganancia_pct > 0 ? a.ganancia_pct * cfg.impuesto_ganancia : 0;
  return { venta: lado(a), compra: lado(b), cambio: fx, impuesto: imp, rotacion: cfg.penalizacion_rotacion, total: lado(a) + lado(b) + fx + imp + cfg.penalizacion_rotacion };
}

/** Para cada par (vender A → comprar B): edge neto = retorno esperado ajustado por riesgo de B − A − costos. */
export function evaluarPar(a, b, cfg, corrB) {
  const ajust = x => x.esperado == null ? null : x.esperado / Math.max(0.05, x.vol_h || 0.2);
  const ea = ajust(a), eb = ajust(b);
  const k = costos(cfg, a, b);
  const bruto = (b.esperado ?? 0) - (a.esperado ?? 0);
  const edge = bruto - k.total;
  const dconv = (b.conviccion ?? 0) - (a.conviccion ?? 0);
  let veredicto = 'DESCARTAR', condicion = '';
  if (ea == null || eb == null) condicion = 'Faltan escenarios para comparar';
  else if (edge > cfg.umbral_edge && dconv >= 15 && !b.evento) veredicto = 'EJECUTAR';
  else if (edge > 0) { veredicto = 'ESPERAR'; condicion = b.evento ? `Esperar a que pase: ${b.evento}` : edge <= cfg.umbral_edge ? `El edge neto (${(edge * 100).toFixed(1)} %) no supera el umbral de ${(cfg.umbral_edge * 100).toFixed(1)} %: revisar si ${b.simbolo} cierra sobre ${b.entrada_max}` : `La convicción de ${b.simbolo} tiene que superar a la de ${a.simbolo} por 15 puntos`; }
  return { vender: a.simbolo, comprar: b.simbolo, edge_bruto: bruto, costos: k, edge_neto: edge, ajustado_a: ea, ajustado_b: eb, delta_conviccion: dconv, correlacion_b_cartera: corrB, veredicto, condicion };
}

/** Crítica por reglas (si no hay IA conectada, o como base para la IA). */
export function criticaReglas(par, a, b) {
  const obj = [], sesgos = [], pc = x => (x * 100).toFixed(1).replace('.', ',') + ' %';
  if (a.regimen === 'alcista') obj.push(`${a.simbolo} sigue en tendencia alcista: venderlo corta una tendencia que funciona.`);
  if (par.costos.total > Math.abs(par.edge_bruto) * 0.5) obj.push(`Los costos (${pc(par.costos.total)}) se comen más de la mitad de la ventaja esperada.`);
  if (b.conviccion < 60) obj.push(`La convicción en ${b.simbolo} es ${b.conviccion}/100: no alcanza para justificar una rotación.`);
  if (par.correlacion_b_cartera != null && par.correlacion_b_cartera > 0.7) obj.push(`${b.simbolo} se mueve parecido a lo que ya tienen (correlación ${par.correlacion_b_cartera.toFixed(2).replace('.', ',')}): diversifica poco.`);
  if (a.ganancia_pct < -0.1) sesgos.push({ sesgo: 'efecto disposición / anclaje', txt: `${a.simbolo} está en pérdida (${pc(a.ganancia_pct)}). Ni aferrarse ni vender por bronca: lo que importa es qué rinde mejor desde hoy.` });
  if (a.ganancia_pct > 0.3) sesgos.push({ sesgo: 'efecto disposición', txt: `${a.simbolo} gana ${pc(a.ganancia_pct)}: cuidado con vender lo que anda bien sólo para "asegurar".` });
  if (b.roc20 > 0.15) sesgos.push({ sesgo: 'recencia / FOMO', txt: `${b.simbolo} subió ${pc(b.roc20)} en un mes: comprar después de una suba fuerte es más caro y más riesgoso.` });
  if (!sesgos.length) sesgos.push({ sesgo: 'confirmación', txt: 'Buscar datos que contradigan la idea antes de ejecutarla.' });
  const premortem = `Es dentro de 3 meses y salió mal: ${b.simbolo} tocó el stop (${b.riesgo_pct != null ? '−' + pc(b.riesgo_pct) : 'sin stop'}) mientras ${a.simbolo} ${a.regimen === 'alcista' ? 'siguió subiendo' : 'rebotó'}, y además pagaron ${pc(par.costos.total)} de costos.`;
  const condiciones = [];
  if (par.veredicto !== 'EJECUTAR') {
    if (par.condicion) condiciones.push(par.condicion);
    if (par.edge_neto <= 0) condiciones.push('Que el edge neto pase a positivo');
    if (par.delta_conviccion < 15 && !/convicción/.test(par.condicion || '')) condiciones.push(`Que la convicción de ${b.simbolo} supere a la de ${a.simbolo} por 15 puntos o más`);
    if (b.evento) condiciones.push('Que pase el evento cercano');
  } else condiciones.push('Ejecutar escalonado: mitad ahora y mitad si confirma sobre la zona de entrada');
  const defensa = obj.shift() || `No hacer nada es gratis: cada rotación cuesta ${pc(par.costos.total)} seguro contra una ventaja que es sólo probable.`;
  return { motor: 'reglas', defensa_no_cambiar: defensa, objeciones: obj, sesgos, faltan: [...new Set([...(a.falta || []), ...(b.falta || [])])], premortem, alternativas: ['Financiar sólo una parte', 'Escalonar la entrada en 2 o 3 compras', 'Esperar el cierre de la vela diaria', 'Usar liquidez o caución en lugar de vender'], condiciones_para_aprobar: condiciones, veredicto: par.veredicto };
}

// ─── Resultado general de la cartera y plan de hoy (todo calculado en código) ───
const r2 = x => Math.round(x * 100) / 100;
const fmtPct = (x, d = 1) => (x * 100).toFixed(d).replace('.', ',') + ' %';
const fmtUsd = x => 'US$ ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: Math.abs(x) < 10 ? 2 : 0 }).format(x);

/** Cuánto llevan ganado o perdido en total, y cuánto se movió hoy. Sólo cuenta posiciones con costo conocido. */
export function resultadoGeneral(filas, liquidez = 0) {
  const c = filas.filter(f => f.usd != null && f.ganancia_usd != null);
  const valor = c.reduce((s, f) => s + f.usd, 0), costo = c.reduce((s, f) => s + (f.usd - f.ganancia_usd), 0);
  const res = valor - costo, hoyUsd = c.reduce((s, f) => s + (f.d1 != null && Number.isFinite(f.d1) ? f.usd - f.usd / (1 + f.d1) : 0), 0);
  const pct = costo > 0 ? res / costo : null;
  const orden = [...c].sort((a, b) => b.ganancia_usd - a.ganancia_usd);
  return {
    invertido_usd: r2(costo), valor_posiciones_usd: r2(valor), liquidez_usd: r2(liquidez), total_usd: r2(valor + liquidez),
    resultado_usd: r2(res), resultado_pct: pct, estado: pct == null ? 'sin_dato' : Math.abs(pct) < 0.0005 ? 'parejo' : res > 0 ? 'ganancia' : 'perdida',
    hoy_usd: r2(hoyUsd), hoy_pct: valor - hoyUsd > 0 ? hoyUsd / (valor - hoyUsd) : null,
    mejor: orden[0] ? { simbolo: orden[0].simbolo, usd: r2(orden[0].ganancia_usd) } : null, peor: orden.at(-1) ? { simbolo: orden.at(-1).simbolo, usd: r2(orden.at(-1).ganancia_usd) } : null,
    ganan: c.filter(f => f.ganancia_usd > 0).length, pierden: c.filter(f => f.ganancia_usd < 0).length,
    por_posicion: orden.map(f => ({ simbolo: f.simbolo, usd: r2(f.ganancia_usd), pct: f.ganancia })),
  };
}

/**
 * Qué haría la mesa hoy, en orden: vender, reducir, comprar, acomodar al tope (opcional) y esperar.
 * Cada paso trae monto y motivos. Es una sugerencia: nada se ejecuta desde acá.
 */
export function planDelDia({ filas, radar, cfg, liquidez = 0, base = 0 }) {
  const tope = f => f.tipo === 'cripto' ? cfg.max_cripto_activo : cfg.max_por_activo;
  const recorte = cfg.recorte_reducir ?? 0.5, pasos = [];
  for (const f of filas.filter(x => x.usd != null && !x.error && x.tipo !== 'otro')) {
    const exceso = base > 0 ? Math.max(0, f.usd - tope(f) * base) : 0;
    const nombre = f.simbolo.replace('.BA', ''), peso = f.peso != null ? `Pesa ${fmtPct(f.peso)} de la cartera y el tope es ${fmtPct(tope(f), 0)}.` : '';
    const senal = `Señal ${f.accion === 'VENDER' ? 'Vender' : 'Reducir'}${f.conviccion != null ? ` (convicción ${f.conviccion})` : ''}.`;
    if (f.accion === 'VENDER') {
      pasos.push({ tipo: 'vender', simbolo: f.simbolo, titulo: `Vender ${nombre}`, monto_usd: r2(f.usd), motivos: [senal, exceso > 0 ? peso : null].filter(Boolean), alternativa: exceso > 0.5 && exceso < f.usd ? `Más suave: recortar hasta el tope (${fmtUsd(exceso)}).` : null });
    } else if (f.accion === 'REDUCIR') {
      const m = Math.min(f.usd, Math.max(f.usd * recorte, exceso));
      pasos.push({ tipo: 'reducir', simbolo: f.simbolo, titulo: `Reducir ${nombre}`, monto_usd: r2(m), motivos: [senal, exceso > 0 ? peso : null].filter(Boolean), alternativa: null });
    } else if (exceso > 0.5) {
      pasos.push({ tipo: 'recortar', simbolo: f.simbolo, titulo: `Acomodar ${nombre} al tope`, monto_usd: r2(exceso), opcional: true, motivos: [peso, `La señal es ${f.accion === 'ACUMULAR' ? 'Acumular' : 'Mantener'}: es una regla de reparto, no una alerta.`], alternativa: null });
    }
  }
  const libera = pasos.filter(p => ['vender', 'reducir'].includes(p.tipo)).reduce((s, p) => s + p.monto_usd, 0);
  let libre = liquidez + libera;
  const ideas = (radar || []).filter(a => !a.error && ['COMPRAR', 'ACUMULAR'].includes(a.accion)).sort((x, y) => y.conviccion - x.conviccion);
  for (const a of ideas) {
    const m = Math.max(0, Math.min(a.tamano?.usd ?? 0, libre));
    pasos.push({ tipo: 'comprar', simbolo: a.simbolo, titulo: `${a.accion === 'ACUMULAR' ? 'Sumar a' : 'Comprar'} ${a.simbolo.replace('.BA', '')}`, monto_usd: r2(m), motivos: [`Señal ${a.accion === 'ACUMULAR' ? 'Acumular' : 'Comprar'} (convicción ${a.conviccion}).`, a.tesis?.[1]].filter(Boolean), alternativa: m < (a.tamano?.usd ?? 0) ? `El motor sugiere ${fmtUsd(a.tamano?.usd ?? 0)}: falta liquidez, se financia vendiendo algo.` : null });
    libre -= m;
  }
  const tenidos = new Set(filas.map(f => f.simbolo));
  const cerca = (radar || []).filter(a => !a.error && !ideas.includes(a) && !tenidos.has(a.simbolo) && !(a.cedear && tenidos.has(a.cedear.subyacente)))
    .sort((x, y) => y.score - x.score).slice(0, 3)
    .map(a => ({ simbolo: a.simbolo, nombre: a.nombre, score: a.score, conviccion: a.conviccion, accion: a.accion, porque: a.razones?.[0] || `Puntaje ${a.score}: para comprar hace falta ${cfg.umbral_compra}.` }));
  if (!ideas.length) pasos.push({ tipo: 'esperar', simbolo: null, titulo: 'Compras: por ahora ninguna', monto_usd: null, motivos: ['Ningún activo pasa el umbral de compra con datos al día.', libre > 0 ? `Quedan ${fmtUsd(libre)} para esperar una mejor oportunidad.` : 'No hay liquidez para comprar.'], alternativa: null });
  const orden = { vender: 0, reducir: 1, comprar: 2, esperar: 3, recortar: 4 };
  pasos.sort((a, b) => orden[a.tipo] - orden[b.tipo] || (b.monto_usd ?? 0) - (a.monto_usd ?? 0));
  const n = t => pasos.filter(p => p.tipo === t).length;
  const resumen = pasos.some(p => ['vender', 'reducir', 'comprar'].includes(p.tipo))
    ? [n('vender') && `${n('vender')} venta${n('vender') > 1 ? 's' : ''}`, n('reducir') && `${n('reducir')} reducción${n('reducir') > 1 ? 'es' : ''}`, n('comprar') && `${n('comprar')} compra${n('comprar') > 1 ? 's' : ''}`].filter(Boolean).join(', ')
    : 'Nada urgente: mantener y esperar.';
  return { pasos, cerca, resumen, liquidez_actual_usd: r2(liquidez), liquidez_final_usd: r2(Math.max(0, libre)), libera_usd: r2(libera), notas: pasos.some(p => p.monto_usd != null && p.monto_usd < 50) ? ['Son montos chicos: revisá la comisión mínima de tu app, puede comerse parte de la operación.'] : [] };
}
