# KashiShop Management (KSM)

Dukaan, godown, agency aur wholesaler ke liye billing + inventory + delivery SaaS.
Roles: Super Admin, Support, Owner, Manager, Cashier, Accountant, Godam keeper, Driver, Delivery boy, Customer.

- `backend/` NestJS 11 + Prisma 6 + PostgreSQL (Supabase ya apna Postgres)
- `frontend/` Next.js 15 (same-origin `/api` proxy, PWA)

## Docs

- [Login aur keys](docs/CREDENTIALS.md): har role ka demo login, kaun si key kahan bharni hai
- [Laptop ke Postgres par chalana](docs/LOCAL.md): `db.md` se database jodna, ek command mein table aur demo data, aur aam galtiyon ka hal
- [Har role ki guide](docs/ROLES.md): har role ki screens aur kis button se kahan pahunchte hain
- [Dukaan ka apna database (Pro)](docs/DEDICATED.md): super admin panel se dukaan ko uske apne database par le jana aur wapas lana
- [Saari API](docs/API.md): method, kaam, kaun chala sakta hai aur kul ginti; Swagger: `http://localhost:4600/api/docs`

## Sabse aasaan: laptop ke apne PostgreSQL par

Database ki detail root ki `db.md` mein hai. PostgreSQL chalu ho, phir:

```bash
cd backend
npm install
npm run setup                 # db.md se .env bharta hai, database aur table banata hai, demo data dalta hai
npm run dev
```

Doosre terminal mein `frontend` chalayein. Poore steps aur galtiyon ka hal: [docs/LOCAL.md](docs/LOCAL.md).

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

### Demo login (auto-fill)

Login page par har role (Super admin, Malik, Manager, Cashier, Godam, Driver, Delivery boy, Customer, Supplier...) ka ek button aata hai jo email aur password apne aap bhar deta hai.

- Chalu: `cd backend && npm run seed:demo` (demo dukaan aur logins banata hai), phir `backend/.env` mein `DEMO_LOGINS=true` aur server restart.
- **Band karne ke liye:** `backend/.env` mein `DEMO_LOGINS=` (khali) ya `false` karke server restart karein. Buttons turant gayab ho jaate hain. Demo data hatana ho to: `npm run seed:demo -- --remove`.
- Ye buttons sirf `@demo.kashishop.test` wale demo accounts bharte hain; asli login kabhi nahi. Frontend code mein koi password nahi hai, server sirf switch chalu hone par demo list deta hai.

## Zaroori keys (`backend/.env`)

| Key | Kya hai |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Laptop ya apna PostgreSQL (`npm run setup` inhe `db.md` se bharta hai) |
| `DATABASE_URL`, `DIRECT_URL` | Supabase ya hosted Postgres ke liye, `DB_*` lines hata kar (pooled 6543 aur direct 5432) |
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

## Prisma version

Prisma `6.19` par hai (jo abhi bhi support mein hai). Prisma 7 mein bhi wahi `effect` library aati hai jismein security kami hai, aur Prisma 8 ek naya ORM hai jiske liye poora data layer dobara likhna padega. Isliye `backend/package.json` ke `overrides` mein `deepmerge-ts` aur `effect` ke theek versions lagaye gaye hain; `npm audit` 0 dikhata hai.

## Test

```bash
cd backend && npm test        # 50+ end-to-end test: har role, security, payment, white-label, master list
cd backend && npm run lint
cd frontend && npx tsc --noEmit && npm run lint
```
