import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not `env()`: that throws when unset, and `prisma generate` runs on install.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
