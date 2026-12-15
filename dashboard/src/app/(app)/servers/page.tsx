import type { Metadata } from 'next';
import Link from 'next/link';
import { Header, NoAccess } from '@/components/Header';
import { Card, Empty, Table } from '@/components/ui';
import { formatAgo, formatHours, formatNumber } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getServers } from '@/lib/queries';

export const metadata: Metadata = { title: 'Servers' };

export default async function ServersPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const rows = await getServers(scope.guildIds, window);

  return (
    <>
      <Header title="Servers" subtitle={`Last ${window.days} days`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <Card>
          {rows.length === 0 ? (
            <Empty>No servers to show yet.</Empty>
          ) : (
            <Table
              caption="Server analytics"
              rows={rows}
              columns={[
                { header: 'Server', cell: (s) => <Link className="font-sans text-accent hover:underline" href={`/servers/${s.id}?range=${window.key}`}>{s.name}</Link> },
                { header: 'Tracks', cell: (s) => formatNumber(s.plays), align: 'right' },
                { header: 'Listening', cell: (s) => formatHours(s.listenedMs), align: 'right' },
                { header: 'Commands', cell: (s) => formatNumber(s.commands), align: 'right' },
                { header: 'Last session', cell: (s) => (s.lastActive ? formatAgo(s.lastActive) : '–'), align: 'right' },
              ]}
            />
          )}
        </Card>
      )}
    </>
  );
}
