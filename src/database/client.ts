import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type { PrismaClient };

/** Creates a Prisma client backed by the `pg` driver adapter (Prisma 7). */
export function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString, max: 8, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5000 });
  return new PrismaClient({ adapter });
}
