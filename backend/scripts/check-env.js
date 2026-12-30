// Stops early with a readable message instead of a database stack trace.
const fs = require('node:fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const bad = ['DATABASE_URL', 'DIRECT_URL'].filter(
  (k) => !process.env[k] || /PROJECT:PASSWORD|REGION/.test(process.env[k]),
);
if (bad.length) {
  console.error(
    `\n  backend/.env mein ${bad.join(' aur ')} bharein (Supabase > Project settings > Database > Connection string), phir dobara chalayein.\n`,
  );
  process.exit(1);
}
