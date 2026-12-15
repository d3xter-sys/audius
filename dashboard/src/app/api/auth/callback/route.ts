import { NextResponse, type NextRequest } from 'next/server';
import { safeEqual } from '@/lib/crypto';
import { exchangeCode, fetchGuilds, fetchIdentity } from '@/lib/discord';
import { getEnv } from '@/lib/env';
import { authLimiter, clientIp } from '@/lib/rate-limit';
import { createSession, oauthCookieName, sessionCookieName } from '@/lib/session';

export const dynamic = 'force-dynamic';

function fail(request: NextRequest, code: string): NextResponse {
  const response = NextResponse.redirect(new URL(`/login?error=${code}`, getEnv().baseUrl));
  response.cookies.delete(oauthCookieName());
  void request;
  return response;
}

export async function GET(request: NextRequest) {
  if (!authLimiter.take(`callback:${clientIp(request.headers)}`)) {
    return new NextResponse('Too many attempts. Try again in a minute.', { status: 429 });
  }
  const env = getEnv();
  const params = request.nextUrl.searchParams;
  if (params.get('error')) return fail(request, 'denied');

  const code = params.get('code');
  const state = params.get('state');
  const stored = request.cookies.get(oauthCookieName())?.value;
  if (!code || !state || !stored) return fail(request, 'invalid');

  const [expectedState, verifier] = stored.split('.');
  if (!expectedState || !verifier || !safeEqual(state, expectedState)) return fail(request, 'invalid');

  try {
    const accessToken = await exchangeCode({
      code,
      codeVerifier: verifier,
      clientId: env.clientId,
      clientSecret: env.clientSecret,
      redirectUri: env.redirectUri,
    });
    const [identity, guilds] = await Promise.all([fetchIdentity(accessToken), fetchGuilds(accessToken)]);
    const { token, expiresAt } = await createSession({
      userId: identity.id,
      username: identity.username,
      avatarHash: identity.avatarHash,
      accessToken,
      guilds,
    });
    const response = NextResponse.redirect(new URL('/', env.baseUrl));
    response.cookies.delete(oauthCookieName());
    response.cookies.set(sessionCookieName(), token, {
      httpOnly: true,
      secure: env.secureCookies,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
    return response;
  } catch (error) {
    console.error('[auth] sign-in failed:', error instanceof Error ? error.message : 'unknown error');
    return fail(request, 'failed');
  }
}
