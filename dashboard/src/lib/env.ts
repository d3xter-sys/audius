import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DISCORD_CLIENT_ID: z.string().regex(/^\d{15,25}$/, 'DISCORD_CLIENT_ID must be a Discord application ID'),
  DISCORD_CLIENT_SECRET: z.string().min(10, 'DISCORD_CLIENT_SECRET is required'),
  DASHBOARD_URL: z.string().url().transform((v) => v.replace(/\/+$/, '')),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  DASHBOARD_OWNER_IDS: z.string().default(''),
});

export interface DashboardEnv {
  databaseUrl: string;
  clientId: string;
  clientSecret: string;
  baseUrl: string;
  redirectUri: string;
  sessionSecret: string;
  ownerIds: ReadonlySet<string>;
  secureCookies: boolean;
}

export function parseEnv(source: Record<string, string | undefined>): DashboardEnv {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(`Invalid dashboard configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const e = parsed.data;
  return {
    databaseUrl: e.DATABASE_URL,
    clientId: e.DISCORD_CLIENT_ID,
    clientSecret: e.DISCORD_CLIENT_SECRET,
    baseUrl: e.DASHBOARD_URL,
    redirectUri: `${e.DASHBOARD_URL}/api/auth/callback`,
    sessionSecret: e.SESSION_SECRET,
    ownerIds: new Set(e.DASHBOARD_OWNER_IDS.split(',').map((s) => s.trim()).filter((s) => /^\d{15,25}$/.test(s))),
    secureCookies: e.DASHBOARD_URL.startsWith('https://'),
  };
}

let cached: DashboardEnv | null = null;

/** Validated environment, read lazily so `next build` works without secrets. */
export function getEnv(): DashboardEnv {
  cached ??= parseEnv(process.env);
  return cached;
}
