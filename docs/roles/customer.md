# Customer (grahak)

Dukaan ka grahak: apna khata, order aur shikayat.

**Demo login:** `customer@demo.kashishop.test` / `Demo@12345` (login page par “Customer” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Mera khata” mein bill, baki aur payment dekhein, UPI / online link se bharein
2. “Order karein” se saman mangayein
3. Delivery ke tracking link par OTP, bill aur driver ki location
4. “Return / claim” se shikayat

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Mera khata  `/app/portal`
Aapka khata: bill, baki aur payment.

- Baki ho to “UPI se bharein”

### Order karein  `/app/shop`
Dukaan se order karein.

- Saman chunein aur order bhejein

### Return / claim  `/app/claim`
Return ya shikayat bhejein.

- Kya dikkat hai likhein; dukaan jawab degi

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
