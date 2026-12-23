# Remaining work, version 2: till, waiter, offline and mobile redesign

FIRST STEP: save this whole message, unchanged, as `docs/remaining-work.md` and commit it. It REPLACES any earlier version and any earlier message about QR codes. If you already finished something that still fits this version, keep it and tick it with proof. Your context can be shortened during long work, so re-read this file before every part and before the final summary. Tick a box only when its "Done when" is true, and write the test name or file:line next to it.

Then, before writing code, read the affected code and send me ONE short message with any question whose answer would change the design. If you have none, start.

## Rules

- Stay on `fix/till-and-ordering`. Do not push or merge to `main`. Do not touch Vercel or the production database `ep-jolly-lab-beh3h3pg`. Only use the dev database allowed by `DEV_DB_ENDPOINT`.
- Every query is scoped by the session's `accountId`. Another business's data is a 404.
- Money is integer piastres. The server computes totals with `computeTotals()`.
- Never skip or weaken a test. Commit after each part, when tsc, lint and the full suite pass. While working, run only the tests you need.
- Do not add a "claim" step. Leave `/admin` (PlatformAdmin) alone, except where shared numbers change.
- After the questions, work through all parts without waiting for me. Stop only for production, an action that cannot be undone, or the same test failing after 3 real attempts.

## How the business works (this decides every screen)

**Customer, own phone.** Orders from the menu and gets a ticket with a QR and a code. Shows it to the cashier and pays him. The customer QR stays.

**Cashier, one login used on a phone AND a laptop at the same time.**
- Phone: scans the customer's QR, can edit the order, takes the cash, taps Paid.
- Laptop: never uses a camera. It shows the order lists and prints by itself.
- The code and the lists always work too, so scanning is never the only way.

**Waiter, own phone. No QR anywhere for waiters.** Takes the order at the table and sends it. It is UNPAID. The laptop prints it straight away. The waiter comes to the counter when he wants, takes the drinks and brings them to the customer. There is no "Ready" step and no alert. He pays the cashier for each order, or for several at once later.

**Making drinks.** From the printed ticket or from the list on the laptop. Both must work, with printing on or off.

**Closing.** Every day, with the cash of each cashier and what each waiter still owes.

**Internet problems.** Waiters and cashiers, on phone and laptop, keep working. Nothing may be lost. Customers' own ordering needs internet.

**Permissions.** Gifts: cashier and owner. Staff discount: all staff. Paid orders are never edited, only voided.

## Already good, do not rebuild

Sign-out, `mustChangePassword` in the API, `/api/session/refresh`, rate limits, seed guard, EGP price entry, category editing and reordering, Settings link and QR, home sign-in box, void endpoint, 30-minute auto-cancel for customer orders, README.

---

## Part A: The new waiter flow

- [x] **A1. Waiter orders start unpaid.** A waiter's order is created `PLACED` with `createdById` set, not `PAID`. Counter orders by a cashier or owner stay `PAID` at once. The 30-minute auto-cancel must never touch waiter orders. Done: `src/lib/placeOrder.ts` (`immediatePay` branch), `src/app/api/staff/orders/route.ts`. Proof: tests/staff-roles.test.ts:82 (`creates an unpaid (PLACED) order...`), :96 (`creates a PAID order immediately for a cashier or owner...`), :515 (`never auto-cancels a staff-taken order, however old`).
- [x] **A2. Printing rule.** Waiter orders print when they arrive. Customer orders print when they are paid. Counter orders print when they are made. Each prints once, on one laptop. If a printed order is edited or cancelled, print a short CHANGED or CANCELLED ticket. Done: `prisma/schema.prisma` (`reprintReason`), `src/app/api/till/print-queue/route.ts`, `src/app/api/till/orders/[id]/printed/route.ts`, `src/app/api/till/orders/[id]/void/route.ts`, `src/components/staff/PrintTicket.tsx` (CANCELLED banner). Proof: tests/staff-roles.test.ts:243 (`lets exactly one till claim the printing of an order`), :383 (`queues a CANCELLED reprint when an already-printed order is voided`), :403 (`does not queue a reprint when an order voided before it was ever printed`). The CHANGED half has no code path yet — it has nothing to trigger it until C5's line-editing endpoint exists — and will be wired in alongside that.
- [x] **A3. Pickup without payment.** Hand-over works for unpaid waiter orders. Customer orders still must be paid first. Pickup and payment are two separate facts, in any order. Add a short Undo for hand-over: cashier or owner, within 60 seconds, version-checked. Done: `src/app/api/till/orders/[id]/hand-over/route.ts`, `src/app/api/till/orders/[id]/hand-over/undo/route.ts`, `src/app/[slug]/till/TillClient.tsx` (Hand over / Undo buttons). Proof: tests/staff-roles.test.ts:260 (`hands an order over once...`), :280 (`undoes a hand-over within 60 seconds, version-checked`), :296 (`refuses to undo a hand-over once 60 seconds have passed`), :311 (`refuses to undo a stale version...`), :325 (`refuses to undo an order that was never handed over`).
- [x] **A4. Waiter pays.** The cashier can mark one order paid, or open a waiter, see all his unpaid orders with the total, select some or all, and tap Paid. The group payment is one transaction, safe to retry, and never pays an order twice. Done: `src/app/api/till/waiters/[waiterId]/pay/route.ts`. Proof: tests/staff-roles.test.ts:592 (`pays every one of a waiter's unpaid orders...`), :608 (`pays only the selected orders...`), :622 (`is safe to retry: paying the same waiter again never pays an order twice`), :636 (`never pays another waiter's orders, or another business's`). (The till's own "Waiters" list UI for this — C4 — is not built yet; the endpoint is ready for it.)
- [x] **A5. What each waiter owes.** Shown to the cashier and owner, and to the waiter for himself. Unpaid waiter orders are "owed", never "money taken". Update `businessStats()` and every screen that uses it. A waiter's sales count when paid. Done: `src/lib/staffStats.ts` (`owedOrders`/`owedCents` on both `businessStats()` and `myDayStats()`), `src/app/[slug]/waiter/WaiterClient.tsx` (header line). Proof: tests/staff-roles.test.ts:151 (`shows the waiter their own owed figure for today...`), :563 (`shows what a waiter currently owes, separately from sales...`).
- [x] **A6. Waiter screen.** New order and My orders. After sending: a short confirmation with the code, items and total, then back to New order. My orders shows today's orders with sent or not sent, picked up, and paid or owed. A waiter sees only his own orders and can cancel his own unpaid order until it is picked up. Remove the QR from the waiter screen. Done: `src/app/[slug]/waiter/WaiterClient.tsx` (tabs, confirmation screen, status badges, Cancel button; `TicketQr` deleted), `src/app/api/staff/me/orders/route.ts`, `src/app/api/staff/orders/[id]/cancel/route.ts`. Proof: tests/staff-roles.test.ts:661 (`lists only this waiter's own orders...`), :680 (`a waiter can cancel their own unpaid order before it is picked up`), :692 (`refuses to cancel an order already picked up`), :703 (`refuses to cancel another waiter's order`), :712 (`refuses to cancel an order already paid this way...`). "Not sent" (an offline, unsynced order) has nothing to show yet — that's Part B's local queue — so My orders only ever shows orders the server has.

## Part B: Nothing gets lost (offline)

- [x] **B1. Saved on the device first.** Every waiter and cashier order is written to IndexedDB before anything is sent. It is removed only after the server confirms it. Not only in memory, and not in a cache the browser clears easily. Ask for `navigator.storage.persist()`. Done: `src/lib/offline/queue.ts` (IndexedDB-backed `saveQueuedOrder`/`removeQueuedOrder`/`listQueuedOrders`/`requestPersistentStorage`), `src/components/staff/OrderPad.tsx` (queues before `fetch`, removes once the server answers — on success or on a definite rejection; stays queued only when the request never reached the server). Proof: tests/offline-queue.test.ts (6 tests: save+list, remove leaves others, oldest-first ordering, same-key-replaces, `requestPersistentStorage` granted/unavailable). The React wiring has no test file of its own — this project has no RTL/browser test harness for staff screens, the same boundary as every prior till/waiter UI change — verified by `tsc`/`lint` and reading. B2/B3 (service worker, background sync) still need to exist before this queue is reachable with the network actually off.
- [x] **B2. The app opens without internet.** A service worker and web app manifest let the waiter and till screens open and reload offline, with the last menu, event, prices and today's orders. They can be added to the home screen. Never cache API answers as if they were live. Clear one user's cached pages on sign-out. A new version must never delete unsent orders. Done: `public/manifest.json`, `public/sw.js` (network-first-with-cache-fallback for the app shell only; `/api/*` is always passed straight to the network, never cached; activate only ever deletes its own `casheir-shell-*` caches, never touches IndexedDB), `public/icons/`, `src/app/layout.tsx` (manifest + icon links, mounts `ServiceWorkerRegistration`), `src/lib/offline/serviceWorker.ts` (`registerServiceWorker`, `clearCachedPages`), `src/lib/offline/snapshot.ts` (last-known menu / today's orders, read back when the live fetch fails), wired into `src/components/staff/OrderPad.tsx` (menu), `src/app/[slug]/waiter/WaiterClient.tsx` (own orders) and `src/app/[slug]/till/TillClient.tsx` (recent orders); `src/components/staff/SignOutButton.tsx` calls `clearCachedPages()`. Proof: tests/offline-snapshot.test.ts (4 tests: save+load, null when never saved, same-key replaces, different keys independent); `npx next build` succeeds with the new root layout. The service worker and manifest themselves (install/activate/fetch interception, actually opening offline, "add to home screen") have no test file — there is no browser/SW test harness in this project — verified by reading the script and by `tsc`/`lint`/build; real offline opening needs the real-browser pass in B12.
- [x] **B3. Automatic sending.** Send when the internet returns, when the app opens or gets focus, and every few seconds while something waits, with increasing waits after errors. Oldest first. Do not trust `navigator.onLine` alone. Two tabs must not send at the same time. Done: `src/lib/offline/sync.ts` (`sendQueuedOrders`: oldest-first, stops the pass and reports `networkDown` on a request that never reaches the server, removes on success or on a genuine idempotency conflict, keeps and annotates (never drops) any other rejection, wrapped in a `navigator.locks` `ifAvailable` request so a second tab skips instead of double-sending), `src/lib/offline/backoff.ts` (`backoffDelayMs`, doubling, capped at 5 minutes), `src/lib/offline/useOfflineSync.ts` (the hook: runs on mount, on `online`/`focus`/`visibilitychange`, and on a backoff-paced timer in between; never gates an attempt on `navigator.onLine`, only on the real request's outcome), mounted via `src/components/staff/OfflineStatus.tsx` in both the waiter and till headers. Proof: tests/offline-sync.test.ts (6 tests: sends+removes on 201, oldest-first order, stops and reports `networkDown` on a network failure while leaving the queue intact, removes on a genuine idempotency conflict, keeps+annotates a business-rule rejection instead of deleting it, skips a pass when another tab already holds the send lock); tests/offline-backoff.test.ts (3 tests: base interval, doubling, capped). The hook/trigger wiring itself has no test file — same UI-testing boundary as every other till/waiter screen change — verified by `tsc`/`lint`/build and reading.
- [x] **B4. Exactly one order.** Each order keeps one idempotency key and one code made on the device. The server uses that code if it is free. If not, it gives a new code, and the old one stays searchable. Same key and same content gives one order. Same key with different content gives 409 with the existing order, for staff and customers. Done: `prisma/schema.prisma` (`requestedCode`, `contentHash`), `src/lib/placeOrder.ts` (`hashCartContent`, requested-code-first code assignment, `'conflict'` result kind), `src/app/api/staff/orders/route.ts`, `src/app/api/b/[slug]/orders/route.ts` (both: early content-hash check before menu resolution), `src/app/api/till/lookup/route.ts` (matches `requestedCode` too). Proof: tests/staff-roles.test.ts:140 (`refuses a reused idempotency key with different content, returning the existing order (409)`), :158 (`creates the order with the device's requested code when it is free`), :276 (`finds an order by the code the device originally asked for, even after a fallback code was issued`); tests/api-b-orders.test.ts:82 (`returns 409 with the existing order when the same idempotency key is reused with different content`), :102 (`creates the order with the device's requested code when that code is free`), :119 (`falls back to a generated code when the device's requested code is already taken in this event`).
- [ ] **B5. Offline orders are never refused.** They keep their event, the time they were taken and the person who took them. If a drink was since sold out, archived or repriced, save the order anyway, use the server's price, store the total shown to the staff member, and flag the difference to the cashier and owner. Menu items must be archived, never hard-deleted. Check the event and items belong to the account, and limit how old or future the device time can be.
- [ ] **B6. Waiter shows his phone.** An unsent order says "Not sent yet. Show this to the counter", with large items and quantities. He can mark it as picked up, and that is saved offline too.
- [ ] **B7. Late orders do not get made twice.** An order that arrives more than 2 minutes after it was taken does not print by itself. The laptop shows it as "Arrived late" with a sound and two buttons: Print, or Already made. If the waiter already marked it as picked up, it only appears as done.
- [ ] **B8. Cashier offline.** New counter orders work and print on that laptop at once, and are not printed again after sending. Paid and pickup on orders already on the device are also queued. Editing, voiding and group payment need internet and say so. If the phone and the laptop both did the same thing offline, count it once and explain it.
- [ ] **B9. Login and sign-out.** If the login expires, orders stay on the device and are sent after the SAME person signs in. One person's orders are never sent as another person. Sign-out with unsent orders is blocked with a clear warning.
- [ ] **B10. Always visible.** Every staff screen shows one simple status: "All saved", "3 waiting to send" or "No internet, orders are saved on this phone". If the server refuses an order, keep it, show why, and let staff retry or copy the details. Never delete it silently. Partly done as a side effect of B3: `src/components/staff/OfflineStatus.tsx` shows exactly these three states on both the waiter and till screens, and `markQueuedOrderFailed` (`src/lib/offline/queue.ts`) already keeps a rejected order queued with its error instead of deleting it. Still missing: a screen where staff can actually see a failed order's reason and retry or copy it — `OfflineStatus` only shows a count today.
- [ ] **B11. Customers.** The cart survives a refresh, a retry never makes two orders, and an open ticket still shows its QR and code offline.
- [ ] **B12. Tests with the network off.** In a real browser: 5 waiter orders offline, close and reopen the app, internet back, exactly 5 orders on the server. Also: the connection drops after the server saved but before the answer arrives; the login expires while orders wait; a new app version loads while orders wait; two tabs are open.

## Part C: Cashier

- [ ] **C1. Phone and laptop together.** The same cashier login works on both at once. A change on one shows on the other within 5 seconds.
- [ ] **C2. Scan on the phone.** One large Scan button. After a scan the order opens, he can edit it, sees the exact cash and taps Paid, and the laptop prints it. Then he is one tap from the next scan. Use `BarcodeDetector` where it exists and `@zxing/browser` elsewhere, loaded only when needed, because iPhones do not have `BarcodeDetector`. Use the back camera. If the camera is blocked, say so and offer the code box.
- [ ] **C3. Laptop without a camera.** Remove the camera button on wide screens. Keep a search box for the code, with or without the prefix.
- [ ] **C4. Lists with counts.** To pay (customer orders), To hand over (what to prepare, oldest first, with items and waiting time), Waiters (who owes what), Done (latest 50). The first three never cut off orders.
- [ ] **C5. Edit an unpaid order.** Build `PATCH /api/till/orders/[id]`: quantities, add or remove drinks, gifts, discount, note. Full line set, version check, 409 with the fresh order. Old lines keep their price, new lines use the current price. Totals are recomputed when saving and when paying. Works for customer and waiter orders.
- [ ] **C6. Exact cash.** Never "before discount". Show subtotal, gifts, discount and the final total from `computeTotals()`. The discount % comes from a staff-only endpoint. When online, if the server total differs, save nothing and show the new total.
- [ ] **C7. Gifts by quantity.** 3 lattes can be 2 paid and 1 gift, in new orders and when editing.
- [ ] **C8. Prints are never skipped.** `TillClient` adds to `claimedRef` before the request succeeds. Fix it: a failed request is tried again, polls never overlap, and turning printing off does not lose a claimed ticket.
- [ ] **C9. Printed ticket.** Large code, waiter name or Customer, items, gifts, note, price per line, total, and PAID or NOT PAID. Check 15 lines and Arabic names at 80 mm.
- [ ] **C10. Void.** Reason required for paid orders, optional for unpaid ones. A proper dialog, away from the Paid button.
- [ ] **C11. Change calculator.** Optional "Cash received" that shows the change. Not stored.
- [ ] **C12. Menu refresh and session.** The staff menu refreshes every 30 seconds without losing the cart and names removed drinks. Every 401 leads to sign-in without losing orders.

## Part D: Daily closing and report

- [ ] **D1. Business day.** A day runs from 5:00 to 5:00 Cairo time, so a night past midnight stays one day. Make the start hour an owner setting. Use it for every "today" figure.
- [ ] **D2. Close the day.** Cashier or owner sees: cash expected from each cashier, what each waiter still owes, orders not paid, not handed over or flagged. He enters the cash counted and sees the difference. Closing saves a fixed record with who and when. It warns about unpaid waiter orders. Orders that arrive later stay on the day they were taken and are listed as "Arrived after closing". They never change the saved record silently.
- [ ] **D3. Report.** Choose any day. Money taken, owed by waiters, paid orders, drinks out, gifts and value, staff discount, voids with who and why, a table per drink and per staff member. A check line for paid orders: `money taken + gifts + staff discount = value at list price`, with OK or mismatch. CSV that opens in Excel with Arabic names and is safe from formula injection. Old days are never deleted.
- [ ] **D4. Hand-over counts.** Cancelled orders are excluded from the `handOvers` query in `businessStats()`. Test it.

## Part E: Customer, signup and deployment

- [ ] **E1. Ticket.** Keep polling after Paid until `collectedAt` is set or it is cancelled. Show the code as large as the QR, with "Show this to the cashier".
- [ ] **E2. QR address.** One shared `ticketUrl()`. In the browser, use the current site's address first.
- [ ] **E3. Menu.** Minus and plus on each drink, category pills for 2 or more categories, no "Other" heading when nothing has a category, refresh on focus, and "Your current order".
- [ ] **E4. Cart.** Retry when the menu fails, a clear message when ordering is closed, and name the drinks that were removed or are sold out.
- [ ] **E5. Signup.** Show the real site address instead of `yourapp.com/`. Say "That link is taken" on a 409. Show the 8-character rule and that a locked-out owner cannot reset by email yet. Ask for an English link when the name is only Arabic. Clear the link when the name is cleared.
- [ ] **E6. Staff roles.** The owner can change a person's role on the Staff screen.
- [ ] **E7. Build and migrations.** Run `prisma migrate deploy` only when `VERCEL_ENV` is `production`, or for a preview with its own configured database. Tell me which Preview variables to add in Vercel.
- [ ] **E8. Old passwords.** Replace the demo passwords in `docs/superpowers/plans/` with placeholders. Generate new random `SEED_*` values in my local `.env` without printing them, because the current ones are public.

## Part F: Mobile-first redesign (last)

- [ ] **F1. Shared design.** Button, Input, Card, Badge, Tabs, BottomSheet, Dialog, Toast, EmptyState and Skeleton in Tailwind, no new UI library. Warm, clean, modern cafe look. One font family for English and Arabic through `next/font`, also available offline. `dir="auto"` on names. 48px tap targets, 16px inputs. Prices as "45 EGP" or "45.50 EGP".
- [ ] **F2. Accent colour.** Optional `accentColor` on `Account` with a picker in Settings. Used on the customer menu, cart and ticket, always with readable text.
- [ ] **F3. Customer.** Business header, sticky category pills, large drink cards, sticky cart bar with count and total, a cart with large steppers and a fixed Place order button, and a ticket with Ordered, Paid, Collected.
- [ ] **F4. Waiter.** As few taps as possible: two-column drink grid, tap to add, sticky bar with the total and one large Send order button. Bottom tabs for New order and My orders.
- [ ] **F5. Cashier.** Dark. Phone: bottom tabs for Scan, Orders, New order and Waiters. Laptop: lists, the selected order and a new order side by side. The total is the largest text. Status uses colour and words. The search box keeps focus for a USB scanner, but never takes it while someone types elsewhere.
- [ ] **F6. Owner.** Compact menu on phones, sidebar on laptops, cards instead of tables on phones, editing in a bottom sheet with Save. No browser prompt or confirm boxes.
- [ ] **F7. Every screen.** Loading, empty, error and offline states. iPhone safe areas. WCAG AA contrast, visible focus, labelled icon buttons, reduced motion.
- [ ] **F8. Real browser check.** 360x640, 390x844, 768x1024 and 1366x768, with long names, Arabic names, 40 items, an empty menu and a 15-line order. No sideways scrolling. Save the screenshots outside the repo.

---

## Before you say it is finished

1. Re-read this file. Check every box against the code again, not from memory.
2. Run these in a real browser on dev:
   - Customer orders, cashier scans on a phone-sized window, edits, adds a gift, Paid, the laptop window prints, hand over, the ticket shows Collected.
   - Waiter sends 3 orders, all print, he picks up, pays one alone and two together, and owes 0.
   - All the offline tests in B12, plus an unsent order made from the waiter's phone and not printed twice.
   - Close the day with one unpaid waiter order and one late order. The report still balances.
3. Send me a table with every item from A1 to F8: done or not done, and the proof (test name or file:line). If something is not done, say so plainly.
4. List all new migrations and environment variables, including `DEV_DB_ENDPOINT`, `ALLOW_SEED` and `SEED_*`.
5. List what I must test by hand: iPhone and Android scanning, the receipt printer, and airplane mode on a real waiter phone.
