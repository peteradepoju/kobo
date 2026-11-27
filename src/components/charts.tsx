import { useState, type ReactNode } from "react";
import { cx } from "./ui";

// Small charts drawn as plain SVG — no charting library, so the whole app stays light and the
// marks obey the same rules everywhere: thin bars with rounded tops sitting on the baseline, a
// recessive grid, a legend whenever there's more than one series, and the figures written out
// as text as well, because a chart nobody can hover over still has to be readable.
//
// The marks are drawn in a stretched viewBox (so they scale to any width) but every word is
// plain HTML on top of it — text in a stretched viewBox comes out squashed.

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"] as const;

function Tip({ left, top, children }: { left: string; top: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-[7rem] -translate-x-1/2 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-[12px] shadow-float"
      style={{ left, top, maxWidth: "12rem" }}
    >
      {children}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
      {items.map(i => (
        <li key={i.label} className="flex items-center gap-1.5 text-[12px] text-muted">
          <span className="size-2.5 rounded-full" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** A round number just above the biggest value, so the grid lines land somewhere sensible. */
const niceMax = (max: number) => {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) if (max <= pow * step) return pow * step;
  return pow * 10;
};

export interface Column { label: string; short?: string; values: number[] }

/**
 * Columns of bars: one series (a month of daily spending) or up to three side by side
 * (money in, money out, saved).
 */
export function Bars({ data, series, fmt, height = 180, labelEvery = 1 }: {
  data: Column[];
  series: string[];
  fmt: (v: number) => string;
  height?: number;
  /** Write every nth label along the bottom, so days don't collide. */
  labelEvery?: number;
}) {
  const [at, setAt] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.flatMap(d => d.values)));
  const n = Math.max(1, data.length);
  const colW = 100 / n;
  const pad = Math.min(2.2, colW * 0.22);
  const barW = Math.max(0.5, (colW - pad * 2 - (series.length - 1) * 0.6) / series.length);

  return (
    <div>
      {series.length > 1 && <Legend items={series.map((label, i) => ({ label, color: SERIES[i % SERIES.length] }))} />}
      <div className="relative" style={{ height }} onPointerLeave={() => setAt(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full" role="img"
          aria-label={`${series.join(", ")} across ${data.length} ${data.length === 1 ? "period" : "periods"}`}>
          {[0, 25, 50, 75, 100].map(y => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} stroke={y === 100 ? "var(--border-strong)" : "var(--border)"} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
          ))}
          {data.map((col, i) => (
            <g key={i} opacity={at !== null && at !== i ? 0.5 : 1}>
              {col.values.map((v, s) => {
                const h = max > 0 ? Math.max(v > 0 ? 1 : 0, (v / max) * 100) : 0;
                return (
                  <rect key={s} x={i * colW + pad + s * (barW + 0.6)} y={100 - h} width={barW} height={h} rx="1" ry="1" fill={SERIES[s % SERIES.length]} />
                );
              })}
            </g>
          ))}
        </svg>
        {/* The hit targets and the words sit on top, unstretched. */}
        <div className="absolute inset-0 flex">
          {data.map((_col, i) => (
            <div key={i} className="h-full flex-1" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
          ))}
        </div>
        {at !== null && (
          <Tip left={`${(at + 0.5) * colW}%`} top={8}>
            <p className="font-medium">{data[at].label}</p>
            {data[at].values.map((v, s) => (
              <p key={s} className="flex items-center gap-1.5 tabular">
                <span className="size-2 shrink-0 rounded-full" style={{ background: SERIES[s % SERIES.length] }} aria-hidden />
                {series.length > 1 && <span className="min-w-0 flex-1 truncate text-muted">{series[s]}</span>}
                <span>{fmt(v)}</span>
              </p>
            ))}
          </Tip>
        )}
      </div>
      <div className="mt-1.5 flex">
        {data.map((col, i) => (
          // The labels aren't clipped to their column: a narrow column's neighbours are blank,
          // so "16" can sit over them rather than becoming "1…".
          <span key={i} className={cx("flex-1 whitespace-nowrap text-center text-[10.5px]", at === i ? "text-fg" : "text-faint")}>
            {i % labelEvery === 0 ? col.short ?? col.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/** One line over time — savings, or what you're worth — with the area under it filled faintly. */
export function Line({ points, fmt, height = 170, label }: {
  points: { x: string; y: number; label?: string }[];
  fmt: (v: number) => string;
  height?: number;
  label: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  if (points.length < 2) return null;
  const values = points.map(p => p.y);
  const max = niceMax(Math.max(0, ...values));
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const pos = (i: number) => ({ x: (i / (points.length - 1)) * 100, y: 100 - ((points[i].y - min) / span) * 100 });
  const path = points.map((_p, i) => `${i ? "L" : "M"}${pos(i).x} ${pos(i).y}`).join(" ");

  return (
    <div>
      <div className="relative" style={{ height }} onPointerLeave={() => setAt(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full" role="img" aria-label={label}>
          {[0, 50, 100].map(y => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} stroke={y === 100 ? "var(--border-strong)" : "var(--border)"} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={`${path} L100 100 L0 100 Z`} fill="var(--series-1)" opacity="0.1" />
          <path d={path} fill="none" stroke="var(--series-1)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {at !== null && (
            <line x1={pos(at).x} x2={pos(at).x} y1="0" y2="100" stroke="var(--border-strong)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {at !== null && (
          // A circle inside a stretched viewBox becomes an ellipse, so the marker is an HTML dot.
          <span
            className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface"
            style={{ left: `${pos(at).x}%`, top: `${pos(at).y}%`, background: "var(--series-1)" }}
            aria-hidden
          />
        )}
        <div className="absolute inset-0 flex">
          {points.map((_p, i) => (
            <div key={i} className="h-full flex-1" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
          ))}
        </div>
        {at !== null && (
          <Tip left={`${pos(at).x}%`} top={Math.max(0, (pos(at).y / 100) * height - 54)}>
            <p className="text-muted">{points[at].label ?? points[at].x}</p>
            <p className="font-medium tabular">{fmt(points[at].y)}</p>
          </Tip>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-[10.5px] text-faint">
        <span>{points[0].label ?? points[0].x}</span>
        <span>{points[points.length - 1].label ?? points[points.length - 1].x}</span>
      </div>
    </div>
  );
}

/**
 * A ranked list of categories: one hue, darkest for the biggest, with the figure and the share
 * beside each. A budget, where one is set, shows as a line to beat.
 */
export function CategoryBars({ rows, total, fmt, limitOf, onPick }: {
  rows: { label: string; value: number; emoji?: string }[];
  total: number;
  fmt: (v: number) => string;
  limitOf?: (label: string) => number | undefined;
  onPick?: (label: string) => void;
}) {
  const max = Math.max(1, ...rows.map(r => r.value), ...rows.map(r => limitOf?.(r.label) ?? 0));
  const ramp = ["var(--ramp-6)", "var(--ramp-5)", "var(--ramp-4)", "var(--ramp-3)", "var(--ramp-2)"];
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => {
        const limit = limitOf?.(r.label);
        const over = !!limit && r.value > limit;
        const inner = (
          <>
            <div className="mb-1 flex items-baseline gap-2 text-[13px]">
              {r.emoji && <span aria-hidden>{r.emoji}</span>}
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              <span className="font-medium tabular">{fmt(r.value)}</span>
              <span className="w-10 text-right text-[11px] text-faint tabular">{total ? Math.round((r.value / total) * 100) : 0}%</span>
            </div>
            <div className="relative h-2 rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: over ? "var(--danger)" : ramp[Math.min(i, ramp.length - 1)] }} />
              {!!limit && (
                <span className="absolute -top-0.5 h-3 w-0.5 rounded bg-fg/70" style={{ left: `${Math.min(100, (limit / max) * 100)}%` }} title={`Budget ${fmt(limit)}`} />
              )}
            </div>
          </>
        );
        return (
          <li key={r.label}>
            {onPick
              ? <button type="button" onClick={() => onPick(r.label)} className="w-full text-left">{inner}</button>
              : <div>{inner}</div>}
            {over && limit && <p className="mt-0.5 text-[11px] text-danger">{fmt(r.value - limit)} over the {fmt(limit)} budget</p>}
          </li>
        );
      })}
    </ul>
  );
}
