import { parseRange, windowFor, type DateWindow } from './range';
import { requireSession, resolveScope, type DashboardSession, type Scope } from './session';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export interface PageContext {
  session: DashboardSession;
  scope: Scope;
  window: DateWindow;
}

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Common setup for analytics pages: signed-in session, permitted scope and date window. */
export async function pageContext(searchParams: SearchParams, forcedGuild?: string): Promise<PageContext> {
  const session = await requireSession();
  const params = await searchParams;
  const scope = await resolveScope(session, forcedGuild ?? first(params.guild));
  return { session, scope, window: windowFor(parseRange(params.range)) };
}
