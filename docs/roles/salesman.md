# Salesman

Bikri, inquiry aur scheme.

**Demo login:** `salesman@demo.kashishop.test` / `Demo@12345` (login page par “Salesman” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Bill banao” se bikri
2. “Inquiry” mein grahak ki maang likhein

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Bill banao  `/app/pos`
Counter par bill banane ki jagah.

- Saman ka naam likhein ya barcode scan karein
- Customer chunein (udhaar ya points ke liye)
- Paisa kaise mila chunein, phir “Bill banao”

### Sab bill  `/app/bills`
Sab bill aur quotation ek jagah.

- Bill kholkar print, WhatsApp ya payment link bhejein
- Galat bill ho to wajah likhkar cancel karein
- Neeche quotation ko ek dabane mein bill banayein

### Inquiry  `/app/inquiry`
Grahak ne poocha par khareeda nahi, unki list.

- Naam, number aur kya chahiye likhein
- Baad mein phone karke bikri mein badlein

### Scheme  `/app/scheme`
“Itna lo, itna free” wali scheme.

- Product aur kitne par kitna free bharein
- Bill mein scheme apne aap lagti hai

### Customer  `/app/customers`
Grahak, unka udhaar aur points.

- Naya grahak aur udhaar limit jodein
- “Hisaab” se poora khata dekhein
- “Yaad dilao” ya “Online link” se paisa maangein

### Khali bottle  `/app/empties`
Khali bottle / jar aur roz ki doodh-paani delivery.

- Subscription mein ghar, matra aur samay bharein
- Roz ki list apne aap banti hai
- Mahine ke ant mein bill ek dabane mein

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
