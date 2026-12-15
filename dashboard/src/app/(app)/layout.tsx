import { Suspense, type ReactNode } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { getEnv } from '@/lib/env';
import { requireSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const isOwner = getEnv().ownerIds.has(session.userId);
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Suspense fallback={<aside className="w-full md:w-60" />}>
        <Sidebar user={{ id: session.userId, name: session.username, avatarHash: session.avatarHash }} isOwner={isOwner} />
      </Suspense>
      <main className="min-w-0 flex-1 px-5 py-8 md:px-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
