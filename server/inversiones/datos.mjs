// Capa de proveedores de datos del módulo Bolsa e Inversiones.
// El resto del módulo no conoce a ningún proveedor: pide velas, fundamentales, dólar o macro y recibe un formato propio.
// Cada pedido mide latencia y errores (salud), usa caché y corta un proveedor que falla seguido (circuit breaker).

const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' };

/** Qué da cada proveedor, para la vista de Fuentes y salud. */
export const PROVEEDORES = {
  yahoo: { nombre: 'Yahoo Finance', da: 'Velas y precios de BYMA, CEDEARs, EE. UU., cripto e índices', latencia: 'Delay de 15 a 20 min en acciones; cripto casi en vivo', nota: 'No es oficial: sirve para prototipo. Plan B: API de IOL o Twelve Data con clave.' },
  yahoo_fund: { nombre: 'Yahoo Finance (fundamentales)', da: 'P/E, P/B, ROE, márgenes, deuda, flujo de caja, fecha de balance', latencia: 'Diario', nota: 'No es oficial. Plan B: Financial Modeling Prep o SEC EDGAR.' },
  dolarapi: { nombre: 'DolarApi', da: 'Oficial, blue, MEP, CCL, mayorista, cripto', latencia: 'Cada pocos minutos', nota: 'Comunitaria: se cruza con el CCL implícito de los CEDEARs.' },
  argdatos: { nombre: 'ArgentinaDatos', da: 'Riesgo país, inflación, historial del CCL', latencia: 'Diario', nota: 'Comunitaria.' },
  bcra: { nombre: 'BCRA', da: 'Reservas, BADLAR, base monetaria, inflación esperada', latencia: 'Diario (1 o 2 días hábiles)', nota: 'Oficial, sin clave.' },
  iol: { nombre: 'InvertirOnline (IOL)', da: 'Precio en vivo de BYMA (acciones y CEDEARs), cartera y saldos de la cuenta', latencia: 'En vivo', nota: 'Oficial, con la cuenta comitente. Sólo lectura: el panel no tiene ninguna ruta para mandar órdenes.' },
  coingecko: { nombre: 'CoinGecko', da: 'Precio de BTC y ETH para cruzar con Yahoo', latencia: 'En vivo', nota: 'Plan demo gratis: 30 pedidos por minuto.' },
};

const salud = Object.fromEntries(Object.keys(PROVEEDORES).map(k => [k, { ok: 0, err: 0, seguidos: 0, ms: 0, ultimo_ok: null, ultimo_error: '', cortado_hasta: 0 }]));
export const saludProveedores = () => Object.entries(PROVEEDORES).map(([id, p]) => ({ id, ...p, ...salud[id], cortado: salud[id].cortado_hasta > Date.now() || (id === 'iol' && iolFrenado > Date.now()), ...(id === 'iol' ? { conectado: iolConectado(), ...(iolConectado() ? {} : { nota: 'Sin conectar: faltan IOL_USUARIO e IOL_CLAVE en el servidor.' }), ...(iolFrenado > Date.now() ? { ultimo_error: iolMotivo } : {}) } : {}) }));

const cache = new Map();
async function enCache(key, ttl, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  if (c?.p) return c.p; // ya hay un pedido en camino: no se repite
  const p = fn().then(v => { cache.set(key, { t: Date.now(), v }); return v; }, e => { if (c?.v !== undefined) { cache.set(key, { t: c.t, v: c.v }); return c.v; } cache.delete(key); throw e; });
  cache.set(key, { ...c, p });
  return p;
}
export const limpiarCache = () => cache.clear();

async function pedir(prov, url, opts = {}) {
  const s = salud[prov];
  if (s.cortado_hasta > Date.now()) throw new Error(`${PROVEEDORES[prov].nombre} está en pausa por errores`);
  for (let intento = 0; ; intento++) {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { ...opts, headers: { ...UA, ...opts.headers }, signal: AbortSignal.timeout(12000) });
      if ((r.status === 429 || r.status >= 500) && intento < 1) { await new Promise(ok => setTimeout(ok, 800 + Math.random() * 700)); continue; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const out = opts.texto ? await r.text() : await r.json();
      s.ok++; s.seguidos = 0; s.ms = Math.round(s.ms ? s.ms * 0.7 + (Date.now() - t0) * 0.3 : Date.now() - t0); s.ultimo_ok = Date.now();
      return out;
    } catch (e) {
      if (intento < 1 && e.name === 'TimeoutError') continue;
      s.err++; s.seguidos++; s.ultimo_error = String(e.message).slice(0, 120);
      if (s.seguidos >= 5) { s.cortado_hasta = Date.now() + 5 * 60000; s.seguidos = 0; }
      throw e;
    }
  }
}

// ─── Velas (Yahoo) ───
const ALCANCE = { '1d': '5y', '1wk': '10y', '60m': '60d' };
/** Velas OHLCV en UTC (segundos) + meta del instrumento. */
export function velas(simbolo, intervalo = '1d') {
  const ttl = intervalo === '60m' ? 5 * 60000 : 10 * 60000;
  return enCache(`v:${simbolo}:${intervalo}`, ttl, async () => {
    const j = await pedir('yahoo', `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?range=${ALCANCE[intervalo]}&interval=${intervalo}&includePrePost=false`);
    const r = j?.chart?.result?.[0];
    if (!r?.timestamp) throw new Error('Sin velas para ' + simbolo);
    const q = r.indicators.quote[0];
    const barras = [];
    r.timestamp.forEach((t, i) => {
      const [o, h, l, c, v] = [q.open[i], q.high[i], q.low[i], q.close[i], q.volume?.[i] ?? 0];
      if ([o, h, l, c].every(x => Number.isFinite(x) && x > 0)) barras.push({ t, o, h, l, c, v: v || 0 });
    });
    const m = r.meta;
    // La última vela del día puede venir abierta: se marca para no usarla en señales de cierre
    return { simbolo, barras, precio: m.regularMarketPrice ?? barras.at(-1)?.c, moneda: m.currency || '', hora: (m.regularMarketTime || barras.at(-1)?.t) * 1000, zona: m.exchangeTimezoneName || 'UTC', fuente: 'yahoo' };
  });
}

/** Agrupa velas en otra temporalidad (semana o bloques de 4 horas). */
export function agrupar(barras, clave) {
  const out = [];
  for (const b of barras) {
    const k = clave(b.t), u = out.at(-1);
    if (u && u.k === k) { u.h = Math.max(u.h, b.h); u.l = Math.min(u.l, b.l); u.c = b.c; u.v += b.v; }
    else out.push({ k, t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
  }
  return out.map(({ k: _k, ...b }) => b);
}
export const semana = t => { const d = new Date(t * 1000); const dia = (d.getUTCDay() + 6) % 7; return Math.floor((t - dia * 86400) / 86400 / 7) + ':' + d.getUTCFullYear(); };
export const bloque4h = t => Math.floor(t / 14400);

// ─── Fundamentales (Yahoo con crumb) ───
let sesion = null;
async function crumb() {
  if (sesion && Date.now() - sesion.t < 3600000) return sesion;
  const r = await fetch('https://fc.yahoo.com', { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(10000) }).catch(() => null);
  const cookie = (r?.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  const c = await pedir('yahoo_fund', 'https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { cookie }, texto: true });
  if (!c || c.length > 40 || /</.test(c)) throw new Error('Yahoo no dio acceso a fundamentales');
  return (sesion = { t: Date.now(), cookie, crumb: c });
}
const raw = x => (x && typeof x === 'object' ? x.raw : x) ?? null;
export function fundamentales(simbolo) {
  return enCache(`f:${simbolo}`, 12 * 3600000, async () => {
    const s = await crumb();
    const mods = 'defaultKeyStatistics,financialData,summaryDetail,calendarEvents,assetProfile';
    const j = await pedir('yahoo_fund', `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(simbolo)}?modules=${mods}&crumb=${encodeURIComponent(s.crumb)}`, { headers: { cookie: s.cookie } });
    const x = j?.quoteSummary?.result?.[0];
    if (!x) { if (/crumb|cookie/i.test(JSON.stringify(j))) sesion = null; throw new Error('Sin fundamentales para ' + simbolo); }
    const sd = x.summaryDetail || {}, ks = x.defaultKeyStatistics || {}, fd = x.financialData || {};
    const balances = (x.calendarEvents?.earnings?.earningsDate || []).map(d => raw(d) * 1000).filter(Boolean);
    return {
      as_of: Date.now(), fuente: 'yahoo_fund', moneda_balance: fd.financialCurrency || '',
      sector: x.assetProfile?.sector || '', industria: x.assetProfile?.industry || '',
      pe: raw(sd.trailingPE), pe_fwd: raw(sd.forwardPE) ?? raw(ks.forwardPE), pb: raw(ks.priceToBook), ev_ebitda: raw(ks.enterpriseToEbitda),
      roe: raw(fd.returnOnEquity), margen: raw(fd.profitMargins), margen_op: raw(fd.operatingMargins), deuda_patrimonio: raw(fd.debtToEquity),
      crec_ingresos: raw(fd.revenueGrowth), crec_ganancias: raw(fd.earningsGrowth), fcf: raw(fd.freeCashflow), cap: raw(sd.marketCap),
      dividendo: raw(sd.dividendYield), objetivo_analistas: raw(fd.targetMeanPrice), n_analistas: raw(fd.numberOfAnalystOpinions), recomendacion: fd.recommendationKey || '',
      proximo_balance: balances.find(t => t > Date.now() - 86400000) ?? null,
    };
  });
}

// ─── Noticias (sólo titular, medio, fecha y link: nunca el texto) ───
export function noticias(q) {
  return enCache(`n:${q}`, 30 * 60000, async () => {
    const j = await pedir('yahoo', `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=8`);
    return (j?.news || []).map(n => ({ titulo: String(n.title || '').slice(0, 220), medio: n.publisher || '', fecha: (n.providerPublishTime || 0) * 1000, link: /^https:\/\//.test(n.link || '') ? n.link : '' })).filter(n => n.titulo && n.link);
  });
}

// ─── Dólar ───
export function dolares() {
  return enCache('dolar', 5 * 60000, async () => {
    const j = await pedir('dolarapi', 'https://dolarapi.com/v1/dolares');
    const by = Object.fromEntries(j.map(d => [d.casa, { compra: d.compra, venta: d.venta, as_of: Date.parse(d.fechaActualizacion) }]));
    return { oficial: by.oficial, blue: by.blue, mep: by.bolsa, ccl: by.contadoconliqui, mayorista: by.mayorista, cripto: by.cripto, fuente: 'dolarapi' };
  });
}
/** Historial del CCL (para medir contra "haberse quedado en dólares"). */
export function historialCcl() {
  return enCache('ccl_hist', 6 * 3600000, async () => {
    const j = await pedir('argdatos', 'https://api.argentinadatos.com/v1/cotizaciones/dolares/contadoconliqui');
    return j.filter(d => d.venta > 0).slice(-800).map(d => ({ t: Date.parse(d.fecha) / 1000, c: d.venta }));
  });
}

// ─── Macro Argentina ───
export function riesgoPais() {
  return enCache('rp', 3 * 3600000, async () => {
    const j = await pedir('argdatos', 'https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais');
    return j.slice(-260).map(d => ({ t: Date.parse(d.fecha), v: d.valor }));
  });
}
export function inflacion() {
  return enCache('ipc', 12 * 3600000, async () => (await pedir('argdatos', 'https://api.argentinadatos.com/v1/finanzas/indices/inflacion')).slice(-24).map(d => ({ t: Date.parse(d.fecha), v: d.valor })));
}
const BCRA_VARS = { 1: ['reservas', 'Reservas (millones de US$)'], 7: ['badlar', 'Tasa BADLAR bancos privados (% anual)'], 15: ['base_monetaria', 'Base monetaria (millones de $)'], 27: ['inflacion_mensual', 'Inflación mensual (%)'], 28: ['inflacion_interanual', 'Inflación interanual (%)'], 29: ['inflacion_esperada', 'Inflación esperada 12 meses (% mediana REM)'] };
export function bcra() {
  return enCache('bcra', 6 * 3600000, async () => {
    const j = await pedir('bcra', 'https://api.bcra.gob.ar/estadisticas/v4.0/monetarias?limit=100');
    const out = {};
    for (const r of j.results || []) if (BCRA_VARS[r.idVariable]) out[BCRA_VARS[r.idVariable][0]] = { v: r.ultValorInformado, fecha: r.ultFechaInformada, unidad: BCRA_VARS[r.idVariable][1] };
    try { // serie de reservas para ver la tendencia
      const s = await pedir('bcra', 'https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/1?limit=40');
      const det = s.results?.[0]?.detalle || s.results || [];
      out.reservas_serie = det.map(d => ({ fecha: d.fecha, v: d.valor })).filter(d => d.v != null).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
    } catch { out.reservas_serie = []; }
    return out;
  });
}

// ─── Cripto: segunda fuente para cruzar precios ───
export function cripto() {
  return enCache('cg', 3 * 60000, async () => {
    const j = await pedir('coingecko', 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_last_updated_at=true');
    return { 'BTC-USD': j.bitcoin?.usd, 'ETH-USD': j.ethereum?.usd, as_of: (j.bitcoin?.last_updated_at || 0) * 1000 };
  });
}

/** Corre funciones con un tope de pedidos a la vez. */
export async function enParalelo(lista, n, fn) {
  const out = new Array(lista.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => { while (i < lista.length) { const k = i++; try { out[k] = await fn(lista[k], k); } catch (e) { out[k] = { error: e.message }; } } }));
  return out;
}

// ─── InvertirOnline (IOL): SÓLO LECTURA ───
// Credenciales sólo en el servidor (IOL_USUARIO, IOL_CLAVE). Únicas rutas permitidas: token, market-data y accounts (GET).
// Órdenes, cauciones, fondos y transferencias están bloqueados acá aunque alguien los pida.
const IOL = process.env.IOL_API_URL || 'https://api.iolinversiones.com';
export const iolConectado = () => !!(process.env.IOL_USUARIO && process.env.IOL_CLAVE);
const IOL_PERMITIDO = /^\/broker\/(market-data|accounts)\//, IOL_PROHIBIDO = /\.\.|%2e|orders|repos|mutual-funds|watchlists|subscriptions|redemptions|transfer|withdraw/i;
let iolTok = null, iolLogin = null, iolFrenado = 0, iolMotivo = '';
const nro = x => x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x);

async function iolToken(renovar) {
  if (!iolConectado()) throw new Error('IOL no está conectado');
  if (iolFrenado > Date.now()) throw new Error(iolMotivo);
  if (!renovar && iolTok && iolTok.vence > Date.now() + 30000) return iolTok.access;
  if (iolLogin) return iolLogin;
  iolLogin = (async () => {
    const token = body => pedir('iol', IOL + '/auth/token', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    let r = iolTok?.refresh && iolTok.refresco > Date.now() ? await token({ grant_type: 'refresh_token', refresh_token: iolTok.refresh }).catch(() => null) : null;
    if (!r?.data?.access_token) {
      try { r = await token({ grant_type: 'password', username: process.env.IOL_USUARIO, password: process.env.IOL_CLAVE }); }
      catch (e) {
        // Usuario o clave mal: se frena 30 min para no bloquear la cuenta con intentos repetidos.
        if (/HTTP 40[013]/.test(e.message)) { iolFrenado = Date.now() + 30 * 60000; iolMotivo = 'IOL rechazó el usuario o la clave: se reintenta en 30 min'; throw new Error(iolMotivo); }
        throw e;
      }
    }
    const d = r?.data;
    if (!d?.access_token) throw new Error('IOL no devolvió el token' + (r?.error?.message ? ': ' + r.error.message : ''));
    iolTok = { access: d.access_token, refresh: d.refresh_token || iolTok?.refresh, vence: Date.now() + (nro(d.expires_in) || 900) * 1000, refresco: Date.now() + 29 * 86400000 };
    return iolTok.access;
  })().finally(() => { iolLogin = null; });
  return iolLogin;
}

/** GET de sólo lectura a IOL. Cualquier otra ruta se rechaza antes de salir. */
export async function iolLeer(ruta) {
  const camino = ruta.split('?')[0];
  if (!IOL_PERMITIDO.test(camino) || IOL_PROHIBIDO.test(camino)) throw new Error('Ruta de IOL no permitida: el panel sólo lee');
  const ir = async renovar => pedir('iol', IOL + ruta, { method: 'GET', headers: { authorization: 'Bearer ' + await iolToken(renovar), accept: 'application/json' } });
  let r;
  try { r = await ir(false); } catch (e) { if (!/HTTP 401/.test(e.message)) throw e; r = await ir(true); }
  if (r?.error) throw new Error('IOL: ' + (r.error.message || 'error'));
  return r?.data ?? null;
}

/** Cotización en vivo (BYMA, plazo T1 por defecto). */
export const iolCotizacion = (simbolo, mercado = 'BCBA') => enCache(`iolq:${mercado}:${simbolo}`, 60000, async () => {
  const d = await iolLeer(`/broker/market-data/${encodeURIComponent(simbolo)}/quote?market=${mercado}&term=T1`);
  const p = d?.prices || {}, precio = nro(p.current);
  if (!(precio > 0)) throw new Error('IOL no tiene precio para ' + simbolo);
  const hora = Date.parse(d.last_updated);
  return { precio, cierre_anterior: nro(p.previous_close), hora: Number.isFinite(hora) ? hora : Date.now(), variacion: nro(d.change?.percent), fuente: 'iol' };
});

const monedaIol = (m, pais) => /usd|dolar|d[oó]lar/i.test(String(m || '')) ? 'USD' : pais === 'US' ? 'USD' : 'ARS';
/** Cartera y saldos de la cuenta (AR y, si existe, EE. UU.). Valor por posición = peso informado × total (sirve para bonos, que cotizan cada 100). */
export const iolOlvidar = () => cache.delete('iol:cartera');
export const iolCartera = () => enCache('iol:cartera', 5 * 60000, async () => {
  const [ar, us, bal] = await Promise.all([
    iolLeer('/broker/accounts/AR/positions?valuation_currency=ARS'),
    iolLeer('/broker/accounts/US/positions').catch(() => null),
    iolLeer('/broker/accounts/AR/balances').catch(() => null),
  ]);
  const pos = (d, pais) => {
    const total = nro(d?.total_market_value), lista = d?.positions || [];
    const pesos = lista.reduce((s, p) => s + (nro(p.portfolio_weight_percent) || 0), 0);
    return lista.map(p => {
      const cantidad = nro(p.quantity) || 0, precio = nro(p.market_value?.current_price), w = nro(p.portfolio_weight_percent);
      return {
        pais, simbolo: String(p.instrument?.symbol || '').toUpperCase(), nombre: p.instrument?.name || '', tipo: String(p.instrument?.type || p.instrument?.asset_class || '').toLowerCase(),
        moneda: monedaIol(p.instrument?.currency, pais), cantidad, costo: nro(p.cost_basis?.average_entry_price), precio,
        valor: total != null && w != null && Math.abs(pesos - 100) < 2 ? total * w / 100 : precio != null ? cantidad * precio : null,
        valor_moneda: pais === 'US' ? 'USD' : 'ARS',
      };
    }).filter(p => p.simbolo && p.cantidad > 0);
  };
  const saldo = x => x ? { disponible: nro(x.available?.t0) ?? nro(x.available?.t1) ?? 0, total: nro(x.totals?.t0) ?? nro(x.totals?.t1) ?? 0 } : null;
  return { posiciones: [...pos(ar, 'AR'), ...pos(us, 'US')], saldos: { ars: saldo(bal?.ars), usd: saldo(bal?.usd) }, at: Date.now() };
});
