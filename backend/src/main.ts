import './env';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { seedPlatform } from './bootstrap-seed';
import { Db } from './common/db';
import { configure } from './setup';
import { mountDocs } from './docs';

async function bootstrap() {
  // raw body kept for checking payment gateway webhook signatures
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  configure(app);
  mountDocs(app);
  await seedPlatform(app.get(Db));
  await app.listen(process.env.PORT ?? 4600);
}
void bootstrap();
