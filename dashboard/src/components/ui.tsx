import type { ReactNode } from 'react';
import { Icon } from './icons';

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </header>
  );
}

export function Card({ title, note, children, className = '' }: { title?: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6 ${className}`}>
      {title ? (
        <div className="mb-5 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-ink">{title}</h2>
          {note ? <span className="text-xs text-muted">{note}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export type StatIcon = 'tracks' | 'clock' | 'headphones' | 'servers' | 'users' | 'commands' | 'health' | 'music';

export function Stat({ label, value, detail, icon }: { label: string; value: string; detail?: string; icon?: StatIcon }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted">{label}</p>
        {icon ? (
          <span className="hidden h-8 w-8 place-items-center rounded-lg bg-accent/10 text-accent sm:grid">
            <Icon name={icon} size={16} />
          </span>
        ) : null}
      </div>
      <p className="num mt-3 text-[2rem] font-semibold leading-none tracking-tight">{value}</p>
      {detail ? <p className="mt-2 text-xs text-muted">{detail}</p> : <p className="mt-2 text-xs">&nbsp;</p>}
    </div>
  );
}

/** Completion ring. The figure is always printed in the middle, so colour is never the only signal. */
export function Ring({ value, label, size = 112 }: { value: number | null; label: string; size?: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${value === null ? 'no data' : `${(pct * 100).toFixed(1)}%`}`}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="-rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-raised)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--series-1)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="num text-xl font-semibold leading-none">{value === null ? '–' : `${Math.round(pct * 100)}%`}</p>
          <p className="mt-1 text-[11px] text-muted">{label}</p>
        </div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-muted">{children}</p>;
}

export function StatusDot({ state }: { state: 'ok' | 'warn' | 'bad' }) {
  const color = state === 'ok' ? 'bg-ok' : state === 'warn' ? 'bg-warn' : 'bg-bad';
  const label = state === 'ok' ? 'Healthy' : state === 'warn' ? 'Degraded' : 'Down';
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className={`h-2 w-2 rounded-full ${color}`} aria-hidden />
      {label}
    </span>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
}

export function Table<T>({ columns, rows, caption }: { columns: Column<T>[]; rows: T[]; caption: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {columns.map((c) => (
              <th key={c.header} scope="col" className={`py-2.5 pr-4 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line/60 transition-colors last:border-0 hover:bg-raised/50">
              {columns.map((c) => (
                <td key={c.header} className={`num py-3 pr-4 ${c.align === 'right' ? 'text-right' : ''}`}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Accessible table alternative for a chart. */
export function DataTable({ columns, rows, caption }: { columns: Column<Record<string, string | number>>[]; rows: Record<string, string | number>[]; caption: string }) {
  return (
    <details className="mt-4 text-xs text-muted">
      <summary className="inline-block rounded-md px-1.5 py-0.5 hover:text-ink">View as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <Table columns={columns} rows={rows} caption={caption} />
      </div>
    </details>
  );
}

/** Horizontal bar list, drawn with plain HTML so every bar has a text value next to it. */
export function BarList({ items, color = 'var(--series-1)', ranked = false }: { items: { label: string; sublabel?: string; value: number; display?: string }[]; color?: string; ranked?: boolean }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-4">
      {items.map((item, i) => (
        <li key={`${item.label}-${item.sublabel ?? ''}`} className="flex items-start gap-3">
          {ranked ? <span className="num mt-0.5 w-5 shrink-0 text-sm text-faint">{i + 1}</span> : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                {item.label}
                {item.sublabel ? <span className="ml-2 text-xs text-muted">{item.sublabel}</span> : null}
              </span>
              <span className="num shrink-0 text-muted">{item.display ?? item.value.toLocaleString('en-US')}</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-raised">
              <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: color }} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
