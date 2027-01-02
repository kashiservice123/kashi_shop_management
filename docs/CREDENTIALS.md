# Login aur keys (sirf demo / test)

> Is file mein **sirf demo accounts** hain. Asli password, API key ya secret yahan kabhi na likhein.
> Demo accounts ka domain `@demo.kashishop.test` hai, jo kabhi asli email nahi hota.

## Demo logins (sabka password: `Demo@12345`)

Pehle demo data banayein: `cd backend && npm run seed:demo`.
Login page par har role ka button dikhane ke liye `backend/.env` mein `DEMO_LOGINS=true`. Button dabate hi email aur password apne aap bhar jaate hain.

| Role | Login (email) | Dukaan | Kya dekhega | Guide |
| --- | --- | --- | --- | --- |
| Super Admin | `superadmin@demo.kashishop.test` | Platform | Sab dukaan, plan, keys, brand, security | [super-admin](roles/super-admin.md) |
| Support | `support@demo.kashishop.test` | Platform | Shikayat, lead, dukaan ki madad | [support](roles/support.md) |
| Malik (Owner) | `owner@demo.kashishop.test` | Kashi Super Bazaar | Poori dukaan | [owner](roles/owner.md) |
| Manager | `manager@demo.kashishop.test` | Kashi Super Bazaar | Bill, stock, staff, approval | [manager](roles/manager.md) |
| Cashier | `cashier@demo.kashishop.test` | Kashi Super Bazaar | Counter bill, galla | [cashier](roles/cashier.md) |
| Accountant | `accountant@demo.kashishop.test` | Kashi Super Bazaar | Khata, kharcha, GST, salary | [accountant](roles/accountant.md) |
| Godam keeper | `godam@demo.kashishop.test` | Kashi Super Bazaar | GRN, ginti, transfer, packing | [godam](roles/godam.md) |
| Salesman | `salesman@demo.kashishop.test` | Kashi Super Bazaar | Bikri, inquiry | [salesman](roles/salesman.md) |
| Technician | `technician@demo.kashishop.test` | Kashi Super Bazaar | Repair job | [technician](roles/technician.md) |
| Reception | `reception@demo.kashishop.test` | Kashi Super Bazaar | Inquiry, appointment | [reception](roles/reception.md) |
| Driver | `driver@demo.kashishop.test` | Kashi Super Bazaar | Gaadi ki trip | [driver](roles/driver.md) |
| Delivery boy | `deliveryboy@demo.kashishop.test` | Kashi Super Bazaar | Paas ki delivery, doodh route | [delivery-boy](roles/delivery-boy.md) |
| Customer | `customer@demo.kashishop.test` | Kashi Super Bazaar | Apna khata, order, shikayat | [customer](roles/customer.md) |
| Supplier | `supplier@demo.kashishop.test` | Kashi Super Bazaar | Apna khata | [supplier](roles/supplier.md) |
| Agent | `agent@demo.kashishop.test` | Kashi Super Bazaar | Apna commission | [agent](roles/agent.md) |
| Malik (dawai dukaan) | `medical@demo.kashishop.test` | Vishwanath Medical | Medical store | [owner](roles/owner.md) |
| Malik (mobile dukaan) | `mobile@demo.kashishop.test` | Ganga Mobile Point | Mobile + repair | [owner](roles/owner.md) |
| Malik (godown) | `godown@demo.kashishop.test` | Purvanchal Cold Storage | Cold storage / godown | [owner](roles/owner.md) |

Test mode ka payment: gateway `DUMMY` par pay page mein “Payment safal / fail” button hota hai; koi asli paisa nahi katta.

### Demo login band karna (production se pehle)

1. `backend/.env` mein `DEMO_LOGINS=` (khali) ya `false` karein aur server restart karein. Login page se buttons turant hat jaate hain.
2. Demo data bhi hatana ho: `cd backend && npm run seed:demo -- --remove`.

## Pehla asli platform login

`backend/.env` mein `SUPERADMIN_EMAIL` aur `SUPERADMIN_PASSWORD` bharein. Server start hote hi ye login apne aap banta hai. Password yahan ya git mein kabhi na likhein.

## Server ki keys (`backend/.env`, git mein nahi jaati)

| Key | Kahan se | Zaroori? |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Root ki `db.md` se, `npm run setup` apne aap bharta hai | Haan (laptop) |
| `DATABASE_URL`, `DIRECT_URL` | Supabase > Project settings > Database; tab `DB_*` lines hata dein | Supabase ho to |
| `JWT_SECRET` | `openssl rand -base64 48` | Haan |
| `SECRET_KEY` | `openssl rand -base64 48` (baad mein kabhi na badlein) | Haan |
| `WEB_ORIGIN` | Web app ka address, jaise `https://app.kashishop.in` | Haan |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | Aap khud tay karein | Haan |
| `TRUST_PROXY` | Web app aur API ek machine par: `loopback` | Haan (production) |
| `APP_HOST` | White-label domain jis host par CNAME karein | Brand / domain ke liye |
| `DEMO_LOGINS` | `true` sirf demo ke liye | Nahi |
| `API_DOCS` | `true` par production mein bhi `/api/docs` khulta hai | Nahi |
| `THROTTLE_PER_MIN` | Ek IP se har minute request (default 600) | Nahi |

## Admin panel se bharne wali keys (encrypted rakhi jaati hain)

| Kya | Kahan | Kaun |
| --- | --- | --- |
| Plan ka payment gateway (Razorpay key ID, key secret, webhook secret) | Super admin > Platform settings | Super admin |
| Platform email (SMTP) aur SMS gateway | Super admin > Platform settings | Super admin |
| Logo, banner, naam, theme | Super admin > Platform settings | Super admin |
| White-label brand aur domain | Super admin > White-label brand | Super admin |
| Dukaan ka apna gateway (customer se online paisa) | Settings > Online payment | Malik |
| Dukaan ka email, SMS, WhatsApp | Settings > Email, SMS aur WhatsApp | Malik |
| Dukaan ka apna domain | Settings > Apna domain | Malik |

Ek baar save hone ke baad secret screen par dobara nahi dikhta; khali chhodne par purana hi rehta hai.
