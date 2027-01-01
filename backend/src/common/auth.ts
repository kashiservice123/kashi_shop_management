import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  ServiceUnavailableException,
  createParamDecorator,
  applyDecorators,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { Db } from './db';
import { ALL_MODULES, DEFAULT_ROLES } from './permissions';
import { planModules } from './plans';
import { downTenants, movingTenants, setRequestTenant } from './tenant-db';

export type Ctx = {
  userId: string;
  tenantId: string;
  role: string;
  name: string;
  partyId: string | null;
  modules: string[];
};

let secret = process.env.JWT_SECRET;
export function jwtSecret(): string {
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === 'production')
    throw new Error('JWT_SECRET (32+ characters) is required');
  new Logger('Auth').warn(
    'JWT_SECRET unset or short: using a temporary secret; logins reset on restart.',
  );
  return (secret = randomBytes(48).toString('hex'));
}

export const signToken = (userId: string, tokenVersion: number) =>
  jwt.sign({ sub: userId, v: tokenVersion }, jwtSecret(), { expiresIn: '7d' });

export const Public = () => SetMetadata('public', true);
/** Allow only users holding at least one of these modules. */
export const Perm = (...modules: string[]) =>
  applyDecorators(SetMetadata('perm', modules));
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
/** Writes on these routes stay open even when the subscription has expired. */
export const AlwaysWritable = () => SetMetadata('alwaysWritable', true);
export const Me = createParamDecorator(
  (_: unknown, c: ExecutionContext): Ctx => c.switchToHttp().getRequest().ctx,
);

/** Roles that belong to the KSM platform itself and never to a shop. */
export const PLATFORM_ROLES = ['SUPERADMIN', 'SUPPORT'];

export function effectiveModules(
  role: string,
  tenantModules: string[],
  custom: Record<string, string[]>,
) {
  if (role === 'SUPERADMIN') return ALL_MODULES;
  if (role === 'SUPPORT') return [];
  // owners and managers always get the approvals inbox
  if (role === 'OWNER') return [...tenantModules, 'approvals'];
  const mine = custom[role] ?? DEFAULT_ROLES[role] ?? [];
  const allowed = mine.filter((m) => tenantModules.includes(m));
  // every staff member can check in, ask for leave and see their own salary
  if (['CUSTOMER', 'SUPPLIER', 'AGENT'].includes(role)) return allowed;
  return [...allowed, 'mywork', ...(role === 'MANAGER' ? ['approvals'] : [])];
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly db: Db,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    const meta = <T>(key: string) =>
      this.reflector.getAllAndOverride<T>(key, [
        context.getHandler(),
        context.getClass(),
      ]);
    if (meta<boolean>('public')) return true;

    const req = context.switchToHttp().getRequest();
    const token =
      req.cookies?.ksm_token ??
      req.headers.authorization?.replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException('Login karein');
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(token, jwtSecret()) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException('Session khatam, dobara login karein');
    }
    const user = await this.db.user.findUnique({
      where: { id: claims.sub },
      include: { tenant: true },
    });
    if (
      !user ||
      !user.active ||
      user.deletedAt ||
      user.tokenVersion !== claims.v
    ) {
      throw new UnauthorizedException('Dobara login karein');
    }
    const t = user.tenant;
    const platform = PLATFORM_ROLES.includes(user.role);
    // a shop account carrying a platform role name must never reach the admin console
    if (platform && user.tenantId)
      throw new ForbiddenException('Is account ka role sahi nahi');
    if (!platform && (!t || !t.active))
      throw new ForbiddenException(
        'Ye dukaan band hai. KSM support se baat karein.',
      );

    const ctx: Ctx = {
      userId: user.id,
      tenantId: user.tenantId ?? '',
      role: user.role,
      name: user.name,
      partyId: user.partyId,
      modules: effectiveModules(
        user.role,
        t ? planModules(t) : [],
        (t?.roles as Record<string, string[]>) ?? {},
      ),
    };
    req.ctx = ctx;
    // from here on, this request's data calls go to the shop's own database if it has one
    setRequestTenant(user.tenantId);
    if (user.tenantId && downTenants.has(user.tenantId))
      throw new ServiceUnavailableException(
        'Dukaan ka apna database abhi jawab nahi de raha. Thodi der baad koshish karein.',
      );
    if (
      user.tenantId &&
      movingTenants.has(user.tenantId) &&
      req.method !== 'GET'
    )
      throw new ServiceUnavailableException(
        'Dukaan ka data naye database mein ja raha hai. 2-3 minute baad dobara karein.',
      );

    const roles = meta<string[]>('roles');
    if (roles && !roles.includes(ctx.role))
      throw new ForbiddenException('Is kaam ki permission nahi hai');
    if (!roles && PLATFORM_ROLES.includes(ctx.role) && meta<string[]>('perm')) {
      throw new ForbiddenException(
        'Super admin kisi dukaan ka data nahi badalta',
      );
    }
    const perm = meta<string[]>('perm');
    if (perm && !perm.some((m) => ctx.modules.includes(m)))
      throw new ForbiddenException('Is module ki permission nahi hai');

    if (
      t &&
      req.method !== 'GET' &&
      t.subStatus === 'EXPIRED' &&
      !meta<boolean>('alwaysWritable')
    ) {
      throw new ForbiddenException(
        'Plan khatam ho gaya. "Mera plan" se renew karein.',
      );
    }
    return true;
  }
}
