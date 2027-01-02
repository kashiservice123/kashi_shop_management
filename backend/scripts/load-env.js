// Loads backend/.env and, when the database is given as DB_HOST / DB_PORT / DB_USER / DB_PASSWORD /
// DB_NAME (the same lines as db.md), builds the DATABASE_URL and DIRECT_URL that Prisma needs.
// Order: a URL set outside .env (Docker, hosting, tests) > DB_* lines > DATABASE_URL in .env.
const fs = require('node:fs');
const path = require('node:path');

const ENV_FILE = path.join(__dirname, '..', '.env');

/** Passwords with @, #, / or spaces are encoded, so they can't break the URL. */
function buildUrl(c, name = c.DB_NAME) {
  const e = encodeURIComponent;
  const host = c.DB_HOST || 'localhost';
  const login = e(c.DB_USER || 'postgres');
  const password = c.DB_PASSWORD ? `:${e(c.DB_PASSWORD)}` : '';
  return `postgresql://${login}${password}@${host}:${c.DB_PORT || 5432}/${e(name)}`;
}

function loadEnv(env = process.env) {
  const outside = !!env.DATABASE_URL;
  if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  if (!outside && env.DB_NAME) {
    env.DATABASE_URL = buildUrl(env);
    env.DIRECT_URL = env.DATABASE_URL;
  }
  // a plain Postgres has no separate pooled address
  if (env.DATABASE_URL && !env.DIRECT_URL) env.DIRECT_URL = env.DATABASE_URL;
}

loadEnv();

module.exports = { ENV_FILE, buildUrl };
