# Godam keeper

Godown: maal lena (GRN), ginti, transfer, packing aur wapas aaya maal.

**Demo login:** `godam@demo.kashishop.test` / `Demo@12345` (login page par “Godam keeper” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Purchase / GRN” mein aaya maal “Maal gino”: kam, zyada, kharab, batch likhein
2. “Ginti” mein asli stock milayein (farq par approval)
3. “Transfer” se doosre godown maal bhejein / lein
4. “Packing” mein order pack karke vajan likhein
5. Driver ka wapas laaya maal “Wapas aaya maal” mein lein

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Product  `/app/products`
Dukaan ka har saman aur uska daam.

- “Product jodein” se naya saman
- Category, unit aur brand list se chunein ya naya likhein
- Bahut saman ho to CSV se ek saath jodein

### Stock  `/app/stock`
Kis saman ka kitna maal kis godown mein hai.

- “Maal jodo” se shuru ka stock bharein
- Laal line matlab stock kam hai
- “Kya mangayein?” se order ki list banayein

### Godown  `/app/warehouses`
Aapki branch aur godown.

- Har godown jodein
- Bill kis godown se ho, use “default” chunein

### Purchase / GRN  `/app/purchase`
Supplier se maal mangana aur aane par ginkar lena.

- “Naya order” se PO banayein
- Maal aane par “Maal gino” (kam / kharab bhi likhein)
- Peti / case likhne par pcs apne aap bante hain

### Transfer  `/app/transfer`
Ek godown se doosre godown maal bhejna.

- Kahan se, kahan aur kitna chunein
- Pahunchne wala gin kar “Mila” dabaye

### Ginti  `/app/count`
Asli maal gin kar system se milana.

- Saman ke aage “Ginti” dabayein
- Asli matra likhein; farq bada ho to approval lagega

### Kharab saman  `/app/damage`
Toota, expire ya chori hua maal.

- Saman chunein aur kitna kharab hua
- Wajah list se chunein

### Expiry  `/app/expiry`
Jaldi expire hone wala maal.

- Laal maal pehle bechein ya supplier ko lautayein

### Production  `/app/production`
Kachche maal se taiyar maal banana.

- Kya bana aur kya laga likhein
- Stock dono taraf apne aap badalta hai

### Packing  `/app/pack`
Order pack karna aur vajan.

- Item gin kar pack karein
- Vajan likhkar “Pack ho gaya”

### Complaint  `/app/issues`
App mein dikkat ho to yahan likhein.

- Kya hua likhein, humari team jawab degi

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
