import { describe, expect, it } from 'vitest';
import { accessibleGuildIds, authorizeGuildAccess, canManageGuild, type AuthContext } from '@/lib/authorize';

const ADMIN = String(0x8);
const MANAGE_GUILD = String(0x20);
const SEND_MESSAGES = String(0x800);

const ctx = (over: Partial<AuthContext> = {}): AuthContext => ({
  userId: '100000000000000001',
  guilds: [
    { id: '200000000000000001', name: 'Admin server', icon: null, permissions: ADMIN },
    { id: '200000000000000002', name: 'Manager server', icon: null, permissions: MANAGE_GUILD },
    { id: '200000000000000003', name: 'Member server', icon: null, permissions: SEND_MESSAGES },
    { id: '200000000000000004', name: 'Bot not present', icon: null, permissions: ADMIN },
    { id: '200000000000000005', name: 'Owned server', icon: null, permissions: '0', owner: true },
  ],
  ownerIds: new Set(['999999999999999999']),
  botGuildIds: new Set(['200000000000000001', '200000000000000002', '200000000000000003', '200000000000000005', '300000000000000009']),
  ...over,
});

describe('canManageGuild', () => {
  it('accepts Administrator, Manage Server and server owners', () => {
    expect(canManageGuild({ permissions: ADMIN })).toBe(true);
    expect(canManageGuild({ permissions: MANAGE_GUILD })).toBe(true);
    expect(canManageGuild({ permissions: '0', owner: true })).toBe(true);
    expect(canManageGuild({ permissions: String(0x8 | 0x800) })).toBe(true);
  });
  it('rejects ordinary members and garbage', () => {
    expect(canManageGuild({ permissions: SEND_MESSAGES })).toBe(false);
    expect(canManageGuild({ permissions: '' })).toBe(false);
    expect(canManageGuild({ permissions: 'not-a-number' })).toBe(false);
  });
});

describe('authorizeGuildAccess', () => {
  it('allows administrators and managers of servers the bot is in', () => {
    expect(authorizeGuildAccess(ctx(), '200000000000000001')).toEqual({ allowed: true, via: 'guild-admin' });
    expect(authorizeGuildAccess(ctx(), '200000000000000002')).toEqual({ allowed: true, via: 'guild-admin' });
    expect(authorizeGuildAccess(ctx(), '200000000000000005')).toEqual({ allowed: true, via: 'guild-admin' });
  });
  it('denies ordinary members', () => {
    expect(authorizeGuildAccess(ctx(), '200000000000000003')).toEqual({ allowed: false, reason: 'not-found' });
  });
  it('denies servers where the bot is not present, even for admins', () => {
    expect(authorizeGuildAccess(ctx(), '200000000000000004')).toEqual({ allowed: false, reason: 'not-found' });
  });
  it('denies a forged guild ID the user is not a member of', () => {
    expect(authorizeGuildAccess(ctx(), '300000000000000009')).toEqual({ allowed: false, reason: 'not-found' });
  });
  it('denies malformed IDs and SQL-looking input', () => {
    for (const id of ['', 'abc', "1' OR '1'='1", '200000000000000001; DROP TABLE "Guild"', '../etc/passwd', '-1']) {
      expect(authorizeGuildAccess(ctx(), id).allowed, id).toBe(false);
    }
  });
  it('gives the same answer for unknown and forbidden servers (no enumeration)', () => {
    expect(authorizeGuildAccess(ctx(), '200000000000000003')).toEqual(authorizeGuildAccess(ctx(), '300000000000000009'));
  });
  it('lets dashboard owners view any server the bot is in', () => {
    const owner = ctx({ userId: '999999999999999999', guilds: [] });
    expect(authorizeGuildAccess(owner, '300000000000000009')).toEqual({ allowed: true, via: 'owner' });
    expect(authorizeGuildAccess(owner, '200000000000000004').allowed).toBe(false);
  });
  it('denies users with no servers', () => {
    expect(authorizeGuildAccess(ctx({ guilds: [] }), '200000000000000001').allowed).toBe(false);
  });
});

describe('accessibleGuildIds', () => {
  it('returns only managed servers that have the bot', () => {
    expect(accessibleGuildIds(ctx()).sort()).toEqual(['200000000000000001', '200000000000000002', '200000000000000005']);
  });
  it('returns every bot server for owners', () => {
    expect(accessibleGuildIds(ctx({ userId: '999999999999999999' })).length).toBe(5);
  });
  it('returns nothing for a user with no manageable servers', () => {
    expect(accessibleGuildIds(ctx({ guilds: [{ id: '200000000000000003', name: 'm', icon: null, permissions: SEND_MESSAGES }] }))).toEqual([]);
  });
});
