# Dukaan ka apna database (Pro)

Har dukaan aam taur par platform ke database par chalti hai. Koi dukaan malik chahe ki uska data uske apne PostgreSQL database mein rahe, to super admin ye panel se kar sakta hai. Platform apne database par hi chalta rahta hai.

## Kya kahan rehta hai

- **Platform database (hamesha):** dukaan ki entry, sabhi login (owner, staff, customer), plan, billing, payment link, white-label brand, support ticket, platform log.
- **Dukaan ka apna database (chalu hone ke baad):** baaki sab: product, stock, bill, khata, payment, return, purchase, delivery, staff ki attendance aur salary, report ka data, notification.
- Code har call par khud sahi database chunta hai (`backend/src/common/tenant-db.ts`). Login hamesha platform par hota hai, isliye naya staff bhi turant login kar sakta hai.

## Kadam (super admin: menu "Apna database")

1. **Arzi:** owner Settings > "Apna database (Pro)" se arzi bhejta hai (chahe to database URL bhi). Ya super admin "Dukaan jodein" se khud shuru kare.
2. **URL save:** `postgresql://user:password@host:5432/naam`. URL encrypt hokar save hota hai aur kabhi wapas nahi dikhta; list mein sirf host aur database ka naam dikhta hai. Platform ka apna database yahan nahi diya ja sakta.
3. **Connection jaanchein:** database se judkar version dekhta hai.
4. **Tables banayein:** wahi migrations chalti hain jo platform par (database user ko tables banane ki ijazat chahiye).
5. **Data le jayein:** 1-2 minute dukaan mein naya bill nahi banta (dekhna chalta rehta hai). Saara data copy hota hai, har table ki ginti dono taraf milayi jaati hai. Ginti mile tabhi dukaan naye database par chalu hoti hai aur platform se uski purani copy hat jaati hai. Ginti na mile to kuch nahi badalta, dukaan platform par hi chalti rehti hai.
6. **Wapas platform par:** data platform par copy hota hai, ginti milti hai, phir dukaan platform par laut aati hai. Dukaan ka apna database jaisa tha waisa rehta hai (wo malik ka hai).

## Dhyan rakhein

- Server restart par apne-database wali dukaanein pehle jud jaati hain, phir request aati hain. Agar dukaan ka database jawab na de to us dukaan ko "database jawab nahi de raha" dikhta hai; data kabhi galti se platform par nahi likha jaata.
- Automation (expiry, EMI, reminder) platform par aur har apne-database wali dukaan mein alag chalti hai.
- Naya version aane par server start hote hi har apne-database wali dukaan mein naye tables aur column apne aap lag jaate hain (band karna ho to `OWN_DB_MIGRATE=off`). Agar wo na lag paaye to dukaan "database jawab nahi de raha" dikhati hai jab tak theek na ho.
- Dukaan ke database ka backup malik ke database provider par alag chalu karein.
- Dukaan delete ki arzi par platform ka data hatta hai; malik ka apna database nahi chheda jaata.

## Poora alag install (chahein to)

Kisi grahak ko poora alag server chahiye (apna domain, apni keys, apna super admin), to wahi code alag server par lagayein, `backend/.env` mein naya `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `SECRET_KEY`, `WEB_ORIGIN` bharein aur `docker compose up -d --build` chalayein. Purani dukaan ka data har list ke **Backup CSV** se nikal kar naye install mein **Import** karein.
