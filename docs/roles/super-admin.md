# Super Admin

Poore platform (SaaS) ka malik: dukaanein, plan, paisa, keys, brand aur security.

**Demo login:** `superadmin@demo.kashishop.test` / `Demo@12345` (login page par “Super Admin” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. Login karein, “Overview” par nayi dukaan, paisa aur shikayat dekhein
2. “Platform settings” mein logo, naam, theme, payment gateway, email aur SMS bharein (pehle DUMMY se test)
3. “Plan & package” mein daam aur limit tay karein
4. “Sab dukaan” se plan badlein, din badhayein ya login band karein
5. “Usage / at risk” se kam use karne wali dukaan ko phone karein
6. “White-label brand” se reseller ka brand aur domain jodein
7. “Security log” mein galat login aur lock account dekhein

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Overview  `/app/sahome`
Poore platform ka haal.

- Nayi dukaan, paisa aur shikayat dekhein

### Sab dukaan  `/app/sashops`
Sab dukaanein.

- Plan badlein, din badhayein ya login band karein
- “Dekho” sirf malik ki ijaazat par khulta hai

### Usage / at risk  `/app/sausage`
Kaun dukaan kam use kar rahi hai (at risk).

- 7 din se bill nahi to phone karein

### Security log  `/app/sasecurity`
Galat login aur lock account.

- Shak wala IP dekhein
- Asli user ko “Unlock” karein

### Setup checklist  `/app/sasetup`
Nayi dukaan ka setup kitna hua.

- Adhoori dukaan ko madad dein

### Subscription  `/app/sasubs`
Plan ke invoice aur payment.

- UTR milakar “Paid” karein; online payment apne aap paid hota hai

### Plan & package  `/app/saplans`
Plan, daam aur add-on.

- Daam aur limit badlein

### Lead  `/app/salead`
Website se aaye lead.

- Phone karke status badlein

### Complaint  `/app/tickets`
Dukaanon ki shikayat.

- Jawab likhein aur band karein

### Business type  `/app/satypes`
Business type ki list.

- Naya type jodein

### Website  `/app/saweb`
Website ka content.

- Text badalkar save karein

### Support staff  `/app/sasupport`
Support team ke login.

- Support staff jodein

### Platform settings  `/app/saplatform`
Platform ki keys, email, SMS, logo aur theme.

- Logo, naam aur theme chunein
- Payment gateway ki key bharein (pehle DUMMY se test karein)
- Email aur SMS bharein

### White-label brand  `/app/sabrands`
White-label: reseller apne naam aur domain se.

- Naya brand banayein
- Reseller DNS mein TXT record daale, phir “Verify”
- Dukaanein brand mein jodein

### Platform log  `/app/saaudit`
Platform team ne kya badla.

- Naam ya kaam se khojein

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
