# KashiShop API: saari API ki list

Kul **231 API**, 25 hisson mein. Ye file code se bani hai: `cd backend && npm run docs:api`.

Swagger (try karne ke liye): server chalakar `http://localhost:4600/api/docs` kholein. Production mein `API_DOCS=true` par hi khulta hai.

Login: `POST /api/v1/auth/login` `{ login, password }` cookie set karta hai aur token deta hai; baaki API ke liye cookie ya `Authorization: Bearer <token>`.

`/api/v1/r/{resource}` ek hi jagah se in records ki list / naya / badlo / hatao / CSV import karta hai: `branches`, `warehouses`, `agents`, `holidays`, `products`, `customers`, `suppliers`, `inquiries`, `appointments`, `schemes`, `expenses`, `rentals`, `assets`, `empties`, `prescriptions`, `tickets`, `logs`, `vehicles`, `masters`. Har resource ki apni screen permission lagti hai.

| Hissa | API |
| --- | --- |
| [auth](#auth) | 7 |
| [comms](#comms) | 7 |
| [team](#team) | 10 |
| [agents](#agents) | 5 |
| [approvals](#approvals) | 3 |
| [shifts](#shifts) | 7 |
| [godam](#godam) | 7 |
| [trips](#trips) | 8 |
| [routes](#routes) | 7 |
| [payments](#payments) | 1 |
| [account](#account) | 17 |
| [public](#public) | 14 |
| [admin](#admin) | 42 |
| [quotes](#quotes) | 4 |
| [staff](#staff) | 13 |
| [sales](#sales) | 9 |
| [money](#money) | 6 |
| [emi](#emi) | 2 |
| [inventory](#inventory) | 17 |
| [jobs](#jobs) | 6 |
| [delivery](#delivery) | 17 |
| [reports](#reports) | 3 |
| [portal](#portal) | 3 |
| [requests](#requests) | 6 |
| [r](#r) | 10 |

## auth

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| POST | `/api/v1/auth/register` | auth: Nayi dukaan register | Public (login nahi chahiye) |
| POST | `/api/v1/auth/login` | auth: Login (cookie + token) | Public (login nahi chahiye) |
| POST | `/api/v1/auth/logout` | auth: Logout | Public (login nahi chahiye) |
| GET | `/api/v1/auth/me` | auth: Login user aur dukaan ki jaankari | Login kiya hua koi bhi user |
| POST | `/api/v1/auth/password` | auth: change | Login kiya hua koi bhi user |
| POST | `/api/v1/auth/forgot` | Always answers the same way, so it cannot be used to find out who has an account. | Public (login nahi chahiye) |
| POST | `/api/v1/auth/reset` | auth: reset | Public (login nahi chahiye) |

## comms

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/comms/settings` | comms: settings | Role: OWNER |
| PUT | `/api/v1/comms/settings` | comms: Save karo | Role: OWNER |
| POST | `/api/v1/comms/test` | comms: test | Role: OWNER |
| POST | `/api/v1/comms/send` | A bill or a payment reminder; the wording is fixed here, not by the caller. | Screen permission: bills / pos / customers / cash |
| GET | `/api/v1/comms/log` | comms: logs | Screen permission: messages |
| GET | `/api/v1/comms/gateway` | comms: gateway | Role: OWNER |
| PUT | `/api/v1/comms/gateway` | The owner enters their own gateway keys; empty secret boxes keep what is saved. | Role: OWNER |

## team

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/team/names` | Who can be picked as "served by" on a bill. | Screen permission: pos / performance |
| GET | `/api/v1/team/me` | team: Login user aur dukaan ki jaankari | Login kiya hua koi bhi user |
| POST | `/api/v1/team/checkin` | team: check in | Login kiya hua koi bhi user |
| POST | `/api/v1/team/checkout` | team: check out | Login kiya hua koi bhi user |
| POST | `/api/v1/team/leave` | team: ask leave | Login kiya hua koi bhi user |
| GET | `/api/v1/team/leaves` | team: leaves | Screen permission: leaves / attendance |
| POST | `/api/v1/team/leaves/{id}/decide` | Approving a leave marks those days on the attendance register. | Screen permission: leaves / attendance |
| GET | `/api/v1/team/performance` | Who handled how many customers, bills, repairs and deliveries. | Screen permission: performance |
| GET | `/api/v1/team/{id}/activity` | Every bill and product one employee handled. | Screen permission: performance |
| POST | `/api/v1/team/reviews` | team: review | Screen permission: performance |

## agents

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/agents/list` | Names only, for the billing screen. | Screen permission: pos / agents / staff |
| GET | `/api/v1/agents/summary` | agents: Upar ke total / ginti | Screen permission: agents |
| GET | `/api/v1/agents/mine` | An agent's own login sees only this. | Role: AGENT |
| GET | `/api/v1/agents/{id}` | agents: Ek record poora dekho | Screen permission: agents |
| POST | `/api/v1/agents/{id}/pay` | agents: pay | Screen permission: agents |

## approvals

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/approvals` | Deciders see everything; others see their own requests. | Login kiya hua koi bhi user |
| POST | `/api/v1/approvals` | approvals: ask | Login kiya hua koi bhi user |
| POST | `/api/v1/approvals/{id}/decide` | approvals: Haan / na ka faisla | Login kiya hua koi bhi user |

## shifts

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/shifts/current` | shifts: current | Login kiya hua koi bhi user |
| POST | `/api/v1/shifts/open` | shifts: open | Screen permission: pos / cash |
| POST | `/api/v1/shifts/close` | shifts: close | Screen permission: pos / cash |
| GET | `/api/v1/shifts` | Day close review: every cashier's count against the system. | Screen permission: cash / reports |
| GET | `/api/v1/shifts/held` | shifts: held | Screen permission: pos |
| POST | `/api/v1/shifts/held` | shifts: hold | Screen permission: pos |
| DELETE | `/api/v1/shifts/held/{id}` | shifts: unhold | Screen permission: pos |

## godam

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/godam/grn` | godam: List dekho (khoj, filter, page) | Screen permission: purchase / stock |
| POST | `/api/v1/godam/grn` | Goods arrived: count against the PO, short / damaged / excess, batch and serials. | Screen permission: purchase / stock |
| POST | `/api/v1/godam/grn/{id}/approve` | godam: approve | Screen permission: purchase |
| POST | `/api/v1/godam/grn/{id}/reject` | godam: reject | Screen permission: purchase |
| GET | `/api/v1/godam/picklist` | What to pick for open deliveries (or chosen ones), in rack order, earliest expiry first. | Screen permission: pack / stock / delivery |
| GET | `/api/v1/godam/returns` | Goods a driver or delivery boy brought back, waiting to be counted into the godown. | Screen permission: stock / pack / delivery |
| POST | `/api/v1/godam/returns/{id}` | Good pieces back into stock, damaged ones stay out; missing pieces go on the carrier's khata. | Screen permission: stock / pack |

## trips

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/trips` | trips: List dekho (khoj, filter, page) | Screen permission: delivery / tracking / vehicles |
| POST | `/api/v1/trips` | The owner plans a trip: driver, vehicle, which orders. | Screen permission: delivery |
| GET | `/api/v1/trips/{id}` | trips: Ek record poora dekho | Screen permission: delivery / tracking / vehicles |
| POST | `/api/v1/trips/{id}/load` | The driver scans each packet onto the vehicle. | Screen permission: tracking / delivery |
| POST | `/api/v1/trips/{id}/start` | Start only with everything loaded, papers valid, e-way bill if needed and old cash settled. | Screen permission: tracking / delivery |
| POST | `/api/v1/trips/{id}/return` | Back at the shop: end km, fuel and expenses; cash expected is worked out. | Screen permission: tracking / delivery |
| POST | `/api/v1/trips/{id}/settle` | Office counts the driver's cash; a gap goes on the driver's khata. | Screen permission: cash / delivery |
| POST | `/api/v1/trips/{id}/cancel` | trips: cancel | Screen permission: delivery |

## routes

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/routes/subscriptions` | routes: subscriptions | Screen permission: empties / delivery |
| POST | `/api/v1/routes/subscriptions` | routes: subscribe | Screen permission: empties / delivery |
| POST | `/api/v1/routes/subscriptions/{id}/recharge` | The customer pays in advance; the money sits on their khata as advance. | Screen permission: empties / cash / delivery |
| GET | `/api/v1/routes/today` | Today's round, made from the active subscriptions (paused ones left out). A delivery boy sees only their own customers. | Screen permission: empties / delivery / tracking |
| POST | `/api/v1/routes/drops/{id}` | At the door: how much was given (extra or less), skipped, jars given and taken back. | Screen permission: empties / delivery / tracking |
| POST | `/api/v1/routes/close` | End of round: milk taken out = delivered + brought back + wastage (with a reason). | Screen permission: empties / delivery / tracking |
| POST | `/api/v1/routes/bill-month` | Month bill from the actual drops: one udhaar bill per customer; advance on the khata pays it. | Screen permission: empties / bills |

## payments

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| POST | `/api/v1/payments/link` | A payment link for a bill or for what a customer owes, to send on WhatsApp / SMS. | Screen permission: bills / pos / customers / cash |

## account

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| POST | `/api/v1/account/invoices/{id}/pay` | The owner pays a plan invoice online; the plan switches on by itself when paid. | Role: OWNER |
| GET | `/api/v1/account/domain` | account: my domain | Role: OWNER |
| PUT | `/api/v1/account/domain` | account: set domain | Role: OWNER |
| POST | `/api/v1/account/domain/verify` | account: verify mine | Role: OWNER |
| GET | `/api/v1/account/own-db` | account: mine | Role: OWNER |
| POST | `/api/v1/account/own-db` | account: ask | Role: OWNER |
| GET | `/api/v1/account/shop` | account: shop | Login kiya hua koi bhi user |
| PATCH | `/api/v1/account/shop` | account: Save karo | Screen permission: settings |
| PATCH | `/api/v1/account/rules` | Shop rules: role limits, shift, COD limit, return window... (owner only) | Role: OWNER |
| POST | `/api/v1/account/support-access` | The owner lets KSM support look at this shop for a while, or takes it back. | Role: OWNER |
| POST | `/api/v1/account/delete-request` | The owner asks for the shop and all its data to be deleted. Nothing goes at once: after 30 days it is removed by itself, and until then the owner can take it back. | Role: OWNER |
| DELETE | `/api/v1/account/delete-request` | account: cancel delete | Role: OWNER |
| GET | `/api/v1/account/notifications` | account: notifications | Login kiya hua koi bhi user |
| POST | `/api/v1/account/notifications/read` | account: read | Login kiya hua koi bhi user |
| GET | `/api/v1/account/plan` | account: plan | Screen permission: myplan |
| POST | `/api/v1/account/plan` | Raises an invoice. The plan switches once payment is confirmed by the platform. | Role: OWNER |
| POST | `/api/v1/account/invoices/{id}/reference` | account: reference | Role: OWNER |

## public

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/public/pay/{token}` | The pay page: what is being paid and whether it went through. | Public (login nahi chahiye) |
| POST | `/api/v1/public/pay/{token}/dummy` | Test mode only: the pay page plays the bank. It sends the same signed webhook a real gateway would, so the whole automatic flow is exercised. | Public (login nahi chahiye) |
| POST | `/api/v1/public/webhooks/{provider}` | Platform webhook (plan payments). | Public (login nahi chahiye) |
| POST | `/api/v1/public/webhooks/{provider}/{tenantId}` | A shop's own webhook (customer payments). | Public (login nahi chahiye) |
| GET | `/api/v1/public/brand` | public: brand | Public (login nahi chahiye) |
| GET | `/api/v1/public/health` | public: health | Public (login nahi chahiye) |
| GET | `/api/v1/public/business-types` | public: types | Public (login nahi chahiye) |
| GET | `/api/v1/public/site` | public: site | Public (login nahi chahiye) |
| GET | `/api/v1/public/demo-logins` | Ready-made logins for trying the app; only when DEMO_LOGINS=true is set on the server. | Public (login nahi chahiye) |
| GET | `/api/v1/public/plans` | public: plans | Public (login nahi chahiye) |
| POST | `/api/v1/public/lead` | public: lead | Public (login nahi chahiye) |
| POST | `/api/v1/public/track/{token}/review` | The customer rates the delivery once; it counts for the driver and whoever billed. | Public (login nahi chahiye) |
| POST | `/api/v1/public/track/{token}/complaint` | A complaint from the tracking link reaches the shop's requests screen. | Public (login nahi chahiye) |
| GET | `/api/v1/public/track/{token}` | Anyone holding the unguessable link can follow one delivery. | Public (login nahi chahiye) |

## admin

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/admin/brands` | admin: List dekho (khoj, filter, page) | Role: SUPERADMIN, SUPPORT |
| POST | `/api/v1/admin/brands` | admin: Naya banao | Role: SUPERADMIN |
| PATCH | `/api/v1/admin/brands/{id}` | admin: Badlo | Role: SUPERADMIN |
| DELETE | `/api/v1/admin/brands/{id}` | admin: Hatao | Role: SUPERADMIN |
| POST | `/api/v1/admin/brands/{id}/verify` | admin: verify | Role: SUPERADMIN |
| PUT | `/api/v1/admin/shops/{id}/brand` | Puts a shop under a brand, or back on the platform's own brand (brandId null). | Role: SUPERADMIN |
| GET | `/api/v1/admin/own-db` | admin: List dekho (khoj, filter, page) | Role: SUPERADMIN, SUPPORT |
| PUT | `/api/v1/admin/own-db/{tenantId}` | admin: Save karo | Role: SUPERADMIN |
| POST | `/api/v1/admin/own-db/{tenantId}/test` | admin: test | Role: SUPERADMIN |
| POST | `/api/v1/admin/own-db/{tenantId}/migrate` | admin: migrate | Role: SUPERADMIN |
| POST | `/api/v1/admin/own-db/{tenantId}/move` | Copies the shop's data to its database, checks every table and switches the shop over. | Role: SUPERADMIN |
| POST | `/api/v1/admin/own-db/{tenantId}/return` | Brings the shop back to the platform database. Its own database is left as it is. | Role: SUPERADMIN |
| GET | `/api/v1/admin/stats` | admin: stats | Role: SUPERADMIN |
| GET | `/api/v1/admin/shops` | admin: shops | Role: SUPERADMIN, SUPPORT |
| POST | `/api/v1/admin/shops/bulk` | admin: bulk | Role: SUPERADMIN |
| PATCH | `/api/v1/admin/shops/{id}` | admin: shop | Role: SUPERADMIN |
| GET | `/api/v1/admin/usage` | Who uses KSM and who is stuck: bills in 30 days, last login, limits used. No bill for 7 days on a shop older than a week is tagged AT_RISK. | Role: SUPERADMIN, SUPPORT |
| GET | `/api/v1/admin/security` | Recent failed logins and locked accounts, for spotting attacks. | Role: SUPERADMIN |
| POST | `/api/v1/admin/users/{id}/unlock` | Unlock an account that was locked by wrong passwords. | Role: SUPERADMIN |
| GET | `/api/v1/admin/shops/{id}/peek` | Support sees a shop's summary only while its owner allows it (Settings > Support access). Every look is written to the shop's activity log and the owner is told. | Role: SUPERADMIN, SUPPORT |
| GET | `/api/v1/admin/invoices` | admin: invoices | Role: SUPERADMIN |
| POST | `/api/v1/admin/invoices/{id}/paid` | admin: paid | Role: SUPERADMIN |
| GET | `/api/v1/admin/platform` | Payment gateway, mail, SMS and branding for the whole platform (secrets never shown). | Role: SUPERADMIN |
| PUT | `/api/v1/admin/platform` | admin: save platform | Role: SUPERADMIN |
| GET | `/api/v1/admin/audit` | What the platform team changed outside shops: brands, platform settings. | Role: SUPERADMIN |
| GET | `/api/v1/admin/plans` | admin: plans | Role: SUPERADMIN |
| PATCH | `/api/v1/admin/plans/{id}` | admin: plan | Role: SUPERADMIN |
| POST | `/api/v1/admin/addons` | admin: addon | Role: SUPERADMIN |
| GET | `/api/v1/admin/leads` | Leads, each marked when the same mobile already has a lead or a shop. | Role: SUPERADMIN, SUPPORT |
| PATCH | `/api/v1/admin/leads/{id}` | admin: lead | Role: SUPERADMIN, SUPPORT |
| DELETE | `/api/v1/admin/leads/{id}` | admin: drop lead | Role: SUPERADMIN |
| POST | `/api/v1/admin/leads/bulk-delete` | admin: drop leads | Role: SUPERADMIN |
| GET | `/api/v1/admin/tickets` | admin: tickets | Role: SUPERADMIN, SUPPORT |
| POST | `/api/v1/admin/tickets/{id}/reply` | admin: reply | Role: SUPERADMIN, SUPPORT |
| GET | `/api/v1/admin/setup` | How far each shop has got, from first product to first bill. | Role: SUPERADMIN, SUPPORT |
| GET | `/api/v1/admin/site` | admin: site | Role: SUPERADMIN |
| PUT | `/api/v1/admin/site` | admin: save site | Role: SUPERADMIN |
| GET | `/api/v1/admin/types` | Built-in business types and the ones shop owners typed themselves. | Role: SUPERADMIN |
| GET | `/api/v1/admin/support` | admin: support | Role: SUPERADMIN |
| POST | `/api/v1/admin/support` | admin: add support | Role: SUPERADMIN |
| DELETE | `/api/v1/admin/support/{id}` | admin: drop support | Role: SUPERADMIN |
| POST | `/api/v1/admin/shops/{id}/password` | For an owner who forgot the password; signs out their other devices. | Role: SUPERADMIN |

## quotes

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/quotes` | quotes: List dekho (khoj, filter, page) | Screen permission: pos / bills |
| POST | `/api/v1/quotes` | quotes: Naya banao | Screen permission: pos / bills |
| GET | `/api/v1/quotes/{id}` | quotes: Ek record poora dekho | Screen permission: pos / bills |
| POST | `/api/v1/quotes/{id}/convert` | The customer agreed: the quote becomes a normal bill at the quoted prices. | Screen permission: pos / bills |

## staff

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/staff` | staff: List dekho (khoj, filter, page) | Screen permission: staff / salary / attendance |
| POST | `/api/v1/staff` | staff: Naya jodo | Screen permission: staff |
| PATCH | `/api/v1/staff/{id}` | staff: Badlo | Screen permission: staff |
| DELETE | `/api/v1/staff/{id}` | staff: Hatao | Screen permission: staff |
| POST | `/api/v1/staff/bulk-delete` | staff: remove many | Screen permission: staff |
| GET | `/api/v1/staff/roles` | staff: roles | Screen permission: roles / staff |
| PUT | `/api/v1/staff/roles` | Create a custom role or change what an existing role can open. | Screen permission: roles |
| DELETE | `/api/v1/staff/roles/{role}` | staff: drop role | Role: OWNER |
| GET | `/api/v1/staff/attendance` | staff: attendance | Screen permission: attendance / salary |
| POST | `/api/v1/staff/attendance` | staff: mark | Screen permission: attendance |
| GET | `/api/v1/staff/salary` | Salary = monthly pay less unpaid absences, less any advance. | Screen permission: salary |
| POST | `/api/v1/staff/salary/pay` | staff: pay salary | Screen permission: salary |
| POST | `/api/v1/staff/salary/advance` | staff: advance | Screen permission: salary |

## sales

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| POST | `/api/v1/sales/credit-otp` | Sends the customer a code to read out before a bill goes on their udhaar. | Screen permission: pos |
| GET | `/api/v1/sales` | sales: List dekho (khoj, filter, page) | Screen permission: bills / pos / returns / kitchen |
| POST | `/api/v1/sales` | sales: Naya banao | Screen permission: pos |
| GET | `/api/v1/sales/summary` | sales: Upar ke total / ginti | Screen permission: bills / pos / returns |
| GET | `/api/v1/sales/{id}` | sales: Ek record poora dekho | Screen permission: bills / pos / returns |
| POST | `/api/v1/sales/{id}/cancel` | Owner / manager cancel at once; anyone else's cancel waits for their approval. | Screen permission: bills / pos |
| POST | `/api/v1/sales/{id}/print` | Printing again marks the copy DUPLICATE. | Screen permission: bills / pos |
| POST | `/api/v1/sales/{id}/kitchen` | sales: kitchen | Screen permission: kitchen |
| POST | `/api/v1/sales/{id}/return` | sales: give back | Screen permission: returns |

## money

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/money/dues` | money: dues | Screen permission: customers / paisa / pos |
| GET | `/api/v1/money/khata/{partyId}` | money: khata | Screen permission: customers / suppliers / paisa |
| POST | `/api/v1/money/payments` | Collect from a customer or pay a supplier. | Screen permission: customers / suppliers / paisa / cash |
| GET | `/api/v1/money/payments` | money: payments | Screen permission: paisa / cash |
| GET | `/api/v1/money/cash` | money: cash | Screen permission: cash |
| POST | `/api/v1/money/cash/close` | money: close | Screen permission: cash |

## emi

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/emi` | emi: List dekho (khoj, filter, page) | Screen permission: emi |
| POST | `/api/v1/emi/installments/{id}/pay` | emi: pay | Screen permission: emi |

## inventory

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/inventory` | inventory: overview | Screen permission: stock / products / pos |
| GET | `/api/v1/inventory/reorder` | What to order: suggested = daily sale (last 30 days) x lead days + safety stock - current stock. Grouped by the supplier the item was last bought from. | Screen permission: purchase / stock |
| GET | `/api/v1/inventory/moves` | inventory: moves | Screen permission: stock / log |
| POST | `/api/v1/inventory/in` | Opening stock or direct stock-in without a purchase order. | Screen permission: stock |
| POST | `/api/v1/inventory/count` | Physical count: set the real quantity and record the difference. | Screen permission: count |
| POST | `/api/v1/inventory/damage` | inventory: damage | Screen permission: damage / expiry |
| GET | `/api/v1/inventory/expiry` | inventory: expiry | Screen permission: expiry |
| POST | `/api/v1/inventory/production` | Turn raw material into finished goods (mill, bakery, kitchen). | Screen permission: production |
| GET | `/api/v1/inventory/transfers` | inventory: transfers | Screen permission: transfer |
| POST | `/api/v1/inventory/transfers` | inventory: send | Screen permission: transfer |
| POST | `/api/v1/inventory/transfers/{id}/receive` | Counted on arrival; whatever did not arrive is written down as shortage for the owner. | Screen permission: transfer |
| GET | `/api/v1/inventory/purchases` | inventory: purchases | Screen permission: purchase / grn |
| POST | `/api/v1/inventory/purchases` | inventory: order | Screen permission: purchase |
| POST | `/api/v1/inventory/purchases/{id}/send` | Draft to supplier: only the owner or a manager sends an order out. | Screen permission: purchase |
| POST | `/api/v1/inventory/purchases/{id}/close` | A part-received order that will not be completed. | Screen permission: purchase |
| POST | `/api/v1/inventory/purchases/{id}/receive` | The one-step receive (older screens): a GRN that closes the order. | Screen permission: grn / purchase |
| POST | `/api/v1/inventory/purchases/{id}/cancel` | inventory: cancel | Screen permission: purchase |

## jobs

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/jobs` | jobs: List dekho (khoj, filter, page) | Screen permission: jobs |
| POST | `/api/v1/jobs` | jobs: Naya banao | Screen permission: jobs |
| GET | `/api/v1/jobs/technicians` | jobs: technicians | Screen permission: jobs / appoint |
| POST | `/api/v1/jobs/{id}/status` | jobs: status | Screen permission: jobs |
| POST | `/api/v1/jobs/{id}/parts` | jobs: add part | Screen permission: jobs |
| POST | `/api/v1/jobs/{id}/deliver` | Hand the item back: makes the service bill (parts + labour) and takes payment. | Screen permission: jobs |

## delivery

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/delivery` | Drivers only see their own trips, and never the customer's OTP. | Screen permission: delivery / tracking / pack |
| POST | `/api/v1/delivery` | delivery: Naya banao | Screen permission: delivery |
| GET | `/api/v1/delivery/drivers` | delivery: drivers | Screen permission: delivery |
| POST | `/api/v1/delivery/{id}/status` | delivery: status | Screen permission: delivery / tracking / pack |
| POST | `/api/v1/delivery/{id}/outcome` | Not everything went as planned: customer took part of the order, refused it, or was not home. Whatever comes back waits for the godown to count it; the bill is reduced at once. | Screen permission: delivery / tracking |
| POST | `/api/v1/delivery/{id}/accept` | The delivery boy takes the order. | Screen permission: tracking |
| POST | `/api/v1/delivery/{id}/decline` | The delivery boy cannot take it: it goes back to the shop to give to someone else. | Screen permission: tracking |
| POST | `/api/v1/delivery/{id}/auto-assign` | Give the order to the nearest free delivery boy (then driver) under the limits. | Screen permission: delivery |
| GET | `/api/v1/delivery/route` | The carrier's open orders in a sensible order: nearest first from where they are. | Screen permission: tracking |
| POST | `/api/v1/delivery/ping` | The driver's phone reports its position; nearby trips are marked automatically. | Screen permission: tracking |
| POST | `/api/v1/delivery/sos` | delivery: sos | Screen permission: tracking |
| POST | `/api/v1/delivery/vehicle-expense` | Fuel, repair and other vehicle spending, logged by the driver. | Screen permission: tracking / vehicles |
| GET | `/api/v1/delivery/vehicle-expense` | delivery: vehicle expenses | Screen permission: tracking / vehicles |
| POST | `/api/v1/delivery/{id}/deposit` | The delivery boy hands one order's COD in at the counter; a shortfall stays on their khata. | Screen permission: cash |
| GET | `/api/v1/delivery/cash` | What each delivery person holds: undeposited COD and their khata balance. | Screen permission: cash / delivery |
| POST | `/api/v1/delivery/settle` | End of day: all of one person's COD in one go, counted at the counter. | Screen permission: cash |
| GET | `/api/v1/delivery/khata/{userId}` | A delivery person's khata: COD taken, deposited, shortfalls. | Screen permission: cash / delivery / tracking |

## reports

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/reports/dashboard` | reports: Dashboard ke number | Screen permission: home |
| GET | `/api/v1/reports/profit` | reports: profit | Screen permission: reports |
| GET | `/api/v1/reports/gst` | Output tax by rate, after returns. A working summary, not a filed return. | Screen permission: gst |

## portal

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/portal` | portal: Upar ke total / ginti | Role: CUSTOMER, SUPPLIER |
| POST | `/api/v1/portal/order` | A customer order becomes a credit bill at list price, with delivery. | Role: CUSTOMER |
| POST | `/api/v1/portal/dispatch` | portal: dispatch | Role: SUPPLIER |

## requests

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/requests` | requests: List dekho (khoj, filter, page) | Screen permission: requests |
| GET | `/api/v1/requests/mine` | requests: mine | Role: CUSTOMER, SUPPLIER |
| POST | `/api/v1/requests/mine` | requests: Naya banao | Role: CUSTOMER, SUPPLIER |
| POST | `/api/v1/requests/{id}/decide` | requests: Haan / na ka faisla | Screen permission: requests |
| GET | `/api/v1/requests/pickups` | requests: pickups | Screen permission: tracking |
| POST | `/api/v1/requests/pickups/{id}` | requests: picked | Screen permission: tracking |

## r

| Method | Path | Kaam | Kaun use kar sakta hai |
| --- | --- | --- | --- |
| GET | `/api/v1/r/{resource}` | r: List dekho (khoj, filter, page) | Us resource ki screen permission |
| POST | `/api/v1/r/{resource}` | r: Naya jodo | Us resource ki screen permission |
| GET | `/api/v1/r/{resource}/summary` | r: Upar ke total / ginti | Us resource ki screen permission |
| POST | `/api/v1/r/{resource}/bulk-update` | r: Kai record ek saath badlo | Us resource ki screen permission |
| GET | `/api/v1/r/{resource}/{id}` | r: Ek record poora dekho | Us resource ki screen permission |
| PATCH | `/api/v1/r/{resource}/{id}` | r: Badlo | Us resource ki screen permission |
| DELETE | `/api/v1/r/{resource}/{id}` | r: destroy | Us resource ki screen permission |
| POST | `/api/v1/r/{resource}/import` | r: CSV se ek saath jodo | Us resource ki screen permission |
| POST | `/api/v1/r/{resource}/bulk-delete` | r: Kai record ek saath hatao | Us resource ki screen permission |
| POST | `/api/v1/r/{resource}/restore` | r: Hataya hua wapas lao | Us resource ki screen permission |
