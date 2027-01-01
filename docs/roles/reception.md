# Reception

Grahak ka swagat: inquiry, appointment, job card.

**Demo login:** `reception@demo.kashishop.test` / `Demo@12345` (login page par “Reception” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Appointment” aur “Inquiry” likhein
2. Repair ke liye job card banayein

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Inquiry  `/app/inquiry`
Grahak ne poocha par khareeda nahi, unki list.

- Naam, number aur kya chahiye likhein
- Baad mein phone karke bikri mein badlein

### Appointment  `/app/appoint`
Grahak ke aane ka samay (appointment).

- Naam, samay aur kaun dekhega bharein

### Repair job  `/app/jobs`
Repair ka job card.

- Grahak aur kharabi likhein
- Part aur majdoori jodein
- Taiyar hone par bill banayein

### Warranty / AMC  `/app/assets`
Becha hua saman jiski warranty / AMC chal rahi hai.

- Serial aur warranty ki tareekh bharein
- Service ki tareekh par yaad aati hai

### Customer  `/app/customers`
Grahak, unka udhaar aur points.

- Naya grahak aur udhaar limit jodein
- “Hisaab” se poora khata dekhein
- “Yaad dilao” ya “Online link” se paisa maangein

### Complaint  `/app/issues`
App mein dikkat ho to yahan likhein.

- Kya hua likhein, humari team jawab degi

### Return & claim  `/app/requests`
Grahak ki return aur shikayat ki arzi.

- Haan ya na chunein
- Haan par driver ko pickup dein

### Guide  `/app/guide`
Poori app kaise chalayein, kadam kadam.

- “Tour shuru karein” dabayein

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
