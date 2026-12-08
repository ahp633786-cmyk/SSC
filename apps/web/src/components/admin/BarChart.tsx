"use client";
import { useId, useMemo, useRef, useState } from "react";

export interface BarDatum { label: string; value: number; detail?: string }

const H = 180;          // plot height in px
const PAD_L = 56;       // room for y labels
const PAD_B = 24;       // room for x labels
const GAP = 2;          // surface gap between bars
const nice = (max: number) => {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= max) ?? max);
};

/**
 * One-series bar chart: thin bars with 4px rounded tops on a recessive axis, a hover/focus tooltip
 * and a "Show table" toggle so the numbers are never only in the picture.
 */
export function BarChart({ data, format = (v) => String(v), title, height = H }: { data: BarDatum[]; format?: (v: number) => string; title: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [width, setWidth] = useState(640);
  const ro = useRef<ResizeObserver | null>(null);
  const titleId = useId();
  const measure = (el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    if (!el) return;
    ro.current = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e!.contentRect.width))));
    ro.current.observe(el);
  };

  const max = useMemo(() => nice(Math.max(0, ...data.map((d) => d.value))), [data]);
  const plotW = width - PAD_L;
  const step = data.length ? plotW / data.length : plotW;
  const barW = Math.max(1, Math.min(24, step - GAP));
  const y = (v: number) => height - (v / max) * height;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(data.length / Math.max(1, Math.floor(plotW / 64)));
  const h = hover !== null ? data[hover] : null;

  return (
    <figure className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <figcaption id={titleId} className="text-sm font-semibold">{title}</figcaption>
        <button type="button" className="text-xs text-muted underline" onClick={() => setTable((t) => !t)}>{table ? "Show chart" : "Show table"}</button>
      </div>
      {table ? (
        <div className="max-h-72 overflow-auto rounded border border-gray-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-50"><tr><th className="px-3 py-1.5 text-left font-medium text-muted">Period</th><th className="px-3 py-1.5 text-right font-medium text-muted">Value</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.label} className="border-t"><td className="px-3 py-1.5">{d.label}</td><td className="px-3 py-1.5 text-right tabular-nums">{format(d.value)}{d.detail ? <span className="ml-2 text-xs text-muted">{d.detail}</span> : null}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div ref={measure} className="relative w-full" onMouseLeave={() => setHover(null)}>
          <svg width={width} height={height + PAD_B} role="img" aria-labelledby={titleId} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD_L} x2={width} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth={1} />
                <text x={PAD_L - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="#6b7280">{format(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = PAD_L + i * step + (step - barW) / 2;
              const top = y(d.value);
              const bh = height - top;
              const r = Math.min(4, barW / 2, bh);
              return (
                <g key={d.label}>
                  {bh > 0 && (
                    <path
                      d={`M${x},${height} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${height} Z`}
                      fill="#9b111e" opacity={hover === null || hover === i ? 1 : 0.45}
                    />
                  )}
                  {/* Hit target: the whole column, bigger than the bar. */}
                  <rect x={PAD_L + i * step} y={0} width={step} height={height} fill="transparent"
                    tabIndex={0} aria-label={`${d.label}: ${format(d.value)}`}
                    onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                  {i % every === 0 && <text x={PAD_L + i * step + step / 2} y={height + 16} textAnchor="middle" fontSize={11} fill="#6b7280">{d.label}</text>}
                </g>
              );
            })}
            <line x1={PAD_L} x2={width} y1={height} y2={height} stroke="#9ca3af" strokeWidth={1} />
          </svg>
          {h && hover !== null && (
            <div className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs shadow-md"
              style={{ left: Math.min(width - 90, Math.max(90, PAD_L + hover * step + step / 2)), top: Math.max(0, y(h.value) - 52) }}>
              <p className="text-muted">{h.label}</p>
              <p className="font-semibold tabular-nums">{format(h.value)}</p>
              {h.detail && <p className="text-muted">{h.detail}</p>}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/** Horizontal bars for a ranked list (revenue by coach / category). Values labelled at the bar end. */
export function RankBars({ rows, format }: { rows: Array<{ label: string; value: number; detail?: string }>; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-muted">No sales yet.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-sm">
          <div className="flex justify-between gap-2"><span className="truncate">{r.label}</span><span className="tabular-nums font-medium">{format(r.value)}{r.detail ? <span className="ml-1 text-xs font-normal text-muted">{r.detail}</span> : null}</span></div>
          <div className="mt-1 h-2 rounded-r bg-gray-100"><div className="h-2 rounded-r bg-primary" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
