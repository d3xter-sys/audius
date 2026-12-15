import type { Metadata } from 'next';
import { Header, NoAccess } from '@/components/Header';
import { TrendChart } from '@/components/charts';
import { BarList, Card, DataTable, Empty, Stat } from '@/components/ui';
import { formatHours, formatNumber, formatPercent } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getOverview } from '@/lib/queries';

export const metadata: Metadata = { title: 'Overview' };

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const data = await getOverview(scope.guildIds, window);
  const finished = data.completed + data.skipped;

  return (
    <>
      <Header title="Overview" subtitle={`Last ${window.days} days`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Tracks played" value={formatNumber(data.plays)} />
            <Stat label="Listening time" value={formatHours(data.listenedMs)} />
            <Stat label="Listeners" value={formatNumber(data.listeners)} detail="unique requesters" />
            <Stat label="Active servers" value={formatNumber(data.activeGuilds)} />
            <Stat label="Completion rate" value={formatPercent(data.completed, finished)} detail={`${formatNumber(data.skipped)} skipped`} />
            <Stat label="Playback errors" value={formatNumber(data.errors)} />
            <Stat label="Commands" value={formatNumber(data.commands)} />
            <Stat label="Command failures" value={formatPercent(data.commandErrors, data.commands)} detail={`${formatNumber(data.commandErrors)} failed`} />
          </div>

          <Card title="Tracks played per day">
            <TrendChart data={data.daily} series={[{ key: 'plays', name: 'Tracks played', color: 'var(--series-1)' }]} />
            <DataTable
              caption="Tracks played per day"
              columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Tracks', cell: (r) => r.plays, align: 'right' }, { header: 'Hours', cell: (r) => Number(r.listenedHours).toFixed(1), align: 'right' }]}
              rows={data.daily}
            />
          </Card>

          <Card title="Top tracks" note={`Last ${window.days} days`}>
            {data.topTracks.length === 0 ? (
              <Empty>No playback in this period yet. Use !play in a server to get started.</Empty>
            ) : (
              <BarList items={data.topTracks.map((t) => ({ label: t.title, sublabel: t.artist, value: t.plays, display: `${t.plays} ${t.plays === 1 ? 'play' : 'plays'}` }))} />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
