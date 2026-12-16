'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { avatarUrl } from '@/lib/format';
import { Icon, LogoMark } from './icons';

const NAV = [
  { href: '/', label: 'Overview', icon: 'overview' },
  { href: '/listening', label: 'Listening', icon: 'listening' },
  { href: '/music', label: 'Popular music', icon: 'music' },
  { href: '/servers', label: 'Servers', icon: 'servers' },
  { href: '/users', label: 'Users', icon: 'users' },
  { href: '/commands', label: 'Commands', icon: 'commands' },
  { href: '/health', label: 'System health', icon: 'health', ownerOnly: true },
] as const;

type User = { id: string; name: string; avatarHash: string | null };

function UserChip({ user, className = '' }: { user: User; className?: string }) {
  const avatar = avatarUrl(user.id, user.avatarHash);
  return (
    <div className={`items-center gap-3 ${className}`}>
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatar} alt="" width={30} height={30} className="rounded-full" />
      ) : (
        <span className="grid h-[30px] w-[30px] place-items-center rounded-full bg-raised text-xs font-medium uppercase text-muted" aria-hidden>
          {user.name.slice(0, 1)}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-sm">{user.name}</span>
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-raised hover:text-ink">
          Sign out
        </button>
      </form>
    </div>
  );
}

export function Sidebar({ user, isOwner }: { user: User; isOwner: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const keep = new URLSearchParams();
  for (const key of ['guild', 'range']) {
    const v = params.get(key);
    if (v) keep.set(key, v);
  }
  const qs = keep.toString();

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-line md:sticky md:top-0 md:h-screen md:w-64 md:self-start md:border-b-0 md:border-r">
      <div className="flex items-center gap-3 px-5 pb-1 pt-5 md:pb-3 md:pt-6">
        <LogoMark size={32} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-none tracking-tight">Audius</p>
          <p className="mt-1.5 text-xs leading-none text-muted">Analytics</p>
        </div>
        <UserChip user={user} className="flex md:hidden" />
      </div>
      <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-3 py-3 md:flex-1 md:flex-col md:overflow-visible md:py-4">
        {NAV.filter((n) => !('ownerOnly' in n) || isOwner).map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={qs && item.href !== '/health' ? `${item.href}?${qs}` : item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
                active ? 'bg-raised text-ink shadow-card' : 'text-muted hover:bg-raised/60 hover:text-ink'
              }`}
            >
              <Icon name={item.icon} size={17} className={active ? 'text-accent' : ''} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <UserChip user={user} className="hidden border-t border-line px-5 py-4 md:flex" />
    </aside>
  );
}
