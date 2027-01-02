// Stops early with a readable message instead of a database stack trace.
require('./load-env.js');
const bad = ['DATABASE_URL', 'DIRECT_URL'].filter(
  (k) => !process.env[k] || /PROJECT:PASSWORD|REGION/.test(process.env[k]),
);
if (bad.length) {
  console.error(
    '\n  Database ki detail nahi mili. Chalayein: npm run setup' +
      '\n  (ya backend/.env mein DB_HOST, DB_PORT, DB_USER, DB_PASSWORD aur DB_NAME bharein)\n',
  );
  process.exit(1);
}
