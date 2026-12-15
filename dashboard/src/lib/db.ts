import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { getEnv } from './env';

const globalForPrisma = globalThis as unknown as { __audiusPrisma?: PrismaClient };

/** Shared Prisma client (one pool per server process, reused across hot reloads in dev). */
export function getDb(): PrismaClient {
  if (!globalForPrisma.__audiusPrisma) {
    const adapter = new PrismaPg({ connectionString: getEnv().databaseUrl, max: 6, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5000 });
    globalForPrisma.__audiusPrisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.__audiusPrisma;
}
