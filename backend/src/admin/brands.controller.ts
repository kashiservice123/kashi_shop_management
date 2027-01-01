import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { resolveTxt } from 'node:dns/promises';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, platformAudit } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Public, Roles } from '../common/auth';
import { Db } from '../common/db';
import { parse, zs, parsePatch } from '../common/util';
import { readPlatform } from './platform';

/**
 * White-label: a reseller or business runs the software under its own name, logo, colours
 * and web address. A brand owns many shops; a single shop can also use its own domain.
 */
export const THEMES = ['indigo', 'emerald', 'rose', 'amber', 'slate'] as const;

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
  .pipe(
    z
      .string()
      .max(253)
      .regex(
        /^(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/,
        'domain sahi likhein, jaise billing.meradukaan.in',
      ),
  );
const image = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/)
    .nullish();
const brandSchema = z.object({
  name: zs.text,
  domain: domain.nullish(),
  logo: image(300_000),
  banner: image(800_000),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#4f46e5'),
  theme: z.enum(THEMES).default('indigo'),
  supportPhone: z.string().trim().max(20).nullish(),
  supportEmail: z.string().trim().toLowerCase().email().nullish(),
  footer: z.string().trim().max(200).nullish(),
  active: z.boolean().default(true),
});

/** The DNS record that proves the domain belongs to whoever asked for it. */
export const verifyRecord = (d: string, token: string) => ({
  type: 'TXT',
  name: `_ksm-verify.${d}`,
  value: `ksm-verify=${token}`,
});

/** Split out so tests can answer for the DNS. */
export const dns = {
  txt: async (name: string): Promise<string[]> =>
    (await resolveTxt(name)).map((r) => r.join('')),
};

async function owns(d: string, token: string) {
  try {
    const rec = verifyRecord(d, token);
    return (await dns.txt(rec.name)).includes(rec.value);
  } catch {
    return false;
  }
}

const newToken = () => randomBytes(12).toString('hex');

/** What the login page, pay page and app shell show for this web address. */
export async function brandForHost(db: Db, rawHost?: string | null) {
  const host = String(rawHost ?? '')
    .toLowerCase()
    .replace(/:\d+$/, '')
    .trim();
  const p = await readPlatform(db);
  const platform = {
    kind: 'PLATFORM' as const,
    name: p.branding.name ?? 'KashiShop',
    logo: p.branding.logo ?? null,
    banner: p.branding.banner ?? null,
    color: p.branding.color ?? null,
    theme: p.branding.theme,
    tagline: p.branding.tagline ?? null,
    supportPhone: null as string | null,
    supportEmail: null as string | null,
    footer: null as string | null,
  };
  if (!host || !domain.safeParse(host).success) return platform;
  const b = await db.brand.findFirst({
    where: { domain: host, active: true, verifiedAt: { not: null } },
  });
  if (b)
    return {
      kind: 'BRAND' as const,
      name: b.name,
      logo: b.logo,
      banner: b.banner,
      color: b.color,
      theme: b.theme,
      tagline: null,
      supportPhone: b.supportPhone,
      supportEmail: b.supportEmail,
      footer: b.footer,
    };
  const t = await db.tenant.findFirst({
    where: { customDomain: host, domainVerifiedAt: { not: null } },
    select: { name: true, logo: true, brand: true },
  });
  if (t)
    return {
      ...platform,
      kind: 'SHOP' as const,
      name: t.name,
      logo: t.logo ?? t.brand?.logo ?? platform.logo,
      theme: t.brand?.theme ?? platform.theme,
      color: t.brand?.color ?? platform.color,
    };
  return platform;
}

/** A verified brand's id for a shop registering on that brand's web address. */
export async function brandIdForHost(db: Db, host?: string | null) {
  const h = String(host ?? '')
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (!h) return null;
  const b = await db.brand.findFirst({
    where: { domain: h, active: true, verifiedAt: { not: null } },
    select: { id: true },
  });
  return b?.id ?? null;
}

@Controller()
export class BrandsController {
  constructor(private readonly db: Db) {}

  @Public()
  @Get('public/brand')
  brand(@Query('host') host?: string) {
    return brandForHost(this.db, host);
  }

  // ---------- super admin: brands ----------

  @Get('admin/brands')
  @Roles('SUPERADMIN', 'SUPPORT')
  async list() {
    const rows = await this.db.brand.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { shops: true } } },
    });
    return rows.map(({ _count, ...b }) => ({
      ...b,
      shops: _count.shops,
      dns: b.domain ? verifyRecord(b.domain, b.verifyToken) : null,
    }));
  }

  @Post('admin/brands')
  @Roles('SUPERADMIN')
  async create(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(brandSchema, body);
    await this.freeDomain(b.domain);
    const row = await this.db.brand.create({
      data: { ...b, verifyToken: newToken() },
    });
    await platformAudit(this.db, ctx, 'CREATE', 'brand', row.id, row.name);
    return row;
  }

  @Patch('admin/brands/:id')
  @Roles('SUPERADMIN')
  async update(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const cur = await this.find(id);
    const b = parsePatch(brandSchema, body);
    const moved = b.domain !== undefined && b.domain !== cur.domain;
    if (moved) await this.freeDomain(b.domain, cur.id);
    const row = await this.db.brand.update({
      where: { id: cur.id },
      // a new address has to be proven again
      data: {
        ...b,
        ...(moved ? { verifiedAt: null, verifyToken: newToken() } : {}),
      },
    });
    await platformAudit(this.db, ctx, 'UPDATE', 'brand', row.id, row.name);
    return row;
  }

  @Delete('admin/brands/:id')
  @Roles('SUPERADMIN')
  async remove(@Me() ctx: Ctx, @Param('id') id: string) {
    const b = await this.find(id);
    if (await this.db.tenant.count({ where: { brandId: b.id } }))
      throw new BadRequestException(
        'Is brand mein dukaanein hain. Pehle unhe hatayein ya brand band karein.',
      );
    await this.db.brand.delete({ where: { id: b.id } });
    await platformAudit(this.db, ctx, 'DELETE', 'brand', b.id, b.name);
    return { ok: true };
  }

  @Post('admin/brands/:id/verify')
  @Roles('SUPERADMIN')
  async verify(@Me() ctx: Ctx, @Param('id') id: string) {
    const b = await this.find(id);
    if (!b.domain) throw new BadRequestException('Pehle domain bharein');
    if (!(await owns(b.domain, b.verifyToken)))
      throw new BadRequestException(
        `DNS mein TXT record nahi mila. ${verifyRecord(b.domain, b.verifyToken).name} par "${verifyRecord(b.domain, b.verifyToken).value}" daalein; DNS badalne mein kuch ghante lag sakte hain.`,
      );
    const row = await this.db.brand.update({
      where: { id: b.id },
      data: { verifiedAt: new Date() },
    });
    await platformAudit(this.db, ctx, 'VERIFY', 'brand', b.id, b.domain);
    return row;
  }

  /** Puts a shop under a brand, or back on the platform's own brand (brandId null). */
  @Put('admin/shops/:id/brand')
  @Roles('SUPERADMIN')
  async assign(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ brandId: zs.id.nullable() }), body);
    const shop = await this.db.tenant.findUnique({
      where: { id: parse(zs.id, id) },
    });
    if (!shop) throw new NotFoundException('Dukaan nahi mili');
    if (b.brandId) await this.find(b.brandId);
    await this.db.tenant.update({
      where: { id: shop.id },
      data: { brandId: b.brandId },
    });
    await platformAudit(
      this.db,
      ctx,
      'BRAND',
      'tenant',
      shop.id,
      b.brandId ?? 'platform',
    );
    return { ok: true };
  }

  // ---------- owner: the shop's own domain ----------

  @Get('account/domain')
  @Roles('OWNER')
  async myDomain(@Me() ctx: Ctx) {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      select: {
        customDomain: true,
        domainToken: true,
        domainVerifiedAt: true,
        brand: { select: { name: true, domain: true } },
      },
    });
    return {
      domain: t.customDomain,
      verifiedAt: t.domainVerifiedAt,
      brand: t.brand,
      dns:
        t.customDomain && t.domainToken
          ? verifyRecord(t.customDomain, t.domainToken)
          : null,
      cname: process.env.APP_HOST ?? null,
    };
  }

  @Put('account/domain')
  @Roles('OWNER')
  @AlwaysWritable()
  async setDomain(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ domain: domain.nullable() }), body);
    if (b.domain) await this.freeDomain(b.domain, undefined, ctx.tenantId);
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: {
        customDomain: b.domain,
        domainToken: b.domain ? newToken() : null,
        domainVerifiedAt: null,
      },
    });
    await audit(
      this.db,
      ctx,
      'SETTINGS',
      'domain',
      ctx.tenantId,
      b.domain ?? 'hataya',
    );
    return this.myDomain(ctx);
  }

  @Post('account/domain/verify')
  @Roles('OWNER')
  @AlwaysWritable()
  async verifyMine(@Me() ctx: Ctx) {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    if (!t.customDomain || !t.domainToken)
      throw new BadRequestException('Pehle domain bharein');
    if (!(await owns(t.customDomain, t.domainToken)))
      throw new BadRequestException(
        'DNS mein TXT record abhi nahi mila. Record daalne ke baad kuch der mein dobara try karein.',
      );
    await this.db.tenant.update({
      where: { id: t.id },
      data: { domainVerifiedAt: new Date() },
    });
    await audit(this.db, ctx, 'VERIFY', 'domain', t.id, t.customDomain);
    return this.myDomain(ctx);
  }

  private async find(id: string) {
    const b = await this.db.brand.findUnique({
      where: { id: parse(zs.id, id) },
    });
    if (!b) throw new NotFoundException('Brand nahi mila');
    return b;
  }

  /** One web address belongs to one brand or one shop. */
  private async freeDomain(
    d: string | null | undefined,
    brandId?: string,
    tenantId?: string,
  ) {
    if (!d) return;
    const [b, t] = await Promise.all([
      this.db.brand.findFirst({ where: { domain: d } }),
      this.db.tenant.findFirst({ where: { customDomain: d } }),
    ]);
    if ((b && b.id !== brandId) || (t && t.id !== tenantId))
      throw new ConflictException('Ye domain pehle se kisi aur ke paas hai');
  }
}
