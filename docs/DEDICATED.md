# Pro plan: dukaan ka alag database (dedicated install)

Kuch bade grahak (distributor, chain store) chahte hain ki unka data doosri dukaanon ke saath ek database mein na rahe. KashiShop mein iska safe tareeka hai **alag install**: wahi code, par us grahak ka apna server aur apna database.

## Kyun alag install, ek hi app mein har dukaan ka alag database kyun nahi

- Ek hi app ke andar har query ko sahi database tak bhejna padta (bill, stock, khata, automation, reports, super admin ki ginti). Ek bhi jagah galti se data galat database mein ja sakta hai.
- Login, plan, payment aur white-label platform ke main database mein rehte hain; unka dukaan ke database se milan har badlaav par rakhna padta.
- Alag install mein ye sab khatre nahi hain: wahi test kiya hua code, bas database alag. Backup, restore aur data delete bhi us grahak ke liye alag ho jaata hai.

## Kaise karein (lagbhag 15 minute)

1. Grahak ke liye naya Postgres database banayein (Supabase project ya apna server).
2. Is repo ka wahi version naye server par lagayein aur `backend/.env` bharein:
   - `DATABASE_URL`, `DIRECT_URL`: grahak ka naya database
   - `JWT_SECRET`, `SECRET_KEY`: naye (main platform wale nahi)
   - `WEB_ORIGIN`: grahak ka domain, jaise `https://billing.grahak.in`
   - `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`: aapka platform login
3. `docker compose up -d --build` (README dekhein). Tables apne aap ban jaati hain.
4. Super admin login se us install mein grahak ki dukaan register karein (ya grahak khud register kare) aur plan "Gold" / add-on dein.
5. Agar grahak pehle se main platform par hai: main platform par uski har list ka **Backup CSV** nikalein (Product, Customer, Supplier...), naye install mein **Import** karein. Purani dukaan par "Delete ki arzi" dein; data 30 din baad hat jayega.
6. Chahein to naye install mein white-label brand aur grahak ka logo / theme lagayein.

## Dhyan rakhein

- Har naye version par dono install (main aur dedicated) update karein; tables apne aap update hoti hain.
- Dedicated install ka backup grahak ke database provider par alag se chalu karein.
- Dedicated install ki keys (gateway, email, SMS) us install ke admin panel mein alag bharni hoti hain.
