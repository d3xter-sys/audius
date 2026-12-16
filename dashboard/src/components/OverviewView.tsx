import { Header, NoAccess } from '@/components/Header';
import { TrendChart } from '@/components/charts';
import { BarList, Card, DataTable, Empty, Ring, Stat } from '@/components/ui';
import { formatHours, formatNumber, formatPercent } from '@/lib/format';
import type { Overview } from '@/lib/queries';
import type { Scope } from '@/lib/session';

export function OverviewView({ data, scope, days }: { data: Overview; scope: Scope; days: number }) {
  const finished = data.completed + data.skipped;
  return (
    <>
      <Header title="Overview" subtitle={`Last ${days} days`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat icon="tracks" label="Tracks played" value={formatNumber(data.plays)} />
            <Stat icon="clock" label="Listening time" value={formatHours(data.listenedMs)} />
            <Stat icon="headphones" label="Listeners" value={formatNumber(data.listeners)} detail="unique requesters" />
            <Stat icon="servers" label="Active servers" value={formatNumber(data.activeGuilds)} />
          </div>

          <Card title="Tracks played per day" note={`Last ${days} days`}>
            <TrendChart data={data.daily} series={[{ key: 'plays', name: 'Tracks played', color: 'var(--series-1)' }]} height={280} />
            <DataTable
              caption="Tracks played per day"
              columns={[{ header: 'Day', cell: (r) => r.day }, { header: 'Tracks', cell: (r) => r.plays, align: 'right' }, { header: 'Hours', cell: (r) => Number(r.listenedHours).toFixed(1), align: 'right' }]}
              rows={data.daily}
            />
          </Card>

          <div className="grid gap-6 lg:grid-cols-5">
            <Card title="Top tracks" note={`Last ${days} days`} className="lg:col-span-3">
              {data.topTracks.length === 0 ? (
                <Empty>No playback in this period yet. Use !play in a server to get started.</Empty>
              ) : (
                <BarList ranked items={data.topTracks.map((t) => ({ label: t.title, sublabel: t.artist, value: t.plays, display: `${t.plays} ${t.plays === 1 ? 'play' : 'plays'}` }))} />
              )}
            </Card>

            <Card title="Playback quality" note="Tracks that ended" className="lg:col-span-2">
              <div className="flex items-center gap-6">
                <Ring value={finished > 0 ? data.completed / finished : null} label="completed" />
                <dl className="min-w-0 flex-1 space-y-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Skipped</dt>
                    <dd className="num">{formatNumber(data.skipped)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Playback errors</dt>
                    <dd className="num">{formatNumber(data.errors)}</dd>
                  </div>
                </dl>
              </div>
              <dl className="mt-6 space-y-3 border-t border-line pt-5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Commands run</dt>
                  <dd className="num">{formatNumber(data.commands)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Command failures</dt>
                  <dd className="num">
                    {formatPercent(data.commandErrors, data.commands)}
                    <span className="ml-2 text-xs text-muted">{formatNumber(data.commandErrors)} failed</span>
                  </dd>
                </div>
              </dl>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
