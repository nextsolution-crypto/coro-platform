'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Graphiques du centre de contrôle : SVG maison, sans dépendance.
 * Règles : marques fines, grille discrète, un seul axe vertical, couleurs par
 * rôle (série = identité, statut = état), infobulle au survol, légende dès
 * deux séries. Les textes restent dans les encres de texte, jamais la couleur
 * de la série.
 */

export const CHART = {
  text: '#2C3E50',
  muted: '#6C757D',
  faint: '#ADB5BD',
  grid: '#EEF0F2',
  surface: '#FFFFFF',
  // Catégoriel (ordre fixe, validé daltonisme) — jamais le rouge CORO, réservé au critique.
  series: ['#257de0', '#f47230', '#00b894'],
  critical: '#C0392B',
  warning: '#E67E22',
  good: '#27AE60',
};

export type Series = { key: string; label: string; color: string; values: number[] };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

const compact = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `${(n / 1_000_000).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} M`
    : Math.abs(n) >= 10_000
      ? `${Math.round(n / 1000).toLocaleString('fr-CA')} k`
      : n.toLocaleString('fr-CA', { maximumFractionDigits: 1 });

export function Legend({ series }: { series: Array<{ label: string; color: string; dashed?: boolean }> }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12, color: CHART.muted }}>
      {series.map((s) => (
        <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: s.dashed ? 0 : 8, borderRadius: 2, background: s.dashed ? 'none' : s.color, borderTop: s.dashed ? `2px dashed ${s.color}` : 'none' }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

type TooltipState = { x: number; y: number; index: number } | null;

function Tooltip({ state, labels, rows, width }: { state: TooltipState; labels: string[]; rows: Array<{ label: string; color: string; value: string }>; width: number }) {
  if (!state) return null;
  const left = Math.min(Math.max(state.x + 12, 0), Math.max(0, width - 190));
  return (
    <div
      role="tooltip"
      style={{
        position: 'absolute',
        left,
        top: 4,
        pointerEvents: 'none',
        background: CHART.surface,
        border: '1px solid #DEE2E6',
        borderRadius: 6,
        boxShadow: '0 4px 14px rgba(0,0,0,0.08)',
        padding: '8px 10px',
        fontSize: 12,
        color: CHART.text,
        minWidth: 150,
        zIndex: 2,
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{labels[state.index]}</div>
      {rows.map((r) => (
        <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: CHART.muted }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: r.color }} />
            {r.label}
          </span>
          <strong>{r.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** Courbes (une ou plusieurs séries de même unité) avec aire légère sous la première. */
export function LineChart({
  labels,
  series,
  height = 180,
  format = compact,
  area = true,
  ariaLabel,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  format?: (n: number) => string;
  area?: boolean;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState>(null);
  const pad = { top: 10, right: 12, bottom: 22, left: 44 };
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const innerW = Math.max(10, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const n = labels.length;
  const x = (i: number) => pad.left + (n <= 1 ? innerW / 2 : (i * innerW) / (n - 1));
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const tickEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 90))));
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - box.left;
    const index = Math.max(0, Math.min(n - 1, Math.round((px / box.width) * (n - 1))));
    setTip({ x: x(index), y: 0, index });
  };
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={CHART.grid} strokeWidth={1} />
              <text x={pad.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={CHART.faint}>
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            i % tickEvery === 0 || i === n - 1 ? (
              <text key={`${l}-${i}`} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize={11} fill={CHART.faint}>
                {l}
              </text>
            ) : null,
          )}
          {series.map((s, si) => {
            const points = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
            return (
              <g key={s.key}>
                {area && si === 0 && n > 1 && (
                  <polygon points={`${x(0)},${y(0)} ${points} ${x(n - 1)},${y(0)}`} fill={s.color} opacity={0.1} />
                )}
                <polyline points={points} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </g>
            );
          })}
          {tip && (
            <g>
              <line x1={x(tip.index)} x2={x(tip.index)} y1={pad.top} y2={pad.top + innerH} stroke={CHART.faint} strokeDasharray="3 3" />
              {series.map((s) => (
                <circle key={s.key} cx={x(tip.index)} cy={y(s.values[tip.index] ?? 0)} r={4} fill={s.color} stroke={CHART.surface} strokeWidth={2} />
              ))}
            </g>
          )}
          <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setTip(null)} />
        </svg>
      )}
      <Tooltip state={tip} labels={labels} width={width} rows={tip ? series.map((s) => ({ label: s.label, color: s.color, value: format(s.values[tip.index] ?? 0) })) : []} />
    </div>
  );
}

/** Colonnes, empilées si plusieurs séries (même unité). */
export function BarChart({
  labels,
  series,
  height = 160,
  format = compact,
  ariaLabel,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  format?: (n: number) => string;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<TooltipState>(null);
  const pad = { top: 10, right: 8, bottom: 22, left: 40 };
  const totals = labels.map((_, i) => series.reduce((s, ser) => s + (ser.values[i] ?? 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const innerW = Math.max(10, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const n = labels.length;
  const slot = innerW / Math.max(1, n);
  const barW = Math.max(2, Math.min(28, slot * 0.66));
  const y = (v: number) => (v / max) * innerH;
  const tickEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 70))));
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setTip(null)}>
          {[0, max / 2, max].map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH - y(t)} y2={pad.top + innerH - y(t)} stroke={CHART.grid} />
              <text x={pad.left - 6} y={pad.top + innerH - y(t) + 4} textAnchor="end" fontSize={11} fill={CHART.faint}>
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((label, i) => {
            const cx = pad.left + slot * i + slot / 2;
            let acc = 0;
            const segments = series.map((s, si) => {
              const v = s.values[i] ?? 0;
              const h = y(v);
              const top = pad.top + innerH - acc - h;
              acc += h;
              const isTop = series.slice(si + 1).every((later) => !(later.values[i] ?? 0));
              if (!v) return null;
              // Écart de 2 px entre segments empilés ; bout arrondi seulement en tête.
              const gap = si > 0 ? 2 : 0;
              return (
                <rect
                  key={s.key}
                  x={cx - barW / 2}
                  y={top}
                  width={barW}
                  height={Math.max(1, h - gap)}
                  rx={isTop ? Math.min(4, barW / 2) : 0}
                  fill={s.color}
                />
              );
            });
            return (
              <g key={`${label}-${i}`}>
                {segments}
                <rect x={pad.left + slot * i} y={pad.top} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setTip({ x: cx, y: 0, index: i })} />
                {(i % tickEvery === 0 || i === n - 1) && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize={11} fill={CHART.faint}>
                    {label}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke={CHART.faint} strokeWidth={1} />
        </svg>
      )}
      <Tooltip state={tip} labels={labels} width={width} rows={tip ? series.map((s) => ({ label: s.label, color: s.color, value: format(s.values[tip.index] ?? 0) })) : []} />
    </div>
  );
}

/** Petite courbe de tendance pour les tuiles chiffrées (décorative : la valeur est écrite à côté). */
export function Sparkline({ values, color = CHART.series[0], width = 96, height = 28 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const path = useMemo(() => {
    if (values.length < 2) return '';
    const max = Math.max(1, ...values);
    return values.map((v, i) => `${(i * (width - 4)) / (values.length - 1) + 2},${height - 2 - (v / max) * (height - 4)}`).join(' ');
  }, [values, width, height]);
  if (!path) return null;
  return (
    <svg width={width} height={height} aria-hidden="true">
      <polyline points={path} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Jauge horizontale (part utilisée) avec seuils d'état. */
export function Gauge({ ratio, warnAt = 0.8, critAt = 0.95 }: { ratio: number; warnAt?: number; critAt?: number }) {
  const r = Math.max(0, Math.min(1, ratio));
  const color = r >= critAt ? CHART.critical : r >= warnAt ? CHART.warning : CHART.series[0];
  return (
    <div style={{ height: 8, borderRadius: 4, background: CHART.grid, overflow: 'hidden' }} aria-hidden="true">
      <div style={{ width: `${Math.max(1, r * 100)}%`, height: '100%', background: color, borderRadius: 4 }} />
    </div>
  );
}
