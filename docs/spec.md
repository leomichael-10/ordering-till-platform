# Ordering & Till Platform — Build Spec

*Dec 7, 2026 · Michael*

> Transcribed from `Ordering & Till Platform — Build Spec.pdf` (kept in this
> folder for reference) so it can be read alongside the implementation
> plans in `docs/superpowers/plans/`. Two decisions the original spec left
> open have been resolved — see **Resolved open questions** at the end.

## What we're building

A multi-tenant ordering and till platform. A business signs up, gets an
account, creates logins for its own staff, builds its own menu and runs its
own events. Choco is one account. Morabba3-9 is another. Neither can see
the other's menu, orders, staff or takings.

Inside one account the flow is the same as a single shop would have: a
customer orders on their own phone, gets a QR code, and shows it at the
counter; a cashier signed in under that account scans it, adjusts the order
if needed, takes the money and hands over the drinks. No customer
accounts — only staff sign in.

Four surfaces, one codebase:

1. **Customer app** at `/[slug]` — public, no login. Browse that business's
   menu, build a cart, place an order, hold the resulting QR ticket on
   screen.
2. **Till** at `/[slug]/till` — staff login. A live queue of placed orders,
   a camera scanner, an order detail screen where lines can be added,
   removed, made free or discounted, and a Charge button.
3. **Account admin** at `/[slug]/admin` — owner login. Menu, staff, events,
   settings and the sales report.
4. **Signup** at `/signup` — creates an account, its slug, and its first
   owner login.

The walkthrough, end to end: the owner signs up as Choco, picks the slug
`choco`, adds drinks and creates a cashier login for Omar → a customer
scans the table poster and lands on `/choco` → taps drinks into a cart →
*Place order* → the server writes the order under Choco's account as
`PLACED` and returns an opaque token → the customer lands on `/o/<token>`,
which renders their QR and polls for status → they walk to the counter →
Omar, signed in at `/choco/till`, taps *Scan*, the camera reads the QR, the
till opens that order → he edits it, marks gift lines, flips the staff
discount if it's an employee → *Charge*, takes cash → the order becomes
`PAID`, stamped with Omar's user id → the customer's ticket flips to
"Paid — collect your drinks" on its next poll.

The same code serves Morabba3-9 at `/morabba3-9` with its own menu, its own
staff and its own report, and a cashier signed in at one business cannot
open an order belonging to the other.

## Decisions already made

These are settled. Don't re-litigate them while building.

| Decision | Choice | Consequence for the build |
|---|---|---|
| Tenancy | Many businesses, each its own account | `accountId` on every tenant-owned row; every query scoped by it |
| Business URL | Path slug — `/choco`, `/morabba3-9` | One domain, no wildcard DNS; slug is reserved and immutable after creation |
| Roles | Owner and cashier | Owner does menu, staff, events, reports; cashier works the till only |
| Staff onboarding | Owner creates the login and sets a starting password | No email provider needed in v1 |
| Staff sign-in | Username and password, scoped to the account | `ahmed` can exist under both Choco and Morabba3-9 |
| Customer identity | None — no name, no phone, no account | The token in the QR *is* the identity |
| Order handoff | QR on the customer's phone | Till needs camera access over HTTPS; no scanner hardware |
| Payment | At the cashier only | No payment provider, no webhooks, no refunds in v1 |
| Gifts | A line is marked free; price goes to zero | A per-line boolean, not a voucher or a separate product |
| Staff discount | One flat percentage per order, set per account | Applied to non-gift lines only |

Three consequences worth stating plainly, because they shape the error
handling and the security model:

- **Tenant isolation is the first rule.** `accountId` comes from the signed
  session, never from the URL slug or a request body. The slug in the path
  is for routing and display; it is checked against the session, not
  trusted as authorization. Every Prisma query that touches `MenuItem`,
  `Event`, `Order` or `User` carries `where: { accountId }`.
- **A dead phone means a lost order.** With no customer name and no phone
  number, nothing links a person to their order except the token. The till
  must therefore let a cashier find a recent order by its short code and by
  time of placement, within their own account.
- **The token is a bearer credential.** Anyone holding it can see and
  cancel that order. That is acceptable for drinks at an event, and it is
  why the token must be unguessable rather than sequential.

## Stack and hosting

Next.js 15 App Router, TypeScript, Tailwind, Prisma against Neon Postgres,
deployed on Vercel. Server Actions for mutations where they fit; Route
Handlers for anything the till polls or scans.

**No realtime service.** WebSockets, Pusher and Supabase Realtime are all
overkill for one counter. The till polls `GET /api/till/orders?since=<rev>`
every 3 seconds and the customer ticket polls its own status every 5. At an
event with a few hundred orders that is a trivial query load, and polling
degrades gracefully on bad venue wifi where a dropped socket would need
reconnect logic.

**Money is integer piastres.** Every amount in the schema and the API is an
integer in the smallest currency unit — `priceCents`, `totalCents`. Floats
are never used for money; formatting to "45 EGP" happens only in the UI
layer. Percentage discounts round with `Math.round` at the order level, not
per line, so the lines always sum to the total.

**Timezone is Africa/Cairo.** Store UTC, render in Cairo time. The sales
report groups by event, not by calendar day, so a party running past
midnight stays one report.

**Environment variables:** `DATABASE_URL`, `SESSION_SECRET`,
`NEXT_PUBLIC_BASE_URL`, `INVITE_CODE` *(added — see Resolved open
questions)*. No PINs — staff credentials live in the `User` table, hashed
with argon2. `SESSION_SECRET` signs the JWT that carries `userId`,
`accountId` and `role`.

## Data model

Six tables. `Account` is the tenant root — every other row hangs off it,
directly or through its parent.

```prisma
model Account {
  id               String   @id @default(cuid())
  name             String   // "Choco"
  slug             String   @unique // "choco", used in every public URL
  currency         String   @default("EGP")
  staffDiscountPct Int      @default(30) // whole percent, 0-100
  createdAt        DateTime @default(now())

  users     User[]
  menuItems MenuItem[]
  events    Event[]
  orders    Order[]
}

enum Role {
  OWNER   // menu, staff, events, settings, reports, and the till
  CASHIER // the till only
}

model User {
  id                 String    @id @default(cuid())
  accountId          String
  username           String    // unique within the account, not globally
  passwordHash       String    // argon2id
  displayName        String    // shown on the till and in the report
  role               Role      @default(CASHIER)
  active             Boolean   @default(true) // deactivate instead of delete
  mustChangePassword Boolean   @default(true) // owner sets a starting password
  lastLoginAt        DateTime?
  createdAt          DateTime  @default(now())

  account         Account @relation(fields: [accountId], references: [id], onDelete: Cascade)
  claimedOrders   Order[] @relation("claimedBy")
  paidOrders      Order[] @relation("paidBy")
  cancelledOrders Order[] @relation("cancelledBy")

  @@unique([accountId, username])
  @@index([accountId, active])
}

model Event {
  id               String   @id @default(cuid())
  accountId        String
  name             String   // "Winter party, 12 Dec"
  orderingOpen     Boolean  @default(true) // closes the customer app, till stays usable
  staffDiscountPct Int      // copied from the account at creation, overridable
  isCurrent        Boolean  @default(false) // the one the public menu and till point at
  createdAt        DateTime @default(now())

  account Account @relation(fields: [accountId], references: [id], onDelete: Cascade)
  orders  Order[]

  @@index([accountId, isCurrent])
}

model MenuItem {
  id         String   @id @default(cuid())
  accountId  String   // the menu belongs to the business, not to one event
  name       String
  category   String?
  priceCents Int
  available  Boolean  @default(true)
  sortOrder  Int      @default(0)
  createdAt  DateTime @default(now())

  account Account     @relation(fields: [accountId], references: [id], onDelete: Cascade)
  lines   OrderLine[]

  @@index([accountId, available, sortOrder])
}

enum OrderStatus {
  PLACED
  CLAIMED
  PAID
  CANCELLED
}

model Order {
  id              String      @id @default(cuid())
  accountId       String
  eventId         String
  token           String      @unique // 22-char base64url, goes in the QR
  code            String      // CH-4821, typed fallback, unique per event
  status          OrderStatus @default(PLACED)
  version         Int         @default(0) // optimistic lock for cashier edits
  idempotencyKey  String      @unique
  staffDiscount   Boolean     @default(false)
  discountPct     Int         @default(0)
  subtotalCents   Int         @default(0)
  giftCents       Int         @default(0)
  discountCents   Int         @default(0)
  totalCents      Int         @default(0)
  note            String?
  claimedById     String?
  paidById        String?
  cancelledById   String?
  placedAt        DateTime    @default(now())
  claimedAt       DateTime?
  paidAt          DateTime?
  cancelledAt     DateTime?
  updatedAt       DateTime    @updatedAt

  account     Account     @relation(fields: [accountId], references: [id], onDelete: Cascade)
  event       Event       @relation(fields: [eventId], references: [id], onDelete: Cascade)
  claimedBy   User?       @relation("claimedBy", fields: [claimedById], references: [id], onDelete: SetNull)
  paidBy      User?       @relation("paidBy", fields: [paidById], references: [id], onDelete: SetNull)
  cancelledBy User?       @relation("cancelledBy", fields: [cancelledById], references: [id], onDelete: SetNull)
  lines       OrderLine[]

  @@unique([eventId, code])
  @@index([accountId, eventId, status, placedAt])
  @@index([accountId, updatedAt]) // the till's polling cursor
}

model OrderLine {
  id             String  @id @default(cuid())
  orderId        String
  menuItemId     String?
  nameSnapshot   String
  unitPriceCents Int
  qty            Int
  isGift         Boolean @default(false)
  addedByCashier Boolean @default(false)

  order Order     @relation(fields: [orderId], references: [id], onDelete: Cascade)
  item  MenuItem? @relation(fields: [menuItemId], references: [id], onDelete: SetNull)

  @@index([orderId])
}
```

Five choices that matter and should not be simplified away:

- **`accountId` is denormalised onto `Order`.** It could be reached through
  `Event`, but carrying it directly means every till and report query
  filters on one indexed column, and a missing filter is easy to spot in
  review.
- **`username` is unique per account, not globally.**
  `@@unique([accountId, username])`. Two businesses can both have a cashier
  called `ahmed`, which is why sign-in happens at `/[slug]/staff` and
  resolves the account from the slug before looking the user up.
- **Users are deactivated, never deleted.** `active: false` blocks login
  and hides them from the staff list, but `paidById` on past orders still
  resolves to a name in the report.
- **The menu belongs to the account, the orders belong to an event.** A
  business keeps one menu across events; each event gets its own queue,
  its own report and its own short-code sequence.
- **`nameSnapshot` and `unitPriceCents` live on the line.** The report
  stays correct after a drink is renamed, repriced or deleted. Never join
  to `MenuItem` to render a past order.

## Order lifecycle

The customer app can only create an order and cancel its own; every
forward move is the till's.

| From | To | Who | Guard | Effect |
|---|---|---|---|---|
| — | PLACED | Customer | Cart not empty, `orderingOpen` true, all items available | Writes order + lines with price snapshots, mints token and code |
| PLACED | CLAIMED | Cashier | Scan or code lookup succeeds | Stamps `claimedAt`; order appears on that till |
| CLAIMED | PLACED | Cashier | Always | Clears `claimedAt`, returns it to the queue |
| CLAIMED | PAID | Cashier | Totals recomputed server-side, version matches | Stamps `paidAt`, freezes the order against further edits |
| PLACED | CANCELLED | Customer or cashier | Not yet PAID | Stamps `cancelledAt` |
| CLAIMED | CANCELLED | Cashier | Not yet PAID | Stamps `cancelledAt` |

Three guarantees the implementation must hold:

- **Totals are never trusted from the client.** Both at placement and at
  payment, the server recomputes `subtotalCents`, `giftCents`,
  `discountCents` and `totalCents` from the lines it has in the database,
  and writes those. A total posted by the browser is ignored.
- **`PAID` is terminal.** No endpoint edits lines, gifts or discounts on a
  paid order. A mistake after payment is handled by cancelling and
  re-ringing, which keeps an honest audit trail.
- **Editing requires the current version.** Every till mutation sends
  `version`; the server compares, increments on success, and returns `409`
  with the fresh order on mismatch so the UI can re-render rather than
  silently overwrite.

## The QR code

**What goes in it:** the full ticket URL, `https://<base>/o/<token>`. Not
the bare token, and not JSON. Encoding the URL means a customer whose own
camera app reads the code lands on their ticket page, and the till's
scanner simply extracts the last path segment. Roughly 50 characters,
which fits comfortably in a QR at error-correction level M.

**Token generation:** `crypto.randomBytes(16).toString('base64url')` — 22
characters, unguessable. Never a sequential id, never a hash of the order
number. The token is the only thing standing between a stranger and
someone else's order.

**Short code:** a two-letter account prefix plus a 4-character Crockford
base32 string, rendered as `CH-4K7P` for Choco and `M9-7TQX` for
Morabba3-9. The prefix is set at signup, defaulting to the first two
letters of the slug, and the suffix is unique within the event. Shown
under the QR in large type, this is the fallback for a cracked screen, a
dead battery or a camera that will not focus. Exclude vowels so the codes
cannot spell anything, and exclude `I`, `L`, `O` and `U` so they cannot be
misread.

**Rendering:** generate the QR client-side with the `qrcode` npm package
into a canvas on `/o/[token]`. Render it large — at least 240 CSS pixels
square — on a white card even in dark mode, because a dark-on-dark QR will
not scan. Request wake lock on that page if the browser supports it, so
the screen does not sleep in the queue.

**Scanning on the till:** use the native `BarcodeDetector` API where
available (Chrome on Android, which is what most event tills will be), and
fall back to `@zxing/browser` elsewhere, including iOS Safari. Both need
`getUserMedia`, which needs HTTPS — fine on Vercel, but it means local
testing needs `localhost` or a tunnel, not a LAN IP.

The scan flow should be forgiving. On a successful read, stop the camera
immediately so it does not fire twice, then look the order up. Handle
these four results distinctly rather than showing one generic error:

1. **Unknown token** — "Not a Choco order." Keep the camera open to try
   again.
2. **Already paid** — show the order read-only with a clear
   `Paid at 21:14` banner. This is the double-scan case and it must never
   be chargeable twice.
3. **Cancelled** — show it read-only, with a button to start a fresh order
   from the same lines.
4. **Valid and unpaid** — claim it and open the detail screen.

Also give the till a manual *Enter code* field next to the scan button. It
matches on the short code case-insensitively, within the signed-in account
only, and tolerates the customer reading it out without the prefix.

## API routes

Public routes resolve the account from the `[slug]` in the path. Staff
routes resolve it from the session and ignore any account identifier in
the request. Owner routes additionally require `role: OWNER`. Every staff
mutation takes `version` and returns `409` with the current order on
mismatch.

| Method | Path | Body | Returns | Auth |
|---|---|---|---|---|
| POST | `/api/signup` | `{ businessName, slug, username, password, inviteCode }` | Creates account + owner, signs in | Public *(invite-gated — see below)* |
| GET | `/api/b/[slug]/menu` | — | Available items by category, currency, `orderingOpen` | Public |
| POST | `/api/b/[slug]/orders` | `{ idempotencyKey, lines: [{ menuItemId, qty }] }` | `{ token, code, totalCents }` | Public |
| GET | `/api/orders/[token]` | — | Order with lines, status, totals, business name | Public, token-scoped |
| POST | `/api/orders/[token]/cancel` | — | Updated order | Public, token-scoped |
| POST | `/api/b/[slug]/session` | `{ username, password }` | Sets cookie with `userId`, `accountId`, `role` | Public |
| DELETE | `/api/session` | — | Clears cookie | Staff |
| POST | `/api/me/password` | `{ currentPassword, newPassword }` | Clears `mustChangePassword` | Staff |
| GET | `/api/till/orders` | query: `status`, `since` | Orders in the current event changed since the cursor | Staff |
| GET | `/api/till/lookup` | query: `token` or `code` | The matching order in this account, or `404` | Staff |
| POST | `/api/till/orders/[id]/claim` | `{ version }` | Updated order, stamped `claimedById` | Staff |
| PATCH | `/api/till/orders/[id]` | `{ version, lines, staffDiscount, note }` | Recomputed order | Staff |
| POST | `/api/till/orders/[id]/pay` | `{ version }` | Paid order, stamped `paidById` | Staff |
| POST | `/api/till/orders/[id]/cancel` | `{ version, reason? }` | Cancelled order, stamped `cancelledById` | Staff |
| GET | `/api/admin/staff` | — | Users in this account | Owner |
| POST | `/api/admin/staff` | `{ username, displayName, role, password }` | Created user | Owner |
| PATCH | `/api/admin/staff/[id]` | Any of `displayName`, `role`, `active`, `password` | Updated user | Owner |
| GET | `/api/admin/menu` | — | All items including unavailable | Owner |
| POST | `/api/admin/menu` | `{ name, category, priceCents }` | Created item | Owner |
| PATCH | `/api/admin/menu/[id]` | Any of `name`, `category`, `priceCents`, `available`, `sortOrder` | Updated item | Owner |
| DELETE | `/api/admin/menu/[id]` | — | `204`; soft-delete if it appears on any order | Owner |
| GET | `/api/admin/events` | — | Events in this account | Owner |
| POST | `/api/admin/events` | `{ name }` | New event, becomes current | Owner |
| PATCH | `/api/admin/events/[id]` | `{ orderingOpen?, staffDiscountPct?, isCurrent? }` | Updated event | Owner |
| PATCH | `/api/admin/account` | `{ name?, currency?, staffDiscountPct? }` | Updated account | Owner |
| GET | `/api/admin/report` | query: `eventId` | Totals, per-drink and per-cashier breakdown | Owner |
| GET | `/api/admin/report.csv` | query: `eventId` | CSV download | Owner |

**Write the tenant filter once.** A single helper — `requireStaff()`
returning `{ userId, accountId, role }` from the cookie, and
`requireOwner()` wrapping it — is the only way a route handler learns
which account it is in. No handler should read `params.slug` for
authorization; the slug is compared against `session.accountId` and a
mismatch is a `404`, not a `403`, so the existence of another business is
not confirmed.

The `PATCH /api/till/orders/[id]` body carries the full intended line set,
not a diff — `lines: [{ menuItemId, qty, isGift }]`. The server verifies
every `menuItemId` belongs to the session's account, diffs against what it
has, keeps the original snapshot price for lines that already existed, and
takes the current menu price for lines the cashier has just added.

Rate-limit by IP: ten per minute on `POST /api/b/[slug]/orders`, five per
minute on `POST /api/b/[slug]/session`, and three per hour on
`POST /api/signup`.

## Screens

Nine routes. Everything is thumb-first: the customer is standing, often
one-handed, and the cashier is working fast under a queue.

- **`/signup`** — Create a business. Business name, desired slug with live
  availability checking, owner username, password, and an **invite code**
  field *(see Resolved open questions)*. On submit it creates the account,
  the owner user and a first event called "First event", then drops
  straight into the admin menu screen with an empty menu and a prompt to
  add the first drink.
- **`/[slug]`** — Customer menu. The business name as the header, category
  pills, drink cards with name and price. Tap adds one and bumps a
  floating cart bar showing item count and total. Sold-out items render
  dimmed and untappable rather than hidden, so people stop asking for them.
  An unknown slug is a plain `404`. If `orderingOpen` is false on the
  current event, the menu is replaced by a closed notice.
- **`/[slug]/cart`** — Review. Lines with quantity steppers, the total,
  and one primary *Place order* button. No fields to fill in. The button
  disables itself on tap and shows a spinner; the request carries the
  idempotency key.
- **`/o/[token]`** — The ticket. The screen the customer holds up, and the
  one route with no slug in it, since the token alone identifies the
  order. Shows the business name, the QR large and on white, the short
  code under it in big type, the lines, the total and a status strip.
  Polls every 5 seconds: "Show this at the counter" → "Cashier has your
  order" → "Paid — collect your drinks". A *Cancel order* link at the
  bottom, disabled once claimed.
- **`/[slug]/staff`** — Sign in. Username and password, with the business
  name shown above the form so a cashier can see they are signing in to
  the right place. On success, owners land on the admin screen and
  cashiers on the till queue. If `mustChangePassword` is set, they are
  sent to a change-password screen first and cannot skip it.
- **`/[slug]/till/queue`** — The queue. Default screen for a cashier. A
  large *Scan* button fixed at the bottom; above it, `PLACED` orders for
  the current event, newest first, each a card with short code, item
  count, total and how long ago it was placed. Age matters: an order
  sitting 10 minutes usually means a customer who wandered off. Tapping a
  card opens it without scanning — that is the dead-phone path. The
  signed-in cashier's name sits in the header with a sign-out link.
- **`/[slug]/till/order/[id]`** — The order. The working screen. Lines
  with steppers and a `GIFT` toggle each, an *Add drink* sheet that opens
  the menu, a *Staff − 30%* toggle reading the event's percentage, a note
  field, and the total in the largest type on the screen. A full-width
  *Charge* button at the bottom; *Void* behind a confirm, in the header,
  never adjacent to Charge. After charging, a confirmation with the total
  and a *Next customer* button back to the scanner.
- **`/[slug]/admin`** — Owner home. Four tabs. **Menu**: add drinks,
  inline-edit price and name, drag to reorder, availability switch, delete
  behind a confirm. **Staff**: the user list with role and last login,
  *Add cashier* (username, display name, starting password), and per-row
  actions to reset a password or deactivate. **Events**: the event list,
  *New event* which becomes current, and the *Close ordering* switch for
  the end of the night. **Settings**: business name, currency, staff
  discount percentage, and the code prefix.
- **`/[slug]/admin/report`** — The report. Per event: money taken, orders,
  drinks out, gifts given and their retail value, staff discount given, a
  per-drink table, a per-cashier table now that orders are stamped with a
  user, the reconciliation line, and CSV export.

On theming: the platform ships one clean neutral look rather than Choco's
palette, since it now serves more than one business. Give `Account` an
optional `accentColor` later if businesses ask for it — the customer menu
and ticket are the only screens where it would show. The till should be
dark whatever the brand; a bright screen at a dim event is unpleasant to
work behind for four hours.

## Accounts and access

Three things to get right: how a session is established, what each role
may do, and how one business is kept out of another's data.

**Sign-in.** `POST /api/b/[slug]/session` resolves the account from the
slug, finds the user by `[accountId, username]`, checks `active`, verifies
the password with `argon2.verify`, and on success sets an httpOnly, secure,
`SameSite=Lax` cookie holding a JWT signed with `SESSION_SECRET` and
carrying `userId`, `accountId`, `role` and a 16-hour expiry — long enough
to cover an event without a mid-shift re-login. A wrong username and a
wrong password return the same message, and the response is deliberately
not faster for an unknown username.

**Passwords.** Argon2id, minimum 8 characters, no composition rules. The
owner sets a starting password when creating a cashier and
`mustChangePassword` is true, so the cashier sets their own on first
sign-in. An owner resetting a password sets a new starting one and flips
the flag back on. No reset-by-email in v1 — the owner is the recovery path
for staff, and for an owner who locks themselves out, recovery is manual
until email is wired up. Say so on the signup screen rather than letting
someone discover it.

**Roles.**

| Capability | Owner | Cashier |
|---|---|---|
| Work the till: scan, edit, charge, void | Yes | Yes |
| Add, edit and delete menu items | Yes | No |
| Create and deactivate staff | Yes | No |
| Create events, close ordering | Yes | No |
| See the sales report and takings | Yes | No |
| Change account settings and discount rate | Yes | No |

An account always keeps at least one active owner: deactivating or
demoting the last one is refused with a clear message.

**Isolation.** Middleware guards `/[slug]/till/*` and `/[slug]/admin/*`,
redirecting to `/[slug]/staff` on a missing or expired token. Two checks
run on every staff request: the session's `accountId` must match the
account the slug resolves to, and the user must still be `active` — read
it from the database rather than trusting the token, so deactivating a
cashier mid-shift takes effect on their next request rather than in 16
hours. Every query carries `where: { accountId }`. A resource belonging to
another account returns `404`, never `403`.

Because orders now carry `claimedById`, `paidById` and `cancelledById`,
the audit trail finally answers who did what, which is what makes cash
reconciliation across a shift possible and is worth the extra tables over
the shared-PIN approach.

## Edge cases

These are the ones that actually bite. Each needs a deliberate behaviour,
not a thrown error.

| Situation | Required behaviour |
|---|---|
| Cashier scans a QR belonging to another business | Lookup is account-scoped, so it returns `404`. Show "Not an order for this business" — never reveal that it exists elsewhere. |
| Owner deactivates a cashier mid-shift | `active` is read from the database on every staff request, so the next action fails and redirects to sign-in. Any order they had claimed stays `CLAIMED` and is visible to the others. |
| Two businesses want the same slug | `slug` is unique; signup checks availability live and rejects on submit as well. Reserved words — `api`, `signup`, `o`, `admin`, `till`, `staff`, `_next` — are blocked. |
| Last owner deactivated or demoted | Refused with a clear message. An account must always keep one active owner. |
| Same username in two businesses | Allowed by design. Sign-in is per slug, so there is no ambiguity. |
| Customer's phone dies before the counter | Cashier opens the order from the queue by short code, item list and time. This is why the queue is browsable, not scan-only. |
| Same QR scanned twice | Second scan opens the order read-only with a `Paid` banner. Charging twice must be impossible at the API, not just hidden in the UI. |
| Customer double-taps Place order | The `idempotencyKey` unique constraint returns the existing order instead of creating a second. |
| Drink deleted while it sits in a cart | Order creation validates every item is still available and belongs to the account, and returns `409` naming the dropped item. |
| Price changed after the order was placed | The order keeps its snapshot price. Only lines the cashier adds at the counter take the new price. |
| Venue wifi drops on the till | Polling fails silently; show a persistent "Offline — reconnecting" strip. Retry the current Charge, and never let the cashier think a charge landed when it did not. |
| Venue wifi drops on the customer's phone | The ticket page is static once loaded, so the QR still renders and still scans. Only the status strip goes stale. |
| Two cashiers open the same order | The second mutation fails the version check, gets `409`, and re-renders with a "Another till just changed this order" toast. |
| Cashier charges the wrong amount | Void and re-ring. No edits after `PAID`; the cancelled order stays in the report as a void, stamped with who voided it. |
| Owner starts a new event mid-service | The new event becomes current and the queue empties. Orders from the previous event stay payable through direct lookup, and the report still shows them under that event. |
| Camera permission denied | Detect, explain in one line, and fall back to the code field rather than leaving a black rectangle. |
| **PLACED order never collected** *(resolved below)* | Auto-cancelled after 30 minutes. |

The report must also reconcile, per event. Money taken should equal the
sum of `totalCents` over `PAID` orders, and gifts plus staff discount plus
money taken should equal what the drinks would have cost at list price.
Build that check into the report screen as a visible reconciliation
line — at 2am with a cash box in front of you, a number that proves itself
is worth a great deal.

## Build order

Eight phases. Each one ends somewhere testable, so work can stop and
resume without a half-built feature in the tree.

1. **Foundation.** Next.js app, Tailwind, the Prisma schema above,
   migration against Neon, and a seed script that creates two
   accounts — Choco and Morabba3-9 — each with an owner, a cashier, six
   drinks and a current event. Seeding two tenants from day one is what
   makes isolation bugs visible. Done when `prisma studio` shows both.
2. **Accounts and auth.** `/signup`, `/[slug]/staff`, the session cookie,
   `requireStaff()` and `requireOwner()`, the middleware, the
   change-password screen. Done when a Choco cashier can sign in and a
   request carrying Choco's cookie gets `404` on Morabba3-9's resources.
3. **Owner admin.** Menu CRUD, staff CRUD, events, account settings — all
   account-scoped. Done when each seeded owner can build their own menu
   and neither sees the other's.
4. **Customer ordering.** `/api/b/[slug]/menu`, `/[slug]`, `/[slug]/cart`,
   order creation with idempotency and server-side totals. Done when
   placing an order under each slug writes correct rows under the right
   account.
5. **The ticket.** `/o/[token]`, QR rendering, short code with the account
   prefix, status polling, customer cancel. Done when a phone shows a
   scannable code.
6. **Till core.** `/[slug]/till/queue` with polling, order detail
   read-only, claim. Done when an order placed on a phone appears on that
   business's till within 3 seconds and on no other.
7. **Till editing and payment.** Line steppers, gift toggle, add-drink
   sheet, staff discount, note, version checks, charge, void, user
   stamping. Done when the full happy path runs end to end on two devices.
8. **Scanning and report.** `BarcodeDetector` with the ZXing fallback, the
   four scan outcomes, manual code entry, camera permission handling; then
   the report with its per-drink and per-cashier tables, reconciliation
   line and CSV export. Done when the numbers tie out against a set of
   test orders in both seeded accounts.

Three things to insist on while building. Write the totals calculation as
one pure function — `computeTotals(lines, staffDiscount, pct)` — used by
order creation, the till edit path and the report, with unit tests
covering gifts, the discount, rounding and the empty order. Write at least
one integration test per phase that signs in as Choco and asserts a `404`
against Morabba3-9's data, because a tenancy leak is the one bug here that
is genuinely serious. And test the scanner on the actual device you will
use at the event, early in phase 8 and not on the night; camera APIs
differ enough between Android Chrome, iOS Safari and in-app browsers that
this is where a last-minute surprise would come from.

Before an event: the owner seeds the real menu, runs twenty test orders
through the whole flow, checks the reconciliation line, then starts a
fresh event, which empties the queue and leaves the menu in place.

## Out of scope for v1

Left out on purpose. Each line says what to leave behind so adding it
later is not a rewrite.

- **Billing and plans.** No subscription, no limits, no payment for the
  platform itself. Leave the hook: `Account` can gain `plan` and
  `trialEndsAt` without touching anything else.
- **Password reset by email.** The owner is the recovery path for staff; a
  locked-out owner is a manual fix. Add an email provider and a
  `PasswordResetToken` table when this starts costing you time.
- **Online payment by the customer.** Leave the hook: a `paymentMethod`
  enum on `Order` defaulting to `CASH`, and keep the pay endpoint a single
  call that flips status, so a Paymob or Fawry confirmation can call the
  same path.
- **Custom domains and subdomains.** The slug is in the path. Moving to
  `choco.yourapp.com` later is a routing change, not a data change, which
  is why the slug is unique and immutable.
- **Per-event menus.** The menu belongs to the account. If a business
  wants a different list per event, add a nullable `eventId` on
  `MenuItem` rather than duplicating the table.
- **Stock and inventory.** `available` is a manual switch, not a count.
  Counts belong on `MenuItem` with a decrement inside the order
  transaction, which is why order creation should already be one Prisma
  transaction.
- **More roles.** Owner and cashier only. A manager role fits the existing
  enum without a migration if it comes up. *(Overtaken — see Resolved open
  questions #3: a WAITER role was added after Phase 5.)*
- **Printed receipts.** The ticket URL is the receipt. A thermal printer
  needs an ESC/POS bridge on a local machine, which does not fit a Vercel
  deployment. *(Overtaken — see Resolved open questions #6: the till prints
  via the browser instead.)*
- **Kitchen or barista display.** If drinks start taking real time to
  make, a `/[slug]/till/prep` screen reading the same `PAID` orders is a
  small addition; the status enum would gain `READY`.

## Resolved open questions

The original spec left two questions open. Both are now decided:

1. **Does an order placed but never collected expire?** Yes — a `PLACED`
   order is auto-cancelled once it has been sitting for **30 minutes**.
   This keeps the till queue from growing all night without a human
   having to clean it up. Implementation lands in Phase 6/7 (till core /
   till editing): either a lazy check on every queue read ("if this
   `PLACED` order is older than 30 minutes, cancel it before returning
   the list") or a scheduled sweep; the lazy-check approach needs no
   extra infrastructure and is the default unless a later plan finds a
   reason to prefer a cron sweep.
2. **Is `/signup` open or gated?** Gated. A single `INVITE_CODE`
   environment variable is checked by `POST /api/signup`; a request
   without a matching code is rejected. This matches "only you and a few
   businesses you know" for now. Lands in Phase 2 (accounts and auth).

What follows was decided after Phase 5, outside this spec's original
build order, while adding a waiter role and a basic till. The till/waiter
bug-fix pass that followed settled the rest of these and finished what
the basic version only started.

3. **A third role was added: WAITER.** `Role = OWNER | CASHIER | WAITER`.
   A waiter takes an order and the cash at the table (`POST
   /api/staff/orders`, shared with the cashier's counter orders) and
   shows the customer the QR to photograph; the order is created `PAID`
   straight away, same as a counter order. `TILL_ROLES = [OWNER, CASHIER]`
   still gates `/[slug]/till` and its API routes; `ORDER_TAKING_ROLES =
   [OWNER, CASHIER, WAITER]` gates order creation. An owner can also use
   the waiter screen.
4. **Gifts** are cashier and owner only, never a waiter: `OrderLine.isGift`
   is honored server-side only for those two roles (forced `false`
   otherwise, including for a customer's own order), excluded from the
   discount base and the total, and shown to the till as `giftCents`.
5. **Voiding a paid order.** A waiter/cashier/counter order is created
   `PAID` and is never edited — a mistake is voided and rung up again.
   `POST /api/till/orders/[id]/void` (cashier or owner, version-checked)
   turns any non-`CANCELLED` order `CANCELLED`, stamped with who, when
   and a required reason (`cancelReason`). Once the customer has
   collected the order (`collectedAt` set), only the owner can still void
   it. The 30-minute auto-cancel above is the one case with no staff
   member and no reason: `cancelledById` and `cancelReason` stay null.
6. **Printed receipts, revisited.** Rather than the ticket URL alone, the
   till also prints a physical receipt for the bar: `window.print()` from
   a hidden print-only node, meant for Chrome started with
   `--kiosk-printing` so it goes straight to the receipt printer with no
   dialog. This still needs a local machine at the counter; it is not a
   server-side PDF, so it fits a Vercel deployment the same way the rest
   of the till does.
7. **The owner's own sales report.** `/[slug]/admin/report` (new, owner
   only) answers "how did today/this event go?" for the business's own
   owner — today (Cairo) or the current event, total sales and paid
   orders, what is still waiting for hand-over, and a per-staff
   breakdown. The cross-business `/admin` login (Michael's own, across
   every linked business) already had this; the owner signed in at
   `/[slug]/staff` had no equivalent screen at all until this was added.
8. **The PLACED → CLAIMED transition was never built.** The schema has
   `claimedById`/`claimedAt` and `CLAIMED` in `OrderStatus`, and the pay
   route's and till UI's status checks still allow for it, but no code
   anywhere sets an order to `CLAIMED` — there is no claim endpoint. This
   is dead code today, left in place rather than guessed at; a till scan
   or lookup goes straight from `PLACED` to `PAID` or `CANCELLED`.
