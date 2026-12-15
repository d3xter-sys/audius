import type { Metadata } from 'next';
import { Header, NoAccess } from '@/components/Header';
import { Heatmap } from '@/components/Heatmap';
import { StackedBarChart, TrendChart } from '@/components/charts';
import { Card, DataTable, Stat } from '@/components/ui';
import { formatHours, formatNumber, formatPercent } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getListening } from '@/lib/queries';

export const metadata: Metadata = { title: 'Listening' };

export default async function ListeningPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const data = await getListening(scope.guildIds, window);
  const finished = data.totals.completed + data.totals.skipped;

  return (
    <>
      <Header title="Listening" subtitle={`Last ${window.days} days`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Listening time" value={formatHours(data.totals.listenedMs)} />
            <Stat label="Sessions" value={formatNumber(data.sessions)} detail={data.sessions > 0 ? `${data.avgSessionMinutes.toFixed(0)} min average` : undefined} />
            <Stat label="Completed" value={formatPercent(data.totals.completed, finished)} detail="of tracks that ended" />
            <Stat label="Skipped" value={formatPercent(data.totals.skipped, finished)} />
          </div>

          <Card title="Listening hours per day">
            <TrendChart data={data.daily} series={[{ key: 'hours', name: 'Hours', color: 'var(--series-1)' }]} unit=" h" />
            <DataTable
              caption="Listening hours per day"
              columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Hours', cell: (r) => Number(r.hours).toFixed(1), align: 'right' }, { header: 'Tracks', cell: (r) => r.plays, align: 'right' }]}
              rows={data.daily}
            />
          </Card>

          <Card title="How tracks ended" note="Completed, skipped, errored">
            <StackedBarChart
              data={data.daily}
              series={[
                { key: 'completed', name: 'Completed', color: 'var(--series-1)' },
                { key: 'skipped', name: 'Skipped', color: 'var(--series-2)' },
                { key: 'errors', name: 'Errors', color: 'var(--series-3)' },
              ]}
            />
            <DataTable
              caption="How tracks ended per day"
              columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Completed', cell: (r) => r.completed, align: 'right' }, { header: 'Skipped', cell: (r) => r.skipped, align: 'right' }, { header: 'Errors', cell: (r) => r.errors, align: 'right' }]}
              rows={data.daily}
            />
          </Card>

          <Card title="When people listen" note="Tracks started, by weekday and hour (UTC)">
            <Heatmap matrix={data.heatmap} />
          </Card>
        </div>
      )}
    </>
  );
}
