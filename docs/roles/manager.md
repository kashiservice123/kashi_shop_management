# Manager

Malik ki jagah dukaan chalana: bill, stock, staff aur approval.

**Demo login:** `manager@demo.kashishop.test` / `Demo@12345` (login page par “Manager” button se apne aap bhar jata hai; dekhein [CREDENTIALS](../CREDENTIALS.md)).

## Roz ka kaam (kadam kadam)

1. “Approval” mein cashier ki arzi (discount, udhaar, cancel) par faisla
2. Stock, purchase aur delivery sambhalein
3. Staff ki haazri aur performance dekhein

## Screens (menu mein kya hai, kya karta hai)

Har screen kholne par upar ek chhota note aata hai (baad mein “?” button). Neeche wahi baatein hain.

### Dashboard  `/app/home`
Aaj ki bikri, paisa aur kaam ek nazar mein.

- Upar ke dabbe dabayein to wahi list khulti hai
- “Setup” card ke kaam ek ek karke poore karein
- Laal number wali cheez pehle dekhein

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

### Inquiry  `/app/inquiry`
Grahak ne poocha par khareeda nahi, unki list.

- Naam, number aur kya chahiye likhein
- Baad mein phone karke bikri mein badlein

### Scheme  `/app/scheme`
“Itna lo, itna free” wali scheme.

- Product aur kitne par kitna free bharein
- Bill mein scheme apne aap lagti hai

### Kitchen  `/app/kitchen`
Restaurant ke order kitchen tak.

- Naye order upar aate hain
- Bante hi “Taiyar” dabayein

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

### Delivery  `/app/delivery`
Ghar tak pahunchane wale order aur gaadi ki trip.

- “Auto do” se paas wala delivery boy milta hai
- Bade order ke liye “Nayi trip” banayein
- Wapas aane par “Hisaab” se cash milayein

### Mera safar  `/app/tracking`
Aapke aaj ke order aur trip.

- Nikalte waqt “Nikla” dabayein
- Grahak se OTP lekar “De diya”
- Cash counter par jama karein

### Repair job  `/app/jobs`
Repair ka job card.

- Grahak aur kharabi likhein
- Part aur majdoori jodein
- Taiyar hone par bill banayein

### Appointment  `/app/appoint`
Grahak ke aane ka samay (appointment).

- Naam, samay aur kaun dekhega bharein

### Warranty / AMC  `/app/assets`
Becha hua saman jiski warranty / AMC chal rahi hai.

- Serial aur warranty ki tareekh bharein
- Service ki tareekh par yaad aati hai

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

### Report  `/app/reports`
Munafa, kharcha aur bikri ki report.

- Tareekh chunein
- CSV ya print nikalein

### Staff  `/app/staff`
Staff ke login aur unka role.

- “Naya login” se staff jodein
- Role se tay hota hai kaun kya dekhe

### Haazri  `/app/attendance`
Staff ki haazri.

- Shift kholna hi haazri hai
- Der se aane par “LATE” lagta hai

### Chhutti  `/app/leaves`
Chhutti ki arzi.

- Tareekh aur wajah bharein
- Malik haan ya na karta hai

### Performance  `/app/performance`
Staff ka kaam aur bikri.

- Mahina chunein aur tulna karein

### Agent  `/app/agents`
Bikri dilane wale agent aur commission.

- Agent aur commission % jodein
- Bill mein agent chunein

### Sandesh log  `/app/messages`
Grahak ko gaye SMS / email / WhatsApp.

- Laal matlab nahi gaya; settings mein setup dekhein

### Complaint  `/app/issues`
App mein dikkat ho to yahan likhein.

- Kya hua likhein, humari team jawab degi

## Aam baatein

- Har list mein: upar ke total dabane par wahi record, khoj, filter, sort, kai record chunkar ek saath kaam, aur **CSV / Excel / PDF** download.
- Dropdown ki list (category, unit, brand, wajah...) “Master list” se aati hai; form mein naya naam likhne par wo list mein jud jata hai.
- Galti hone par seedha sandesh aata hai, jaise “Mobile: sahi mobile number likhein”.
- Kisi kaam ki ijaazat na ho to malik / manager se approval ki arzi jaati hai.
