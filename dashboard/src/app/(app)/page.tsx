import type { Metadata } from 'next';
import { OverviewView } from '@/components/OverviewView';
import { pageContext, type SearchParams } from '@/lib/page';
import { getOverview } from '@/lib/queries';

export const metadata: Metadata = { title: 'Overview' };

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { scope, window } = await pageContext(searchParams);
  const data = await getOverview(scope.guildIds, window);
  return <OverviewView data={data} scope={scope} days={window.days} />;
}
