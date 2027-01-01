import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Db } from '../src/common/db';
import * as passwords from '../src/common/password';
import { configure } from '../src/setup';

process.env.AUTOMATION = 'off';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-the-check';

export type Api = ReturnType<Harness['api']>;

/** One Nest app on the local test database, with small helpers for the role tests. */
export class Harness {
  app!: NestExpressApplication;
  db!: Db;
  run = Date.now().toString().slice(-7);
  n = 0;

  async start() {
    const host = new URL(process.env.DATABASE_URL ?? 'postgresql://unset')
      .hostname;
    if (!['localhost', '127.0.0.1'].includes(host))
      throw new Error('Test sirf local database par');
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    this.app = mod.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    configure(this.app);
    await this.app.init();
    this.db = this.app.get(Db);
    for (const p of [
      { name: 'Free', price: 0, branches: 1, staff: 2, warehouses: 1 },
      { name: 'Silver', price: 799, branches: 3, staff: 15, warehouses: 3 },
      { name: 'Gold', price: 1499, branches: 10, staff: 50, warehouses: 10 },
    ])
      await this.db.plan.upsert({
        where: { name: p.name },
        create: p,
        update: {},
      });
  }

  api(token?: string, ip?: string) {
    const call = (
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      url: string,
      body?: object,
    ) => {
      const r = request(this.app.getHttpServer())[method](`/api/v1${url}`);
      if (token) r.set('Authorization', `Bearer ${token}`);
      if (ip) r.set('X-Forwarded-For', ip);
      return body ? r.send(body) : r;
    };
    return {
      get: (u: string) => call('get', u),
      post: (u: string, b: object | null = {}) =>
        call('post', u, b ?? undefined),
      patch: (u: string, b: object) => call('patch', u, b),
      put: (u: string, b: object) => call('put', u, b),
      del: (u: string) => call('delete', u),
    };
  }

  async login(who: string, password = 'password123') {
    const r = await this.api().post('/auth/login', { login: who, password });
    if (r.status !== 201)
      throw new Error(`login ${who}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.token as string;
  }

  /** A fresh shop; returns the owner's api and the shop id. */
  async shop(businessType = 'Kirana Store', plan = 'Silver') {
    const n = ++this.n;
    const email = `r${this.run}${n}@test.in`;
    await this.api()
      .post('/auth/register', {
        shopName: `Role Shop ${n}`,
        businessType,
        ownerName: 'Owner',
        email,
        phone: `8${this.run}${String(n).padStart(2, '0')}`,
        password: 'password123',
        plan,
      })
      .expect(201);
    const owner = this.api(await this.login(email));
    const me = await ok(owner.get('/auth/me'));
    return { owner, id: me.shop.id as string, email };
  }

  /** Adds a staff login with this role and returns its api and user id. */
  async staff(owner: Api, role: string, extra: object = {}) {
    const email = `st${this.run}${++this.n}@test.in`;
    const u = await ok(
      owner.post('/staff', {
        name: `${role} ${this.n}`,
        email,
        password: 'password123',
        role,
        ...extra,
      }),
    );
    return {
      api: this.api(await this.login(email)),
      id: u.id as string,
      email,
    };
  }

  async superAdmin() {
    const email = `sa${this.run}${++this.n}@test.in`;
    await this.db.user.create({
      data: {
        email,
        name: 'Platform',
        role: 'SUPERADMIN',
        passwordHash: await passwords.hash('password123'),
      },
    });
    return this.api(await this.login(email));
  }
}

export const ok = async <T = any>(p: request.Test): Promise<T> => {
  const r = await p;
  if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
  return r.body as T;
};
export const fails = async (p: request.Test, status: number, text?: RegExp) => {
  const r = await p;
  if (r.status !== status)
    throw new Error(
      `expected ${status}, got ${r.status} ${JSON.stringify(r.body)}`,
    );
  if (text && !text.test(String(r.body.message)))
    throw new Error(`message "${r.body.message}" does not match ${text}`);
  return r.body;
};
