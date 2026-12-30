import { z } from 'zod';
import type { Db } from '../common/db';

// an emptied box arrives as null and means "use the built-in text"
const text = (max: number) =>
  z.preprocess((v) => v ?? '', z.string().trim().max(max)).default('');
const line = text(300);
export const siteSchema = z.object({
  announcement: line,
  heroTitle: line,
  heroText: text(600),
  about: text(3000),
  phone: line,
  email: line,
  address: line,
  hours: line,
  extraTypes: z.array(z.string().trim().min(2).max(80)).max(300).default([]),
});
export type Site = z.output<typeof siteSchema>;

export async function readSite(db: Db): Promise<Site> {
  const row = await db.siteSetting.findUnique({ where: { id: 'site' } });
  return siteSchema.parse(row?.data ?? {});
}
