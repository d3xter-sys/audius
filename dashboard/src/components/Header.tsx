import { Suspense } from 'react';
import { PageHeader } from './ui';
import { ScopeBar } from './ScopeBar';
import type { Scope } from '@/lib/session';

export function Header({ title, subtitle, scope, hideRange }: { title: string; subtitle?: string; scope: Scope; hideRange?: boolean }) {
  const where = scope.guild ? scope.guild.name : scope.isOwner ? 'All servers' : 'Servers you manage';
  return (
    <PageHeader title={title} subtitle={subtitle ? `${subtitle} · ${where}` : where}>
      <Suspense fallback={null}>
        <ScopeBar options={scope.options} isOwner={scope.isOwner} {...(hideRange ? { hideRange } : {})} />
      </Suspense>
    </PageHeader>
  );
}

export function NoAccess() {
  return (
    <p className="rounded-2xl border border-dashed border-line px-6 py-12 text-center text-sm text-muted">
      You don&apos;t manage any server that AUDIUS is in yet. Administrators and members with Manage Server can see their server&apos;s analytics here.
    </p>
  );
}
