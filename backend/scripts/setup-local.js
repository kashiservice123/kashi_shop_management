// `npm run setup`: takes the database from db.md, fills backend/.env, makes the database and its
// tables, and adds the demo shops to an empty one. Safe to run again: it never deletes anything.
// `npm run setup -- --no-demo` leaves the demo shops out.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const DB_MD = path.join(ROOT, '..', 'db.md');
const KEYS = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];

/** Reads `DB_X=value` (or `DB_X: value`) lines, whatever else is in the file. */
function readDbMd(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^[\s>*-]*`?(DB_[A-Z]+)`?\s*[=:]\s*(.*?)\s*$/.exec(line);
    if (m && KEYS.includes(m[1])) out[m[1]] = m[2].replace(/^(["'`])(.*)\1$/, '$2');
  }
  return out;
}

const quote = (v) => {
  if (/^[\w.:-]*$/.test(v)) return v;
  return v.includes("'") ? `"${v}"` : `'${v}'`;
};

/** Sets a key in .env text, keeping every other line as it is. */
function setKey(text, key, value) {
  const line = `${key}=${quote(value)}`;
  const at = new RegExp(`^${key}=.*$`, 'm');
  if (at.test(text)) return text.replace(at, () => line);
  return `${text.replace(/\n*$/, '\n')}${line}\n`;
}

const isBlank = (text, key) =>
  !new RegExp(`^${key}=[ \\t]*["']?[^\\s"'#]`, 'm').test(text);

function writeEnv(db) {
  const isNew = !fs.existsSync(ENV_FILE);
  let text = fs
    .readFileSync(isNew ? path.join(ROOT, '.env.example') : ENV_FILE, 'utf8')
    .replace(/\r\n/g, '\n');
  // the old address (Supabase) stays in the file as a comment, so it can be brought back
  text = text.replace(/^(DATABASE_URL|DIRECT_URL)=(?=.*\S)/gm, '# purana $1=');
  for (const k of KEYS) if (db[k] !== undefined) text = setKey(text, k, db[k]);
  for (const k of ['JWT_SECRET', 'SECRET_KEY'])
    if (isBlank(text, k)) text = setKey(text, k, randomBytes(48).toString('base64url'));
  if (isNew) text = setKey(text, 'DEMO_LOGINS', 'true');
  fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  return isNew;
}

async function main() {
  if (fs.existsSync(DB_MD)) {
    const db = readDbMd(fs.readFileSync(DB_MD, 'utf8'));
    const missing = KEYS.filter((k) => !db[k] && k !== 'DB_PASSWORD');
    if (missing.length) {
      console.error(`\n  ROKA: db.md mein ${missing.join(', ')} nahi mila. Aise likhein: DB_NAME=ksm\n`);
      process.exit(1);
    }
    const isNew = writeEnv(db);
    console.log(`\n  OK  backend/.env ${isNew ? 'ban gayi' : 'update ho gayi'} (database db.md se, password sirf is file mein)`);
  }

  // .env is ready now: from here on use exactly what the API will use
  require('./check-env.js');
  const d = require('./local-db.js');
  const url = process.env.DATABASE_URL;
  const at = d.describe(url);
  try {
    console.log(`  ..  Jod raha hai: ${at.user}@${at.host}:${at.port}, database "${at.name}"`);
    if (!(await d.connect(url))) {
      await d.createDatabase(url);
      console.log(`  OK  Database "${at.name}" bana diya`);
    }
    console.log('  OK  Postgres se jud gaya');
    d.migrate(url);
    console.log('  OK  Table taiyaar');

    const shops = await d.query(url, (db) => db.tenant.count());
    if (shops)
      console.log(`  OK  ${shops} dukaan pehle se hain, demo data nahi chheda`);
    else if (!process.argv.includes('--no-demo')) {
      console.log('  ..  Demo dukaanein bana raha hai');
      const built = d.runNode(require.resolve('@nestjs/cli/bin/nest.js'), ['build']);
      if (built !== 0 || d.runNode('dist/seed-demo.js', []) !== 0)
        throw new d.Problem('Demo data nahi bana (wajah upar likhi hai). Database aur table theek hain.');
    }
    console.log(
      '\n  Ho gaya. Ab chalayein:\n' +
        '    is terminal mein:      npm run dev\n' +
        '    doosre terminal mein:  cd frontend, phir npm install, phir npm run dev\n' +
        '    browser mein:          http://localhost:3600/login\n',
    );
  } catch (e) {
    d.fail(e);
  }
}

if (require.main === module) void main();

module.exports = { readDbMd, setKey };
