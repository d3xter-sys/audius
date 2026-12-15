import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Header } from '@/components/Header';
import { TrendChart } from '@/components/charts';
import { BarList, Card, DataTable, Empty, Stat, Table } from '@/components/ui';
import { authorizeGuildAccess } from '@/lib/authorize';
import { formatAgo, formatHours, formatNumber, formatPercent } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getOverview, getUsers } from '@/lib/queries';
import { getAuthContext } from '@/lib/session';

export const metadata: Metadata = { title: 'Server' };

export default async function ServerDetailPage({ params, searchParams }: { params: Promise<{ guildId: string }>; searchParams: SearchParams }) {
  const { guildId } = await params;
  const { session, scope, window } = await pageContext(searchParams, guildId);

  // Server-side authorisation: a forged or inaccessible ID is indistinguishable from a missing one.
  const access = authorizeGuildAccess(await getAuthContext(session), guildId);
  if (!access.allowed || !scope.guild) notFound();

  const [overview, users] = await Promise.all([getOverview([guildId], window), getUsers([guildId])]);
  const finished = overview.completed + overview.skipped;

  return (
    <>
      <Header title={scope.guild.name} subtitle={`Last ${window.days} days`} scope={scope} />
      <p className="-mt-3 mb-6 text-sm">
        <Link href={`/servers?range=${window.key}`} className="text-muted hover:text-ink">
          ← All servers
        </Link>
      </p>
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Tracks played" value={formatNumber(overview.plays)} />
          <Stat label="Listening time" value={formatHours(overview.listenedMs)} />
          <Stat label="Listeners" value={formatNumber(overview.listeners)} />
          <Stat label="Completion rate" value={formatPercent(overview.completed, finished)} />
        </div>
        <Card title="Tracks played per day">
          <TrendChart data={overview.daily} series={[{ key: 'plays', name: 'Tracks played', color: 'var(--series-1)' }]} />
          <DataTable
            caption="Tracks played per day"
            columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Tracks', cell: (r) => r.plays, align: 'right' }]}
            rows={overview.daily}
          />
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Top tracks">
            {overview.topTracks.length === 0 ? (
              <Empty>No playback in this period.</Empty>
            ) : (
              <BarList items={overview.topTracks.map((t) => ({ label: t.title, sublabel: t.artist, value: t.plays }))} />
            )}
          </Card>
          <Card title="Most active members">
            {users.users.length === 0 ? (
              <Empty>No member activity recorded.</Empty>
            ) : (
              <Table
                caption="Most active members"
                rows={users.users.slice(0, 8)}
                columns={[
                  { header: 'Member', cell: (u) => <span className="font-sans">{u.username}</span> },
                  { header: 'Tracks', cell: (u) => u.tracksRequested, align: 'right' },
                  { header: 'Last active', cell: (u) => formatAgo(u.lastActiveAt), align: 'right' },
                ]}
              />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
