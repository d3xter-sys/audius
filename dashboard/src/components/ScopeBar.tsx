'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RANGES } from '@/lib/range';

export function ScopeBar({
  options,
  isOwner,
  hideRange = false,
}: {
  options: { id: string; name: string }[];
  isOwner: boolean;
  hideRange?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const guild = params.get('guild') ?? '';
  const range = params.get('range') ?? '30d';

  function update(key: 'guild' | 'range', value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.push(`${pathname}?${next.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="scope-guild">
        Server
      </label>
      <select
        id="scope-guild"
        value={guild}
        onChange={(e) => update('guild', e.target.value)}
        className="max-w-56 rounded-md border border-line bg-surface px-3 py-1.5 text-sm"
      >
        <option value="">{isOwner ? 'All servers' : 'All my servers'}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {hideRange ? null : (
        <div role="group" aria-label="Date range" className="flex overflow-hidden rounded-md border border-line">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => update('range', key)}
              aria-pressed={range === key}
              className={`px-3 py-1.5 text-sm ${range === key ? 'bg-raised text-ink' : 'bg-surface text-muted hover:text-ink'}`}
            >
              {key}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
