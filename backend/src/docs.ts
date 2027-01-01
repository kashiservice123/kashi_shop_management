import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import { AppModule } from './app.module';

/** Who may call each route, read from the same decorators the guard uses. */
export function accessOf(controller: any, method: string) {
  const fn = controller.prototype[method];
  const get = (key: string) =>
    Reflect.getMetadata(key, fn) ?? Reflect.getMetadata(key, controller);
  if (get('public')) return 'Public (login nahi chahiye)';
  const roles = get('roles') as string[] | undefined;
  const perm = get('perm') as string[] | undefined;
  if (roles?.length) return `Role: ${roles.join(', ')}`;
  if (perm?.length) return `Screen permission: ${perm.join(' / ')}`;
  return 'Login kiya hua koi bhi user';
}

/** The OpenAPI document for every route, grouped by its first path part. */
export function apiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('KashiShop Management API')
    .setDescription(
      'Shop, godown, agency billing SaaS. Login: POST /api/v1/auth/login (cookie) ya Authorization: Bearer <token>. ' +
        'Har route ke neeche likha hai kaun use kar sakta hai.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('ksm_token')
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  const controllers: any[] =
    Reflect.getMetadata('controllers', AppModule) ?? [];
  const byName = new Map(controllers.map((c) => [c.name, c]));
  for (const [path, item] of Object.entries(doc.paths)) {
    const tag = path.replace(/^\/api\/v1\//, '').split('/')[0] || 'root';
    for (const op of Object.values(item) as any[]) {
      if (!op || typeof op !== 'object' || !op.operationId) continue;
      op.tags = [tag];
      const [ctrl, method] = String(op.operationId).split('_');
      const c = byName.get(ctrl);
      const access = c ? accessOf(c, method) : '';
      op.description = [op.description, access && `**Kaun:** ${access}`]
        .filter(Boolean)
        .join('\n\n');
      op['x-access'] = access;
      if (access.startsWith('Public')) op.security = [];
      else op.security = [{ bearer: [] }, { cookie: [] }];
    }
  }
  return doc;
}

/** Serves the docs at /api/docs (always outside production; in production only with API_DOCS=true). */
export function mountDocs(app: INestApplication) {
  if (process.env.NODE_ENV === 'production' && process.env.API_DOCS !== 'true')
    return;
  SwaggerModule.setup('api/docs', app, apiDocument(app), {
    customSiteTitle: 'KashiShop API',
    jsonDocumentUrl: 'api/docs/openapi.json',
  });
}
