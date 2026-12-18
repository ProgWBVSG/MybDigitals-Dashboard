// Pruebas del motor de Inversiones. Correr: npm run test:inversiones   (con --red también prueba los proveedores reales)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as K from '../inversiones/calculo.mjs';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  FALLA', m); } };
const cerca = (a, b, tol, m) => ok(a != null && Math.abs(a - b) <= tol, `${m}: dio ${a}, esperaba ${b}`);

console.log('Indicadores');
cerca(K.sma([1, 2, 3, 4, 5], 3).at(-1), 4, 1e-9, 'SMA');
cerca(K.ema([1, 2, 3, 4, 5], 3).at(-1), 4, 1e-9, 'EMA arranca en la SMA y sigue');
// RSI de Wilder: caso de referencia clásico (Wilder, 14 períodos) ≈ 70,46 en la vela 15
const ref = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
cerca(K.rsi(ref, 14).at(-1), 70.46, 0.6, 'RSI de referencia');
ok(K.rsi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 14).at(-1) === 100, 'RSI 100 si sólo sube');
const h = [10, 11, 12], l = [9, 10, 11], c = [9.5, 10.5, 11.5];
cerca(K.atr(h, l, c, 2).at(-1), 1.375, 1e-9, 'ATR de Wilder'); // TR 1, 1.5, 1.5 → (1.25 + 1.5) / 2
ok(K.macd(Array.from({ length: 60 }, (_, i) => 100 + i)).hist.at(-1) !== null, 'MACD con datos');
cerca(K.correlacion([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], Array.from({ length: 30 }, (_, i) => 2 * i + 1)), 1, 1e-9, 'correlación perfecta');
cerca(K.volatilidad(Array.from({ length: 70 }, (_, i) => 100 * 1.001 ** i)), 0, 1e-6, 'volatilidad cero con suba constante');

console.log('Tendencias sintéticas');
const barras = f => Array.from({ length: 400 }, (_, i) => { const p = f(i); return { t: 1.6e9 + i * 86400, o: p * 0.998, h: p * 1.01, l: p * 0.99, c: p, v: 1000 + (i % 7) * 50 }; });
const sube = barras(i => 100 * 1.003 ** i + Math.sin(i / 3) * 0.8), baja = barras(i => 300 * 0.997 ** i + Math.sin(i / 3) * 0.8);
const ts = K.tecnicoEn(K.series(sube), 399), tb = K.tecnicoEn(K.series(baja), 399);
ok(ts.score > 30 && ts.regimen === 'alcista', `tendencia alcista puntúa alto (${ts.score}, ${ts.regimen})`);
ok(tb.score < -30 && tb.regimen === 'bajista', `tendencia bajista puntúa bajo (${tb.score}, ${tb.regimen})`);
ok(ts.evidencia.every(e => e.campo && e.txt), 'cada punto tiene su evidencia');
const nv = K.niveles(barras(i => 100 + 10 * Math.sin(i / 8)));
ok(nv.soportes.length > 0 && nv.resistencias.length > 0, 'soportes y resistencias');

console.log('Decisión');
const cfg = { umbral_compra: 35, histeresis: 10, umbral_reducir: -15, umbral_vender: -35, min_dias_cambio: 3, riesgo_operacion: 0.01, max_por_activo: 0.15, max_cripto_activo: 0.05, comision: 0.005, derechos: 0.0008, spread: 0.003, spread_cripto: 0.002, slippage: 0.002, costo_cambio: 0.01, impuesto_ganancia: 0.15, penalizacion_rotacion: 0.005, umbral_edge: 0.02 };
const viejo = Date.now() - 10 * 86400000;
ok(K.decidir({ score: 40, tenencia: false, previa: null, cfg }).accion === 'COMPRAR', 'compra sobre el umbral');
ok(K.decidir({ score: 30, tenencia: false, previa: { accion: 'COMPRAR', desde: viejo }, cfg }).accion === 'COMPRAR', 'histéresis: 30 no alcanza para salir');
ok(K.decidir({ score: 20, tenencia: false, previa: { accion: 'COMPRAR', desde: viejo }, cfg }).accion === 'EVITAR', 'sale bajo el umbral de salida');
ok(K.decidir({ score: 20, tenencia: false, previa: { accion: 'COMPRAR', desde: Date.now() - 86400000 }, cfg }).accion === 'COMPRAR', 'no cambia antes de 3 días');
ok(K.decidir({ score: 80, tenencia: false, previa: null, cfg, bloqueo: 'Dato desactualizado' }).accion === 'EVITAR', 'dato viejo bloquea la compra');
ok(K.decidir({ score: 50, tenencia: true, previa: { accion: 'ACUMULAR', desde: Date.now() }, cfg, stopTocado: true }).accion === 'VENDER', 'stop tocado vende aunque sea reciente');
ok(K.decidir({ score: -20, tenencia: true, previa: null, cfg }).accion === 'REDUCIR', 'reducir');
ok(K.decidir({ score: -20, tenencia: true, previa: { accion: 'EVITAR', desde: Date.now() }, cfg }).accion === 'REDUCIR', 'al cargar la posición la señal pasa a la de tenencia sin esperar');
ok(K.decidir({ score: 50, tenencia: true, previa: null, cfg, sobrepeso: true }).accion === 'MANTENER', 'sobreponderada no acumula');
const cv = K.conviccion({ score: 60, faltan: ['fundamental'], tec: 60, fund: null, regimen: 'alcista' });
ok(cv.valor < 82 && cv.porque.some(p => p.includes('fundamental')), 'la convicción baja si falta un dato y dice por qué');

console.log('Tamaño, plan y escenarios');
const tm = K.tamano({ capitalUsd: 10000, cfg, precioUsd: 100, stopUsd: 95, tipo: 'accion_us', volumenDiarioUsd: 1e9 });
ok(tm.usd === 1500 && tm.recortes.length === 1, `tamaño por riesgo recortado al 15 % (${tm.usd})`);
const tm2 = K.tamano({ capitalUsd: 10000, cfg, precioUsd: 100, stopUsd: 80, tipo: 'accion_us', volumenDiarioUsd: 1e9 });
ok(tm2.usd === 500 && tm2.riesgo_usd === 100, `arriesga 1 % del capital (${tm2.usd}, ${tm2.riesgo_usd})`);
ok(K.tamano({ capitalUsd: 10000, cfg, precioUsd: 100, stopUsd: 80, tipo: 'cripto', volumenDiarioUsd: 1e9, defensivo: true }).usd === 250, 'modo defensivo a la mitad');
const pl = K.plan(100, 2, { soportes: [{ precio: 97 }], resistencias: [{ precio: 106 }] });
ok(pl.stop < 100 && pl.stop >= 94 && pl.objetivos[0] > 100, `plan coherente (${JSON.stringify(pl)})`);
const es = K.escenarios(sube.map(b => b.c), 20, 40);
ok(es && es.alcista.prob + es.base.prob + es.bajista.prob === 100 && es.alcista.ret >= es.base.ret && es.base.ret >= es.bajista.ret, 'escenarios suman 100 % y están ordenados');

console.log('Rebalanceo y prueba histórica');
const A = { simbolo: 'A', tipo: 'accion_us', moneda: 'USD', esperado: 0.01, vol_h: 0.1, conviccion: 40, regimen: 'lateral', ganancia_pct: 0.2, falta: [] };
const B = { simbolo: 'B', tipo: 'accion_us', moneda: 'USD', esperado: 0.12, vol_h: 0.1, conviccion: 70, regimen: 'alcista', roc20: 0.05, riesgo_pct: 0.05, falta: [] };
const k = K.costos(cfg, A, B);
cerca(k.impuesto, 0.03, 1e-9, 'impuesto sobre la ganancia realizada');
const par = K.evaluarPar(A, B, cfg, 0.3);
ok(Math.abs(par.edge_neto - (0.11 - k.total)) < 1e-9, 'edge neto = diferencia esperada − costos');
ok(par.veredicto === 'EJECUTAR', 'par con ventaja clara se ejecuta');
const chico = K.evaluarPar(A, { ...B, esperado: 0.075 }, cfg, 0.3);
ok(chico.veredicto === 'ESPERAR' && K.criticaReglas(chico, A, B).condiciones_para_aprobar.length > 0, 'ventaja chica espera y dice qué falta');
const cr = K.criticaReglas(par, A, B);
ok(cr.defensa_no_cambiar && cr.premortem && cr.condiciones_para_aprobar.length, 'crítica completa');
const ph = K.pruebaHistorica(sube.concat(barras(i => 100 * 1.003 ** 399 * 0.998 ** i).map((b, i) => ({ ...b, t: b.t + 400 * 86400 + i }))), cfg, 0.01);
ok(ph.operaciones >= 1 && ph.max_caida <= 0 && Number.isFinite(ph.retorno), `prueba histórica corre (${ph.operaciones} operaciones)`);

console.log('Horarios');
const { mercadoAbierto, desactualizado } = await import('../inversiones/ruta.mjs');
ok(mercadoAbierto('accion_ar', Date.parse('2026-12-16T15:00:00Z')), 'BYMA abierto un miércoles a las 12 de Argentina');
ok(!mercadoAbierto('accion_ar', Date.parse('2026-12-19T15:00:00Z')), 'BYMA cerrado un sábado');
ok(mercadoAbierto('accion_us', Date.parse('2026-07-15T14:00:00Z')) && !mercadoAbierto('accion_us', Date.parse('2026-12-15T14:00:00Z')), 'NYSE respeta el horario de verano');
ok(desactualizado('accion_us', Date.parse('2026-12-10T21:00:00Z'), Date.parse('2026-12-16T12:00:00Z')), 'dato de hace 6 días está viejo');

console.log('Historia corta');
{
  const cfg = { umbral_compra: 35, histeresis: 10, umbral_reducir: -15, umbral_vender: -35, min_dias_cambio: 3 };
  ok(K.decidir({ score: -60, tenencia: true, cfg, ruedas: 20 }).accion === 'MANTENER', 'con 20 ruedas no manda a vender');
  ok(K.decidir({ score: 80, tenencia: false, cfg, ruedas: 20 }).accion === 'EVITAR', 'con 20 ruedas no manda a comprar');
  ok(K.decidir({ score: -60, tenencia: true, cfg, ruedas: 20, stopTocado: true }).accion === 'VENDER', 'el stop propio vale igual');
  ok(K.decidir({ score: -60, tenencia: true, cfg, ruedas: 400 }).accion === 'VENDER', 'con historia suficiente decide como siempre');
}
console.log('Resultado general y plan de hoy');
{
  const f = (simbolo, usd, ganancia_usd, accion, extra = {}) => ({ simbolo, tipo: 'accion_us', usd, ganancia_usd, ganancia: ganancia_usd / (usd - ganancia_usd), accion, conviccion: 40, peso: usd / 362.41, d1: 0.01, ...extra });
  const filas = [f('GLD', 93.78, 0.44, 'VENDER'), f('ANT', 78.53, 23.59, 'MANTENER'), f('SPY', 75.99, -5.08, 'MANTENER'), f('KO', 74.52, 3.67, 'MANTENER'), f('NVDA', 20.77, -14.31, 'REDUCIR'), f('YPF', 18.82, -9.53, 'MANTENER')];
  const g = K.resultadoGeneral(filas, 0);
  cerca(g.resultado_usd, -1.22, 0.02, 'resultado total (-1,22)');
  cerca(g.invertido_usd, 363.63, 0.02, 'invertido');
  ok(g.estado === 'perdida' && g.ganan === 3 && g.pierden === 3, 'estado: en pérdida, 3 ganan y 3 pierden');
  ok(g.mejor.simbolo === 'ANT' && g.peor.simbolo === 'NVDA', 'mejor y peor posición');
  ok(K.resultadoGeneral([f('X', 110, 10, 'MANTENER')]).estado === 'ganancia' && K.resultadoGeneral([]).estado === 'sin_dato', 'estados ganancia y sin dato');
  cerca(K.resultadoGeneral([f('X', 100, 5, 'MANTENER', { d1: 0.05 })]).hoy_usd, 100 - 100 / 1.05, 0.01, 'cuánto se movió hoy');
  const cfg = { max_por_activo: 0.15, max_cripto_activo: 0.05, umbral_compra: 35, recorte_reducir: 0.5 };
  const radar = [{ simbolo: 'AAA', nombre: 'Aaa', accion: 'EVITAR', score: 20, conviccion: 5, razones: [] }, { simbolo: 'BBB', nombre: 'Bbb', accion: 'EVITAR', score: 30, conviccion: 9, razones: [] }];
  const p = K.planDelDia({ filas, radar, cfg, liquidez: 0, base: 362.41 });
  const paso = (t, s) => p.pasos.find(x => x.tipo === t && x.simbolo === s);
  cerca(paso('vender', 'GLD').monto_usd, 93.78, 0.01, 'vender toda la posición con señal Vender');
  ok(/tope/.test(paso('vender', 'GLD').alternativa), 'la venta ofrece la alternativa de recortar al tope');
  cerca(paso('reducir', 'NVDA').monto_usd, 10.39, 0.02, 'reducir la mitad');
  cerca(paso('recortar', 'ANT').monto_usd, 78.53 - 0.15 * 362.41, 0.02, 'acomodar al tope: sólo el exceso');
  ok(paso('recortar', 'ANT').opcional && !paso('recortar', 'YPF'), 'acomodar al tope es opcional y sólo si pasa el tope');
  ok(p.pasos[0].tipo === 'vender' && p.pasos.at(-1).tipo === 'recortar', 'orden: primero vender, al final lo opcional');
  ok(p.pasos.some(x => x.tipo === 'esperar') && p.cerca[0].simbolo === 'BBB', 'sin compras: espera y muestra lo más cercano');
  cerca(p.libera_usd, 93.78 + 10.385, 0.02, 'liquidez que liberan las ventas obligatorias');
  const compra = K.planDelDia({ filas: [f('KO', 40, 1, 'MANTENER', { peso: 0.1 })], radar: [{ simbolo: 'ZZZ', accion: 'COMPRAR', conviccion: 70, score: 60, tamano: { usd: 80 }, tesis: ['', 'Tendencia alcista'] }], cfg, liquidez: 30, base: 400 });
  cerca(compra.pasos.find(x => x.tipo === 'comprar').monto_usd, 30, 1e-9, 'compra limitada por la liquidez');
  ok(/falta liquidez/.test(compra.pasos.find(x => x.tipo === 'comprar').alternativa), 'avisa que falta liquidez');
}

console.log('IOL (respuestas simuladas, sin cuenta real)');
{
  const D = await import('../inversiones/datos.mjs');
  const fetchReal = globalThis.fetch, pedidos = [];
  let clave = 'buena', vence401 = false;
  const env = (data, status = 200) => new Response(JSON.stringify({ meta: {}, data, error: status === 200 ? null : { message: 'x' } }), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url); pedidos.push(`${o.method || 'GET'} ${u.pathname}`);
    if (u.pathname === '/auth/token') { const b = JSON.parse(o.body); return b.grant_type === 'password' && b.password !== clave ? env(null, 401) : env({ access_token: 'T' + pedidos.length, refresh_token: 'R', expires_in: 900, token_type: 'bearer' }); }
    if (o.headers?.authorization?.startsWith('Bearer ') !== true) return env(null, 401);
    if (vence401) { vence401 = false; return env(null, 401); }
    if (u.pathname.endsWith('/quote')) return env({ symbol: 'GGAL', last_updated: '2026-12-17T16:00:00Z', prices: { current: 6400, previous_close: 6300 }, change: { percent: 1.59 } });
    if (u.pathname === '/broker/accounts/AR/positions') return env({ total_market_value: 2000000, positions: [
      { quantity: 100, instrument: { symbol: 'GGAL', type: 'ACCIONES', currency: 'peso_Argentino' }, cost_basis: { average_entry_price: 5000 }, market_value: { current_price: 6400 }, portfolio_weight_percent: 32 },
      { quantity: 1000, instrument: { symbol: 'AL30', name: 'Bono AL30', type: 'TitulosPublicos', currency: 'peso_Argentino' }, cost_basis: { average_entry_price: 80000 }, market_value: { current_price: 136000 }, portfolio_weight_percent: 68 }] });
    if (u.pathname === '/broker/accounts/US/positions') return env({ positions: [] });
    if (u.pathname === '/broker/accounts/AR/balances') return env({ ars: { available: { t0: 350000 }, totals: { t0: 400000 } }, usd: { available: { t0: 50 }, totals: { t0: 50 } } });
    return env(null, 404);
  };
  process.env.IOL_USUARIO = 'prueba'; process.env.IOL_CLAVE = 'buena';
  try {
    const q = await D.iolCotizacion('GGAL');
    ok(q.precio === 6400 && q.cierre_anterior === 6300 && q.hora === Date.parse('2026-12-17T16:00:00Z'), 'IOL: lee la cotización (campos de la doc oficial)');
    await D.iolCotizacion('YPFD');
    ok(pedidos.filter(p => p === 'POST /auth/token').length === 1, 'IOL: un solo login para varios pedidos');
    vence401 = true; await D.iolCotizacion('PAMP');
    ok(pedidos.filter(p => p === 'POST /auth/token').length === 2, 'IOL: con 401 renueva el token y reintenta');
    let err = ''; try { await D.iolLeer('/broker/orders'); } catch (e) { err = e.message; }
    ok(/no permitida/.test(err) && !pedidos.some(p => p.includes('orders')), 'IOL: rechaza rutas de órdenes sin llamar a IOL');
    err = ''; try { await D.iolLeer('/broker/accounts/../orders'); } catch (e) { err = e.message; }
    ok(/no permitida/.test(err), 'IOL: rechaza rutas disfrazadas');
    const c = await D.iolCartera();
    const al = c.posiciones.find(p => p.simbolo === 'AL30');
    ok(c.posiciones.length === 2 && al.valor === 1360000 && al.moneda === 'ARS', 'IOL: valor del bono con el peso informado (cotiza cada 100)');
    ok(c.saldos.ars.disponible === 350000 && c.saldos.usd.disponible === 50, 'IOL: saldos disponibles');
    ok(pedidos.every(p => p.startsWith('GET ') || p === 'POST /auth/token'), 'IOL: sólo GET, salvo el login');
  } finally { globalThis.fetch = fetchReal; delete process.env.IOL_USUARIO; delete process.env.IOL_CLAVE; }
}

if (process.argv.includes('--red')) {
  console.log('Proveedores reales y ruta completa');
  const { sqliteStore } = await import('../stores.mjs');
  const { createCore } = await import('../core.mjs');
  const { rutaInversiones } = await import('../inversiones/ruta.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'myb-inv-'));
  const store = await sqliteStore(dir); await store.ready();
  const core = createCore(store); await core.init();
  const ruta = rutaInversiones();
  const pedir = body => new Promise((res, rej) => ruta({ body, core, res: {}, json: (_r, code, d) => code === 200 ? res(d) : rej(new Error(JSON.stringify(d))), fail: (s, m) => Object.assign(new Error(m), { status: s }) }).catch(rej));
  const t0 = Date.now();
  const mesa = await pedir({ que: 'mesa' });
  console.log(`  escaneo en ${Date.now() - t0} ms; errores: ${mesa.errores.length ? mesa.errores.join(' | ') : 'ninguno'}`);
  ok(mesa.macro.dolar?.ccl?.venta > 0, 'trae el CCL');
  const radar = await pedir({ que: 'radar' });
  const vivos = radar.activos.filter(a => !a.error);
  ok(vivos.length >= 20, `analiza el universo (${vivos.length}/${radar.activos.length})`);
  for (const a of vivos.slice(0, 40)) ok(a.score >= -100 && a.score <= 100 && a.as_of && a.fuente, 'cada activo con puntaje, as_of y fuente: ' + a.simbolo);
  const ced = vivos.filter(a => a.tipo === 'cedear');
  ced.forEach(a => ok(a.calidad.estado === 'verificada', `CEDEAR ${a.simbolo}: ${a.calidad.detalle}`));
  const det = await pedir({ que: 'activo', simbolo: 'GGAL.BA' });
  ok(det.grafico.velas.length > 100 && det.prueba.total && det.mtf['1D'], 'detalle con gráfico, prueba histórica y temporalidades');
  ok((await pedir({ que: 'macro' })).regimen.argentina, 'macro');
  await core.run({ table: 'inv_posiciones', op: 'insert', body: [{ simbolo: 'GGAL.BA', cantidad: 100, costo: 4000 }, { simbolo: 'KO.BA', cantidad: 10, costo: 30000 }] });
  await core.run({ table: 'inv_config', op: 'upsert', body: { id: 'global', data: { capital_usd: 5000, liquidez_usd: 50 } } });
  await pedir({ que: 'escanear' });
  const cart = await pedir({ que: 'cartera' });
  ok(cart.filas.length === 2 && cart.total_usd > 0 && cart.correlaciones.matriz.length === 2, 'cartera valuada con correlaciones');
  const reb = await pedir({ que: 'rebalanceo' });
  ok(Array.isArray(reb.propuestas), `rebalanceo (${reb.propuestas.length} propuestas)`);
  const j = await pedir({ que: 'journal' });
  ok(j.metricas && Array.isArray(j.entradas), `journal (${j.entradas.length} entradas de papel)`);
  const s = await pedir({ que: 'salud' });
  ok(s.proveedores.every(p => p.id), 'salud de proveedores');
  console.log('  ' + s.proveedores.map(p => `${p.id}: ${p.ok} ok / ${p.err} err, ${p.ms} ms`).join(' · '));
  console.log('  Ejemplo:', vivos.slice(0, 6).map(a => `${a.simbolo} ${a.accion} ${a.score} (conv ${a.conviccion})`).join(' · '));
  store.close?.(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows */ }
}

console.log(`\n${n - bad}/${n} pruebas bien${bad ? `, ${bad} fallaron` : ''}`);
process.exit(bad ? 1 : 0);
