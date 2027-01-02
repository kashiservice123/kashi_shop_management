// `npm run db:check`: only looks, changes nothing.
require('./check-env.js');
const { Problem, connect, describe, fail, query } = require('./local-db.js');

async function main() {
  const url = process.env.DATABASE_URL;
  const at = describe(url);
  console.log(`\n  Jaanch: ${at.user}@${at.host}:${at.port}, database "${at.name}"`);
  if (!(await connect(url)))
    throw new Problem(
      `Postgres chalu hai aur login sahi hai, par database "${at.name}" nahi bana. Chalayein: npm run setup`,
    );
  console.log('  OK  Postgres chalu hai, login sahi hai, database mil gaya');
  await query(url, async (db) => {
    const [t] = await db.$queryRaw`
      SELECT to_regclass('public."Tenant"') IS NOT NULL AS ready`;
    if (!t.ready)
      throw new Problem('Database khali hai, table nahi bani. Chalayein: npm run setup');
    console.log(
      `  OK  Table bani hui hain: ${await db.tenant.count()} dukaan, ${await db.user.count()} login\n`,
    );
  });
}

main().catch(fail);
