import type { Metadata } from 'next';
import { Header, NoAccess } from '@/components/Header';
import { Card, Empty, Stat, Table } from '@/components/ui';
import { formatAgo, formatHours, formatNumber } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getUsers } from '@/lib/queries';

export const metadata: Metadata = { title: 'Users' };

export default async function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope } = await pageContext(searchParams);
  const data = await getUsers(scope.guildIds);

  return (
    <>
      <Header title="Users" subtitle="All time" scope={scope} hideRange />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="People seen" value={formatNumber(data.totalUsers)} />
            <Stat label="Active in the last 7 days" value={formatNumber(data.activeLast7d)} />
          </div>
          <Card title="Top listeners" note="Ranked by listening time requested">
            {data.users.length === 0 ? (
              <Empty>No user activity recorded yet.</Empty>
            ) : (
              <Table
                caption="Top listeners"
                rows={data.users}
                columns={[
                  { header: 'User', cell: (u) => <span className="font-sans">{u.username}</span> },
                  { header: 'Tracks requested', cell: (u) => formatNumber(u.tracksRequested), align: 'right' },
                  { header: 'Listening', cell: (u) => formatHours(u.listenedMs), align: 'right' },
                  { header: 'Commands', cell: (u) => formatNumber(u.commandsUsed), align: 'right' },
                  { header: 'Last active', cell: (u) => formatAgo(u.lastActiveAt), align: 'right' },
                ]}
              />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
