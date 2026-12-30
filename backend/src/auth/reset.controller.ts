import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { CommsService } from '../comms/comms.service';
import { Public } from '../common/auth';
import { Db } from '../common/db';
import * as passwords from '../common/password';
import { parse } from '../common/util';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

@Controller('auth')
@Public()
export class ResetController {
  constructor(
    private readonly db: Db,
    private readonly comms: CommsService,
  ) {}

  /** Always answers the same way, so it cannot be used to find out who has an account. */
  @Post('forgot')
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  forgot(@Body() body: unknown) {
    const { login } = parse(
      z.object({ login: z.string().trim().toLowerCase().min(3).max(200) }),
      body,
    );
    void this.sendLink(login).catch(() => undefined);
    return { ok: true };
  }

  private async sendLink(login: string) {
    const user = await this.db.user.findFirst({
      where: {
        OR: [{ email: login }, { phone: login }],
        deletedAt: null,
        active: true,
      },
    });
    if (!user) return;
    const token = randomBytes(32).toString('base64url');
    await this.db.resetToken.deleteMany({ where: { userId: user.id } });
    await this.db.resetToken.create({
      data: {
        userId: user.id,
        hash: sha(token),
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    // the link is built from configuration, never from the request's Host header
    const web = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(
      ',',
    )[0];
    const subject = 'Password badalne ka link';
    const text = `Namaste ${user.name},\nNaya password banane ke liye 30 minute ke andar ye link kholein:\n${web}/reset?token=${token}\nAapne nahi maanga to ise chhod dein.`;
    if (user.email) {
      const sent = await this.comms.send(user.tenantId, {
        channel: 'EMAIL',
        to: user.email,
        subject,
        text,
      });
      if (sent.ok) return;
    }
    if (user.tenantId && user.phone)
      await this.comms.notifyPerson(
        user.tenantId,
        { phone: user.phone },
        subject,
        text,
      );
  }

  @Post('reset')
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  async reset(@Body() body: unknown) {
    const b = parse(
      z.object({
        token: z.string().min(20).max(200),
        password: z.string().min(8, 'password kam se kam 8 akshar').max(100),
      }),
      body,
    );
    const hash = sha(b.token);
    const passwordHash = await passwords.hash(b.password);
    await this.db.$transaction(async (tx) => {
      // claim first, so one link can never be used twice
      const claim = await tx.resetToken.updateMany({
        where: { hash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!claim.count)
        throw new BadRequestException('Link purana ya galat hai');
      const row = await tx.resetToken.findUniqueOrThrow({ where: { hash } });
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
    });
    return { ok: true };
  }
}
