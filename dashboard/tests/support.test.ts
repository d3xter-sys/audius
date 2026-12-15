import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, pkceChallenge, randomToken, safeEqual, sha256Hex } from '@/lib/crypto';
import { parseEnv } from '@/lib/env';
import { RateLimiter } from '@/lib/rate-limit';
import { dayLabels, fillDays, parseRange, windowFor } from '@/lib/range';

const SECRET = 'x'.repeat(40);

describe('crypto', () => {
  it('round-trips encrypted tokens and never repeats ciphertext', () => {
    const a = encrypt('discord-access-token', SECRET);
    const b = encrypt('discord-access-token', SECRET);
    expect(a).not.toBe(b);
    expect(a).not.toContain('discord-access-token');
    expect(decrypt(a, SECRET)).toBe('discord-access-token');
  });
  it('fails with the wrong key or tampered data', () => {
    const enc = encrypt('secret', SECRET);
    expect(() => decrypt(enc, 'y'.repeat(40))).toThrow();
    const [iv, tag, data] = enc.split('.') as [string, string, string];
    expect(() => decrypt(`${iv}.${tag}.${Buffer.from('tampered').toString('base64url')}`, SECRET)).toThrow();
    expect(() => decrypt('garbage', SECRET)).toThrow();
    void data;
  });
  it('hashes, compares and generates tokens', () => {
    expect(sha256Hex('a')).toHaveLength(64);
    expect(randomToken()).not.toBe(randomToken());
    expect(randomToken(32).length).toBeGreaterThanOrEqual(42);
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
  it('computes the RFC 7636 PKCE example challenge', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('parseEnv', () => {
  const good = {
    DATABASE_URL: 'postgresql://x', DISCORD_CLIENT_ID: '123456789012345678', DISCORD_CLIENT_SECRET: 'secret-secret',
    DASHBOARD_URL: 'https://audius.example.com/', SESSION_SECRET: SECRET, DASHBOARD_OWNER_IDS: '111111111111111111, bad ,222222222222222222',
  };
  it('parses a valid environment', () => {
    const env = parseEnv(good);
    expect(env.redirectUri).toBe('https://audius.example.com/api/auth/callback');
    expect(env.secureCookies).toBe(true);
    expect([...env.ownerIds]).toEqual(['111111111111111111', '222222222222222222']);
  });
  it('uses insecure cookies only for http URLs', () => {
    expect(parseEnv({ ...good, DASHBOARD_URL: 'http://localhost:3000' }).secureCookies).toBe(false);
  });
  it('rejects short session secrets and missing values', () => {
    expect(() => parseEnv({ ...good, SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });
});

describe('RateLimiter', () => {
  it('limits per key within a window and resets', () => {
    let t = 0;
    const limiter = new RateLimiter(2, 1000, () => t);
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('a')).toBe(false);
    expect(limiter.take('b')).toBe(true);
    t = 1001;
    expect(limiter.take('a')).toBe(true);
  });
});

describe('date ranges', () => {
  it('defaults and validates the range parameter', () => {
    expect(parseRange(undefined)).toBe('30d');
    expect(parseRange('7d')).toBe('7d');
    expect(parseRange('90d')).toBe('90d');
    expect(parseRange('9999d')).toBe('30d');
    expect(parseRange(['7d', '90d'])).toBe('7d');
  });
  it('builds a UTC window that includes today', () => {
    const w = windowFor('7d', new Date('2026-03-10T15:30:00Z'));
    expect(w.from.toISOString()).toBe('2026-03-04T00:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-03-11T00:00:00.000Z');
    expect(dayLabels(w)).toHaveLength(7);
    expect(dayLabels(w).at(-1)).toBe('2026-03-10');
  });
  it('fills missing days with zeros', () => {
    const w = windowFor('7d', new Date('2026-03-10T00:00:00Z'));
    const rows = fillDays(w, [{ day: '2026-03-08', n: 5 }], { n: 0 });
    expect(rows.map((r) => r.n)).toEqual([0, 0, 0, 0, 5, 0, 0]);
  });
});
