// Piezas compartidas del módulo Bolsa e Inversiones: formatos, pedidos al motor y widgets de TradingView.
import { useCallback, useEffect, useRef, useState } from 'react';
import { post } from './base';

export type Accion = 'COMPRAR' | 'ACUMULAR' | 'MANTENER' | 'REDUCIR' | 'VENDER' | 'EVITAR';
export type Ev = { pts: number; campo?: string; txt: string };
export type Activo = {
  simbolo: string; nombre: string; tipo: string; moneda: string; tv: string; precio: number; precio_usd: number | null; d1: number | null; m1: number | null;
  hora: number; fuente: string; latencia: string; abierto: boolean; stale: boolean; calidad: { estado: string; detalle: string };
  cedear: { subyacente: string; precio_usd: number; ratio: number; ccl_implicito: number; ccl_mercado: number | null; prima: number | null } | null;
  score: number; tec: number; fund: number | null; calidad_fund: number | null; valuacion: number | null; macro: number | null; riesgo: number;
  regimen: string; semanal: string | null; rsi: number | null; adx: number | null; vol: number | null; caida_max: number;
  accion: Accion; razones: string[]; conviccion: number; no_es_mas_alta: string[]; falta: string[]; tesis: string[]; cambiar_opinion: string[];
  plan: { entrada: number[]; stop: number; objetivos: number[]; riesgo_pct: number; metodo: string } | null;
  tamano: { usd: number; unidades: number; riesgo_usd?: number; recortes: string[] } | null;
  escenarios: { dias: number; alcista: { prob: number; ret: number }; base: { prob: number; ret: number }; bajista: { prob: number; ret: number }; esperado: number; metodo: string } | null;
  evento: string; tenencia: { cantidad: number; costo: number; ganancia_pct: number } | null;
  evidencia?: { tecnico: Ev[]; fundamental: Ev[]; riesgo: Ev[] }; niveles?: { soportes: { precio: number; toques: number }[]; resistencias: { precio: number; toques: number }[] };
  fundamentales?: Record<string, any> | null; as_of: number; horizonte: string; error?: string;
};

export const ACCION: Record<Accion, { txt: string; hot: boolean }> = {
  COMPRAR: { txt: 'Comprar', hot: true }, ACUMULAR: { txt: 'Acumular', hot: true }, MANTENER: { txt: 'Mantener', hot: false },
  REDUCIR: { txt: 'Reducir', hot: true }, VENDER: { txt: 'Vender', hot: true }, EVITAR: { txt: 'No entrar', hot: false },
};
export const TIPOS: Record<string, string> = { accion_ar: 'Acción argentina', cedear: 'CEDEAR', accion_us: 'Acción EE. UU.', etf: 'ETF', cripto: 'Cripto', otro: 'Otros (bonos, FCI)', liquidez: 'Liquidez', ARS: 'Pesos', USD: 'Dólares' };
export const DISCLAIMER = 'Herramienta de apoyo a la decisión de uso interno. No es asesoramiento financiero. Rendimientos pasados no garantizan resultados futuros. Se puede perder capital.';

const nf = (d: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: d, minimumFractionDigits: d });
export const num = (n: number | null | undefined, d = 2) => n == null || !Number.isFinite(n) ? '—' : nf(Math.abs(n) >= 1000 ? 0 : d).format(n);
export const pct = (x: number | null | undefined, d = 1, signo = true) => x == null || !Number.isFinite(x) ? '—' : (signo && x > 0 ? '+' : '') + nf(d).format(x * 100) + ' %';
export const usd = (n: number | null | undefined) => n == null ? '—' : 'US$ ' + nf(0).format(n);
export const ars = (n: number | null | undefined) => n == null ? '—' : '$ ' + nf(0).format(n);
export const precio = (a: { precio: number; moneda: string }) => (a.moneda === 'USD' ? 'US$ ' : '$ ') + num(a.precio);
export const signo = (n: number | null | undefined) => n == null ? 'sin dato' : (n > 0 ? '+' : '') + n;
export const hora = (t: number) => new Date(t).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fecha = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

/** Pide algo al motor y lo vuelve a pedir cuando cambian las tablas del módulo. */
export function useMotor<T>(que: string, extra: Record<string, unknown> = {}, cada = 0) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState(''), [cargando, setCargando] = useState(true);
  const key = JSON.stringify(extra);
  const cargar = useCallback(async (q = que) => {
    setCargando(true);
    const r = await post<T>('invest', { que: q, ...JSON.parse(key) });
    setCargando(false);
    if (r.error) setError(r.error.message); else { setError(''); setData(r.data); }
  }, [que, key]);
  useEffect(() => { cargar(); if (!cada) return; const t = setInterval(() => cargar(), cada); return () => clearInterval(t); }, [cargar, cada]);
  return { data, error, cargando, recargar: cargar };
}

export function Pie() { return <p className="inv-pie">{DISCLAIMER}</p>; }
export function Frescura({ a }: { a: Pick<Activo, 'fuente' | 'hora' | 'latencia' | 'stale'> }) {
  return <span className={`inv-fresco${a.stale ? ' viejo' : ''}`} title={a.stale ? 'No se emiten compras con este dato' : ''}>{a.stale ? 'DATO DESACTUALIZADO · ' : ''}{a.fuente} · {hora(a.hora)} · {a.latencia}</span>;
}
export function Chip({ accion }: { accion: Accion }) { return <span className={`inv-acc${ACCION[accion].hot ? ' hot' : ''}`}>{ACCION[accion].txt}</span>; }
export function Puntaje({ v, label }: { v: number | null; label: string }) {
  return <div className="inv-pt"><span>{label}</span><b>{v == null ? 'sin dato' : signo(v)}</b><i><em style={{ left: v == null ? '50%' : `${50 + v / 2}%` }} /></i></div>;
}
export function Estado({ error, cargando, nada }: { error: string; cargando: boolean; nada?: boolean }) {
  if (error) return <div className="inv-err">{error}</div>;
  if (cargando && nada) return <div className="view-load"><div className="spinner-lg" /><p className="inv-sub">Trayendo cotizaciones y calculando…</p></div>;
  return null;
}

/** Widget oficial de TradingView (datos de ellos, sólo para mirar). */
export function TvWidget({ tipo, config, alto = 420 }: { tipo: string; config: Record<string, unknown>; alto?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const cfg = JSON.stringify(config);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    el.innerHTML = '<div class="tradingview-widget-container__widget"></div>';
    const s = document.createElement('script');
    s.src = `https://s3.tradingview.com/external-embedding/embed-widget-${tipo}.js`; s.async = true; s.type = 'text/javascript';
    s.innerHTML = JSON.stringify({ colorTheme: 'dark', isTransparent: true, locale: 'es', width: '100%', height: alto, ...JSON.parse(cfg) });
    el.appendChild(s);
    return () => { el.innerHTML = ''; };
  }, [tipo, cfg, alto]);
  return <div className="tradingview-widget-container inv-tv" ref={ref} style={{ minHeight: tipo === 'ticker-tape' ? 46 : alto }} />;
}
