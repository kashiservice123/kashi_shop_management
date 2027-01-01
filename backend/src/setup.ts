import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { jwtSecret } from './common/auth';
import { tenantScope } from './common/tenant-db';

export function configure(app: NestExpressApplication) {
  jwtSecret(); // fail at boot, not at the first login
  // set TRUST_PROXY=loopback only when a proxy of yours (nginx etc.) overwrites X-Forwarded-For
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
  // every request gets its own scope; the auth guard fills in the signed-in shop
  app.use((_req: unknown, _res: unknown, next: () => void) =>
    tenantScope.run({ tenantId: null }, next),
  );
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  });
  app.enableShutdownHooks();
}
