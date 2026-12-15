import type { Metadata } from 'next';
import { Header, NoAccess } from '@/components/Header';
import { TrendChart } from '@/components/charts';
import { BarList, Card, DataTable, Empty, Table } from '@/components/ui';
import { formatNumber, formatPercent } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getCommandStats } from '@/lib/queries';

export const metadata: Metadata = { title: 'Commands' };

export default async function CommandsPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const data = await getCommandStats(scope.guildIds, window);
  const prefix = '!';

  return (
    <>
      <Header title="Commands" subtitle={`Last ${window.days} days · ${formatNumber(data.total)} uses`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <Card title="Command usage per day">
            <TrendChart
              data={data.daily}
              series={[
                { key: 'uses', name: 'Uses', color: 'var(--series-1)' },
                { key: 'failures', name: 'Failures', color: 'var(--series-2)' },
              ]}
            />
            <DataTable
              caption="Command usage per day"
              columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Uses', cell: (r) => r.uses, align: 'right' }, { header: 'Failures', cell: (r) => r.failures, align: 'right' }]}
              rows={data.daily}
            />
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="By command">
              {data.commands.length === 0 ? (
                <Empty>No commands used in this period.</Empty>
              ) : (
                <Table
                  caption="Command usage"
                  rows={data.commands}
                  columns={[
                    { header: 'Command', cell: (c) => <code className="text-accent">{prefix}{c.command}</code> },
                    { header: 'Uses', cell: (c) => formatNumber(c.uses), align: 'right' },
                    { header: 'Failed', cell: (c) => formatPercent(c.failures, c.uses), align: 'right' },
                    { header: 'Avg time', cell: (c) => `${c.avgMs} ms`, align: 'right' },
                  ]}
                />
              )}
            </Card>
            <Card title="Why commands failed" note="User-facing error codes">
              {data.errors.length === 0 ? (
                <Empty>No failed commands.</Empty>
              ) : (
                <BarList color="var(--series-2)" items={data.errors.map((e) => ({ label: e.code, value: e.count }))} />
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
