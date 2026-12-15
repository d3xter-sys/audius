'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { avatarUrl } from '@/lib/format';

const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/listening', label: 'Listening' },
  { href: '/music', label: 'Popular music' },
  { href: '/servers', label: 'Servers' },
  { href: '/users', label: 'Users' },
  { href: '/commands', label: 'Commands' },
  { href: '/health', label: 'System health', ownerOnly: true },
];

export function Sidebar({ user, isOwner }: { user: { id: string; name: string; avatarHash: string | null }; isOwner: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const keep = new URLSearchParams();
  for (const key of ['guild', 'range']) {
    const v = params.get(key);
    if (v) keep.set(key, v);
  }
  const qs = keep.toString();
  const avatar = avatarUrl(user.id, user.avatarHash);

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-line bg-surface md:min-h-screen md:w-60 md:border-b-0 md:border-r">
      <div className="px-5 pb-2 pt-6">
        <p className="text-xs uppercase tracking-[0.3em] text-accent">Audius</p>
        <p className="mt-1 text-xs text-muted">Music, uninterrupted.</p>
      </div>
      <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-3 py-3 md:flex-1 md:flex-col md:overflow-visible">
        {NAV.filter((n) => !n.ownerOnly || isOwner).map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={qs && item.href !== '/health' ? `${item.href}?${qs}` : item.href}
              aria-current={active ? 'page' : undefined}
              className={`whitespace-nowrap rounded-md px-3 py-2 text-sm transition ${
                active ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/60 hover:text-ink'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex items-center gap-3 border-t border-line px-5 py-4">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" width={28} height={28} className="rounded-full" />
        ) : (
          <span className="h-7 w-7 rounded-full bg-raised" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-sm">{user.name}</span>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="text-xs text-muted hover:text-ink">
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}
