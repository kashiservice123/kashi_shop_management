# KashiShop Management (KSM)

Dukaan, godown, agency aur wholesaler ke liye billing + inventory + delivery SaaS.
Roles: Super Admin, Support, Owner, Manager, Cashier, Accountant, Godam keeper, Driver, Delivery boy, Customer.

- `backend/` NestJS 11 + Prisma 6 + PostgreSQL (Supabase ya apna Postgres)
- `frontend/` Next.js 16 (same-origin `/api` proxy, PWA)

## Docs

- [Login aur keys](docs/CREDENTIALS.md): har role ka demo login, kaun si key kahan bharni hai
- [Har role ki guide](docs/ROLES.md): har role ki screens aur kis button se kahan pahunchte hain
- [Dukaan ka apna database (Pro)](docs/DEDICATED.md): super admin panel se dukaan ko uske apne database par le jana aur wapas lana
- [Saari API](docs/API.md): method, kaam, kaun chala sakta hai aur kul ginti; Swagger: `http://localhost:4600/api/docs`

## Chalane ke liye (local)

```bash
# 1. backend
cd backend
cp .env.example .env          # DATABASE_URL, DIRECT_URL, JWT_SECRET, SECRET_KEY, SUPERADMIN_* bharein
npm install
npx prisma migrate deploy     # tables banti hain (har naye version ke baad bhi chalayein)
npm run dev                   # API: http://localhost:4600

# 2. frontend (doosre terminal mein)
cd frontend
npm install
npm run dev                   # http://localhost:3600
```

## Laptop par test kaise karein

Zaroorat: Node 20.9 ya naya, Git, aur ek PostgreSQL database.

**1. Database (do mein se ek)**

- Apna Supabase: Supabase > Project settings > Database se do URL lein (pooled 6543 aur direct 5432). **Test ke liye naya project lein**, asli data wala nahi.
- Ya laptop par Postgres (Docker Desktop ho to): `docker run -d --name ksm-db -e POSTGRES_PASSWORD=pg -p 5432:5432 postgres:16`, phir dono URL `postgresql://postgres:pg@localhost:5432/postgres`.

**2. Backend (pehla terminal)**

```bash
git clone https://github.com/kashiservice123/kashi_shop_management.git
cd kashi_shop_management/backend
cp .env.example .env
```

`.env` mein bharein: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` aur `SECRET_KEY` (dono ke liye 32+ koi bhi akshar), `DEMO_LOGINS=true`. Phir:

```bash
npm install
npx prisma migrate deploy    # tables
npm run seed:demo            # demo dukaanein, maal, bill aur har role ka login
npm run dev                  # API chalu: http://localhost:4600/api/docs par Swagger
```

**3. Frontend (doosra terminal)**

```bash
cd kashi_shop_management/frontend
npm install
npm run dev                  # browser mein kholein: http://localhost:3600/login
```

**4. Login:** login page par har role ka button hai, dabate hi email aur password bhar jaata hai. Sabka password `Demo@12345`. Poori list [docs/CREDENTIALS.md](docs/CREDENTIALS.md) mein, aur har role ki screen ki guide [docs/ROLES.md](docs/ROLES.md) mein.

**5. Kya kya jaanchein**

1. **Malik:** Dashboard, naya product, "Stock" mein maal jodna, "Bill banao" se bill aur print (GSTIN, HSN, CGST/SGST dikhta hai), udhaar bill par grahak ka OTP (Settings mein chalu karke), return.
2. **Cashier:** apni limit (Settings > Dukaan ke niyam) se zyada discount par Manager/Malik ki approval; galla band karna.
3. **Manager:** "Approval" mein discount aur udhaar haan/na karna.
4. **Godam keeper:** GRN, stock ginti, transfer, packing.
5. **Driver:** trip shuru, delivery, wapas aana; **Delivery boy:** paas ki delivery OTP se poori karna.
6. **Customer:** apna khata, order aur shikayat; bill ka payment link kholkar "Payment safal" (test mode, asli paisa nahi).
7. **Super admin:** dukaan list, plan chalu karna, Platform settings (naam, logo, theme), white-label brand, "Apna database".
8. **Har list:** CSV, Excel aur PDF download; logo ke liye photo kheench kar daalna.
9. **Phone:** browser ko phone size par karke (ya phone se laptop ke IP:3600 par) har screen dekhein.
10. **Nayi dukaan:** logout karke "Register" se apne type ki dukaan banayein (jaise Bartan, Fancy, Auto parts) aur dekhein ki category aur unit pehle se bhari hain.

**Automated test (chahein to):** ek khali local database banayein (jaise `ksm_test`), phir `backend` folder mein:

```bash
export DATABASE_URL=postgresql://postgres:pg@localhost:5432/ksm_test DIRECT_URL=postgresql://postgres:pg@localhost:5432/ksm_test
npx prisma migrate deploy && npm test
```

Windows PowerShell mein `export` ki jagah `$env:DATABASE_URL="..."; $env:DIRECT_URL="..."` likhein. Ye test sirf localhost database par chalte hain, Supabase par nahi.

**Kuch atke to:** backend terminal ki aakhri error line bhej dijiye. Aam galtiyan: `.env` mein URL galat, ya `npx prisma migrate deploy` chalana bhool gaye.

### Demo login (auto-fill)

Login page par har role (Super admin, Malik, Manager, Cashier, Godam, Driver, Delivery boy, Customer, Supplier...) ka ek button aata hai jo email aur password apne aap bhar deta hai.

- Chalu: `cd backend && npm run seed:demo` (demo dukaan aur logins banata hai), phir `backend/.env` mein `DEMO_LOGINS=true` aur server restart.
- **Band karne ke liye:** `backend/.env` mein `DEMO_LOGINS=` (khali) ya `false` karke server restart karein. Buttons turant gayab ho jaate hain. Demo data hatana ho to: `npm run seed:demo -- --remove`.
- Ye buttons sirf `@demo.kashishop.test` wale demo accounts bharte hain; asli login kabhi nahi. Frontend code mein koi password nahi hai, server sirf switch chalu hone par demo list deta hai.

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

## Prisma version

Prisma `6.19` par hai (jo abhi bhi support mein hai). Prisma 7 mein bhi wahi `effect` library aati hai jismein security kami hai, aur Prisma 8 ek naya ORM hai jiske liye poora data layer dobara likhna padega. Isliye `backend/package.json` ke `overrides` mein `deepmerge-ts` aur `effect` ke theek versions lagaye gaye hain; `npm audit` 0 dikhata hai.

## Test

```bash
cd backend && npm test        # 50+ end-to-end test: har role, security, payment, white-label, master list
cd backend && npm run lint
cd frontend && npx tsc --noEmit && npm run lint
```
