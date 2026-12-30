import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Behind the web app's proxy every visitor shares one IP, so limits are counted per IP *and* per caller:
 * the account being logged into, the phone number on a public form, or the signed-in session.
 */
@Injectable()
export class CallerThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const b = req.body ?? {};
    const who = String(
      b.login ?? b.email ?? b.phone ?? req.cookies?.ksm_token?.slice(-32) ?? '',
    );
    return Promise.resolve(`${req.ip}|${who.trim().toLowerCase()}`);
  }
}
