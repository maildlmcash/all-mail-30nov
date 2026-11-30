// Column chart for one daily series: thin columns (≤24px), 4px rounded tops, 2px gaps, hairline grid,
// per-column hover/focus tooltip, arrow-key navigation and a table view. Text uses text colours, never the series colour.
import { useEffect, useRef, useState } from 'react';
import { compact, num } from '../lib/format';

export interface Point { key: string; label: string; value: number }

function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const colPath = (x: number, y: number, w: number, h: number) => {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export function ColumnChart({ data, unit, height = 220, title }: { data: Point[]; unit: string; height?: number; title: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 40, r: 8, t: 12, b: 26 };
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const band = iw / Math.max(1, data.length);
  const bw = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const labelIdx = new Set([0, Math.floor((data.length - 1) / 2), data.length - 1]);
  const a = active !== null ? data[active] : null;

  return (
    <div className="chart" ref={wrap}>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={`${title}. ${data.length} days, total ${num(data.reduce((t, d) => t + d.value, 0))} ${unit}. Use arrow keys to read each day.`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setActive((i) => Math.min(data.length - 1, (i ?? -1) + 1));
          else if (e.key === 'ArrowLeft') setActive((i) => Math.max(0, (i ?? data.length) - 1));
          else return;
          e.preventDefault();
        }}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {compact(Math.round(t))}
            </text>
          ))}
          {data.map((d, i) =>
            labelIdx.has(i) ? (
              <text key={d.key} x={pad.l + i * band + band / 2} y={height - 6} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>
                {d.label}
              </text>
            ) : null,
          )}
        </g>
        {data.map((d, i) => {
          const x = pad.l + i * band + (band - bw) / 2;
          const top = y(d.value);
          return (
            <g key={d.key}>
              <rect className="hit" x={pad.l + i * band} y={pad.t} width={band} height={ih} onPointerMove={() => setActive(i)} />
              <path className="bar" d={colPath(x, top, bw, pad.t + ih - top)} style={active === i ? { fill: 'color-mix(in oklab, var(--chart) 72%, var(--ink))' } : undefined} />
            </g>
          );
        })}
      </svg>
      {a && active !== null && (
        <div className="tip" style={{ left: Math.min(w - 60, Math.max(60, pad.l + active * band + band / 2)), top: y(a.value) }}>
          <strong className="num">{num(a.value)} {unit}</strong>
          <span className="muted">{a.label}</span>
        </div>
      )}
      <details style={{ marginTop: '.5rem' }}>
        <summary className="small muted" style={{ cursor: 'pointer' }}>
          Show as table
        </summary>
        <div className="table-wrap" style={{ maxHeight: 260, marginTop: '.5rem' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Day</th>
                <th className="num">{unit[0].toUpperCase() + unit.slice(1)}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.key}>
                  <td>{d.label}</td>
                  <td className="num">{num(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function HBars({ rows, unit }: { rows: { label: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="stack" style={{ '--gap': '.85rem' } as any}>
      {rows.map((r) => (
        <div className="hbar" key={r.label}>
          <span className="ellipsis">{r.label}</span>
          <span className="num muted">
            {num(r.value)} {unit}
          </span>
          <div className="track" aria-hidden>
            <div className="fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
