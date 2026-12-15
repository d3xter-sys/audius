import type { ReactNode } from 'react';

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </header>
  );
}

export function Card({ title, note, children, className = '' }: { title?: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line bg-surface p-5 ${className}`}>
      {title ? (
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-ink">{title}</h2>
          {note ? <span className="text-xs text-muted">{note}</span> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className="num mt-2 text-3xl font-medium tracking-tight">{value}</p>
      {detail ? <p className="mt-1 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{children}</p>;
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
          <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
            {columns.map((c) => (
              <th key={c.header} scope="col" className={`py-2 pr-4 font-normal ${c.align === 'right' ? 'text-right' : ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line/60 last:border-0">
              {columns.map((c) => (
                <td key={c.header} className={`num py-2.5 pr-4 ${c.align === 'right' ? 'text-right' : ''}`}>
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
    <details className="mt-3 text-xs text-muted">
      <summary className="inline-block rounded px-1 py-0.5 hover:text-ink">View as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <Table columns={columns} rows={rows} caption={caption} />
      </div>
    </details>
  );
}

/** Horizontal bar list, drawn with plain HTML so every bar has a text value next to it. */
export function BarList({ items, color = 'var(--series-1)' }: { items: { label: string; sublabel?: string; value: number; display?: string }[]; color?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={`${item.label}-${item.sublabel ?? ''}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {item.label}
              {item.sublabel ? <span className="ml-2 text-xs text-muted">{item.sublabel}</span> : null}
            </span>
            <span className="num shrink-0 text-muted">{item.display ?? item.value.toLocaleString('en-US')}</span>
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-raised">
            <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
