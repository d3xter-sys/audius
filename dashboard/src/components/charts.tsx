'use client';

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface SeriesDef {
  key: string;
  name: string;
  color: string;
}

const AXIS = { stroke: '#9c9fa6', fontSize: 12 } as const;

function shortDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string; unit?: string }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-md border border-line bg-bg px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 text-muted">{label ? shortDay(label) : ''}</p>
      {payload.map((p) => (
        <p key={p.name} className="num flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />
          <span>{p.name}</span>
          <span className="ml-auto pl-4 text-ink">
            {typeof p.value === 'number' ? p.value.toLocaleString('en-US', { maximumFractionDigits: 1 }) : p.value}
            {unit ?? ''}
          </span>
        </p>
      ))}
    </div>
  );
}

/** Daily trend. One series draws an area; several draw lines with a legend. */
export function TrendChart({ data, series, unit, height = 240 }: { data: Record<string, number | string>[]; series: SeriesDef[]; unit?: string; height?: number }) {
  const single = series.length === 1;
  const first = series[0];
  return (
    <div style={{ height }} role="img" aria-label={`Daily trend of ${series.map((s) => s.name).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        {single && first ? (
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
            <defs>
              <linearGradient id={`fill-${first.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={first.color} stopOpacity={0.25} />
                <stop offset="100%" stopColor={first.color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#3b3d43" strokeOpacity={0.5} vertical={false} />
            <XAxis dataKey="day" tickFormatter={shortDay} {...AXIS} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis {...AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={48} />
            <Tooltip content={<Tip unit={unit} />} cursor={{ stroke: '#9c9fa6', strokeOpacity: 0.4 }} />
            <Area type="monotone" dataKey={first.key} name={first.name} stroke={first.color} strokeWidth={2} fill={`url(#fill-${first.key})`} dot={false} activeDot={{ r: 4, stroke: '#2b2d31', strokeWidth: 2 }} />
          </AreaChart>
        ) : (
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="#3b3d43" strokeOpacity={0.5} vertical={false} />
            <XAxis dataKey="day" tickFormatter={shortDay} {...AXIS} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis {...AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={48} />
            <Tooltip content={<Tip unit={unit} />} cursor={{ stroke: '#9c9fa6', strokeOpacity: 0.4 }} />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: '#9c9fa6' }} />
            {series.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: '#2b2d31', strokeWidth: 2 }} />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

/** Stacked daily bars (e.g. completed vs skipped vs errors). */
export function StackedBarChart({ data, series, height = 240 }: { data: Record<string, number | string>[]; series: SeriesDef[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`Daily ${series.map((s) => s.name).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#3b3d43" strokeOpacity={0.5} vertical={false} />
          <XAxis dataKey="day" tickFormatter={shortDay} {...AXIS} tickLine={false} axisLine={false} minTickGap={32} />
          <YAxis {...AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={48} />
          <Tooltip content={<Tip />} cursor={{ fill: '#ffffff', fillOpacity: 0.04 }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: '#9c9fa6' }} />
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} stackId="a" fill={s.color} stroke="#2b2d31" strokeWidth={1} radius={i === series.length - 1 ? [3, 3, 0, 0] : 0} maxBarSize={22} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
