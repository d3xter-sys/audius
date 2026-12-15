import type { Metadata } from 'next';
import { Card, Empty, PageHeader, StatusDot, Table } from '@/components/ui';
import { formatAgo, formatNumber, formatUptime } from '@/lib/format';
import { getServiceHealth } from '@/lib/queries';
import { requireOwner } from '@/lib/session';

export const metadata: Metadata = { title: 'System health' };
export const dynamic = 'force-dynamic';

const LEVEL_COLOR = { INFO: 'text-muted', WARN: 'text-warn', ERROR: 'text-bad' } as const;

export default async function HealthPage() {
  await requireOwner();
  const { heartbeat, events } = await getServiceHealth();
  const age = heartbeat ? Date.now() - heartbeat.updatedAt.getTime() : Infinity;
  const botState = !heartbeat || age > 120_000 ? 'bad' : heartbeat.gatewayStatus !== 'connected' || heartbeat.lavalinkStatus !== 'connected' ? 'warn' : 'ok';

  return (
    <>
      <PageHeader title="System health" subtitle="Live status reported by the bot" />
      <div className="space-y-6">
        <Card title="Services">
          {!heartbeat ? (
            <Empty>The bot has not reported in yet. Start AUDIUS with DATABASE_URL set.</Empty>
          ) : (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 text-sm lg:grid-cols-4">
              <Item label="Bot"><StatusDot state={botState} /><span className="mt-1 block text-xs text-muted">Last report {formatAgo(heartbeat.updatedAt)}</span></Item>
              <Item label="Discord gateway"><StatusDot state={heartbeat.gatewayStatus === 'connected' ? 'ok' : 'bad'} /><span className="mt-1 block text-xs text-muted">{heartbeat.gatewayPingMs !== null ? `${heartbeat.gatewayPingMs} ms` : 'ping unavailable'}</span></Item>
              <Item label="Lavalink"><StatusDot state={heartbeat.lavalinkStatus === 'connected' ? 'ok' : 'bad'} /><span className="mt-1 block text-xs text-muted">{heartbeat.lavalinkNodes} {heartbeat.lavalinkNodes === 1 ? 'node' : 'nodes'}</span></Item>
              <Item label="Database"><StatusDot state="ok" /><span className="mt-1 block text-xs text-muted">Reachable from the dashboard</span></Item>
              <Item label="Uptime">{formatUptime(Date.now() - heartbeat.startedAt.getTime())}</Item>
              <Item label="Servers">{formatNumber(heartbeat.guildCount)}</Item>
              <Item label="Active sessions">{formatNumber(heartbeat.activeSessions)}</Item>
              <Item label="Errors, last hour">{formatNumber(heartbeat.errorsLastHour)}</Item>
            </dl>
          )}
          {heartbeat ? <p className="mt-5 text-xs text-muted">Bot version {heartbeat.version}</p> : null}
        </Card>
        <Card title="Recent events" note="Newest first, kept for 30 days">
          {events.length === 0 ? (
            <Empty>No events recorded.</Empty>
          ) : (
            <Table
              caption="Recent service events"
              rows={events}
              columns={[
                { header: 'When', cell: (e) => <span className="text-muted">{formatAgo(e.createdAt)}</span> },
                { header: 'Level', cell: (e) => <span className={LEVEL_COLOR[e.level]}>{e.level}</span> },
                { header: 'Source', cell: (e) => e.kind },
                { header: 'Message', cell: (e) => <span className="font-sans">{e.message}</span> },
              ]}
            />
          )}
        </Card>
      </div>
    </>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted">{label}</dt>
      <dd className="num mt-1.5 text-lg">{children}</dd>
    </div>
  );
}
