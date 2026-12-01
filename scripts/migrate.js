#!/usr/bin/env node
/**
 * Prisma migrations need a session-level advisory lock. Neon's pooled
 * connection (…-pooler…) is PgBouncer in transaction mode, which does not
 * support those locks, so `prisma migrate deploy` fails with P1002 on Render.
 *
 * Migrations therefore run over the direct host; the application keeps using
 * the pooled URL for normal queries.
 */
const { execFileSync } = require('node:child_process');

const url = process.env.DATABASE_URL;

if (!url) {
  console.error('migrate: DATABASE_URL is not set');
  process.exit(1);
}

// ep-xxx-pooler.region.aws.neon.tech -> ep-xxx.region.aws.neon.tech
const direct = url.replace(/-pooler(?=[.:/])/, '');

console.log(
  direct === url
    ? 'migrate: DATABASE_URL is already a direct connection'
    : 'migrate: using the direct (non-pooled) database host'
);

execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    DATABASE_URL: direct,
    // Pooled/transaction-mode connections cannot hold session advisory locks.
    PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: 'true',
  },
  // npx resolves to npx.cmd on Windows, which needs a shell there.
  shell: process.platform === 'win32',
});
