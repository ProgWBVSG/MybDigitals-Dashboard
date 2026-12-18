// Detalle de un activo: gráfico propio (Lightweight Charts con nuestros datos y señales) + widgets de TradingView.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, HistogramSeries, LineSeries, LineStyle, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { post } from './base';
import { toast } from './hooks';
import { Chip, Estado, Frescura, Puntaje, TIPOS, TvWidget, fecha, num, pct, precio, useMotor, type Activo } from './invComun';
import { Tarjeta } from './Inversiones';

type Vela = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Detalle = { activo: Activo; grafico: { velas: Vela[]; lineas: Record<string, { time: number; value: number }[]> }; mtf: Record<string, string>; prueba: { total: Prueba; tramos: { dentro_muestra: Prueba; fuera_muestra: Prueba } | null }; noticias: { titulo: string; medio: string; fecha: number; link: string }[]; journal: any[] };
type Prueba = { anios: number; retorno: number; cagr: number | null; max_caida: number; comprar_y_mantener: number; cagr_cym: number | null; max_caida_cym: number; operaciones: number; aciertos: number | null; factor_ganancia: number | null; exposicion: number; sharpe: number | null; costo_por_lado: number };

const LIMA = '#c3d809';
function Grafico({ d }: { d: Detalle }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const chart: IChartApi = createChart(el, {
      autoSize: true, height: 440, layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#bdbdbd', fontFamily: 'inherit' },
      grid: { vertLines: { color: '#1b1b1b' }, horzLines: { color: '#1b1b1b' } }, rightPriceScale: { borderColor: '#282828' }, timeScale: { borderColor: '#282828' },
      localization: { locale: 'es-AR' },
    });
    const velas = chart.addSeries(CandlestickSeries, { upColor: '#f4f4f4', downColor: '#3a3a3a', borderUpColor: '#f4f4f4', borderDownColor: '#929292', wickUpColor: '#bdbdbd', wickDownColor: '#929292' });
    velas.setData(d.grafico.velas.map(v => ({ ...v, time: v.time as UTCTimestamp })));
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: '', priceFormat: { type: 'volume' }, color: '#2a2a2a' });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(d.grafico.velas.map(v => ({ time: v.time as UTCTimestamp, value: v.volume })));
    const estilos: Record<string, [string, number]> = { ema20: ['#929292', 1], ema50: ['#bdbdbd', 1], ema200: ['#f4f4f4', 2] };
    for (const [k, s] of Object.entries(d.grafico.lineas)) chart.addSeries(LineSeries, { color: estilos[k][0], lineWidth: estilos[k][1] as 1 | 2, priceLineVisible: false, lastValueVisible: false, title: k.toUpperCase() }).setData(s.map(p => ({ ...p, time: p.time as UTCTimestamp })));
    const a = d.activo, linea = (price: number, title: string, color: string, style: LineStyle) => velas.createPriceLine({ price, title, color, lineStyle: style, lineWidth: 1, axisLabelVisible: true });
    if (a.plan) { linea(a.plan.stop, 'Stop', LIMA, LineStyle.Solid); a.plan.objetivos.forEach((o, i) => linea(o, 'Obj. ' + (i + 1), LIMA, LineStyle.Dashed)); }
    a.niveles?.soportes.slice(0, 2).forEach(s => linea(s.precio, 'Soporte', '#5a5a5a', LineStyle.Dotted));
    a.niveles?.resistencias.slice(0, 2).forEach(s => linea(s.precio, 'Resistencia', '#5a5a5a', LineStyle.Dotted));
    if (a.tenencia?.costo) linea(a.tenencia.costo, 'Nuestro costo', '#f4f4f4', LineStyle.LargeDashed);
    const t0 = d.grafico.velas[0]?.time || 0;
    const marcas = d.journal.map(j => ({ t: Math.floor((j.as_of || j.created_at) / 1000), j })).filter(x => x.t >= t0).sort((x, y) => x.t - y.t)
      .map(({ t, j }) => { const compra = j.accion === 'COMPRAR' || j.accion === 'ACUMULAR'; return { time: (d.grafico.velas.find(v => v.time >= t)?.time ?? t) as UTCTimestamp, position: compra ? 'belowBar' as const : 'aboveBar' as const, color: compra ? LIMA : '#f4f4f4', shape: compra ? 'arrowUp' as const : 'arrowDown' as const, text: j.accion }; });
    if (marcas.length) createSeriesMarkers(velas, marcas);
    chart.timeScale().setVisibleLogicalRange({ from: d.grafico.velas.length - 180, to: d.grafico.velas.length + 3 });
    return () => chart.remove();
  }, [d]);
  return <div ref={ref} className="inv-chart" />;
}

export default function InvActivo({ simbolo, onBack }: { simbolo: string; onBack: () => void }) {
  const m = useMotor<Detalle>('activo', { simbolo });
  const [vista, setVista] = useState<'nuestro' | 'tv'>('nuestro');
  const [ia, setIa] = useState<any>(null), [pidiendo, setPid] = useState(false);
  const d = m.data, a = d?.activo;
  const pedirIA = async () => { setPid(true); const r = await post('invest', { que: 'critica', comprar: simbolo }); setPid(false); if (r.error) return toast(r.error.message, 'error'); if (r.data?.error) toast(r.data.error, 'error'); else setIa(r.data); };
  return <>
    <button className="btn btn-ghost btn-sm inv-volver" onClick={onBack}><ArrowLeft size={15} /> Radar</button>
    <Estado error={m.error} cargando={m.cargando} nada={!d} />
    {a?.error && <div className="inv-err">{a.simbolo}: {a.error}</div>}
    {a && !a.error && d && <>
      <div className="inv-head"><div><h2>{a.nombre}</h2><p>{a.simbolo} · {TIPOS[a.tipo]} · <b>{precio(a)}</b> {pct(a.d1)} hoy · <Frescura a={a} /></p></div><Chip accion={a.accion} /></div>
      <div className="seg" role="group" aria-label="Gráfico"><button className={vista === 'nuestro' ? 'on' : ''} onClick={() => setVista('nuestro')}>Con nuestro análisis</button><button className={vista === 'tv' ? 'on' : ''} onClick={() => setVista('tv')} disabled={!a.tv}>TradingView</button></div>
      {vista === 'nuestro' ? <Grafico d={d} /> : <TvWidget tipo="advanced-chart" alto={480} config={{ symbol: a.tv, interval: 'D', timezone: 'America/Argentina/Buenos_Aires', style: '1', allow_symbol_change: false, hide_side_toolbar: false, studies: ['STD;RSI', 'STD;MACD'] }} />}
      <p className="inv-mini">Velas diarias de {d.grafico.velas.length} ruedas. En lima: stop y objetivos del motor y flechas de cada señal del journal. {a.tv?.startsWith('BCBA:') ? 'En TradingView, BYMA puede venir con demora o no estar disponible fuera de su sitio.' : ''}</p>
      <div className="inv-2">
        <Tarjeta a={a} />
        <section>
          <h2 className="inv-h2">Puntajes</h2>
          <div className="inv-pts"><Puntaje v={a.score} label="Total" /><Puntaje v={a.tec} label="Técnico" /><Puntaje v={a.fund} label="Fundamental" /><Puntaje v={a.macro} label="Macro" /><Puntaje v={a.riesgo} label="Riesgo" /></div>
          <h2 className="inv-h2">Temporalidades</h2>
          <div className="inv-mtf">{['1W', '1D', '4H', '1H'].map(k => <div key={k} className={d.mtf[k] === 'alcista' ? 'on' : ''}><span>{k}</span><b>{d.mtf[k] || 'sin_dato'}</b></div>)}</div>
          <p className="inv-mini">Semanal alcista con diario en retroceso es la entrada de mejor calidad.</p>
          {a.cedear && <><h2 className="inv-h2">CEDEAR</h2><p className="inv-mini">Subyacente {a.cedear.subyacente} US$ {num(a.cedear.precio_usd)} · ratio {a.cedear.ratio} · CCL implícito {num(a.cedear.ccl_implicito, 0)} vs. CCL {num(a.cedear.ccl_mercado, 0)} ({pct(a.cedear.prima)}). {a.calidad.detalle}.</p></>}
          <h2 className="inv-h2">Qué tendría que pasar para cambiar de opinión</h2>
          <ul className="inv-ul">{a.cambiar_opinion.map(c => <li key={c}>{c}</li>)}</ul>
        </section>
      </div>
      <div className="inv-2">
        <section><h2 className="inv-h2">Evidencia técnica</h2><ul className="inv-ev">{a.evidencia?.tecnico.map((e, i) => <li key={i}><b>{e.pts > 0 ? '+' + e.pts : e.pts || '·'}</b>{e.txt}</li>)}</ul></section>
        <section><h2 className="inv-h2">Fundamentales</h2>
          {a.evidencia?.fundamental.length ? <ul className="inv-ev">{a.evidencia.fundamental.map((e, i) => <li key={i}><b>{e.pts > 0 ? '+' + e.pts : e.pts}</b>{e.txt}</li>)}</ul> : <p className="inv-vacio">{a.tipo === 'cripto' || a.tipo === 'etf' ? 'No aplica: se mira técnico, macro y riesgo.' : 'Sin datos fundamentales.'}</p>}
          {a.fundamentales && <p className="inv-mini">Calidad {a.calidad_fund ?? '—'} · valuación {a.valuacion ?? '—'} · {a.fundamentales.sector} {a.fundamentales.proximo_balance ? `· próximo balance ${fecha(a.fundamentales.proximo_balance)}` : ''}{a.tipo === 'accion_ar' ? ' · Ojo: los balances argentinos pueden no estar ajustados por inflación.' : ''}</p>}
          <h2 className="inv-h2">Riesgo</h2><ul className="inv-ev">{a.evidencia?.riesgo.map((e, i) => <li key={i}><b>{e.pts > 0 ? '+' + e.pts : e.pts || '·'}</b>{e.txt}</li>)}</ul>
        </section>
      </div>
      <section className="inv-critica">
        <div className="inv-bar"><h2 className="inv-h2">Lectura y crítica</h2><button className="btn btn-ghost btn-sm" onClick={pedirIA} disabled={pidiendo}><Sparkles size={15} /> {pidiendo ? 'Pensando…' : 'Pedir lectura a Claude'}</button></div>
        {ia ? <>
          <p>{ia.lectura}</p>
          <div className="inv-2"><div><b>A favor</b><ul className="inv-ul">{ia.a_favor.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div><div><b>En contra</b><ul className="inv-ul">{ia.objeciones.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div></div>
          {ia.desacuerdos.length > 0 && <p className="inv-mini"><b>Desacuerdos entre componentes:</b> {ia.desacuerdos.join(' · ')}</p>}
          {ia.sesgos.map((s: any, i: number) => <p key={i} className="inv-mini"><b>{s.sesgo}:</b> {s.txt}</p>)}
          <p className="inv-mini"><b>Pre-mortem:</b> {ia.premortem}</p>
          <p className="inv-mini"><b>Para aprobarla:</b> {ia.condiciones_para_aprobar.join(' · ')} · <b>Veredicto:</b> {ia.veredicto} · {ia.modelo}{ia.cache ? ' (guardada)' : ''}</p>
        </> : <p className="inv-mini">Claude sólo lee los números que ya calculó el motor y escribe la tesis, lo que juega en contra y un pre-mortem. No inventa precios ni busca datos por su cuenta.</p>}
      </section>
      <section>
        <h2 className="inv-h2">Prueba histórica de la regla técnica</h2>
        <Prueba p={d.prueba.total} />
        {d.prueba.tramos && <div className="inv-2"><div><b>Primer 60 % (dentro de la muestra)</b><Prueba p={d.prueba.tramos.dentro_muestra} corta /></div><div><b>Último 40 % (fuera de la muestra)</b><Prueba p={d.prueba.tramos.fuera_muestra} corta /></div></div>}
        <p className="inv-mini">Compra al abrir el día siguiente cuando el puntaje técnico pasa el umbral, sale bajo el umbral de salida o en el stop móvil de 2 ATR. Incluye {pct(d.prueba.total.costo_por_lado, 2, false)} de costo por lado. Los parámetros no se optimizaron: si el tramo de afuera se derrumba, la regla no es estable. Precios sin ajustar por dividendos.</p>
      </section>
      <div className="inv-2">
        <section><h2 className="inv-h2">Noticias</h2>{d.noticias.length ? <ul className="inv-list">{d.noticias.map(n => <li key={n.link} className="col"><a href={n.link} target="_blank" rel="noopener noreferrer">{n.titulo}</a><small>{n.medio} · {fecha(n.fecha)}</small></li>)}</ul> : <p className="inv-vacio">Sin titulares recientes.</p>}
          <p className="inv-mini">Sólo titular, medio y link. Todavía no puntúan el sentimiento.</p></section>
        <section><h2 className="inv-h2">Señales anteriores</h2>{d.journal.length ? <ul className="inv-list">{d.journal.map(j => <li key={j.id}><span><Chip accion={j.accion} /> {fecha(j.created_at)} a {num(j.precio)}</span><span>{pct(j.actual)} desde entonces</span></li>)}</ul> : <p className="inv-vacio">Todavía no hubo cambios de señal.</p>}</section>
      </div>
      {a.tv && <section><h2 className="inv-h2">Análisis técnico de TradingView</h2><p className="inv-mini">Otra opinión, con sus datos. No entra en nuestro puntaje.</p><TvWidget tipo="technical-analysis" alto={420} config={{ symbol: a.tv, interval: '1D', showIntervalTabs: true, displayMode: 'single' }} /></section>}
    </>}
  </>;
}

function Prueba({ p, corta }: { p: Prueba; corta?: boolean }) {
  const f: [string, string, string][] = [
    ['Retorno anual', pct(p.cagr), pct(p.cagr_cym)], ['Caída máxima', pct(p.max_caida), pct(p.max_caida_cym)],
    ...(corta ? [] : [['Retorno total', pct(p.retorno, 0), pct(p.comprar_y_mantener, 0)], ['Sharpe', num(p.sharpe, 2), '—']] as [string, string, string][]),
  ];
  return <div className="inv-tabla"><table><thead><tr><th>{p.anios} años</th><th>Regla</th><th>Comprar y mantener</th></tr></thead><tbody>
    {f.map(([l, x, y]) => <tr key={l}><td>{l}</td><td><b>{x}</b></td><td>{y}</td></tr>)}
    <tr><td>Operaciones</td><td colSpan={2}>{p.operaciones} · aciertos {pct(p.aciertos, 0, false)} · factor de ganancia {num(p.factor_ganancia, 2)} · tiempo invertido {pct(p.exposicion, 0, false)}</td></tr>
  </tbody></table></div>;
}
