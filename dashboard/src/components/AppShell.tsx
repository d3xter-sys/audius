import { Suspense, type ReactNode } from 'react';
import { Sidebar } from '@/components/Sidebar';

export function AppShell({ user, isOwner, children }: { user: { id: string; name: string; avatarHash: string | null }; isOwner: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Suspense fallback={<aside className="w-full md:w-60" />}>
        <Sidebar user={user} isOwner={isOwner} />
      </Suspense>
      <main className="min-w-0 flex-1 px-5 py-8 md:px-10 md:py-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
