# KashiShop Management (KSM)

Dukaan, godown, agency aur wholesaler ke liye billing + inventory + delivery SaaS.
Roles: Super Admin, Support, Owner, Manager, Cashier, Accountant, Godam keeper, Driver, Delivery boy, Customer.

- `backend/` NestJS 11 + Prisma 6 + PostgreSQL (Supabase ya apna Postgres)
- `frontend/` Next.js 15 (same-origin `/api` proxy, PWA)

## Chalane ke liye (local)

```bash
# 1. backend
cd backend
cp .env.example .env          # DATABASE_URL, DIRECT_URL, JWT_SECRET, SECRET_KEY, SUPERADMIN_* bharein
npm install
npm run dev                   # tables apne aap banti hain (prisma migrate deploy)

# 2. frontend (doosre terminal mein)
cd frontend
npm install
npm run dev                   # http://localhost:3600
```

Demo data: `cd backend && npm run seed:demo` (login page par demo login dikhane ke liye `DEMO_LOGINS=true`).

## Zaroori keys (`backend/.env`)

| Key | Kya hai |
| --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | Postgres connection (Supabase: pooled 6543 aur direct 5432) |
| `JWT_SECRET` | 32+ random akshar (`openssl rand -base64 48`) |
| `SECRET_KEY` | 32+ random akshar; saari saved passwords/keys isse encrypt hoti hain. Data save hone ke baad kabhi na badlein |
| `WEB_ORIGIN` | web app ka address (CORS, reset link, payment link) |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | pehla platform login, start par apne aap banta hai |
| `TRUST_PROXY` | web app aur API ek hi machine par ho to `loopback` (har visitor ki alag rate limit) |
| `APP_HOST` | white-label / custom domain wale jis host par CNAME karein |
| `THROTTLE_PER_MIN` | ek IP se har minute kitni request (default 600) |

**Admin panel se bharte hain, `.env` mein nahi:** payment gateway (Razorpay key, webhook secret), platform ka email (SMTP), SMS gateway, naam, logo, banner aur theme (Super admin > Platform settings). Dukaan apna gateway, email, SMS, WhatsApp aur domain khud Settings mein bharti hai. Sab encrypted rakha jaata hai aur screen par dobara nahi dikhta.

## Payment gateway

- `DUMMY` (test mode) shuru se chalu hai: pay page par "Payment safal / fail" button se poora flow (plan chalu hona, bill/khata paid hona) bina asli paise ke chalta hai.
- Razorpay: Key ID, Key secret aur Webhook secret admin panel mein bharein. Razorpay dashboard mein webhook address:
  - plan payment: `https://<aapka-domain>/api/v1/public/webhooks/razorpay`
  - dukaan ka apna gateway: Settings > Online payment card mein dikhne wala address
  - event: `payment_link.paid` (aur chahein to `payment_link.cancelled`, `payment_link.expired`)
- Har webhook ka signature jaancha jaata hai; ek payment do baar jama nahi hota.

## White-label

Super admin > White-label brand: naam, logo, banner, theme, madad ka number aur domain.
Reseller apne domain ki DNS mein `TXT _ksm-verify.<domain> = ksm-verify=<token>` daalta hai aur domain ko `APP_HOST` par CNAME karta hai, phir "Verify".
Us domain par register hui dukaan apne aap us brand ki hoti hai. Ek dukaan apna domain Settings > Apna domain se bhi laga sakti hai.

## Docker se deploy

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env
cp backend/.env.example backend/.env   # JWT_SECRET, SECRET_KEY, WEB_ORIGIN, SUPERADMIN_* bharein
docker compose up -d --build           # web app: port 3600
```

Supabase use karna ho to `docker-compose.yml` se `db` service hata dein aur `backend/.env` mein Supabase ke URL rakhein.
HTTPS ke liye port 3600 ke aage Caddy/nginx lagayein (custom domain ke liye wildcard ya on-demand TLS).

## Test

```bash
cd backend && npm test        # 50+ end-to-end test: har role, security, payment, white-label, master list
cd backend && npm run lint
cd frontend && npx tsc --noEmit && npm run lint
```
