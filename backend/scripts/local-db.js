// Shared by `npm run setup`, `npm run db:check` and `npm test`: talks to Postgres and explains
// problems in plain words. Never prints the password.
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

class Problem extends Error {}

/** Where a URL points, without the login. */
function describe(url) {
  const u = new URL(url);
  return {
    host: u.hostname.replace(/^\[|\]$/g, ''),
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    name: decodeURIComponent(u.pathname.slice(1)),
  };
}

function withName(url, name) {
  const u = new URL(url);
  u.pathname = `/${encodeURIComponent(name)}`;
  return u.toString();
}

function portOpen(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(5000, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

async function query(url, work) {
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

function explain(e, at) {
  const code = e.errorCode ?? e.code;
  if (code === 'P1000')
    return new Problem(
      `Postgres ne login nahi maana: user "${at.user}" ka password galat hai.\n` +
        '  db.md mein DB_PASSWORD wahi likhein jo PostgreSQL install karte waqt banaya tha, phir: npm run setup',
    );
  if (code === 'P1010')
    return new Problem(
      `User "${at.user}" ko database "${at.name}" kholne ki ijazat nahi hai. db.md mein DB_USER jaanchein (aam taur par postgres).`,
    );
  if (code === 'P1001' || code === 'P1002')
    return new Problem(
      `Postgres ${at.host}:${at.port} par jawab nahi de raha. Use restart karke dobara chalayein.`,
    );
  return e;
}

/** Checks server, login and database, in that order. Returns whether the database exists. */
async function connect(url) {
  const at = describe(url);
  if (!(await portOpen(at.host, at.port)))
    throw new Problem(
      `PostgreSQL ${at.host}:${at.port} par chalu nahi mila.\n` +
        '  Windows: Start > "Services" kholein, "postgresql-x64-..." par right click > Start.\n' +
        '  Mac: brew services start postgresql@16 (ya Postgres app kholein).\n' +
        '  Port alag ho to db.md mein DB_PORT badlein.',
    );
  try {
    await query(url, (db) => db.$queryRaw`SELECT 1`);
    return true;
  } catch (e) {
    if ((e.errorCode ?? e.code) === 'P1003') return false;
    throw explain(e, at);
  }
}

async function createDatabase(url) {
  const at = describe(url);
  try {
    await query(withName(url, 'postgres'), (db) =>
      db.$executeRawUnsafe(`CREATE DATABASE "${at.name.replace(/"/g, '""')}"`),
    );
  } catch (e) {
    throw explain(e, at);
  }
}

/** Runs a package's own command line with Node itself, so it works the same on Windows. */
function runNode(script, args, env = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  return r.status ?? 1;
}

function migrate(url) {
  const status = runNode(
    require.resolve('prisma/build/index.js'),
    ['migrate', 'deploy'],
    { DATABASE_URL: url, DIRECT_URL: url },
  );
  if (status !== 0)
    throw new Problem(
      `Database "${describe(url).name}" mein table nahi ban payi (wajah upar likhi hai).\n` +
        '  Agar "P3005" ya "not empty" likha hai: is database mein pehle se kuch aur hai. db.md mein DB_NAME ko khali ya naye naam par karein.',
    );
}

/** Prints a known problem in plain words, anything else in full. */
function fail(e) {
  if (e.code === 'MODULE_NOT_FOUND' || /did not initialize/.test(e.message))
    e = new Problem('Pehle backend folder mein chalayein: npm install');
  console.error(`\n  ROKA: ${e instanceof Problem ? e.message : (e.stack ?? e)}\n`);
  process.exit(1);
}

module.exports = {
  ROOT,
  Problem,
  connect,
  createDatabase,
  describe,
  fail,
  migrate,
  query,
  runNode,
  withName,
};
