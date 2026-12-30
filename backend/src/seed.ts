import './env';
import { PrismaClient } from '@prisma/client';
import { seedPlatform } from './bootstrap-seed';

const db = new PrismaClient();
void seedPlatform(db).finally(() => db.$disconnect());
