import { NextResponse, type NextRequest } from 'next/server';
import { pkceChallenge, randomToken } from '@/lib/crypto';
import { getEnv } from '@/lib/env';
import { authLimiter, clientIp } from '@/lib/rate-limit';
import { oauthCookieName } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Starts the Discord OAuth2 flow (authorization code + PKCE + state). */
export async function GET(request: NextRequest) {
  if (!authLimiter.take(`login:${clientIp(request.headers)}`)) {
    return new NextResponse('Too many attempts. Try again in a minute.', { status: 429 });
  }
  const env = getEnv();
  const state = randomToken(24);
  const verifier = randomToken(48);

  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: env.clientId,
    response_type: 'code',
    redirect_uri: env.redirectUri,
    scope: 'identify guilds',
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'none',
  }).toString();

  const response = NextResponse.redirect(url);
  response.cookies.set(oauthCookieName(), `${state}.${verifier}`, {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });
  return response;
}
