import type { Metadata } from 'next';
import { Header, NoAccess } from '@/components/Header';
import { BarList, Card, Empty, Table } from '@/components/ui';
import { formatPercent } from '@/lib/format';
import { pageContext, type SearchParams } from '@/lib/page';
import { getPopular } from '@/lib/queries';

export const metadata: Metadata = { title: 'Popular music' };

export default async function MusicPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const data = await getPopular(scope.guildIds, window);

  return (
    <>
      <Header title="Popular music" subtitle={`Last ${window.days} days`} scope={scope} />
      {scope.guildIds !== null && scope.guildIds.length === 0 ? (
        <NoAccess />
      ) : (
        <div className="space-y-6">
          <Card title="Most played tracks">
            {data.tracks.length === 0 ? (
              <Empty>No tracks have been played in this period.</Empty>
            ) : (
              <Table
                caption="Most played tracks"
                rows={data.tracks}
                columns={[
                  { header: 'Track', cell: (t) => <span className="font-sans">{t.title}</span> },
                  { header: 'Artist', cell: (t) => <span className="text-muted">{t.artist}</span> },
                  { header: 'Plays', cell: (t) => t.plays, align: 'right' },
                  { header: 'Completed', cell: (t) => formatPercent(t.completed, t.completed + t.skipped), align: 'right' },
                ]}
              />
            )}
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Top artists">
              {data.artists.length === 0 ? (
                <Empty>No artists yet.</Empty>
              ) : (
                <BarList items={data.artists.map((a) => ({ label: a.artist, sublabel: `${a.tracks} ${a.tracks === 1 ? 'track' : 'tracks'}`, value: a.plays, display: String(a.plays) }))} />
              )}
            </Card>
            <Card title="Most skipped" note="Tracks people move past">
              {data.mostSkipped.length === 0 ? (
                <Empty>Nothing has been skipped.</Empty>
              ) : (
                <BarList color="var(--series-2)" items={data.mostSkipped.map((t) => ({ label: t.title, sublabel: t.artist, value: t.skipped, display: `${t.skipped} skips` }))} />
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
