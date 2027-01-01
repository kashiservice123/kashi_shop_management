import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
  ExceptionFilter,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { map } from 'rxjs';

const HIDDEN = new Set([
  'passwordHash',
  'tokenVersion',
  'comms',
  'failedLogins',
]);
/** Purchase price and profit are for the owner and the people who run the books and stock. */
const COST = new Set([
  'costPrice',
  'cost',
  'profit',
  'stockValue',
  'costValue',
]);
export const COST_ROLES = ['OWNER', 'MANAGER', 'ACCOUNTANT', 'GODAM'];

/** Decimal to number, and never leak secrets. */
export function clean(v: any, hideCost = false): any {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Date) return v;
  if (Prisma.Decimal.isDecimal(v)) return Number(v);
  if (Array.isArray(v)) return v.map((x) => clean(x, hideCost));
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v))
    if (!HIDDEN.has(k) && !(hideCost && COST.has(k)))
      out[k] = clean(val, hideCost);
  return out;
}

@Injectable()
export class CleanInterceptor implements NestInterceptor {
  intercept(c: ExecutionContext, next: CallHandler) {
    const role: string | undefined = c.switchToHttp().getRequest().ctx?.role;
    // platform roles never see shop data; anonymous routes carry no cost fields
    const hide = !!role && !COST_ROLES.includes(role) && role !== 'SUPERADMIN';
    return next.handle().pipe(map((v) => clean(v, hide)));
  }
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    let status = 500;
    let message = 'Server mein dikkat aayi';
    let extra: Record<string, unknown> = {};
    if (e instanceof HttpException) {
      status = e.getStatus();
      const body = e.getResponse() as any;
      message =
        typeof body === 'string' ? body : [body.message].flat().join(', ');
      // a step that needs a manager's yes tells the app what to ask for
      if (body?.approval) extra = { approval: body.approval };
      if (body?.needsOtp) extra = { needsOtp: true };
    } else if (e?.code === 'P2002') {
      status = 409;
      const names: Record<string, string> = {
        sku: 'SKU / code',
        email: 'email',
        phone: 'mobile number',
        number: 'number',
        domain: 'domain',
        customDomain: 'domain',
        name: 'naam',
        barcode: 'barcode',
      };
      const fields = [e.meta?.target]
        .flat()
        .filter((x: string) => x && x !== 'tenantId')
        .map((x: string) => names[x] ?? x);
      message = `Ye ${fields.join(' / ') || 'record'} pehle se kisi aur ka hai. Doosra likhein.`;
    } else if (e?.code === 'P2025') {
      status = 404;
      message = 'Record nahi mila';
    } else if (e?.code === 'P2003') {
      status = 409;
      message = 'Ye record kahin aur use ho raha hai';
    } else if (e?.status && e.status < 500) {
      status = e.status;
      message = e.message;
    } else this.log.error(e?.stack ?? e);
    res.status(status).json({ statusCode: status, message, ...extra });
  }
}
