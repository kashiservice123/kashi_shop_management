// `npm test`: the tests write rubbish data, so they run on their own "<name>_test" database next to
// the one in .env, never on the shop's own data. A DATABASE_URL set in the terminal is used as is.
const given = process.env.DATABASE_URL;
require('./check-env.js');
const { Problem, connect, createDatabase, describe, fail, migrate, runNode, withName } =
  require('./local-db.js');

async function main() {
  const at = describe(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '::1'].includes(at.host))
    throw new Problem('Test sirf laptop ke (localhost) database par chalte hain.');
  const url = given ?? withName(process.env.DATABASE_URL, `${at.name}_test`);
  if (!(await connect(url))) await createDatabase(url);
  migrate(url);
  const status = runNode(
    require.resolve('jest/bin/jest.js'),
    ['--config', './test/jest-e2e.json', '--runInBand', ...process.argv.slice(2)],
    { DATABASE_URL: url, DIRECT_URL: url },
  );
  process.exit(status);
}

main().catch(fail);
