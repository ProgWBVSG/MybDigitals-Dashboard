import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw, Search, Trash2, Sparkles, Power, ArrowUp, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { deleteOp, insertOp, post, saveAll, updateOp, useTable, type Row } from './base';
import { toast } from './hooks';
import { Field, Modal, Num } from './ui';
import { useSub } from './rutas';
import { norm } from './sheetImport';
import { ACCION, Chip, Estado, Frescura, Pie, TIPOS, TvWidget, ars, fecha, hora, num, pct, precio, signo, usd, useMotor, type Accion, type Activo } from './invComun';
import './inversiones.css';

const InvActivo = lazy(() => import('./InvActivo'));
const cant = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6 }).format(n);
const VISTAS: [string, string][] = [['', 'Mesa de hoy'], ['radar', 'Radar'], ['cartera', 'Cartera'], ['rebalanceo', 'Rebalanceo'], ['consultor', 'Consultor'], ['macro', 'Macro'], ['alertas', 'Alertas'], ['journal', 'Journal'], ['salud', 'Fuentes y salud'], ['config', 'Configuración']];

export default function Inversiones() {
  const [sub, go] = useSub();
  const [vista, ...resto] = sub.split('/');
  const abrir = (s: string) => go('a/' + encodeURIComponent(s));
  return (
    <div className="inv">
      <div className="page-head"><div><h1>Bolsa e Inversiones</h1><p>Mesa de análisis interna: compra, venta, rebalanceo y seguimiento. Sólo lectura: no manda órdenes.</p></div></div>
      <nav className="chips inv-nav" aria-label="Vistas">{VISTAS.map(([k, l]) => <button key={k} className={vista === k || (k === '' && vista === 'a') ? 'on' : ''} aria-pressed={vista === k} onClick={() => go(k)}>{l}</button>)}</nav>
      {vista === 'a' && resto[0] ? <Suspense fallback={<div className="view-load"><div className="spinner-lg" /></div>}><InvActivo simbolo={decodeURIComponent(resto[0])} onBack={() => go('radar')} /></Suspense>
        : vista === 'radar' ? <Radar abrir={abrir} />
        : vista === 'cartera' ? <Cartera abrir={abrir} />
        : vista === 'rebalanceo' ? <Rebalanceo abrir={abrir} />
        : vista === 'consultor' ? <Consultor />
        : vista === 'macro' ? <Macro />
        : vista === 'alertas' ? <Alertas />
        : vista === 'journal' ? <Journal abrir={abrir} />
        : vista === 'salud' ? <Salud />
        : vista === 'config' ? <Config />
        : <Mesa abrir={abrir} go={go} />}
      <Pie />
    </div>
  );
}

// ─── Tarjeta de decisión: se lee en 20 segundos ───
export function Tarjeta({ a, abrir }: { a: Activo; abrir?: (s: string) => void }) {
  const e = a.escenarios, compra = a.accion === 'COMPRAR' || a.accion === 'ACUMULAR';
  return (
    <article className={`inv-card${ACCION[a.accion].hot ? ' hot' : ''}`}>
      <header><div><b>{a.simbolo.replace('.BA', '')}</b><span>{a.nombre}</span></div><Chip accion={a.accion} /></header>
      <div className="inv-conv"><span>Convicción</span><b>{a.conviccion}/100</b><i><em style={{ width: a.conviccion + '%' }} /></i></div>
      <p className="inv-tesis">{a.tesis.map((t, i) => <span key={i}>{t}</span>)}</p>
      <dl className="inv-dl">
        <div><dt>Precio</dt><dd>{precio(a)}</dd></div>
        {a.plan && (compra || a.tenencia) && <div><dt>{compra ? 'Invalidación' : 'Stop de la posición'}</dt><dd>{num(a.plan.stop)} <small>({pct(-a.plan.riesgo_pct)}, {a.plan.metodo})</small></dd></div>}
        {a.plan && compra && <div><dt>Objetivos</dt><dd>{a.plan.objetivos.map(o => num(o)).join(' · ')}</dd></div>}
        {a.tamano && compra && <div><dt>Tamaño sugerido</dt><dd>{a.tamano.usd ? usd(a.tamano.usd) : 'Cargá el capital en Configuración'}{a.tamano.usd > 0 && a.tamano.recortes.length > 0 && <small> · {a.tamano.recortes.join(', ')}</small>}</dd></div>}
        {e && <div><dt>Escenarios a {e.dias} días</dt><dd>{e.alcista.prob} % {pct(e.alcista.ret, 0)} · {e.base.prob} % {pct(e.base.ret, 0)} · {e.bajista.prob} % {pct(e.bajista.ret, 0)}</dd></div>}
      </dl>
      <p className="inv-mini"><b>Por qué no es más alta:</b> {a.no_es_mas_alta.join('. ')}.</p>
      {a.razones.length > 0 && <p className="inv-mini">{a.razones.join('. ')}.</p>}
      <footer><Frescura a={a} />{abrir && <button className="btn btn-ghost btn-sm" onClick={() => abrir(a.simbolo)}>Ver detalle</button>}</footer>
    </article>
  );
}

// ─── Mesa de hoy ───
type Paso = { tipo: 'vender' | 'reducir' | 'comprar' | 'recortar' | 'esperar'; simbolo: string | null; titulo: string; monto_usd: number | null; opcional?: boolean; motivos: string[]; alternativa: string | null };
type Plan = { pasos: Paso[]; cerca: { simbolo: string; nombre: string; score: number; porque: string }[]; resumen: string; liquidez_actual_usd: number; liquidez_final_usd: number; libera_usd: number; notas: string[] };
type Resultado = { invertido_usd: number; valor_posiciones_usd: number; liquidez_usd: number; total_usd: number; resultado_usd: number; resultado_pct: number | null; estado: 'ganancia' | 'perdida' | 'parejo' | 'sin_dato'; hoy_usd: number; hoy_pct: number | null; mejor: { simbolo: string; usd: number } | null; peor: { simbolo: string; usd: number } | null; ganan: number; pierden: number; por_posicion: { simbolo: string; usd: number; pct: number }[] };
type Mesa = { plan: Plan; at: number; ms: number; macro: { regimen: any; dolar: any; datos: any }; ideas: Activo[]; ventas: Activo[]; cartera: any; eventos: { simbolo: string; nombre: string; fecha: number; que: string }[]; avisos: any[]; salud: any[]; defensivo: boolean; errores: string[]; cfg: { capital_usd: number; horizonte: string; pausa: boolean } };
function Mesa({ abrir, go }: { abrir: (s: string) => void; go: (s: string) => void }) {
  const m = useMotor<Mesa>('mesa', {}, 5 * 60000);
  const [escaneando, setEsc] = useState(false);
  const escanear = async () => { setEsc(true); await m.recargar('escanear'); setEsc(false); toast('Análisis actualizado'); };
  const d = m.data;
  return <>
    <TvWidget tipo="ticker-tape" alto={46} config={{ symbols: [{ proName: 'FOREXCOM:SPXUSD', title: 'S&P 500' }, { proName: 'FOREXCOM:NSXUSD', title: 'Nasdaq 100' }, { proName: 'AMEX:ARGT', title: 'Argentina (ARGT)' }, { proName: 'BITSTAMP:BTCUSD', title: 'Bitcoin' }, { proName: 'CAPITALCOM:DXY', title: 'DXY' }, { proName: 'TVC:US10Y', title: 'Tasa 10 años' }], showSymbolLogo: false, displayMode: 'adaptive' }} />
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      <div className="inv-bar">
        <span>Actualizado {hora(d.at)} · {d.ms} ms · horizonte {d.cfg.horizonte}</span>
        <button className="btn btn-ghost btn-sm" onClick={escanear} disabled={escaneando}><RefreshCw size={15} className={escaneando ? 'spin' : ''} /> {escaneando ? 'Analizando…' : 'Analizar ahora'}</button>
      </div>
      {d.cfg.pausa && <div className="inv-alerta"><Power size={16} /> El motor está en pausa (interruptor general en Configuración): no emite compras.</div>}
      {d.defensivo && <div className="inv-alerta">Modo defensivo: la cartera pasó la caída máxima tolerada. Se frenan compras nuevas y los tamaños van a la mitad.</div>}
      {!d.cfg.capital_usd && <div className="inv-alerta">Falta cargar el capital: sin eso no hay tamaño sugerido ni rebalanceo. <button className="btn btn-primary btn-sm" onClick={() => go('config')}>Cargar capital</button></div>}
      {d.cartera.filas.length > 0 && <ResultadoGeneral r={d.cartera.resultado} />}
      <div className="inv-reg">
        {(['global', 'argentina'] as const).map(k => { const r = d.macro.regimen[k]; return <div key={k} className={r.regimen === 'risk-on' ? 'on' : ''}><span>{k === 'global' ? 'Régimen global' : 'Régimen Argentina'}</span><b>{r.regimen === 'sin_dato' ? 'Sin dato' : r.regimen}</b><small>{signo(r.score)} · {r.evidencia.slice(0, 2).map((e: any) => e.txt).join(' · ')}</small></div>; })}
        <div><span>Dólar MEP / CCL</span><b>{ars(d.macro.dolar?.mep?.venta)} / {ars(d.macro.dolar?.ccl?.venta)}</b><small>Brecha {pct(d.macro.datos.brecha, 0, false)} · riesgo país {d.macro.datos.riesgo_pais ?? '—'}</small></div>
        <div><span>Cartera</span><b>{usd(d.cartera.total_usd)}</b><small>{d.cartera.filas.length} posiciones · liquidez {usd(d.cartera.liquidez_usd)}</small></div>
      </div>
      <h2 className="inv-h2">Qué haría hoy</h2>
      <PlanHoy plan={d.plan} abrir={abrir} />
      <h2 className="inv-h2">Preguntale al consultor</h2>
      <Consultor />
      <h2 className="inv-h2">Mejores ideas de compra</h2>
      {d.ideas.length ? <div className="inv-grid">{d.ideas.map(a => <Tarjeta key={a.simbolo} a={a} abrir={abrir} />)}</div> : <p className="inv-vacio">Hoy ningún activo pasa el umbral de compra. No hacer nada también es una decisión.</p>}
      <h2 className="inv-h2">Vender o reducir</h2>
      {d.ventas.length ? <div className="inv-grid">{d.ventas.map(a => <Tarjeta key={a.simbolo} a={a} abrir={abrir} />)}</div> : <p className="inv-vacio">{d.cartera.filas.length ? 'Ninguna posición pide vender o reducir.' : 'Cargá la cartera para recibir alertas de venta.'}</p>}
      <div className="inv-2">
        <section><h2 className="inv-h2">Eventos próximos</h2>{d.eventos.length ? <ul className="inv-list">{d.eventos.map(e => <li key={e.simbolo}><button onClick={() => abrir(e.simbolo)}><b>{e.simbolo.replace('.BA', '')}</b> {e.que}</button><span>{fecha(e.fecha)}</span></li>)}</ul> : <p className="inv-vacio">Sin balances en los próximos 14 días.</p>}</section>
        <section><h2 className="inv-h2">Últimos avisos</h2>{d.avisos.length ? <ul className="inv-list">{d.avisos.map(a => <li key={a.id}><span>{a.texto}</span><span>{hora(a.at)}</span></li>)}</ul> : <p className="inv-vacio">Todavía no hubo avisos.</p>}</section>
      </div>
      <h2 className="inv-h2">Salud de los datos</h2>
      <div className="inv-salud">{d.salud.map(p => <span key={p.id} className={p.cortado || (p.err && !p.ok) ? 'mal' : ''}>{p.nombre}: {p.cortado ? 'en pausa' : p.ok ? `ok, ${p.ms} ms` : p.err ? 'con errores' : 'sin usar'}</span>)}</div>
      {d.errores.length > 0 && <p className="inv-mini">No se pudo analizar: {d.errores.join(' · ')}</p>}
    </>}
  </>;
}

// ─── Resultado general: en verde o en rojo, y cuánto ───
function ResultadoGeneral({ r }: { r: Resultado }) {
  if (!r || r.estado === 'sin_dato') return null;
  const Icono = r.estado === 'ganancia' ? TrendingUp : r.estado === 'perdida' ? TrendingDown : Minus;
  const titulo = r.estado === 'ganancia' ? 'En ganancia' : r.estado === 'perdida' ? 'En pérdida' : 'Parejo';
  const con = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '') + usd(Math.abs(x));
  return <section className={'inv-resultado ' + r.estado} aria-label="Resultado general de la cartera">
    <div className="inv-res-main"><Icono size={26} aria-hidden /><div><span>{titulo} desde que invirtieron</span><b>{con(r.resultado_usd)}{r.resultado_pct != null && <em> {pct(r.resultado_pct)}</em>}</b></div></div>
    <div className="inv-res-datos">
      <div><span>Pusieron</span><b>{usd(r.invertido_usd)}</b></div>
      <div><span>Hoy valen</span><b>{usd(r.valor_posiciones_usd)}</b></div>
      <div><span>Hoy se movió</span><b>{con(r.hoy_usd)}{r.hoy_pct != null && <small> {pct(r.hoy_pct)}</small>}</b></div>
      <div><span>Ganan / pierden</span><b>{r.ganan} / {r.pierden}</b></div>
    </div>
    {r.mejor && r.peor && r.mejor.simbolo !== r.peor.simbolo && <p className="inv-res-pie">Lo que más suma: {r.mejor.simbolo.replace('.BA', '')} ({con(r.mejor.usd)}). Lo que más resta: {r.peor.simbolo.replace('.BA', '')} ({con(r.peor.usd)}).{r.liquidez_usd > 0 && ` Además hay ${usd(r.liquidez_usd)} en efectivo.`}</p>}
  </section>;
}

// ─── Plan de hoy ───
const ROTULO: Record<Paso['tipo'], string> = { vender: 'Vender', reducir: 'Reducir', comprar: 'Comprar', recortar: 'Opcional', esperar: 'Esperar' };
function PlanHoy({ plan, abrir }: { plan?: Plan; abrir: (s: string) => void }) {
  if (!plan) return null;
  return <section className="inv-plan">
    <p className="inv-plan-res"><b>{plan.resumen}</b>{plan.libera_usd > 0 && <> · liberan {usd(plan.libera_usd)}</>}{plan.liquidez_final_usd > 0 && <> · quedan {usd(plan.liquidez_final_usd)} en efectivo</>}</p>
    <ol className="inv-pasos">{plan.pasos.map((p, i) => <li key={i} className={'paso ' + p.tipo}>
      <span className="paso-tipo">{ROTULO[p.tipo]}</span>
      <div><b>{p.simbolo ? <button className="inv-link" onClick={() => abrir(p.simbolo!)}>{p.titulo}</button> : p.titulo}{p.monto_usd != null && <> · {usd(p.monto_usd)}</>}{p.opcional && <small> opcional</small>}</b>
        {p.motivos.map((m, j) => <span key={j}>{m}</span>)}{p.alternativa && <span className="alt">{p.alternativa}</span>}</div>
    </li>)}</ol>
    {plan.cerca.length > 0 && <div className="inv-cerca"><span>Lo mejor puntuado que no tienen (todavía no se compra; pasá el cursor para ver por qué):</span>{plan.cerca.map(c => <button key={c.simbolo} className="btn btn-ghost btn-sm" onClick={() => abrir(c.simbolo)} title={c.porque}>{c.simbolo.replace('.BA', '')} · {c.score}</button>)}</div>}
    {plan.notas.map(n => <p key={n} className="inv-mini">{n}</p>)}
    <p className="inv-mini">Es una sugerencia calculada con las reglas del panel: nada se opera desde acá. La decisión y la orden las hacen ustedes en su app.</p>
  </section>;
}

// ─── Radar ───
type Orden = 'score' | 'conviccion' | 'tec' | 'fund' | 'd1' | 'm1';
function Radar({ abrir }: { abrir: (s: string) => void }) {
  const m = useMotor<{ at: number; activos: Activo[] }>('radar', {}, 5 * 60000);
  const [q, setQ] = useState(''), [tipo, setTipo] = useState(''), [acc, setAcc] = useState(''), [orden, setOrden] = useState<Orden>('score');
  const filas = useMemo(() => {
    const t = norm(q);
    return (m.data?.activos || []).filter(a => (!tipo || a.tipo === tipo) && (!acc || a.accion === acc) && (!t || norm(a.simbolo + ' ' + a.nombre).includes(t)))
      .sort((x, y) => (x.error ? 1 : 0) - (y.error ? 1 : 0) || ((y[orden] as number) ?? -999) - ((x[orden] as number) ?? -999));
  }, [m.data, q, tipo, acc, orden]);
  const th = (k: Orden, l: string) => <th><button className={orden === k ? 'on' : ''} onClick={() => setOrden(k)}>{l}</button></th>;
  return <>
    <Estado error={m.error} cargando={m.cargando} nada={!m.data} />
    {m.data && <>
      <div className="cl-f">
        <div className="search-bar"><Search size={16} /><input placeholder="Buscar activo" aria-label="Buscar activo" value={q} onChange={e => setQ(e.target.value)} /></div>
        <select className="select" aria-label="Tipo" value={tipo} onChange={e => setTipo(e.target.value)}><option value="">Todos los tipos</option>{Object.entries(TIPOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="select" aria-label="Señal" value={acc} onChange={e => setAcc(e.target.value)}><option value="">Todas las señales</option>{Object.entries(ACCION).map(([k, v]) => <option key={k} value={k}>{v.txt}</option>)}</select>
      </div>
      <div className="inv-tabla"><table>
        <thead><tr><th>Activo</th><th>Precio</th>{th('d1', 'Día')}{th('m1', 'Mes')}{th('score', 'Puntaje')}{th('tec', 'Técnico')}{th('fund', 'Fund.')}<th>Macro</th><th>Señal</th>{th('conviccion', 'Conv.')}<th>Dato</th></tr></thead>
        <tbody>{filas.map(a => a.error ? <tr key={a.simbolo}><td><b>{a.simbolo}</b></td><td colSpan={10} className="inv-mini">{a.error}</td></tr> : (
          <tr key={a.simbolo} onClick={() => abrir(a.simbolo)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && abrir(a.simbolo)}>
            <td><b>{a.simbolo.replace('.BA', '')}</b><small>{TIPOS[a.tipo]}{a.tenencia ? ' · en cartera' : ''}</small></td>
            <td>{precio(a)}</td><td>{pct(a.d1)}</td><td>{pct(a.m1)}</td><td><b>{signo(a.score)}</b></td><td>{signo(a.tec)}</td><td>{a.fund == null ? '—' : signo(a.fund)}</td><td>{a.macro == null ? '—' : signo(a.macro)}</td>
            <td><Chip accion={a.accion} /></td><td>{a.conviccion}</td><td>{a.stale ? <span className="inv-fresco viejo">VIEJO</span> : a.calidad.estado === 'dudosa' ? <span className="inv-fresco viejo">DUDOSO</span> : <small>{a.calidad.estado === 'verificada' ? 'cruzado' : '1 fuente'}</small>}</td>
          </tr>))}</tbody>
      </table></div>
      <p className="inv-mini">Puntaje = técnico, fundamental, macro y riesgo combinados con los pesos del horizonte elegido. Las señales salen sólo de velas cerradas.</p>
    </>}
  </>;
}

// ─── Cartera ───
type Pos = Row & { simbolo: string; cantidad: number; costo: number; dolar_compra: number | null; stop: number | null; bolsillo: string; nota: string; fecha: number };
type ActRow = Row & { simbolo: string; nombre: string; tipo: string; moneda: string; tv: string; subyacente: string; ratio: number | null; activo: boolean };
function Evolucion() {
  const h = useTable<Row & { fecha: string; usd: number; costo?: number }>('inv_cartera_hist');
  const pts = useMemo(() => [...h.rows].sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).slice(-120), [h.rows]);
  if (pts.length < 2) return <p className="inv-mini">La evolución de la cartera día a día aparece acá desde el segundo día de datos (hoy hay {pts.length}).</p>;
  const hay = pts.some(p => p.costo);
  return <section className="inv-evol"><h2 className="inv-h2">Cómo viene la cartera</h2>
    <div className="inv-evol-graf"><ResponsiveContainer width="100%" height={180}><LineChart data={pts}><XAxis dataKey="fecha" tick={{ fontSize: 11 }} minTickGap={30} /><YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={44} /><Tooltip formatter={(v: any) => usd(Number(v))} /><Line type="monotone" dataKey="usd" name="Valen" stroke="#fff" strokeWidth={2} dot={false} />{hay && <Line type="stepAfter" dataKey="costo" name="Pusieron" stroke="#8a8a8a" strokeDasharray="4 3" dot={false} />}</LineChart></ResponsiveContainer></div>
    {hay && <p className="inv-mini">Línea blanca: lo que vale hoy. Línea punteada: lo que pusieron. Si la blanca está arriba, van ganando.</p>}</section>;
}

function Cartera({ abrir }: { abrir: (s: string) => void }) {
  const m = useMotor<any>('cartera');
  const pos = useTable<Pos>('inv_posiciones'), acts = useTable<ActRow>('inv_activos');
  const [edit, setEdit] = useState<Partial<Pos> | null>(null);
  const refrescar = async () => { await post('invest', { que: 'escanear' }); m.recargar(); };
  const [sync, setSync] = useState('');
  const traerIol = async () => { setSync('Trayendo de IOL…'); const { data: r, error } = await post('invest', { que: 'iol_sincronizar' }); if (error || !r) { setSync(error?.message || 'No se pudo traer de IOL'); return; } setSync(`${r.posiciones} posiciones de IOL${r.fuera?.length ? ` (${r.fuera.length} fuera del universo: se valúan con el precio de IOL)` : ''}.`); m.recargar(); };
  const borrar = async (p: Pos) => { if (!confirm(`¿Sacar ${p.simbolo} de la cartera?`)) return; await saveAll([deleteOp('inv_posiciones', p.id)]); refrescar(); };
  const d = m.data;
  return <>
    <div className="inv-bar"><span>{d ? `Valuado ${d.dolar_ref ? 'al dólar ' + num(d.dolar_ref) : ''}` : ''}{d?.iol?.conectado && ` · IOL ${d.iol.error ? 'con error: ' + d.iol.error : d.iol.at ? 'sincronizado ' + hora(d.iol.at) : 'conectado'}`}{sync && ` · ${sync}`}</span>
      <span className="row">{d?.iol?.conectado && <button className="btn btn-ghost btn-sm" onClick={traerIol}>Traer de IOL</button>}<button className="btn btn-primary btn-sm" onClick={() => setEdit({ cantidad: 0, costo: 0 })}><Plus size={15} /> Cargar posición</button></span></div>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      <div className="cl-top">
        <div><span>Total</span><b>{usd(d.total_usd)}</b></div><div><span>Resultado</span><b>{d.resultado?.resultado_pct != null ? pct(d.resultado.resultado_pct) : '—'}<small>{d.resultado?.estado !== 'sin_dato' ? usd(d.resultado?.resultado_usd) : ''}</small></b></div><div><span>En pesos</span><b>{ars(d.total_ars)}</b></div>
        <div><span>Caída desde el pico</span><b>{pct(d.caida_actual)}</b></div><div><span>Caída máxima tolerada</span><b>{pct(-d.caida_max_tolerada, 0)}</b></div>
      </div>
      {d.filas.length > 0 && <ResultadoGeneral r={d.resultado} />}
      <Evolucion />
      {d.filas.length === 0 ? <p className="inv-vacio">{d.iol?.conectado ? 'IOL está conectado y la cuenta no tiene posiciones. También podés cargar otras a mano.' : 'Cargá las posiciones a mano, o conectá IOL (IOL_USUARIO e IOL_CLAVE en el servidor) para que se copien solas.'} Con la cartera cargada el motor dice qué reducir o vender, y arma los rebalanceos.</p> : <>
        <div className="inv-tabla"><table>
          <thead><tr><th>Activo</th><th>Cantidad</th><th>Costo</th><th>Precio</th><th>Valor</th><th>Resultado</th><th>Peso</th><th>Señal</th><th /></tr></thead>
          <tbody>{d.filas.map((f: any) => <tr key={f.simbolo}>
            <td onClick={() => abrir(f.simbolo)}><b>{f.simbolo.replace('.BA', '')}</b><small>{f.error || f.nota || TIPOS[f.tipo]}</small></td>
            <td>{cant(f.cantidad)}</td><td>{num(f.costo)}</td><td>{num(f.precio)}</td><td>{usd(f.usd)}<small>{f.moneda === 'ARS' ? ars(f.ars) : ''}</small></td>
            <td>{pct(f.ganancia)}<small>{f.ganancia_usd != null ? usd(f.ganancia_usd) : ''}</small></td><td>{pct(f.peso, 1, false)}{f.peso > d.cfg.max_por_activo && <small>sobre el tope</small>}</td>
            <td>{f.accion && <Chip accion={f.accion as Accion} />}</td>
            <td>{pos.rows.filter(p => p.simbolo === f.simbolo).map(p => <span key={p.id} className="row"><button className="btn btn-ghost btn-icon" aria-label="Editar" onClick={() => setEdit(p)}>✎</button><button className="btn btn-ghost btn-icon" aria-label="Borrar" onClick={() => borrar(p)}><Trash2 size={15} /></button></span>)}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="inv-2">
          <section><h2 className="inv-h2">Por clase y moneda</h2>{[d.por_tipo, d.por_moneda].map((o: Record<string, number>, i: number) => <div key={i} className="inv-pesos">{Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k}><span>{TIPOS[k] || k}</span><i><em style={{ width: v * 100 + '%' }} /></i><b>{pct(v, 0, false)}</b></div>)}</div>)}
            <p className="inv-mini">Concentración (Herfindahl): {num(d.concentracion, 2)}. Más de 0,25 es una cartera concentrada.</p></section>
          <section><h2 className="inv-h2">Correlaciones (120 días)</h2>{d.correlaciones.simbolos.length > 1 ? <div className="inv-tabla"><table className="inv-corr"><thead><tr><th />{d.correlaciones.simbolos.map((s: string) => <th key={s}>{s.replace('.BA', '')}</th>)}</tr></thead>
            <tbody>{d.correlaciones.matriz.map((r: (number | null)[], i: number) => <tr key={i}><th>{d.correlaciones.simbolos[i].replace('.BA', '')}</th>{r.map((v, j) => <td key={j} className={i !== j && v != null && v > 0.8 ? 'alto' : ''}>{v == null ? '—' : num(v, 2)}</td>)}</tr>)}</tbody></table></div> : <p className="inv-vacio">Hacen falta dos posiciones o más.</p>}
            <p className="inv-mini">Arriba de 0,8: se mueven casi igual, diversifican poco.</p></section>
        </div>
      </>}
    </>}
    {edit && <PosModal value={edit} activos={acts.rows.filter(a => a.activo !== false)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refrescar(); }} />}
  </>;
}
function PosModal({ value, activos, onClose, onSaved }: { value: Partial<Pos>; activos: ActRow[]; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<Partial<Pos>>(value);
  const a = activos.find(x => x.simbolo === p.simbolo);
  const guardar = async () => {
    if (!p.simbolo || !(Number(p.cantidad) > 0)) return toast('Elegí el activo y la cantidad', 'error');
    const body = { simbolo: p.simbolo, cantidad: Number(p.cantidad), costo: Number(p.costo) || 0, dolar_compra: Number(p.dolar_compra) || null, stop: Number(p.stop) || null, bolsillo: p.bolsillo || '', nota: p.nota || '' };
    const err = await saveAll([p.id ? updateOp('inv_posiciones', p.id, body) : insertOp('inv_posiciones', body)]);
    if (!err) onSaved();
  };
  return <Modal title={p.id ? 'Editar posición' : 'Cargar posición'} onClose={onClose} actions={<><button className="btn btn-ghost" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={guardar}>Guardar</button></>}>
    <Field label="Activo"><select className="select" value={p.simbolo || ''} onChange={e => setP({ ...p, simbolo: e.target.value })}><option value="">Elegí</option>{activos.map(x => <option key={x.simbolo} value={x.simbolo}>{x.simbolo} · {x.nombre}</option>)}</select></Field>
    <Field label="Cantidad"><Num label="Cantidad" value={p.cantidad || 0} onChange={n => setP({ ...p, cantidad: n })} /></Field>
    <Field label={`Precio promedio de compra (${a?.moneda || 'moneda del activo'})`}><Num label="Costo" value={p.costo || 0} onChange={n => setP({ ...p, costo: n })} /></Field>
    {a?.moneda === 'ARS' && <Field label="Dólar del día de compra" help="Opcional: para medir el resultado en dólares de verdad"><Num label="Dólar de compra" value={p.dolar_compra || 0} onChange={n => setP({ ...p, dolar_compra: n })} /></Field>}
    <Field label="Stop" help="Opcional. Si el precio lo toca, la señal pasa a Vender"><Num label="Stop" value={p.stop || 0} onChange={n => setP({ ...p, stop: n })} /></Field>
    <Field label="Bolsillo"><select className="select" value={p.bolsillo || ''} onChange={e => setP({ ...p, bolsillo: e.target.value })}><option value="">Sin bolsillo</option><option value="largo">Largo plazo</option><option value="tactico">Táctico</option><option value="cripto">Cripto</option></select></Field>
  </Modal>;
}

// ─── Rebalanceo ───
function Rebalanceo({ abrir }: { abrir: (s: string) => void }) {
  const m = useMotor<any>('rebalanceo');
  const [ia, setIa] = useState<Record<string, any>>({}), [pidiendo, setPid] = useState('');
  const pedirIA = async (vender: string, comprar: string) => {
    const k = vender + '>' + comprar; setPid(k);
    const r = await post('invest', { que: 'critica', vender, comprar }); setPid('');
    if (r.error) return toast(r.error.message, 'error');
    if (r.data?.error) toast(r.data.error, 'error'); else setIa(x => ({ ...x, [k]: r.data }));
  };
  const d = m.data;
  return <>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      {d.sin_capital && <div className="inv-alerta">Cargá el capital y la liquidez en Configuración para calcular tamaños y rotaciones.</div>}
      {!d.propuestas.length ? <p className="inv-vacio">No hay ideas de compra con convicción suficiente que pidan financiarse vendiendo algo. Cuando aparezcan, acá se comparan contra lo que tienen.</p>
        : d.propuestas.map((p: any) => <section key={p.comprar} className="inv-reb">
          <h2 className="inv-h2">Comprar <button className="inv-link" onClick={() => abrir(p.comprar)}>{p.comprar.replace('.BA', '')}</button> por {usd(p.monto_usd)} {p.conviccion ? `(convicción ${p.conviccion})` : ''}</h2>
          {p.financiar === 'liquidez' ? <p className="inv-mini">{p.condicion}.</p> : <>
            <p className="inv-mini">Liquidez {usd(p.liquidez_usd)}: faltan {usd(p.falta_usd)}. Candidatos para financiarla, de mejor a peor ventaja neta:</p>
            {!p.pares.length && <p className="inv-vacio">No hay posiciones para vender: cargá la cartera.</p>}
            {p.pares.map((r: any) => { const k = r.vender + '>' + r.comprar, c = ia[k] || r.critica; return <article key={k} className={`inv-card${r.veredicto === 'EJECUTAR' ? ' hot' : ''}`}>
              <header><div><b>Vender {r.vender.replace('.BA', '')} → comprar {r.comprar.replace('.BA', '')}</b><span>{r.motivo} · hasta {usd(r.monto_usd)}</span></div><span className={`inv-acc${r.veredicto === 'EJECUTAR' ? ' hot' : ''}`}>{r.veredicto === 'EJECUTAR' ? 'Ejecutar' : r.veredicto === 'ESPERAR' ? 'Esperar' : 'Descartar'}</span></header>
              <dl className="inv-dl">
                <div><dt>Ventaja bruta esperada</dt><dd>{pct(r.edge_bruto)}</dd></div>
                <div><dt>Costos ida y vuelta</dt><dd>{pct(-r.costos.total)} <small>venta {pct(r.costos.venta, 2, false)}, compra {pct(r.costos.compra, 2, false)}{r.costos.cambio ? `, cambio ${pct(r.costos.cambio, 1, false)}` : ''}{r.costos.impuesto ? `, impuesto estimado ${pct(r.costos.impuesto, 1, false)}` : ''}, rotación {pct(r.costos.rotacion, 1, false)}</small></dd></div>
                <div><dt>Ventaja neta</dt><dd><b>{pct(r.edge_neto)}</b> <small>umbral {pct(d.umbral_edge, 1, false)}</small></dd></div>
                <div><dt>Diferencia de convicción</dt><dd>{signo(r.delta_conviccion)}</dd></div>
                <div><dt>Correlación entre los dos</dt><dd>{r.correlacion_b_cartera == null ? '—' : num(r.correlacion_b_cartera, 2)}</dd></div>
              </dl>
              {r.condicion && <p className="inv-mini"><b>Condición:</b> {r.condicion}.</p>}
              <div className="inv-critica">
                <p><b>{c.motor === 'reglas' ? 'Crítica (por reglas)' : `Crítica de ${c.modelo || 'Claude'}${c.cache ? ' (guardada)' : ''}`}:</b> {c.defensa_no_cambiar || c.lectura}</p>
                {(c.objeciones || []).length > 0 && <ul>{c.objeciones.map((o: string, i: number) => <li key={i}>{o}</li>)}</ul>}
                {(c.sesgos || []).map((s: any, i: number) => <p key={i} className="inv-mini"><b>{s.sesgo}:</b> {s.txt}</p>)}
                <p className="inv-mini"><b>Pre-mortem:</b> {c.premortem}</p>
                {(c.desacuerdos || []).length > 0 && <p className="inv-mini"><b>Desacuerdos:</b> {c.desacuerdos.join(' · ')}</p>}
                <p className="inv-mini"><b>Para aprobarlo:</b> {(c.condiciones_para_aprobar || []).join(' · ') || '—'}</p>
                <p className="inv-mini"><b>Alternativas:</b> {(c.alternativas || []).join(' · ')}</p>
                {c.motor === 'reglas' && <button className="btn btn-ghost btn-sm" onClick={() => pedirIA(r.vender, r.comprar)} disabled={pidiendo === k}><Sparkles size={15} /> {pidiendo === k ? 'Pensando…' : 'Pedir crítica a Claude'}</button>}
              </div>
            </article>; })}
          </>}
        </section>)}
      <p className="inv-mini">Los impuestos se estiman con el parámetro de Configuración: validarlo con el contador. Nada se ejecuta desde acá.</p>
    </>}
  </>;
}

// ─── Macro ───
function Macro() {
  const m = useMotor<any>('macro');
  const d = m.data;
  const dol: [string, string][] = [['oficial', 'Oficial'], ['mep', 'MEP'], ['ccl', 'CCL'], ['blue', 'Blue'], ['mayorista', 'Mayorista'], ['cripto', 'Cripto']];
  return <>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      <div className="inv-reg">{(['global', 'argentina'] as const).map(k => <div key={k} className={d.regimen[k].regimen === 'risk-on' ? 'on' : ''}><span>{k === 'global' ? 'Global' : 'Argentina'}</span><b>{d.regimen[k].regimen}</b><small>{d.regimen[k].evidencia.map((e: any) => e.txt).join(' · ')}</small></div>)}</div>
      <div className="inv-2">
        <section><h2 className="inv-h2">Dólar</h2><div className="inv-tabla"><table><thead><tr><th>Tipo</th><th>Compra</th><th>Venta</th><th>Hora</th></tr></thead><tbody>{dol.map(([k, l]) => d.dolar?.[k] && <tr key={k}><td>{l}</td><td>{ars(d.dolar[k].compra)}</td><td><b>{ars(d.dolar[k].venta)}</b></td><td><small>{hora(d.dolar[k].as_of)}</small></td></tr>)}</tbody></table></div>
          <p className="inv-mini">Brecha CCL vs. oficial: {pct(d.datos.brecha, 1, false)}. Fuente: DolarApi (comunitaria), cruzada con el CCL implícito de los CEDEARs.</p></section>
        <section><h2 className="inv-h2">BCRA</h2><div className="inv-tabla"><table><tbody>{d.bcra && Object.entries(d.bcra).filter(([k]) => k !== 'reservas_serie').map(([k, v]: [string, any]) => <tr key={k}><td>{v.unidad}</td><td><b>{num(v.v)}</b></td><td><small>{v.fecha}</small></td></tr>)}</tbody></table></div></section>
      </div>
      <div className="inv-2">
        <section><h2 className="inv-h2">Riesgo país</h2><Serie datos={d.riesgo_pais.map((x: any) => ({ x: x.t, y: x.v }))} /></section>
        <section><h2 className="inv-h2">Inflación mensual</h2><Serie datos={d.inflacion.map((x: any) => ({ x: x.t, y: x.v }))} sufijo=" %" /></section>
      </div>
      <h2 className="inv-h2">Mercados globales</h2>
      <div className="inv-tabla"><table><thead><tr><th>Índice</th><th>Último</th><th>Día</th><th>Mes</th><th>Año</th></tr></thead><tbody>{d.global.map((g: any) => <tr key={g.simbolo}><td>{g.nombre}</td><td><b>{num(g.precio)}</b></td><td>{pct(g.d1)}</td><td>{pct(g.m1)}</td><td>{pct(g.a1)}</td></tr>)}</tbody></table></div>
      <h2 className="inv-h2">Calendario económico</h2>
      <TvWidget tipo="events" alto={460} config={{ importanceFilter: '0,1', countryFilter: 'ar,us' }} />
      {d.errores.length > 0 && <p className="inv-mini">Faltó: {d.errores.join(' · ')}</p>}
    </>}
  </>;
}
function Serie({ datos, sufijo = '' }: { datos: { x: number; y: number }[]; sufijo?: string }) {
  if (!datos.length) return <p className="inv-vacio">Sin datos.</p>;
  return <div className="inv-serie"><ResponsiveContainer width="100%" height={180}><LineChart data={datos}><XAxis dataKey="x" hide /><YAxis domain={['auto', 'auto']} width={44} tick={{ fill: '#929292', fontSize: 11 }} /><Tooltip contentStyle={{ background: '#141414', border: '1px solid #282828' }} labelFormatter={v => fecha(Number(v))} formatter={(v: any) => [num(Number(v)) + sufijo, '']} /><Line dataKey="y" stroke="#f4f4f4" dot={false} strokeWidth={1.6} isAnimationActive={false} /></LineChart></ResponsiveContainer><small>Último: {num(datos.at(-1)!.y)}{sufijo} · {fecha(datos.at(-1)!.x)}</small></div>;
}

// ─── Alertas ───
type Alerta = Row & { simbolo: string; tipo: string; valor: number; activa: boolean; disparada_at: number | null };
const TIPO_AL: Record<string, string> = { precio_sobre: 'Precio sube a', precio_bajo: 'Precio baja a', conviccion: 'Señal de compra con convicción de' };
type Msg = { rol: 'user' | 'assistant'; texto: string };
const PREGUNTAS = ['¿Qué haría hoy con nuestra cartera?', '¿Está bien repartida la plata?', '¿Qué riesgos ves ahora?', '¿Hay algo para comprar con lo que tenemos?', 'Explicame las señales de hoy'];
function Consultor() {
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(localStorage.getItem('inv_chat') || '[]'); } catch { return []; } });
  const [txt, setTxt] = useState(''), [pensando, setPensando] = useState(false), [error, setError] = useState(''), [info, setInfo] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  useEffect(() => { localStorage.setItem('inv_chat', JSON.stringify(msgs.slice(-30))); fin.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs, pensando]);
  const enviar = async (t = txt) => {
    t = t.trim(); if (!t || pensando) return;
    const nuevos: Msg[] = [...msgs, { rol: 'user', texto: t }];
    setMsgs(nuevos); setTxt(''); setPensando(true); setError('');
    const { data, error: e } = await post<{ respuesta: string; datos_al: string; restantes: number }>('invest', { que: 'chat', mensajes: nuevos.slice(-12) });
    setPensando(false);
    if (e || !data) { setError(e?.message || 'No hubo respuesta'); return; }
    setMsgs([...nuevos, { rol: 'assistant', texto: data.respuesta }]);
    setInfo(`Con datos de las ${hora(Date.parse(data.datos_al))} · quedan ${data.restantes} mensajes hoy`);
  };
  return <div className="inv-chat">
    <div className="inv-bar"><span>Habla con Claude usando la cartera y los números reales del panel. Analiza y recomienda: no manda órdenes ni reemplaza a un asesor matriculado.</span>
      {msgs.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => { if (confirm('¿Empezar una conversación nueva?')) { setMsgs([]); setError(''); setInfo(''); } }}>Conversación nueva</button>}</div>
    <div className="inv-chat-lista" aria-live="polite">
      {msgs.length === 0 && <div className="inv-chat-vacio"><Sparkles size={18} /><p>Preguntale lo que le preguntarías a un analista de inversiones: qué hacer con la cartera, si conviene comprar o vender algo, qué riesgos hay o por qué el panel marca cada señal.</p>
        <div className="inv-chat-sug">{PREGUNTAS.map(p => <button key={p} className="btn btn-ghost btn-sm" onClick={() => enviar(p)}>{p}</button>)}</div></div>}
      {msgs.map((m, i) => <div key={i} className={'inv-msg ' + (m.rol === 'user' ? 'yo' : 'ia')}>{m.texto}</div>)}
      {pensando && <div className="inv-msg ia pensando">Revisando la cartera y el mercado…</div>}
      {error && <p className="inv-chat-error" role="alert">{error}</p>}
      <div ref={fin} />
    </div>
    <form className="inv-chat-entrada" onSubmit={e => { e.preventDefault(); enviar(); }}>
      <textarea value={txt} rows={2} maxLength={2000} placeholder="Escribí tu pregunta…" aria-label="Pregunta para el consultor" onChange={e => setTxt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }} />
      <div className="inv-chat-acciones"><button className="btn btn-primary btn-sm" type="submit" disabled={pensando || !txt.trim()}><ArrowUp size={16} /> Enviar</button><small>Enter envía · Shift + Enter, línea nueva</small></div>
    </form>
    {info && <p className="inv-mini">{info}</p>}
  </div>;
}

function Alertas() {
  const al = useTable<Alerta>('inv_alertas'), av = useTable<Row & { simbolo: string; texto: string; porque: string; hacer: string; at: number }>('inv_avisos'), acts = useTable<ActRow>('inv_activos');
  const [n, setN] = useState({ simbolo: '', tipo: 'precio_sobre', valor: 0 });
  const crear = async () => { if (!n.simbolo || !n.valor) return toast('Elegí activo y valor', 'error'); if (!(await saveAll([insertOp('inv_alertas', { ...n, activa: true })]))) setN({ ...n, valor: 0 }); };
  return <>
    <section className="inv-form"><h2 className="inv-h2">Nueva alerta</h2><div className="row">
      <select className="select" aria-label="Activo" value={n.simbolo} onChange={e => setN({ ...n, simbolo: e.target.value })}><option value="">Activo</option>{acts.rows.map(a => <option key={a.id} value={a.simbolo}>{a.simbolo}</option>)}</select>
      <select className="select" aria-label="Tipo" value={n.tipo} onChange={e => setN({ ...n, tipo: e.target.value })}>{Object.entries(TIPO_AL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <Num label="Valor" value={n.valor} onChange={v => setN({ ...n, valor: v })} /><button className="btn btn-primary" onClick={crear}><Plus size={15} /> Crear</button></div>
      <p className="inv-mini">Además, cada cambio de señal (comprar, vender, reducir) avisa solo. Los avisos llegan al celular si están activadas las Notificaciones, salvo en el horario de silencio.</p></section>
    <div className="inv-2">
      <section><h2 className="inv-h2">Alertas</h2>{al.rows.length ? <ul className="inv-list">{al.rows.map(a => <li key={a.id}><span>{a.simbolo.replace('.BA', '')} · {TIPO_AL[a.tipo]} {num(a.valor)}{a.disparada_at ? ` · saltó ${hora(a.disparada_at)}` : ''}</span><span className="row"><button className="btn btn-ghost btn-sm" onClick={() => saveAll([updateOp('inv_alertas', a.id, { activa: !a.activa })])}>{a.activa ? 'Pausar' : 'Activar'}</button><button className="btn btn-ghost btn-icon" aria-label="Borrar" onClick={() => saveAll([deleteOp('inv_alertas', a.id)])}><Trash2 size={15} /></button></span></li>)}</ul> : <p className="inv-vacio">Sin alertas propias.</p>}</section>
      <section><h2 className="inv-h2">Bitácora</h2>{av.rows.length ? <ul className="inv-list">{[...av.rows].sort((x, y) => y.at - x.at).slice(0, 60).map(a => <li key={a.id} className="col"><b>{a.texto}</b><span>{a.porque}</span><span>Qué hacer: {a.hacer}</span><small>{hora(a.at)}</small></li>)}</ul> : <p className="inv-vacio">Todavía no hubo avisos.</p>}</section>
    </div>
  </>;
}

// ─── Journal ───
function Journal({ abrir }: { abrir: (s: string) => void }) {
  const m = useMotor<any>('journal');
  const d = m.data, mt = d?.metricas;
  return <>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      <div className="cl-top">
        <div><span>Recomendaciones</span><b>{mt.total}</b></div><div><span>Con resultado</span><b>{mt.cerradas}</b></div>
        <div><span>Aciertos</span><b>{pct(mt.aciertos, 0, false)}</b></div><div><span>Vs. benchmark a 1 mes</span><b>{pct(mt.vs_bench_1m)}</b></div>
        <div><span>Brier (calibración)</span><b>{mt.brier == null ? '—' : num(mt.brier, 3)}</b></div><div><span>Semanas en papel</span><b>{mt.semanas} de 12</b></div>
      </div>
      <p className="inv-mini">Todo es operación de papel. Para usar plata real hacen falta 12 semanas con el sistema sin cambios, caída dentro del límite, resultado igual o mejor que el benchmark ajustado por riesgo y buena calibración. Brier: 0 es perfecto, 0,25 es tirar una moneda.</p>
      {mt.cerradas > 0 && <div className="inv-pesos">{mt.calibracion.map((c: any) => <div key={c.tramo}><span>Convicción {c.tramo}</span><i><em style={{ width: (c.aciertos || 0) * 100 + '%' }} /></i><b>{c.n ? `${pct(c.aciertos, 0, false)} de ${c.n}` : '—'}</b></div>)}</div>}
      {!d.entradas.length ? <p className="inv-vacio">Cada vez que el motor cambia una señal a comprar, acumular, reducir o vender, queda acá con su foto de datos y después se mide contra el benchmark (SPY para dólares, el CCL para pesos, BTC para cripto).</p> :
        <div className="inv-tabla"><table><thead><tr><th>Fecha</th><th>Activo</th><th>Señal</th><th>Precio</th><th>Conv.</th><th>1 sem.</th><th>1 mes</th><th>3 meses</th><th>Bench. 1 mes</th><th>Estado</th></tr></thead>
          <tbody>{d.entradas.map((e: any) => <tr key={e.id} onClick={() => abrir(e.simbolo)}><td><small>{fecha(e.created_at)}</small></td><td><b>{e.simbolo.replace('.BA', '')}</b></td><td><Chip accion={e.accion} /></td><td>{num(e.precio)}</td><td>{e.conviccion}</td><td>{pct(e.retornos['1s'])}</td><td>{pct(e.retornos['1m'])}</td><td>{pct(e.retornos['3m'])}</td><td>{pct(e.bench['1m'])}</td><td>{{ abierta: 'Abierta', stop: 'Tocó stop', objetivo: 'Tocó objetivo', cerrada: e.cumplido ? 'Acertó' : 'Falló' }[e.estado as string]}</td></tr>)}</tbody></table></div>}
    </>}
  </>;
}

// ─── Fuentes y salud ───
function Salud() {
  const m = useMotor<any>('salud', {}, 60000);
  const d = m.data;
  return <>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {d && <>
      <div className="cl-top">
        <div><span>Último análisis</span><b>{d.escaneo ? hora(d.escaneo.at) : '—'}</b></div><div><span>Duración</span><b>{d.escaneo ? d.escaneo.ms + ' ms' : '—'}</b></div>
        <div><span>Activos con error</span><b>{d.escaneo?.errores ?? '—'}</b></div><div><span>Claude</span><b>{d.ia.conectada ? `${d.ia.hoy} hoy` : 'sin clave'}</b></div>
      </div>
      <div className="inv-tabla"><table><thead><tr><th>Proveedor</th><th>Qué da</th><th>Latencia del dato</th><th>Pedidos</th><th>Respuesta</th><th>Último bien</th><th>Estado</th></tr></thead>
        <tbody>{d.proveedores.map((p: any) => <tr key={p.id}><td><b>{p.nombre}</b><small>{p.nota}</small></td><td><small>{p.da}</small></td><td><small>{p.latencia}</small></td><td>{p.ok} bien / {p.err} mal</td><td>{p.ms ? p.ms + ' ms' : '—'}</td><td><small>{p.ultimo_ok ? hora(p.ultimo_ok) : '—'}</small></td><td>{p.cortado ? <span className="inv-fresco viejo">EN PAUSA</span> : p.ultimo_error && !p.ok ? <span className="inv-fresco viejo">{p.ultimo_error}</span> : p.ok ? 'Bien' : 'Sin usar'}</td></tr>)}</tbody></table></div>
      <p className="inv-mini">Motor {d.motor} · prompt {d.prompt} · tokens de Claude: {num(d.ia.tokens_in, 0)} de entrada y {num(d.ia.tokens_out, 0)} de salida en {d.ia.total} consultas. Un proveedor que falla 5 veces seguidas queda en pausa 5 minutos.</p>
    </>}
  </>;
}

// ─── Configuración ───
type Cfg = Record<string, any>;
const CAMPOS: [string, string, 'usd' | 'pct' | 'n', string?][] = [
  ['capital_usd', 'Capital total (US$)', 'usd'], ['liquidez_usd', 'Liquidez disponible (US$)', 'usd'],
  ['riesgo_operacion', 'Riesgo máximo por operación', 'pct', 'Del capital. Sugerido 0,5 % a 1 %'], ['max_por_activo', 'Máximo por activo', 'pct'], ['max_cripto_activo', 'Máximo por cripto', 'pct'], ['max_caida', 'Caída máxima antes del modo defensivo', 'pct'],
  ['umbral_compra', 'Puntaje para comprar', 'n'], ['histeresis', 'Histéresis (puntos para salir)', 'n'], ['umbral_reducir', 'Puntaje para reducir', 'n'], ['umbral_vender', 'Puntaje para vender', 'n'], ['min_dias_cambio', 'Días mínimos entre cambios de señal', 'n'], ['conviccion_min', 'Convicción mínima para rebalancear', 'n'],
  ['comision', 'Comisión por lado', 'pct'], ['derechos', 'Derechos de mercado', 'pct'], ['spread', 'Spread estimado', 'pct'], ['slippage', 'Deslizamiento', 'pct'], ['costo_cambio', 'Costo de pasar de pesos a dólares', 'pct'],
  ['impuesto_ganancia', 'Impuesto sobre la ganancia realizada', 'pct', 'Validarlo con el contador: cambia seguido'], ['penalizacion_rotacion', 'Penalización por rotar', 'pct'], ['umbral_edge', 'Ventaja neta mínima para rotar', 'pct'], ['max_rotaciones_semana', 'Rotaciones máximas por semana', 'n'],
  ['ia_max_dia', 'Críticas a Claude por día', 'n'], ['chat_max_dia', 'Mensajes al consultor por día', 'n'], ['silencio_desde', 'Silencio de avisos desde (hora)', 'n'], ['silencio_hasta', 'Silencio hasta (hora)', 'n'], ['escaneo_min', 'Analizar cada (minutos, en la compu)', 'n'],
];
function Config() {
  const t = useTable<Row & { data: Cfg }>('inv_config'), acts = useTable<ActRow>('inv_activos');
  const def = useMotor<Cfg>('config_default');
  const guardado = t.rows.find(r => r.id === 'global')?.data || {};
  const [c, setC] = useState<Cfg | null>(null);
  const v: Cfg = { ...(def.data || {}), ...guardado, ...(c || {}) };
  const set = (k: string, x: unknown) => setC({ ...(c || {}), [k]: x });
  const guardar = async () => { const err = await saveAll([{ table: 'inv_config', op: 'upsert', body: { id: 'global', data: { ...guardado, ...(c || {}) } } }]); if (!err) { setC(null); toast('Guardado. Recalculando…'); await post('invest', { que: 'escanear' }); } };
  const [n, setN] = useState<Partial<ActRow>>({ tipo: 'accion_ar' });
  const agregar = async () => {
    if (!n.simbolo) return toast('Poné el símbolo como lo usa Yahoo (GGAL.BA, AAPL, BTC-USD)', 'error');
    if (acts.rows.some(a => a.simbolo === n.simbolo)) return toast('Ya está en el universo', 'error');
    const moneda = n.tipo === 'accion_ar' || n.tipo === 'cedear' ? 'ARS' : 'USD';
    if (!(await saveAll([insertOp('inv_activos', { ...n, simbolo: n.simbolo.trim().toUpperCase(), moneda, nombre: n.nombre || n.simbolo, ratio: Number(n.ratio) || null, activo: true })]))) setN({ tipo: n.tipo });
  };
  if (!def.data) return <Estado error={def.error} cargando nada />;
  return <>
    <section className="inv-form">
      <div className="inv-bar"><h2 className="inv-h2">Riesgo y costos</h2><button className={`btn btn-sm ${v.pausa ? 'btn-primary' : 'btn-ghost'}`} onClick={() => set('pausa', !v.pausa)}><Power size={15} /> {v.pausa ? 'Motor en pausa: reanudar' : 'Pausar motor (interruptor general)'}</button></div>
      <Field label="Horizonte principal"><select className="select" value={v.horizonte} onChange={e => set('horizonte', e.target.value)}><option value="swing">Swing (días a semanas)</option><option value="medio">Medio (1 a 6 meses)</option><option value="largo">Largo (más de 6 meses)</option></select></Field>
      <Field label="Dólar para valuar en pesos"><select className="select" value={v.dolar_ref} onChange={e => set('dolar_ref', e.target.value)}><option value="mep">MEP</option><option value="ccl">CCL</option><option value="oficial">Oficial</option></select></Field>
      <div className="inv-campos">{CAMPOS.map(([k, l, tipo, ayuda]) => <Field key={k} label={tipo === 'pct' ? l + ' (%)' : l} help={ayuda}>
        <Num label={l} value={tipo === 'pct' ? +(Number(v[k] || 0) * 100).toFixed(3) : Number(v[k] || 0)} onChange={x => set(k, tipo === 'pct' ? x / 100 : x)} prefix={tipo === 'usd' ? 'US$' : undefined} />
      </Field>)}</div>
      <h2 className="inv-h2">Pesos del puntaje por horizonte</h2>
      <div className="inv-tabla"><table><thead><tr><th>Horizonte</th><th>Técnico</th><th>Fundamental</th><th>Macro</th><th>Sentimiento</th><th>Riesgo</th></tr></thead><tbody>{['swing', 'medio', 'largo'].map(h => <tr key={h}><td>{h}</td>{['t', 'f', 'm', 's', 'r'].map(k => <td key={k}><Num label={`${h} ${k}`} value={+((v.pesos?.[h]?.[k] ?? 0) * 100).toFixed(0)} onChange={x => set('pesos', { ...v.pesos, [h]: { ...v.pesos[h], [k]: x / 100 } })} /></td>)}</tr>)}</tbody></table></div>
      <p className="inv-mini">En porcentaje. No hace falta que sumen 100: se normalizan. Sentimiento queda en 0 hasta conectar un proveedor de noticias con puntaje.</p>
      <div className="row"><button className="btn btn-primary" onClick={guardar} disabled={!c}>Guardar cambios</button>{c && <button className="btn btn-ghost" onClick={() => setC(null)}>Descartar</button>}</div>
    </section>
    <section className="inv-form">
      <h2 className="inv-h2">Universo ({acts.rows.filter(a => a.activo !== false).length} activos)</h2>
      <div className="row inv-nuevo">
        <input className="input" placeholder="Símbolo (Yahoo)" aria-label="Símbolo" value={n.simbolo || ''} onChange={e => setN({ ...n, simbolo: e.target.value })} />
        <input className="input" placeholder="Nombre" aria-label="Nombre" value={n.nombre || ''} onChange={e => setN({ ...n, nombre: e.target.value })} />
        <select className="select" aria-label="Tipo" value={n.tipo} onChange={e => setN({ ...n, tipo: e.target.value })}>{Object.entries(TIPOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input className="input" placeholder="Símbolo TradingView (BCBA:GGAL)" aria-label="Símbolo TradingView" value={n.tv || ''} onChange={e => setN({ ...n, tv: e.target.value })} />
        {n.tipo === 'cedear' && <><input className="input" placeholder="Subyacente (AAPL)" aria-label="Subyacente" value={n.subyacente || ''} onChange={e => setN({ ...n, subyacente: e.target.value })} /><input className="input" placeholder="Ratio" aria-label="Ratio" value={n.ratio || ''} onChange={e => setN({ ...n, ratio: Number(e.target.value) || null })} /></>}
        <button className="btn btn-primary" onClick={agregar}><Plus size={15} /> Agregar</button>
      </div>
      <ul className="inv-list">{acts.rows.map(a => <li key={a.id}><span><b>{a.simbolo}</b> {a.nombre} · {TIPOS[a.tipo]}{a.ratio ? ` · ratio ${a.ratio}` : ''}</span><span className="row"><button className="btn btn-ghost btn-sm" onClick={() => saveAll([updateOp('inv_activos', a.id, { activo: a.activo === false })])}>{a.activo === false ? 'Activar' : 'Pausar'}</button><button className="btn btn-ghost btn-icon" aria-label="Borrar" onClick={() => confirm(`¿Sacar ${a.simbolo} del universo?`) && saveAll([deleteOp('inv_activos', a.id)])}><Trash2 size={15} /></button></span></li>)}</ul>
      <p className="inv-mini">Los ratios de CEDEARs cambian con los splits: si el CCL implícito se aleja más de 8 % del CCL, el activo queda como dato dudoso y no da señal de compra.</p>
    </section>
  </>;
}
