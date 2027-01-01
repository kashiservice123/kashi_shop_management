/**
 * Writes docs/openapi.json and docs/API.md from the running code, so the list never drifts.
 * Run: npm run docs:api (needs the database from .env, like the server).
 */
import './env';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { apiDocument } from './docs';
import { configure } from './setup';
import { RESOURCES } from './resources/registry';

/** A plain description for routes without a doc comment, from the handler's name. */
const VERBS: Record<string, string> = {
  list: 'List dekho (khoj, filter, page)',
  one: 'Ek record poora dekho',
  get: 'Dekho',
  create: 'Naya banao',
  add: 'Naya jodo',
  edit: 'Badlo',
  update: 'Badlo',
  save: 'Save karo',
  remove: 'Hatao',
  delete: 'Hatao',
  summary: 'Upar ke total / ginti',
  import: 'CSV se ek saath jodo',
  restore: 'Hataya hua wapas lao',
  bulkUpdate: 'Kai record ek saath badlo',
  bulkDelete: 'Kai record ek saath hatao',
  decide: 'Haan / na ka faisla',
  me: 'Login user aur dukaan ki jaankari',
  login: 'Login (cookie + token)',
  logout: 'Logout',
  register: 'Nayi dukaan register',
  dashboard: 'Dashboard ke number',
};
function guess(method: string, handler: string, tag: string) {
  if (VERBS[handler]) return `${tag}: ${VERBS[handler]}`;
  const words = handler
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
    .trim();
  return `${tag}: ${words}`;
}

async function main() {
  process.env.AUTOMATION = 'off';
  const app = await NestFactory.create(AppModule, { logger: false });
  configure(app as any);
  await app.init();
  const doc = apiDocument(app);
  const out = join(__dirname, '..', '..', 'docs');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'openapi.json'), JSON.stringify(doc, null, 2));
  const rows: string[] = [];
  const groups = new Map<string, string[]>();
  let count = 0;
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(item) as [string, any][]) {
      if (!op?.operationId) continue;
      count++;
      const tag = op.tags?.[0] ?? 'root';
      const own = String(op.summary || op.description || '')
        .replace(/\*\*Kaun:\*\*[\s\S]*$/, '')
        .replace(/\s+/g, ' ')
        .replace(/\|/g, '/')
        .trim();
      const purpose = own || guess(method, op.operationId.split('_')[1], tag);
      const access =
        op['x-access'] ||
        (tag === 'r' ? 'Us resource ki screen permission' : '');
      const line = `| ${method.toUpperCase()} | \`${path}\` | ${purpose} | ${access} |`;
      groups.set(tag, [...(groups.get(tag) ?? []), line]);
    }
  }
  rows.push('# KashiShop API: saari API ki list');
  rows.push('');
  rows.push(
    `Kul **${count} API**, ${groups.size} hisson mein. Ye file code se bani hai: \`cd backend && npm run docs:api\`.`,
  );
  rows.push('');
  rows.push(
    'Swagger (try karne ke liye): server chalakar `http://localhost:4600/api/docs` kholein. Production mein `API_DOCS=true` par hi khulta hai.',
  );
  rows.push('');
  rows.push(
    'Login: `POST /api/v1/auth/login` `{ login, password }` cookie set karta hai aur token deta hai; baaki API ke liye cookie ya `Authorization: Bearer <token>`.',
  );
  rows.push('');
  rows.push(
    '`/api/v1/r/{resource}` ek hi jagah se in records ki list / naya / badlo / hatao / CSV import karta hai: ' +
      Object.keys(RESOURCES)
        .map((r) => `\`${r}\``)
        .join(', ') +
      '. Har resource ki apni screen permission lagti hai.',
  );
  rows.push('');
  rows.push('| Hissa | API |');
  rows.push('| --- | --- |');
  for (const [tag, lines] of groups)
    rows.push(`| [${tag}](#${tag}) | ${lines.length} |`);
  for (const [tag, lines] of groups) {
    rows.push(
      '',
      `## ${tag}`,
      '',
      '| Method | Path | Kaam | Kaun use kar sakta hai |',
      '| --- | --- | --- | --- |',
      ...lines,
    );
  }
  writeFileSync(join(out, 'API.md'), rows.join('\n') + '\n');
  console.log(`docs/API.md: ${count} API`);
  await app.close();
}
void main();
