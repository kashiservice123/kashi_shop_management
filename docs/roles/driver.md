# Driver

Gaadi ki trip: scan karke load, OTP se delivery, wapas aakar hisaab.

**Demo login:** `driver@demo.kashishop.test` / `Demo@12345` (login page par “Driver” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Mera safar > Trip (gaadi)” mein har packet ka number scan karein
2. Sab scan hone par “Trip shuru” (km likhein)
3. Har stop par grahak se OTP lekar “De diya” (cash / UPI / cheque)
4. Aadha maal, mana, ya ghar par nahi ho to wahi button dabayein
5. Wapas aakar “Wapas aa gaye”: km, fuel, toll likhein; office cash ginta hai

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Mera safar  `/app/tracking`
Aapke aaj ke order aur trip.

- Nikalte waqt “Nikla” dabayein
- Grahak se OTP lekar “De diya”
- Cash counter par jama karein

### Complaint  `/app/issues`
App mein dikkat ho to yahan likhein.

- Kya hua likhein, humari team jawab degi

### Guide  `/app/guide`
Poori app kaise chalayein, kadam kadam.

- “Tour shuru karein” dabayein

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
