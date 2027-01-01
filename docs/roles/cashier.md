# Cashier

Counter par bill, galla (cash) aur delivery boy ka cash.

**Demo login:** `cashier@demo.kashishop.test` / `Demo@12345` (login page par “Cashier” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Galla” mein opening cash likhkar shift kholein
2. “Bill banao”: saman scan karein, customer chunein, paisa kaise mila chunein
3. Limit se zyada discount / udhaar par approval ki arzi apne aap jaati hai; haan milne par dobara “Bill banao”
4. Grahak wait kare to “Hold karo”, baad mein hold bill kholein
5. Delivery boy aaye to “Galla > Jama lo”
6. Raat ko note gin kar “Shift band karo”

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

### Return  `/app/returns`
Grahak ka wapas kiya saman.

- Bill dhundhein aur kholein
- Item aur matra chunein
- Paisa cash, UPI ya khate mein lautayein

### EMI / kist  `/app/emi`
Kist (EMI) par bika saman aur baki kist.

- Laal kist ki tareekh nikal gayi hai
- Paisa aane par “Jama” dabayein

### Customer  `/app/customers`
Grahak, unka udhaar aur points.

- Naya grahak aur udhaar limit jodein
- “Hisaab” se poora khata dekhein
- “Yaad dilao” ya “Online link” se paisa maangein

### Galla  `/app/cash`
Galla: shift aur din ka cash hisaab.

- Subah opening cash likhkar shift kholein
- Delivery boy ka cash “Jama lo”
- Raat ko note gin kar shift / din band karein

### Kitchen  `/app/kitchen`
Restaurant ke order kitchen tak.

- Naye order upar aate hain
- Bante hi “Taiyar” dabayein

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
