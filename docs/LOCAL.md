# Laptop ke PostgreSQL par chalana

Code `db.md` (project ke root mein) ki paanch line se judta hai: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
Zaroorat: [Node.js](https://nodejs.org) 22 ya naya, Git, aur chalu PostgreSQL. Ye commands Windows (PowerShell) aur Mac dono par chalti hain.

## Pehli baar

**1. Naya code lein** (`kashi_shop_management` folder mein)

```bash
git pull
```

**2. Backend** (pehla terminal)

```bash
cd backend
npm install
npm run setup
npm run dev
```

`npm run setup` ye sab karta hai:

- `db.md` padh kar `backend/.env` bharta hai. Purani `.env` ho to baaki keys wahi rehti hain, aur purana database address comment ban jaata hai.
- Jaanchta hai ki Postgres chalu hai aur password sahi hai. Galat ho to saaf batata hai.
- `ksm` database na ho to banata hai, phir saari table banata hai.
- Database khali ho to demo dukaanein aur har role ka login banata hai. Demo nahi chahiye to: `npm run setup -- --no-demo`.

Ise dobara chalana safe hai: koi data nahi mitata.

**3. Frontend** (doosra terminal)

```bash
cd frontend
npm install
npm run dev
```

Browser mein kholein: http://localhost:3600/login. Har role ka demo login [CREDENTIALS.md](CREDENTIALS.md) mein hai.

## Roz chalane ke liye

Dono folder mein sirf `npm run dev`. Naya code lene par nayi table apne aap ban jaati hain.

## Sirf connection jaanchna

```bash
cd backend
npm run db:check
```

## Kuch atke to

| Kya dikha | Kya karein |
| --- | --- |
| `PostgreSQL localhost:5432 par chalu nahi mila` | Windows: Start > Services > `postgresql-x64-...` > Start. Port alag ho to `db.md` mein `DB_PORT` badlein. |
| `password galat hai` | `db.md` mein `DB_PASSWORD` theek karein, phir `npm run setup`. |
| `P3005` ya `not empty` | Us database mein kuch aur pehle se hai. `db.md` mein `DB_NAME` naya rakhein, phir `npm run setup`. |
| Login page par demo button nahi | `backend/.env` mein `DEMO_LOGINS=true` karke backend dobara chalayein. |

## Dhyan rakhein

- `db.md` badalne ke baad `npm run setup` chalayein, tabhi `.env` badlegi.
- Supabase ka purana data is database mein apne aap nahi aata.
- `npm test` apna alag database (`ksm_test`) banata hai, aapki dukaan ka data nahi chhedta.
- Supabase par wapas jaana ho: `backend/.env` se `DB_*` lines hatayein aur `# purana DATABASE_URL` aur `# purana DIRECT_URL` ke aage se `# purana ` hatayein.
