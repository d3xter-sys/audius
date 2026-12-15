import { z } from 'zod';
import type { SessionGuild } from './authorize';

const API = 'https://discord.com/api/v10';

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number(), token_type: z.string() });
const userSchema = z.object({ id: z.string(), username: z.string(), global_name: z.string().nullish(), avatar: z.string().nullish() });
const guildsSchema = z.array(
  z.object({ id: z.string(), name: z.string(), icon: z.string().nullish(), permissions: z.string(), owner: z.boolean().optional() }),
);

export class DiscordAuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function exchangeCode(params: {
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<string> {
  const response = await fetch(`${API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      code_verifier: params.codeVerifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new DiscordAuthError('Token exchange failed', response.status);
  return tokenSchema.parse(await response.json()).access_token;
}

async function get<T>(path: string, token: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new DiscordAuthError(`Discord ${path} failed`, response.status);
  return schema.parse(await response.json());
}

export async function fetchIdentity(token: string): Promise<{ id: string; username: string; avatarHash: string | null }> {
  const user = await get('/users/@me', token, userSchema);
  return { id: user.id, username: user.global_name || user.username, avatarHash: user.avatar ?? null };
}

export async function fetchGuilds(token: string): Promise<SessionGuild[]> {
  const guilds = await get('/users/@me/guilds', token, guildsSchema);
  return guilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon ?? null, permissions: g.permissions, ...(g.owner ? { owner: true } : {}) }));
}
