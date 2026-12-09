# Phase 5 — The Ticket — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a customer who just placed an order a ticket page at `/o/[token]` that shows a scannable QR, the short code, the order's lines and total, a status strip that advances as the till processes the order, and a working cancel link — all reachable by the token alone, with no slug and no session anywhere in the path.

**Architecture:** Two new Route Handlers (`GET /api/orders/[token]`, `POST /api/orders/[token]/cancel`) that resolve everything from the unique `token` column — no `accountId`, no cookie, no slug. A server component at `/o/[token]/page.tsx` does one cheap existence check and defers all data-fetching to a client component, following the split Phase 3 and 4 already established. The client component polls the GET route every 5 seconds and renders a client-side QR into a canvas with the `qrcode` npm package.

**Tech Stack:** Next.js 15 Route Handlers, Prisma, the `qrcode` npm package (new dependency — the spec names it explicitly, not a choice this plan makes).

**Spec:** `docs/spec.md`

## Global Constraints

- Money stays integer piastres; this phase only displays totals already computed in Phase 4, never recomputes them.
- Line prices are snapshots (`OrderLine.nameSnapshot`/`unitPriceCents`); this phase only reads them.
- `PAID` is terminal — no route in this phase may change a `PAID` order's status, including cancel.
- The token (`crypto.randomBytes(16).toString('base64url')`, 22 chars, minted in Phase 4) is the *sole* scoping key for both of this phase's routes. Neither route's path, query, or body carries a slug, a session cookie, or an account id — the token alone is the credential, per spec ("The token is a bearer credential... it is why the token must be unguessable rather than sequential").
- The QR encodes the full ticket URL, `https://<base>/o/<token>` — never the bare token, never JSON (spec, "The QR code").
- QR rendering is client-side, via the `qrcode` npm package, into a `<canvas>`, at least 240 CSS pixels square, on a white card regardless of the app's dark mode (spec: "a dark-on-dark QR will not scan").
- The short code is unchanged from Phase 4: a 2-letter account prefix, a hyphen, then a 4-character suffix drawn from `CODE_ALPHABET` in `src/lib/orderIdentity.ts` (`0123456789BCDFGHJKMNPQRSTVWXYZ`, already excluding vowels, `I`, `L`, `O`, `U`). This phase only displays `order.code`; it mints nothing new.
- The ticket page polls its status endpoint every 5 seconds (spec, both "Stack and hosting" and "Screens").
- The status strip's exact copy for three of the four states is given by the spec (Screens, `/o/[token]`): `PLACED` → "Show this at the counter", `CLAIMED` → "Cashier has your order", `PAID` → "Paid — collect your drinks". The spec does not give copy for `CANCELLED` on this screen; this plan picks "Order cancelled" as the fourth state's copy — a plan decision, not a spec quote.
- Customer-initiated cancel is allowed only from `PLACED`, never from `CLAIMED` or `PAID` (lifecycle table: the customer-eligible row is specifically `PLACED → CANCELLED`; the `CLAIMED → CANCELLED` row is cashier-only, and `/[slug]/till` doesn't exist until Phase 6/7 anyway). The API table gives this endpoint's body as `—`: the client sends no `version`, unlike every till mutation. The guard is therefore enforced with an atomic conditional update (`prisma.order.updateMany` scoped by `{ token, status: 'PLACED' }`), not a client-supplied version comparison — there is nothing for the client to compare against.
- Neither of this phase's routes gets a new rate limit. The spec's rate-limit paragraph names exactly three routes (`POST /api/b/[slug]/orders`, `POST /api/b/[slug]/session`, `POST /api/signup`); this phase's two routes aren't on that list, so none is invented for them.
- The ticket page requests `navigator.wakeLock` if the browser supports it, feature-detected, so the screen doesn't sleep while a customer stands in the queue (spec, "The QR code").

## Review Focus

- **An unknown or guessed token on either route returns a plain `404`, scoped by nothing but the token itself.** Neither route may accept any other identifier (a query param, a header) that could broaden or narrow which order a token matches — the token is the only key. Tested in Tasks 1 and 2.
- **Cancelling a `CLAIMED` or `PAID` order must fail cleanly and change nothing** — not the status, not `cancelledAt`, not `version`. `PAID` being terminal is this project's single most important invariant and this is the first customer-facing route that could violate it if the guard were ever loosened. Tested in Task 2.
- **The cancel route's conditional update must only ever touch the one row matching its exact token, never a broader match.** This is this phase's required isolation test, reshaped for a token-scoped route with no slug or session to leak across: two unrelated `PLACED` orders, one per seeded account, created the same way; cancelling one by its token must leave the other's status, `version`, and `cancelledAt` completely untouched. A careless `where` clause (matching on `eventId`+`status`, say, instead of the unique `token`) is exactly the kind of bug this is built to catch. Tested in Task 2.
- **Two simultaneous cancel requests for the same token must resolve to exactly one cancellation, the other a clean `409`, never a double-decrement or a corrupted `version`.** The atomic `updateMany` guard is what makes this safe without a client-supplied version; the test must actually fire both at once rather than sequentially. Tested in Task 2.
- **The QR must render on a white background regardless of the app's own dark-mode styling, and at least 240 CSS pixels square.** The spec is explicit that this is not cosmetic — "a dark-on-dark QR will not scan" — so the canvas's containing card must not inherit the page's dark background. Tested in Task 3 by inspection at build/manual-check time (no automated DOM test per this project's no-RTL constraint; see Task 3's verification step).

---

### Task 1: `GET /api/orders/[token]`

**Files:**
- Create: `src/app/api/orders/[token]/route.ts`
- Test: `tests/api-orders-token.test.ts`

**Interfaces:**
- Consumes: nothing new — reads `Order`, `OrderLine`, `Account` directly via Prisma.
- Produces: `GET /api/orders/[token]` → `200 { token: string, code: string, status: 'PLACED'|'CLAIMED'|'PAID'|'CANCELLED', businessName: string, currency: string, lines: { nameSnapshot: string, unitPriceCents: number, qty: number, isGift: boolean }[], subtotalCents: number, giftCents: number, discountCents: number, totalCents: number }`, or `404 { error: string }` for an unknown token. Consumed by Task 3's ticket page, and by Task 2's own response shape (built the same way, independently — see Task 2).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/orders/[token]/route'
import { prisma } from '../src/lib/prisma'

async function createTestOrder(slug: string, overrides: Partial<{ status: 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED' }> = {}) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const order = await prisma.order.create({
    data: {
      accountId: account.id,
      eventId: event.id,
      token: crypto.randomUUID(),
      code: `TS-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      idempotencyKey: crypto.randomUUID(),
      subtotalCents: 1000,
      totalCents: 1000,
      ...overrides,
    },
  })
  await prisma.orderLine.create({
    data: { orderId: order.id, nameSnapshot: 'Test Drink', unitPriceCents: 1000, qty: 1 },
  })
  return { account, order }
}

async function cleanup(orderId: string) {
  await prisma.orderLine.deleteMany({ where: { orderId } })
  await prisma.order.delete({ where: { id: orderId } })
}

function getRequest(token: string) {
  return GET(new Request(`http://localhost/api/orders/${token}`), { params: Promise.resolve({ token }) })
}

describe('GET /api/orders/[token]', () => {
  it('returns 404 for an unknown token', async () => {
    const response = await getRequest(crypto.randomUUID())
    expect(response.status).toBe(404)
  })

  it("returns the order's status, code, business name, currency, lines and totals", async () => {
    const { account, order } = await createTestOrder('choco')
    try {
      const response = await getRequest(order.token)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toMatchObject({
        token: order.token,
        code: order.code,
        status: 'PLACED',
        businessName: account.name,
        currency: account.currency,
        subtotalCents: 1000,
        totalCents: 1000,
      })
      expect(body.lines).toEqual([{ nameSnapshot: 'Test Drink', unitPriceCents: 1000, qty: 1, isGift: false }])
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns a non-PLACED status verbatim', async () => {
    const { order } = await createTestOrder('choco', { status: 'CANCELLED' })
    try {
      const body = await (await getRequest(order.token)).json()
      expect(body.status).toBe('CANCELLED')
    } finally {
      await cleanup(order.id)
    }
  })

  it("returns only the requested order's own data, never another account's, when both exist", async () => {
    const { account: choco, order: chocoOrder } = await createTestOrder('choco')
    const { account: morabba3, order: morabba3Order } = await createTestOrder('morabba3-9')
    try {
      const chocoBody = await (await getRequest(chocoOrder.token)).json()
      const morabba3Body = await (await getRequest(morabba3Order.token)).json()
      expect(chocoBody.businessName).toBe(choco.name)
      expect(chocoBody.code).toBe(chocoOrder.code)
      expect(morabba3Body.businessName).toBe(morabba3.name)
      expect(morabba3Body.code).toBe(morabba3Order.code)
    } finally {
      await cleanup(chocoOrder.id)
      await cleanup(morabba3Order.id)
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-orders-token.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `GET` in `src/app/api/orders/[token]/route.ts`**

Signature: `export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> })`. Look up `prisma.order.findUnique({ where: { token }, include: { account: { select: { name: true, currency: true } }, lines: { select: { nameSnapshot: true, unitPriceCents: true, qty: true, isGift: true } } } })`. `null` → `404 { error: 'Not found' }`. Otherwise build the response shape from Interfaces above, pulling `businessName`/`currency` off the included `account` and everything else off the order itself.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-orders-token.test.ts`
Expected: PASS (4/4)

- [ ] **Step 5: Commit**

```bash
git add src/app/api/orders/[token]/route.ts tests/api-orders-token.test.ts
git commit -m "feat: add GET /api/orders/[token] for the customer ticket"
```

---

### Task 2: `POST /api/orders/[token]/cancel`

**Files:**
- Create: `src/app/api/orders/[token]/cancel/route.ts`
- Test: `tests/api-orders-token-cancel.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `POST /api/orders/[token]/cancel` → `200` with the same shape Task 1's `GET` returns (now `status: 'CANCELLED'`) on success; `404 { error: string }` for an unknown token; `409 { error: string, ...sameShapeAsTask1 }` when the order is not currently `PLACED`. Consumed by Task 3's ticket page (the Cancel order link).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/orders/[token]/cancel/route'
import { prisma } from '../src/lib/prisma'

async function createTestOrder(slug: string, overrides: Partial<{ status: 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED' }> = {}) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const order = await prisma.order.create({
    data: {
      accountId: account.id,
      eventId: event.id,
      token: crypto.randomUUID(),
      code: `TS-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      idempotencyKey: crypto.randomUUID(),
      subtotalCents: 1000,
      totalCents: 1000,
      ...overrides,
    },
  })
  return { account, order }
}

async function cleanup(orderId: string) {
  await prisma.orderLine.deleteMany({ where: { orderId } })
  await prisma.order.delete({ where: { id: orderId } })
}

function cancelRequest(token: string) {
  return POST(new Request(`http://localhost/api/orders/${token}/cancel`, { method: 'POST' }), { params: Promise.resolve({ token }) })
}

describe('POST /api/orders/[token]/cancel', () => {
  it('cancels a PLACED order', async () => {
    const { order } = await createTestOrder('choco')
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.status).toBe('CANCELLED')
      const updated = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(updated.status).toBe('CANCELLED')
      expect(updated.cancelledAt).not.toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns 404 for an unknown token', async () => {
    const response = await cancelRequest(crypto.randomUUID())
    expect(response.status).toBe(404)
  })

  it('refuses to cancel a CLAIMED order and leaves it untouched', async () => {
    const { order } = await createTestOrder('choco', { status: 'CLAIMED' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
      const unchanged = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(unchanged.status).toBe('CLAIMED')
      expect(unchanged.cancelledAt).toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it('refuses to cancel a PAID order and leaves it untouched', async () => {
    const { order } = await createTestOrder('choco', { status: 'PAID' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
      const unchanged = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(unchanged.status).toBe('PAID')
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns 409 on an already-cancelled order instead of erroring', async () => {
    const { order } = await createTestOrder('choco', { status: 'CANCELLED' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
    } finally {
      await cleanup(order.id)
    }
  })

  it("never affects a different account's order, even one placed the same way at the same time", async () => {
    const { order: chocoOrder } = await createTestOrder('choco')
    const { order: morabba3Order } = await createTestOrder('morabba3-9')
    try {
      const response = await cancelRequest(chocoOrder.token)
      expect(response.status).toBe(200)
      const other = await prisma.order.findUniqueOrThrow({ where: { token: morabba3Order.token } })
      expect(other.status).toBe('PLACED')
      expect(other.version).toBe(0)
      expect(other.cancelledAt).toBeNull()
    } finally {
      await cleanup(chocoOrder.id)
      await cleanup(morabba3Order.id)
    }
  })

  it('resolves two simultaneous cancel requests for the same token to one success and one clean 409', async () => {
    const { order } = await createTestOrder('choco')
    try {
      const [first, second] = await Promise.all([cancelRequest(order.token), cancelRequest(order.token)])
      const statuses = [first.status, second.status].sort()
      expect(statuses).toEqual([200, 409])
      const updated = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(updated.status).toBe('CANCELLED')
      expect(updated.version).toBe(1)
    } finally {
      await cleanup(order.id)
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-orders-token-cancel.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `POST` in `src/app/api/orders/[token]/cancel/route.ts`**

Signature: `export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> })`. Run `prisma.order.updateMany({ where: { token, status: 'PLACED' }, data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } } })`. If `count === 0`, look up the order by token alone (`include` the same as Task 1): `null` → `404 { error: 'Not found' }`; found → `409` with `{ error: 'Order can no longer be cancelled', ...Task-1-shape }`. If `count === 1`, re-fetch the order (same `include` as Task 1) and return `200` with the Task-1 shape.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-orders-token-cancel.test.ts`
Expected: PASS (7/7)

- [ ] **Step 5: Commit**

```bash
git add src/app/api/orders/[token]/cancel/route.ts tests/api-orders-token-cancel.test.ts
git commit -m "feat: add customer-initiated order cancellation"
```

---

### Task 3: QR rendering and the ticket page (`/o/[token]`)

**Files:**
- Modify: `package.json` (add `qrcode` dependency and `@types/qrcode` dev dependency)
- Create: `src/app/o/[token]/page.tsx`
- Create: `src/app/o/[token]/TicketPageClient.tsx`

**Interfaces:**
- Consumes: Task 1's `GET /api/orders/[token]` response shape; Task 2's `POST /api/orders/[token]/cancel` response shape.
- Produces: nothing new for later tasks — Phase 6's till queue and Phase 8's scanner are separate surfaces that don't import from this page.

- [ ] **Step 1: Add the `qrcode` dependency**

Run: `npm install qrcode && npm install --save-dev @types/qrcode`

- [ ] **Step 2: Build `src/app/o/[token]/page.tsx`**

Server component, following the split Phase 3's admin pages and Phase 4's `/[slug]` page already established: one cheap, direct check and nothing else. `const { token } = await params; const order = await prisma.order.findUnique({ where: { token }, select: { id: true } }); if (!order) notFound();` then render `<TicketPageClient token={token} />`.

- [ ] **Step 3: Build `src/app/o/[token]/TicketPageClient.tsx`**

Client component. On mount: `fetch(`/api/orders/${token}`)`, store the result, and start a 5-second `setInterval` that refetches and updates state, cleared on unmount — and also cleared (not restarted) once a fetched `status` is `'PAID'` or `'CANCELLED'`, since neither can change further and there's no reason to keep polling a terminal state (a plan decision, not a spec requirement, noted here since the spec only says "polls every 5 seconds" without addressing when to stop).

Wrap every fetch (initial and polled) in a `try`/`catch`: a failed poll (venue wifi drop) must never throw, never clear the already-rendered order out of state, and never touch the QR — the spec is explicit that "the ticket page is static once loaded... only the status strip goes stale" once the first successful fetch has populated it. Show a lightweight loading state only before the very first fetch succeeds; after that, a failed poll simply leaves the last known data on screen and tries again on the next tick.

Render, in order: the business name; a white card (an explicit white background class, not conditional on dark mode) containing a `<canvas>` at least 240px square that a `useEffect` (keyed on `token` only, so it runs once) fills via `QRCode.toCanvas(canvasRef.current, `${process.env.NEXT_PUBLIC_BASE_URL}/o/${token}`, { width: 240 })`; the short code in large type under the card; the order's lines and total (format money the same way Phase 4's `MenuPageClient`/`CartPageClient` do — `${(cents/100).toFixed(2)} ${currency}` — this project has no shared formatter yet, so write the same small inline one a third time, consistent with Phase 4's own precedent); a status strip showing the Global Constraints section's exact copy for the fetched status; and a *Cancel order* link, clickable only while `status === 'PLACED'`, which on click `POST`s to `/api/orders/${token}/cancel` and replaces local state with the response body.

Feature-detect wake lock in a mount-only `useEffect`: `if ('wakeLock' in navigator) { navigator.wakeLock.request('screen').catch(() => {}) }` (guarded in a `try`/`catch` too if `navigator.wakeLock`'s TypeScript types aren't present in this project's `lib` setting — cast narrowly rather than widening the whole file to `any`). No unit test for this effect: it is a browser-only side effect with no logic beyond feature detection, consistent with Phase 4 Task 7's precedent for `loadCart`/`saveCart`.

- [ ] **Step 4: Verify with a clean build**

Run: `npm run build`
Expected: exit 0, no new warnings.

Also manually verify in a browser (`npm run dev`, visit `/o/<a real token from the seed data or a test order>`) that the QR card is white in both light and dark OS/browser theme, and that it actually scans with a phone camera — this is Review Focus's QR item, and this project has no RTL/DOM test for canvas rendering or color, so a real look is the only check.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json "src/app/o/[token]/page.tsx" "src/app/o/[token]/TicketPageClient.tsx"
git commit -m "feat: add the customer ticket page with QR rendering"
```
