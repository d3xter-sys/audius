import { NextResponse, type NextRequest } from 'next/server';
import { getEnv } from '@/lib/env';
import { destroySession, sessionCookieName } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** POST only, so a third-party page cannot sign users out with an image tag. */
export async function POST(request: NextRequest) {
  const env = getEnv();
  const origin = request.headers.get('origin');
  if (origin && origin !== env.baseUrl) return new NextResponse('Forbidden', { status: 403 });

  const token = request.cookies.get(sessionCookieName())?.value;
  if (token) await destroySession(token).catch(() => undefined);
  const response = NextResponse.redirect(new URL('/login', env.baseUrl), 303);
  response.cookies.delete(sessionCookieName());
  return response;
}
