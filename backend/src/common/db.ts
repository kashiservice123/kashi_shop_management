import {
  Global,
  Injectable,
  Module,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { detachAll, routed } from './tenant-db';

@Injectable()
export class Db extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ transactionOptions: { maxWait: 10_000, timeout: 30_000 } });
    // shop data of a shop with its own database is read and written there (see tenant-db.ts)
    return routed(this);
  }
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await detachAll();
    await this.$disconnect();
  }
}

export type Tx = Prisma.TransactionClient;

@Global()
@Module({ providers: [Db], exports: [Db] })
export class DbModule {}
