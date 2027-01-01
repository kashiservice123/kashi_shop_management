# Accountant

Paisa, khata, kharcha, GST aur salary ka hisaab.

**Demo login:** `accountant@demo.kashishop.test` / `Demo@12345` (login page par “Accountant” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Customer” / “Supplier” mein baki aur khata dekhein
2. “Kharcha” mein kharche likhein
3. “GST” aur “Report” ka CSV / Excel / PDF nikalein
4. “Salary” mein advance kaat kar salary

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Dashboard  `/app/home`
Aaj ki bikri, paisa aur kaam ek nazar mein.

- Upar ke dabbe dabayein to wahi list khulti hai
- “Setup” card ke kaam ek ek karke poore karein
- Laal number wali cheez pehle dekhein

### Sab bill  `/app/bills`
Sab bill aur quotation ek jagah.

- Bill kholkar print, WhatsApp ya payment link bhejein
- Galat bill ho to wajah likhkar cancel karein
- Neeche quotation ko ek dabane mein bill banayein

### Customer  `/app/customers`
Grahak, unka udhaar aur points.

- Naya grahak aur udhaar limit jodein
- “Hisaab” se poora khata dekhein
- “Yaad dilao” ya “Online link” se paisa maangein

### Supplier  `/app/suppliers`
Supplier aur unka baki paisa.

- Supplier jodein
- Paisa dene par “Paisa diya” likhein

### Kharcha  `/app/paisa`
Dukaan ke kharche.

- Kis cheez ka, kitna aur kaise diya likhein
- Kharche ki kism list se chunein

### Galla  `/app/cash`
Galla: shift aur din ka cash hisaab.

- Subah opening cash likhkar shift kholein
- Delivery boy ka cash “Jama lo”
- Raat ko note gin kar shift / din band karein

### GST  `/app/gst`
GST ki report (bikri aur kharid).

- Mahina chunein
- CSV nikal kar CA ko bhejein

### Report  `/app/reports`
Munafa, kharcha aur bikri ki report.

- Tareekh chunein
- CSV ya print nikalein

### Salary  `/app/salary`
Staff ki salary aur advance.

- Mahina chunein
- Advance kaat kar salary dein

### Purchase / GRN  `/app/purchase`
Supplier se maal mangana aur aane par ginkar lena.

- “Naya order” se PO banayein
- Maal aane par “Maal gino” (kam / kharab bhi likhein)
- Peti / case likhne par pcs apne aap bante hain

### EMI / kist  `/app/emi`
Kist (EMI) par bika saman aur baki kist.

- Laal kist ki tareekh nikal gayi hai
- Paisa aane par “Jama” dabayein

### Complaint  `/app/issues`
App mein dikkat ho to yahan likhein.

- Kya hua likhein, humari team jawab degi

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
