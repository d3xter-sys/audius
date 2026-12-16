import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { getEnv } from '@/lib/env';
import { requireSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const isOwner = getEnv().ownerIds.has(session.userId);
  return (
    <AppShell user={{ id: session.userId, name: session.username, avatarHash: session.avatarHash }} isOwner={isOwner}>
      {children}
    </AppShell>
  );
}
