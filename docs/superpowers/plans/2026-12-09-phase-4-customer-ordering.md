# Phase 4: Customer Ordering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer can browse a business's menu at `/[slug]`, build a cart, and place an order that is written to the database under the right account with server-computed totals and snapshot prices — safely retryable via an idempotency key.

**Architecture:** Two new public Route Handlers (`GET /api/b/[slug]/menu`, `POST /api/b/[slug]/orders`) resolve the account from the path slug exactly like the existing `/api/b/[slug]/session` does, with no session cookie involved. Two new pages (`/[slug]`, `/[slug]/cart`) hold the cart client-side (in `localStorage`, keyed by slug) and call those routes. A new pure `computeTotals` function becomes the one place order math happens, reused unchanged by Phases 7 and 8. A new DB-backed rate limiter (deferred from Phase 3) is introduced here and retrofitted onto the two existing public mutation routes plus this phase's new order-creation route.

**Tech Stack:** Next.js 15 App Router, TypeScript, Prisma against Neon Postgres, Vitest. No new dependencies.

**Spec:** `docs/spec.md`

## Global Constraints

- `accountId` is resolved from the path slug via `prisma.account.findUnique({ where: { slug } })`, never trusted from the request body. (Spec: "Tenant isolation is the first rule.")
- Money is integer piastres everywhere; never a float. (Spec: "Money is integer piastres.")
- `OrderLine.nameSnapshot` and `unitPriceCents` are captured at write time from the `MenuItem` as it exists *then*; never recompute or re-join later. (Spec: "`nameSnapshot` and `unitPriceCents` live on the line.")
- Percentage discounts round once, with `Math.round`, at the order level — never per line. (Spec: "Percentage discounts round with `Math.round` at the order level, not per line, so the lines always sum to the total.")
- A cross-tenant resource is `404`, never `403`. These routes have no session, so the isolation question here is narrower: an id from one account must never be honored, nor leaked as existing, when submitted or read under a different account's slug.
- `PAID` is terminal — not reachable in this phase, but nothing built here may assume an order can be edited after payment.
- Rate limits, exact numbers from the spec's API section: **10/minute** on `POST /api/b/[slug]/orders`, **5/minute** on `POST /api/b/[slug]/session`, **3/hour** on `POST /api/signup`. By IP, not by slug or account — a single IP's budget is shared across every business.
- No RTL/Playwright dependency. Client component wiring (state, `localStorage`, fetch calls) is verified by a clean `npm run build`, consistent with Phase 3's precedent; only pure, DOM-free logic gets unit tests.
- Every phase adds at least one test that signs in as Choco and gets a `404` on Morabba3-9's data. These routes have no session, so the equivalent test is: an id or slug from one account is rejected, not honored, when used against the other account.

## Review Focus

- **Idempotency-key replay against a different account than the one that created the order.** The spec's `idempotencyKey` is globally unique, not scoped per account, so a retried request must be matched back to the *same* account as the current request's slug before its stored `token`/`code`/`totalCents` are returned — otherwise a key collision (however unlikely) would leak one business's order token to a request made under another business's slug. Tested in Task 6.
- **A `menuItemId` from one account submitted while ordering under another account's slug.** Must be treated exactly like a deleted item — rejected with the "dropped item" `409`, never silently included or priced. This is this phase's required cross-tenant test. Tested in Task 6.
- **Zero, negative, or non-integer `qty` in a submitted line, and an empty `lines` array.** The lifecycle table's guard is "cart not empty"; a malformed or degenerate cart must be rejected with `400`, not accepted as a zero-item or negative-total order. Tested in Task 6.
- **Ordering closed on the account's current event (`orderingOpen: false`), or no current event at all.** The spec calls this out explicitly for the customer page ("the menu is replaced by a closed notice") and the lifecycle table's PLACED guard; both the menu route and the order-creation route must honor it, not just the client page copy. Tested in Tasks 5 and 6.
- **Staff-discount rounding at the order boundary, not accumulated per line.** `Math.round` applied once to the whole non-gift subtotal can differ from summing per-line rounded amounts; a `computeTotals` test must use a subtotal/percentage pair where the two approaches would disagree (an exact `.5` case) to pin the correct one. Tested in Task 1.

---

### Task 1: `computeTotals` — the one shared totals function

**Files:**
- Create: `src/lib/totals.ts`
- Test: `tests/totals.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `computeTotals(lines: { unitPriceCents: number; qty: number; isGift: boolean }[], staffDiscount: boolean, pct: number): { subtotalCents: number; giftCents: number; discountCents: number; totalCents: number }`. Consumed by Task 6 (order creation) now, and by Phases 7 and 8 later — the signature and field names here are permanent.

Semantics to implement (derived from the spec's reconciliation rule — "gifts plus staff discount plus money taken should equal what the drinks would have cost at list price" — and "Applied to non-gift lines only"):
- `subtotalCents` = sum of `unitPriceCents * qty` over **all** lines, gift or not — the full list-price value of the cart.
- `giftCents` = sum of `unitPriceCents * qty` over lines where `isGift` is `true`.
- `discountCents` = `staffDiscount ? Math.round(pct / 100 * (subtotalCents - giftCents)) : 0` — the discount base excludes gift lines, and the rounding happens exactly once, on this one number.
- `totalCents` = `subtotalCents - giftCents - discountCents`.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { computeTotals } from '../src/lib/totals'

describe('computeTotals', () => {
  it('returns all zeros for an empty order', () => {
    expect(computeTotals([], false, 30)).toEqual({ subtotalCents: 0, giftCents: 0, discountCents: 0, totalCents: 0 })
  })

  it('counts a gift line toward subtotal and giftCents but excludes it from the total', () => {
    const result = computeTotals([{ unitPriceCents: 500, qty: 1, isGift: true }], false, 0)
    expect(result).toEqual({ subtotalCents: 500, giftCents: 500, discountCents: 0, totalCents: 0 })
  })

  it('applies the staff discount only to non-gift lines', () => {
    const lines = [
      { unitPriceCents: 500, qty: 1, isGift: true },
      { unitPriceCents: 1000, qty: 1, isGift: false },
    ]
    const result = computeTotals(lines, true, 30)
    // non-gift subtotal is 1000; discount is 30% of 1000 = 300, not 30% of 1500
    expect(result).toEqual({ subtotalCents: 1500, giftCents: 500, discountCents: 300, totalCents: 700 })
  })

  it('rounds the order-level discount with Math.round, not by summing per-line roundings', () => {
    // non-gift subtotal 125 at 50% = 62.5 -> Math.round rounds this to 63, not 62
    const result = computeTotals([{ unitPriceCents: 125, qty: 1, isGift: false }], true, 50)
    expect(result.discountCents).toBe(63)
    expect(result.totalCents).toBe(62)
  })

  it('applies no discount when staffDiscount is false, even with a nonzero pct', () => {
    const result = computeTotals([{ unitPriceCents: 1000, qty: 1, isGift: false }], false, 30)
    expect(result).toEqual({ subtotalCents: 1000, giftCents: 0, discountCents: 0, totalCents: 1000 })
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/totals.test.ts`
Expected: FAIL — `computeTotals` is not defined (module does not exist yet).

- [ ] **Step 3: Implement `computeTotals` in `src/lib/totals.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/totals.test.ts`
Expected: PASS (5/5).

- [ ] **Step 5: Commit**

```bash
git add src/lib/totals.ts tests/totals.test.ts
git commit -m "feat: add computeTotals, the one shared order-totals function"
```

---

### Task 2: Order token and short-code generation

**Files:**
- Create: `src/lib/orderIdentity.ts`
- Test: `tests/order-identity.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `generateOrderToken(): string`, `CODE_ALPHABET: string`, `generateCodeSuffix(length?: number): string`. Consumed by Task 6, which combines `generateCodeSuffix()` with the account's `codePrefix` (from Phase 3) to form the stored `Order.code`, and retries on a `(eventId, code)` collision.

Exact values the spec pins:
- Token: `crypto.randomBytes(16).toString('base64url')` — 22 characters. Import `randomBytes`/`randomInt` from Node's built-in `'crypto'` module (`import { randomBytes, randomInt } from 'crypto'`) — this is distinct from the global Web Crypto `crypto` object (`globalThis.crypto`, used elsewhere for `randomUUID()`), which does not expose `randomBytes` or `randomInt`.
- Code alphabet excludes vowels (`A`, `E`, `I`, `O`, `U`) on top of Crockford base32's own exclusions (`I`, `L`, `O`, `U` are already absent from Crockford): `'0123456789BCDFGHJKMNPQRSTVWXYZ'` (30 symbols).
- `generateCodeSuffix(length = 4)` picks `length` characters uniformly at random from `CODE_ALPHABET` using `randomInt(0, CODE_ALPHABET.length)` per character.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { generateOrderToken, generateCodeSuffix, CODE_ALPHABET } from '../src/lib/orderIdentity'

describe('generateOrderToken', () => {
  it('returns a 22-character base64url string', () => {
    const token = generateOrderToken()
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('returns a different value on each call', () => {
    expect(generateOrderToken()).not.toBe(generateOrderToken())
  })
})

describe('generateCodeSuffix', () => {
  it('defaults to 4 characters, all drawn from CODE_ALPHABET', () => {
    const suffix = generateCodeSuffix()
    expect(suffix).toHaveLength(4)
    expect(suffix.split('').every((char) => CODE_ALPHABET.includes(char))).toBe(true)
  })

  it('never contains a vowel or I, L, O, U', () => {
    const suffix = generateCodeSuffix(200)
    expect(suffix).not.toMatch(/[AEIOULU]/)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/order-identity.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement in `src/lib/orderIdentity.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/order-identity.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add src/lib/orderIdentity.ts tests/order-identity.test.ts
git commit -m "feat: add order token and short-code generation"
```

---

### Task 3: DB-backed IP rate limiting

**Files:**
- Modify: `prisma/schema.prisma` (add `RateLimitHit`)
- Create: `prisma/migrations/<ts>_add_rate_limit_hit/migration.sql` (plain additive table, Prisma-generated, no hand-editing needed)
- Create: `src/lib/rateLimit.ts`
- Test: `tests/rate-limit.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `getClientIp(request: Request): string`, `checkRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean }>`. Consumed by Task 4 (signup, session) and Task 6 (order creation).

Design (one row per *allowed* request — a request that is already over the limit is rejected read-only and writes nothing, so a client hammering a blocked endpoint cannot inflate the table or extend its own block):

```prisma
model RateLimitHit {
  id        String   @id @default(cuid())
  key       String   // "<routeName>:<ip>"
  createdAt DateTime @default(now())

  @@index([key, createdAt])
}
```

`getClientIp(request)` reads `request.headers.get('x-forwarded-for')`, takes the first comma-separated entry, trims it, and falls back to the literal string `'unknown'` if the header is absent.

`checkRateLimit(key, limit, windowMs)` counts `RateLimitHit` rows with that `key` and `createdAt >= new Date(Date.now() - windowMs)`; if the count is `>= limit`, returns `{ allowed: false }` without writing; otherwise creates a new row with that `key` and returns `{ allowed: true }`.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect, afterEach } from 'vitest'
import { checkRateLimit } from '../src/lib/rateLimit'
import { prisma } from '../src/lib/prisma'

describe('checkRateLimit', () => {
  afterEach(async () => {
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: 'test-' } } })
  })

  it('allows requests up to the limit, then rejects', async () => {
    const key = 'test-basic'
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true)
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true)
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(false)
  })

  it('does not record a hit for a rejected request', async () => {
    const key = 'test-no-write-on-reject'
    await checkRateLimit(key, 1, 60_000)
    await checkRateLimit(key, 1, 60_000) // rejected
    const count = await prisma.rateLimitHit.count({ where: { key } })
    expect(count).toBe(1)
  })

  it('keys are independent of each other', async () => {
    await checkRateLimit('test-a', 1, 60_000)
    expect((await checkRateLimit('test-b', 1, 60_000)).allowed).toBe(true)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/rate-limit.test.ts`
Expected: FAIL — module and `prisma.rateLimitHit` do not exist.

- [ ] **Step 3: Add the `RateLimitHit` model, migrate, and implement `src/lib/rateLimit.ts`**

Run `npx prisma migrate dev --name add_rate_limit_hit` after adding the model to `schema.prisma` — this is a plain additive table with no existing-row backfill, so the Prisma-generated migration needs no hand-editing (unlike Phase 3's `codePrefix` migration).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/rate-limit.test.ts`
Expected: PASS (3/3).

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/rateLimit.ts tests/rate-limit.test.ts
git commit -m "feat: add DB-backed IP rate limiting"
```

---

### Task 4: Retrofit rate limiting onto signup and session

**Files:**
- Modify: `src/app/api/signup/route.ts`
- Modify: `src/app/api/b/[slug]/session/route.ts`
- Modify: `tests/api-signup.test.ts`
- Modify: `tests/api-session.test.ts`

**Interfaces:**
- Consumes: Task 3's `getClientIp`, `checkRateLimit`.
- Produces: nothing new for later tasks.

Both routes call `checkRateLimit` as the very first thing in the handler — before `request.json()` — using a key of `` `signup:${getClientIp(request)}` `` (limit 3, window 1 hour = `60 * 60 * 1000`) and `` `session:${getClientIp(request)}` `` (limit 5, window 1 minute = `60 * 1000`) respectively. On `{ allowed: false }`, return `NextResponse.json({ error: 'Too many requests' }, { status: 429 })` immediately.

**Existing-test interaction this task must handle:** `tests/api-signup.test.ts` and `tests/api-session.test.ts` currently call their routes many times without any `x-forwarded-for` header, so every call shares one IP (`'unknown'`) — once rate limiting is live, those existing calls would exhaust the new 3/hour and 5/minute budgets and start failing each other, not because of a bug but because the test helpers predate rate limiting. Fix this by giving each helper an IP parameter that defaults to a fresh `crypto.randomUUID()` per call, so unrelated tests never share a budget, while a test that compares two calls against each other (the two "same status and body shape" tests in `api-session.test.ts`) passes one shared IP explicitly to both of its calls, since that comparison is about response equality, not rate limiting, and two calls are nowhere near either limit.

```typescript
// tests/api-signup.test.ts
function signupRequest(body: unknown, ip: string = crypto.randomUUID()) {
  return POST(new Request('http://localhost/api/signup', {
    method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
  }))
}

// tests/api-session.test.ts
function sessionRequest(slug: string, body: unknown, ip: string = crypto.randomUUID()) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/session`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ slug }) }
  )
}
```

The two comparison tests in `api-session.test.ts` (`'returns the same status and body shape for an unknown username...'` and `'...for a deactivated user...'`) must be updated to generate one `ip` and pass it to both calls they make. The malformed-JSON test in both files constructs its `Request` directly rather than through the helper — add the same `x-forwarded-for` header there too so it draws from its own fresh budget rather than sharing `'unknown'` with anything else.

- [ ] **Step 1: Write the failing tests**

Add to `tests/api-signup.test.ts`:

```typescript
describe('rate limiting', () => {
  it('returns 429 after 3 signup attempts from the same IP within an hour', async () => {
    const ip = crypto.randomUUID()
    const attempt = () => signupRequest({ businessName: 'X', slug: `rl-${crypto.randomUUID()}`, username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode }, ip)
    await attempt()
    await attempt()
    await attempt()
    const fourth = await attempt()
    expect(fourth.status).toBe(429)
  })
})
```

Add to `tests/api-session.test.ts`:

```typescript
describe('rate limiting', () => {
  it('returns 429 after 5 sign-in attempts from the same IP within a minute', async () => {
    const ip = crypto.randomUUID()
    for (let i = 0; i < 5; i++) {
      await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' }, ip)
    }
    const sixth = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' }, ip)
    expect(sixth.status).toBe(429)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-signup.test.ts tests/api-session.test.ts`
Expected: FAIL — both new tests fail (no 429 yet; the 4th/6th call still succeeds or 401s normally).

- [ ] **Step 3: Apply `checkRateLimit` to both routes, and update the two helpers plus the two comparison tests as described above**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-signup.test.ts tests/api-session.test.ts`
Expected: PASS, all tests in both files.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/signup/route.ts src/app/api/b/[slug]/session/route.ts tests/api-signup.test.ts tests/api-session.test.ts
git commit -m "feat: rate-limit signup and session by IP"
```

---

### Task 5: `GET /api/b/[slug]/menu`

**Files:**
- Create: `src/app/api/b/[slug]/menu/route.ts`
- Test: `tests/api-b-menu.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: the response shape `{ businessName: string; currency: string; orderingOpen: boolean; items: { id: string; name: string; category: string | null; priceCents: number; available: boolean }[] }`. Consumed by Task 7's customer menu page.

Behavior:
- Unknown slug → `404` (`{ error: 'Not found' }`).
- Resolve the account's current event (`isCurrent: true`). If there is none, respond as if ordering is closed: `orderingOpen: false`, `items: []` (this can only happen if an account's invariant-guaranteeing signup path was somehow bypassed; there is no spec-defined behavior for it, so this is the safe default rather than a 500).
- `items` includes every `MenuItem` for the account with `archived: false`, ordered by `sortOrder` ascending — **including** `available: false` ones, each carrying its own `available` flag. (Spec, Screens: "Sold-out items render dimmed and untappable rather than hidden" — the client needs to know which ones to dim, so unavailable items are not excluded, only archived ones are.)
- `orderingOpen` reflects the current event's `orderingOpen` field.
- `currency` and `businessName` come from the `Account` row (`currency`, `name`).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/b/[slug]/menu/route'
import { prisma } from '../src/lib/prisma'

function menuRequest(slug: string) {
  return GET(new Request(`http://localhost/api/b/${slug}/menu`), { params: Promise.resolve({ slug }) })
}

describe('GET /api/b/[slug]/menu', () => {
  it('returns 404 for an unknown slug', async () => {
    const response = await menuRequest('no-such-business')
    expect(response.status).toBe(404)
  })

  it("returns only the named account's items, including an unavailable one, excluding archived", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const soldOut = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Sold Out Item', priceCents: 100, available: false } })
    const archived = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Archived Item', priceCents: 100, archived: true } })
    try {
      const response = await menuRequest('choco')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.items.every((i: { id: string }) => i.id !== morabba3.id)).toBe(true)
      const soldOutInResponse = body.items.find((i: { id: string }) => i.id === soldOut.id)
      expect(soldOutInResponse?.available).toBe(false)
      expect(body.items.some((i: { id: string }) => i.id === archived.id)).toBe(false)
    } finally {
      await prisma.menuItem.delete({ where: { id: soldOut.id } })
      await prisma.menuItem.delete({ where: { id: archived.id } })
    }
  })

  it('treats having no current event as ordering closed, with no items', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: false } })
    try {
      const response = await menuRequest('choco')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.orderingOpen).toBe(false)
      expect(body.items).toEqual([])
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: true } })
    }
  })

  it('reflects orderingOpen from the current event', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: false } })
    try {
      const response = await menuRequest('choco')
      const body = await response.json()
      expect(body.orderingOpen).toBe(false)
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: true } })
    }
  })

  it("never returns the other account's items", async () => {
    const response = await menuRequest('morabba3-9')
    const body = await response.json()
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' } } })
    expect(body.items.some((i: { id: string }) => i.id === chocoItem.id)).toBe(false)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-b-menu.test.ts`
Expected: FAIL — route does not exist.

- [ ] **Step 3: Implement `GET` in `src/app/api/b/[slug]/menu/route.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-b-menu.test.ts`
Expected: PASS (5/5).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/b/[slug]/menu/route.ts tests/api-b-menu.test.ts
git commit -m "feat: add public menu route"
```

---

### Task 6: `POST /api/b/[slug]/orders`

**Files:**
- Create: `src/app/api/b/[slug]/orders/route.ts`
- Test: `tests/api-b-orders.test.ts`

**Interfaces:**
- Consumes: Task 1's `computeTotals`, Task 2's `generateOrderToken`/`generateCodeSuffix`, Task 3's `getClientIp`/`checkRateLimit`, Phase 3's `Account.codePrefix`.
- Produces: the response shape `{ token: string; code: string; totalCents: number }`, status `201`. Consumed by Task 8's cart page.

Request body: `{ idempotencyKey: string; lines: { menuItemId: string; qty: number }[] }`.

Order of operations in the handler:
1. Rate limit: `` checkRateLimit(`orders:${getClientIp(request)}`, 10, 60_000) `` — on `{ allowed: false }`, `429`.
2. Parse body; malformed JSON → `400`.
3. Validate: `idempotencyKey` is a non-empty string; `lines` is a non-empty array; every line has a string `menuItemId` and an integer `qty >= 1`. Any failure → `400` (`{ error: 'Missing or invalid fields' }`).
4. Resolve the account from `slug`; unknown → `404`.
5. **Idempotency check first:** look up `prisma.order.findUnique({ where: { idempotencyKey } })`. If found:
   - If its `accountId` matches the resolved account's id, return `201` with `{ token, code, totalCents }` from the existing row (do not re-validate or recompute anything — this is a replay, not a new attempt).
   - If its `accountId` does NOT match (a key collision across accounts), return `404` — never reveal that the key belongs to another business's order. This is the Review Focus case; a dedicated test is required.
6. Resolve the account's current event. If none, or `orderingOpen` is `false` → `409` (`{ error: 'Ordering is closed for this business right now' }`).
7. For each submitted line, look up the `MenuItem` by `menuItemId`. If it is missing, belongs to a different account, is `archived`, or is `available: false` → `409` naming it: `{ error: 'Item no longer available', menuItemId, name }` (use the item's `name` if found despite being archived/unavailable; if not found at all, omit `name`). This single check is what makes a Choco item submitted under `/morabba3-9`'s slug rejected rather than honored — the required cross-tenant test for this phase.
8. Build `OrderLine` inputs: `{ unitPriceCents: item.priceCents, qty: line.qty, isGift: false }` for `computeTotals`, and separately the exact rows to create, each snapshotting `nameSnapshot: item.name` and `unitPriceCents: item.priceCents`.
9. Call `computeTotals(lines, false, 0)` — a customer-placed order is never gifted or discounted; those only happen at the till (Phase 7).
10. Generate `token` via `generateOrderToken()`. Generate `code` as `` `${account.codePrefix}-${generateCodeSuffix()}` ``; attempt the create inside a `$transaction`; on a `(eventId, code)` unique-constraint failure (Prisma error code `P2002`), regenerate the suffix and retry, up to 5 attempts total, else `500`.
11. Create the `Order` (status defaults to `PLACED`) and its `OrderLine`s in the same transaction as step 10's insert attempt. **Two concurrent requests sharing the same `idempotencyKey` can both pass step 5's lookup before either has committed** (the lookup-then-create in steps 5–11 is not itself atomic against a second identical request); the loser of that race hits a `P2002` on the `idempotencyKey` unique constraint, not the `(eventId, code)` one. Catch it specifically (check `error.meta?.target` or retry the step-5 lookup) and return the winner's `{ token, code, totalCents }` instead of a `500` — the same pattern `/api/signup` already uses for a concurrent duplicate-slug race (`tests/api-signup.test.ts`'s `'rejects a true concurrent duplicate slug race with 409, not 500'`). Return `201` with `{ token: order.token, code: order.code, totalCents: order.totalCents }`.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/orders/route'
import { prisma } from '../src/lib/prisma'

function orderRequest(slug: string, body: unknown, ip: string = crypto.randomUUID()) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/orders`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/orders', () => {
  it('creates an order with server-computed totals and price snapshots', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2 }] })
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.totalCents).toBe(item.priceCents * 2)
    const order = await prisma.order.findUniqueOrThrow({ where: { token: body.token }, include: { lines: true } })
    try {
      expect(order.accountId).toBe(choco.id)
      expect(order.lines[0].unitPriceCents).toBe(item.priceCents)
      expect(order.lines[0].nameSnapshot).toBe(item.name)
    } finally {
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('replays the same order on a repeated idempotency key instead of creating a second', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const first = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    const second = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    const firstBody = await first.json()
    const secondBody = await second.json()
    try {
      expect(secondBody.token).toBe(firstBody.token)
      expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
    } finally {
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('resolves a true concurrent double-submit (same idempotency key, simultaneous requests) to one order, not a 500', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const body = { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] }
    const [first, second] = await Promise.all([orderRequest('choco', body), orderRequest('choco', body)])
    expect([first.status, second.status]).toEqual([201, 201])
    const firstBody = await first.json()
    const secondBody = await second.json()
    try {
      expect(secondBody.token).toBe(firstBody.token)
      expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
    } finally {
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it("returns 404 when an idempotency key already belongs to a different account", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const idempotencyKey = crypto.randomUUID()
    const existing = await prisma.order.create({
      data: { accountId: choco.id, eventId: event.id, token: crypto.randomUUID(), code: `CH-TEST`, idempotencyKey },
    })
    try {
      const response = await orderRequest('morabba3-9', { idempotencyKey, lines: [{ menuItemId: 'irrelevant', qty: 1 }] })
      expect(response.status).toBe(404)
    } finally {
      await prisma.order.delete({ where: { id: existing.id } })
    }
  })

  it("rejects an order containing another account's menu item (dropped-item 409), and creates nothing", async () => {
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' } } })
    const response = await orderRequest('morabba3-9', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: chocoItem.id, qty: 1 }] })
    expect(response.status).toBe(409)
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const leaked = await prisma.order.findFirst({ where: { accountId: morabba3.id, lines: { some: { menuItemId: chocoItem.id } } } })
    expect(leaked).toBeNull()
  })

  it('rejects an empty cart', async () => {
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [] })
    expect(response.status).toBe(400)
  })

  it('rejects a zero or negative qty', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 0 }] })
    expect(response.status).toBe(400)
  })

  it('rejects a non-integer qty', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1.5 }] })
    expect(response.status).toBe(400)
  })

  it('rejects an order when the current event has ordering closed', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: false } })
    try {
      const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] })
      expect(response.status).toBe(409)
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: true } })
    }
  })

  it('returns 429 after 10 order attempts from the same IP within a minute', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const ip = crypto.randomUUID()
    const createdTokens: string[] = []
    try {
      for (let i = 0; i < 10; i++) {
        const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] }, ip)
        createdTokens.push((await response.json()).token)
      }
      const eleventh = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] }, ip)
      expect(eleventh.status).toBe(429)
    } finally {
      const orders = await prisma.order.findMany({ where: { token: { in: createdTokens } } })
      await prisma.orderLine.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } })
      await prisma.order.deleteMany({ where: { token: { in: createdTokens } } })
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-b-orders.test.ts`
Expected: FAIL — route does not exist.

- [ ] **Step 3: Implement `POST` in `src/app/api/b/[slug]/orders/route.ts`** per the 11-step order of operations above.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-b-orders.test.ts`
Expected: PASS (11/11).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/b/[slug]/orders/route.ts tests/api-b-orders.test.ts
git commit -m "feat: add order creation with idempotency and server-side totals"
```

---

### Task 7: Cart state and the customer menu page (`/[slug]`)

**Files:**
- Create: `src/lib/cart.ts`
- Test: `tests/cart.test.ts`
- Create: `src/app/[slug]/page.tsx`
- Create: `src/app/[slug]/MenuPageClient.tsx`

**Interfaces:**
- Consumes: Task 5's `GET /api/b/[slug]/menu` response shape.
- Produces: `type CartLine = { menuItemId: string; qty: number }`, `addItem(cart: CartLine[], menuItemId: string): CartLine[]`, `setQty(cart: CartLine[], menuItemId: string, qty: number): CartLine[]`, `cartItemCount(cart: CartLine[]): number`, `loadCart(slug: string): CartLine[]`, `saveCart(slug: string, cart: CartLine[]): void`. Consumed by Task 8's cart page — both pages read and write the same `localStorage` key (`` `cart:${slug}` ``) via `loadCart`/`saveCart`, so the cart survives navigation between them without a shared React context.

`addItem` appends a new `{ menuItemId, qty: 1 }` line, or increments `qty` on the existing line for that `menuItemId`. `setQty` sets a line's `qty` directly, removing the line entirely if the new `qty` is `<= 0`. `loadCart`/`saveCart` are thin `JSON.parse`/`JSON.stringify` wrappers around `localStorage.getItem`/`setItem` with a try/catch returning `[]` on any parse failure — no unit test for these two (DOM-only, no logic beyond serialization, consistent with this project's precedent of verifying client wiring via a clean build rather than a test).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { addItem, setQty, cartItemCount } from '../src/lib/cart'

describe('cart', () => {
  it('addItem starts a new line at qty 1', () => {
    expect(addItem([], 'drink-1')).toEqual([{ menuItemId: 'drink-1', qty: 1 }])
  })

  it('addItem increments an existing line rather than duplicating it', () => {
    expect(addItem([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1')).toEqual([{ menuItemId: 'drink-1', qty: 2 }])
  })

  it('setQty updates an existing line', () => {
    expect(setQty([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1', 5)).toEqual([{ menuItemId: 'drink-1', qty: 5 }])
  })

  it('setQty to 0 removes the line', () => {
    expect(setQty([{ menuItemId: 'drink-1', qty: 1 }], 'drink-1', 0)).toEqual([])
  })

  it('cartItemCount sums qty across all lines', () => {
    expect(cartItemCount([{ menuItemId: 'a', qty: 2 }, { menuItemId: 'b', qty: 3 }])).toBe(5)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/cart.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `src/lib/cart.ts`, then build the page**

Follow the same split Phase 3's admin pages already established (e.g. `src/app/[slug]/admin/menu/page.tsx` + `MenuClient.tsx`): the server component does one cheap, direct check and nothing else; the client component fetches its own data from the API route after mount.

`src/app/[slug]/page.tsx` is a server component: `const account = await prisma.account.findUnique({ where: { slug } }); if (!account) notFound();` (mirrors the admin pages' own `TenantMismatchError` → `notFound()` branch, just without a session to resolve first, since this route is public), then renders `<MenuPageClient slug={slug} />`.

`MenuPageClient` fetches `GET /api/b/[slug]/menu` on mount (same pattern as `MenuClient.tsx`'s `load()`), renders the business name as header, groups items by `category` (items with a `null` category under an "Other" heading), shows a dimmed/untappable card for `available: false` items, and a normal tappable card otherwise. Tapping an available item calls `addItem` and `saveCart`. A floating bar at the bottom shows `cartItemCount` and a running total (computed inline from the menu's own `priceCents`, since this is a client-side preview only — the server remains the source of truth at submission) with a link to `/[slug]/cart`. If the fetched `orderingOpen` is `false`, render a closed notice instead of the menu (per spec, Screens section).

- [ ] **Step 4: Verify with a clean build**

Run: `npm run build`
Expected: exit 0, no warnings.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cart.ts tests/cart.test.ts src/app/[slug]/page.tsx src/app/[slug]/MenuPageClient.tsx
git commit -m "feat: add cart state and the customer menu page"
```

---

### Task 8: Cart review and submission (`/[slug]/cart`)

**Files:**
- Create: `src/app/[slug]/cart/page.tsx`
- Create: `src/app/[slug]/cart/CartPageClient.tsx`

**Interfaces:**
- Consumes: Task 6's `POST /api/b/[slug]/orders` (`{ idempotencyKey, lines }` → `{ token, code, totalCents }`), Task 7's `loadCart`/`saveCart`/`setQty`.
- Produces: nothing new for later tasks — Phase 5 builds `/o/[token]`, which this page navigates to on success.

`src/app/[slug]/cart/page.tsx` is a server component rendering `<CartPageClient slug={slug} />` (no server-side data fetch needed; the cart lives in `localStorage`, read client-side).

`CartPageClient`:
- On mount, `loadCart(slug)`; if empty, show "Your cart is empty" with a link back to `/[slug]`.
- Also fetches `GET /api/b/[slug]/menu` on mount to resolve each cart line's current `name`/`priceCents` for display (the cart only stores `menuItemId`/`qty`) and to show a client-side preview total — labeled only as a preview; the real total comes back from the order-creation response.
- Each line shows name, a quantity stepper (calling `setQty` + `saveCart` + re-render), and its line total.
- One *Place order* button. On tap: disable the button, show a spinner, generate an idempotency key once (`crypto.randomUUID()`, generated on mount and held in state so a retried click after a network failure reuses the same key rather than minting a new one each time), `POST` to `/api/b/[slug]/orders` with the cart's lines and that key.
- On success: clear the cart (`saveCart(slug, [])`) and navigate to `/o/[token]` (the ticket page; `window.location.href` or `next/navigation`'s `redirect` is fine even though that page does not exist until Phase 5 — this task does not build it).
- On a `409` naming a dropped item: show that item's name in an error message and remove it from the cart (`setQty` to 0 for that `menuItemId`) so retrying does not fail the same way.
- On any other failure (`400`, `429`, `500`): show a generic error message and re-enable the button.

- [ ] **Step 1: Build the page**

- [ ] **Step 2: Verify with a clean build**

Run: `npm run build`
Expected: exit 0, no warnings.

- [ ] **Step 3: Commit**

```bash
git add src/app/[slug]/cart/page.tsx src/app/[slug]/cart/CartPageClient.tsx
git commit -m "feat: add cart review and order submission page"
```
