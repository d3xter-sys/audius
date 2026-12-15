import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// DATABASE_URL is only needed for migrate/deploy/studio; `prisma generate` works without it.
// Prisma 7 does not read .env by itself; load it so `npm run db:*` uses the same settings as the bot.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://audius:audius@localhost:5432/audius',
  },
});
