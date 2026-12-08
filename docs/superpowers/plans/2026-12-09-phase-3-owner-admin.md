# Phase 3 — Owner Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each account's owner full CRUD over their own menu, staff, events and settings, with every route and screen scoped to the owner's own `accountId` and nothing else.

**Architecture:** Seven new Route Handlers under `/api/admin/*`, each gated by the existing `requireOwner(cookieValue, slug)` from `src/lib/auth.ts`; four new client-component screens under `/[slug]/admin/*` that call those routes; two schema migrations (`MenuItem.archived`, `Account.codePrefix`) needed by this phase's delete and settings behavior.

**Tech Stack:** Next.js 15 Route Handlers, Prisma 6.19.3 against Neon Postgres, argon2 for any password write, Vitest against the real dev database (established pattern — see `tests/api-me-password.test.ts`).

**Spec:** `docs/spec.md`

## Global Constraints

- Every admin route takes `slug` and resolves tenancy **only** through `requireOwner(cookieValue, slug)` from `src/lib/auth.ts` — never a slug-less helper, never `params`/body `accountId` trusted directly. This continues the pattern `/api/me/password` already established for a route the spec itself lists with no slug.
- `slug` travels in the JSON body for `POST`/`PATCH`, and in the query string (`?slug=...`) for `GET`/`DELETE` (a `DELETE` body is easy to drop in transit; a query string isn't).
- A resource belonging to another account is `404`, never `403`.
- `username` is unique per account (`@@unique([accountId, username])`), not globally.
- Users are deactivated (`active: false`), never deleted.
- Money stays an integer (`priceCents`); never a float.
- Any password write (`POST /api/admin/staff`, `PATCH /api/admin/staff/[id]` with a new `password`) is argon2id-hashed and sets `mustChangePassword: true`; minimum length 8 characters, same as signup and change-password.
- Owner-only (`requireOwner`) for every route in this phase — no cashier access anywhere.
- Rate limiting is **out of scope for this phase**. None of these routes are in the spec's rate-limited list (`/api/b/[slug]/orders`, `/api/b/[slug]/session`, `/api/signup`); that lands in Phase 4.
- No new test-infrastructure dependency (no RTL/Playwright) — the four admin screens in Task 6 are thin fetch-wrappers around already-tested routes and are verified by `npm run build`, the same precedent Phase 2 used for its stub screens (`/[slug]/till`, `/[slug]/admin`).

## Review Focus

- **`staffDiscountPct` outside 0–100.** The spec calls it "whole percent, 0-100" on both `Account` and `Event`; a reasonable owner expects the API to reject 150 or -5, not silently store it and corrupt every later discount calculation. Tested in Task 4 (event) and Task 5 (account).
- **`priceCents` not a non-negative integer.** "Money is integer piastres" is a project-wide rule; a negative price or a float sent to menu create/update must be rejected, not stored and later corrupt totals. Tested in Task 2.
- **Unsetting the only current event.** The spec says isCurrent is "the one the public menu and till point at" — `PATCH` must not be able to leave an account with zero current events (only creating a new current event, or explicitly setting a different one current, may change who holds it). Tested in Task 4.
- **Duplicate username within one account vs. across accounts.** `ahmed` must be rejected a second time inside Morabba3-9 (`409`) but is explicitly allowed to also exist inside Choco (spec: "Allowed by design"). Tested in Task 3.
- **Password minimum length on the two new password-writing paths.** Staff creation's starting password and an owner's password reset must both enforce the same 8-character minimum already enforced at signup and change-password — easy to forget on a second and third code path. Tested in Task 3.

---

### Task 1: Schema — `MenuItem.archived`, `Account.codePrefix`, and the default-prefix helper

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_add_menu_item_archived/migration.sql` (Prisma-generated, plain `@default(false)` column — no hand-editing needed)
- Create: `prisma/migrations/<ts>_add_account_code_prefix/migration.sql` (hand-written — see Step 5)
- Create: `src/lib/codePrefix.ts`
- Modify: `prisma/seed.ts`
- Modify: `src/app/api/signup/route.ts`
- Test: `tests/code-prefix.test.ts`
- Test: `tests/seed-isolation.test.ts` (extend)
- Test: `tests/api-signup.test.ts` (extend)

**Interfaces:**
- Produces: `defaultCodePrefix(slug: string): string` from `src/lib/codePrefix.ts` — uppercases the slug's letters only (strips digits/hyphens), takes the first 2, pads with `X` if fewer than 2 letters exist. Used by `signup`'s account-creation step and available to Phase 5 later.
- Produces: `MenuItem.archived: boolean` and `Account.codePrefix: string` on every Prisma row from this point on — Task 2 consumes `archived`; Task 5 and Phase 5 consume `codePrefix`.

- [ ] **Step 1: Write the failing test for `defaultCodePrefix`**

```ts
import { describe, it, expect } from 'vitest'
import { defaultCodePrefix } from '../src/lib/codePrefix'

describe('defaultCodePrefix', () => {
  it('takes the first two letters of the slug, uppercased', () => {
    expect(defaultCodePrefix('choco')).toBe('CH')
  })
  it('skips digits and hyphens', () => {
    expect(defaultCodePrefix('morabba3-9')).toBe('MO')
  })
  it('pads with X when the slug has fewer than two letters', () => {
    expect(defaultCodePrefix('9')).toBe('XX')
    expect(defaultCodePrefix('a9')).toBe('AX')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/code-prefix.test.ts`
Expected: FAIL — `src/lib/codePrefix.ts` does not exist.

- [ ] **Step 3: Implement `defaultCodePrefix` in `src/lib/codePrefix.ts`**

Strip everything but `a-zA-Z` from the slug, uppercase it, concatenate with `'XX'`, take the first 2 characters of that concatenation.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/code-prefix.test.ts`
Expected: PASS, 4/4.

- [ ] **Step 5: Add `MenuItem.archived` and `Account.codePrefix` to `prisma/schema.prisma`, write both migrations**

Add to `MenuItem`: `archived Boolean @default(false)` (any position after `available`). Add to `Account`, directly above the `codePrefix` field, this comment: `// No @default: every Account-creating path (signup, seed) must supply this explicitly — see migration <ts>_add_account_code_prefix for the backfill of rows that predate the column.` then `codePrefix String`.

Generate the first migration normally: `npx prisma migrate dev --name add_menu_item_archived` (plain additive column, Prisma can write this one unassisted).

Generate the second as an empty shell and hand-write it, the same technique Phase 2 used for the partial unique index: `npx prisma migrate dev --create-only --name add_account_code_prefix`, then replace its generated SQL with exactly:

```sql
ALTER TABLE "Account" ADD COLUMN "codePrefix" TEXT;
UPDATE "Account" SET "codePrefix" = 'CH' WHERE "slug" = 'choco';
UPDATE "Account" SET "codePrefix" = 'M9' WHERE "slug" = 'morabba3-9';
UPDATE "Account" SET "codePrefix" = UPPER(SUBSTRING(REGEXP_REPLACE("slug", '[^a-zA-Z]', '', 'g') || 'XX', 1, 2)) WHERE "codePrefix" IS NULL;
ALTER TABLE "Account" ALTER COLUMN "codePrefix" SET NOT NULL;
```

(`CH`/`M9` match the spec's own running example for the two seeded accounts rather than the generic two-first-letters rule, which would give `MO` for `morabba3-9`; the fourth line is a safety net for any row the first three don't cover.) Then apply it: `npx prisma migrate dev` (applies the pending migration against the dev database).

- [ ] **Step 6: Update `prisma/seed.ts` and `src/app/api/signup/route.ts`**

In `seed.ts`, add `codePrefix: 'CH'` to Choco's `account.upsert` `create`/`update` data and `codePrefix: 'M9'` to Morabba3-9's, with a one-line comment pointing at the migration's own comment so the two don't drift apart. In `signup/route.ts`, import `defaultCodePrefix` and add `codePrefix: defaultCodePrefix(slug)` to the `tx.account.create` call.

- [ ] **Step 7: Extend `tests/seed-isolation.test.ts` and `tests/api-signup.test.ts`, run seed, run both**

Add an assertion to `seed-isolation.test.ts` that Choco's account has `codePrefix: 'CH'` and Morabba3-9's has `codePrefix: 'M9'`. Add an assertion to `api-signup.test.ts` that a freshly signed-up account (slug without this account already covers at least one letters-only case) gets `codePrefix` equal to `defaultCodePrefix(thatSlug)`.

Run: `npm run prisma:seed && npx vitest run tests/code-prefix.test.ts tests/seed-isolation.test.ts tests/api-signup.test.ts`
Expected: PASS, all tests green.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations prisma/seed.ts src/lib/codePrefix.ts src/app/api/signup/route.ts tests/code-prefix.test.ts tests/seed-isolation.test.ts tests/api-signup.test.ts
git commit -m "feat: add MenuItem.archived and Account.codePrefix columns"
```

---

### Task 2: Menu CRUD

**Files:**
- Create: `src/app/api/admin/menu/route.ts` (GET, POST)
- Create: `src/app/api/admin/menu/[id]/route.ts` (PATCH, DELETE)
- Modify: `src/lib/auth.ts` (add `readSessionCookie`)
- Test: `tests/api-admin-menu.test.ts`

**Interfaces:**
- Consumes: `requireOwner(cookieValue, slug)` from `src/lib/auth.ts`; `MenuItem.archived` from Task 1.
- Produces: `readSessionCookie(request: Request): string | undefined` in `src/lib/auth.ts` — reads the `session` cookie out of a raw `Request`'s `cookie` header (lift the existing private helper out of `src/app/api/me/password/route.ts` rather than writing a third copy; leave that file's own copy as-is, every route from here on imports this one).

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest'
import { GET, POST } from '../src/app/api/admin/menu/route'
import { PATCH, DELETE } from '../src/app/api/admin/menu/[id]/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

// helper: ownerCookie(slug) signs in as that account's seeded owner

describe('GET /api/admin/menu', () => {
  it("excludes archived items and the other account's items", async () => { /* ... */ })
})

describe('POST /api/admin/menu', () => {
  it('rejects a negative priceCents', async () => { /* expect 400 */ })
  it('rejects a non-integer priceCents', async () => { /* expect 400, e.g. 450.5 */ })
  it('creates an item scoped to the signed-in owner\'s account', async () => { /* ... */ })
})

describe('PATCH /api/admin/menu/[id]', () => {
  it("returns 404 for an item belonging to the other account", async () => { /* Choco cookie, Morabba3-9 item id */ })
})

describe('DELETE /api/admin/menu/[id]', () => {
  it('hard-deletes an item with no order history', async () => { /* row gone after */ })
  it('soft-deletes (available:false, archived:true) an item that has order lines', async () => { /* row still present */ })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-admin-menu.test.ts`
Expected: FAIL — the route files don't exist yet.

- [ ] **Step 3: Implement `readSessionCookie` in `src/lib/auth.ts`, then the four handlers**

`readSessionCookie` is the same body as the private `readCookie` in `api/me/password/route.ts`, parameterized to `SESSION_COOKIE_NAME`. Each handler: read the cookie, parse `slug` (query string for GET, body for POST/PATCH, query string for DELETE), call `requireOwner`, map `UnauthenticatedError` → `401`, `TenantMismatchError`/`ForbiddenRoleError` → `404`. `GET` returns items `where: { accountId, archived: false }, orderBy: { sortOrder: 'asc' }`. `POST` validates `name` (non-empty string) and `priceCents` (`Number.isInteger` and `>= 0`), sets `sortOrder` to the account's current item count. `PATCH` loads the item by `id`, `404`s if its `accountId` doesn't match the owner's, then applies any of the given fields (same `priceCents` validation when present). `DELETE` loads the item the same way, checks `prisma.orderLine.count({ where: { menuItemId: id } })`; `0` → `prisma.menuItem.delete`; `> 0` → `prisma.menuItem.update({ data: { available: false, archived: true } })`. Both return `204`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-admin-menu.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/menu src/lib/auth.ts tests/api-admin-menu.test.ts
git commit -m "feat: add owner-scoped menu CRUD routes"
```

---

### Task 3: Staff CRUD

**Files:**
- Create: `src/app/api/admin/staff/route.ts` (GET, POST)
- Create: `src/app/api/admin/staff/[id]/route.ts` (PATCH)
- Test: `tests/api-admin-staff.test.ts`

**Interfaces:**
- Consumes: `requireOwner`, `readSessionCookie` from Task 2.
- Produces: nothing further tasks consume directly.

- [ ] **Step 1: Write the failing tests**

```ts
describe('POST /api/admin/staff', () => {
  it('rejects a password under 8 characters', async () => { /* 400 */ })
  it('rejects a duplicate username within the same account', async () => { /* 409, existing seeded username */ })
  it("allows the same username that already exists in the other account", async () => { /* 201 — e.g. 'ahmed' created under Choco */ })
})

describe('PATCH /api/admin/staff/[id]', () => {
  it('rejects a reset password under 8 characters', async () => { /* 400 */ })
  it('sets mustChangePassword back to true when the password is reset', async () => { /* ... */ })
  it('returns 404 for a user belonging to the other account', async () => { /* Choco cookie, Morabba3-9 user id */ })
  it('refuses to deactivate the last active owner', async () => { /* 400, seeded account has exactly one owner */ })
  it('refuses to demote the last active owner to CASHIER', async () => { /* 400 */ })
  it('allows deactivating an owner when another active owner still exists', async () => { /* create a 2nd owner first, then it succeeds */ })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-admin-staff.test.ts`
Expected: FAIL — route files don't exist yet.

- [ ] **Step 3: Implement the handlers**

`GET` returns all users (`active` true and false) `where: { accountId }`. `POST` validates `username`/`displayName`/`role` (`'OWNER'|'CASHIER'`) and `password.length >= 8`, hashes with argon2, `mustChangePassword: true`; catch `Prisma.PrismaClientKnownRequestError` with `code === 'P2002'` → `409`. `PATCH` loads the user, `404`s on account mismatch; before applying `active: false` or `role: 'CASHIER'` to a user whose *current* role is `OWNER`, run `prisma.user.count({ where: { accountId, role: 'OWNER', active: true, id: { not: userId } } })` — if `0`, return `400` ("An account must keep at least one active owner."); otherwise apply the update (a new `password` also validated `>= 8` chars, hashed, and paired with `mustChangePassword: true`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-admin-staff.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/staff tests/api-admin-staff.test.ts
git commit -m "feat: add owner-scoped staff CRUD routes with last-owner guard"
```

---

### Task 4: Events

**Files:**
- Create: `src/app/api/admin/events/route.ts` (GET, POST)
- Create: `src/app/api/admin/events/[id]/route.ts` (PATCH)
- Test: `tests/api-admin-events.test.ts`

**Interfaces:**
- Consumes: `requireOwner`, `readSessionCookie` from Task 2. The partial unique index `Event_one_current_per_account` from Phase 2 is the backstop this task's transactions must not violate.
- Produces: nothing further tasks consume directly.

- [ ] **Step 1: Write the failing tests**

```ts
describe('POST /api/admin/events', () => {
  it('creates a new current event and un-currents the previous one', async () => { /* old event isCurrent:false afterward */ })
})

describe('PATCH /api/admin/events/[id]', () => {
  it('setting isCurrent:true on one event un-currents the account\'s other current event', async () => { /* ... */ })
  it('rejects unsetting isCurrent on the account\'s only current event', async () => { /* 400 */ })
  it('rejects staffDiscountPct outside 0-100', async () => { /* 400, e.g. 150 and -5 */ })
  it("returns 404 for an event belonging to the other account", async () => { /* Choco cookie, Morabba3-9 event id */ })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-admin-events.test.ts`
Expected: FAIL — route files don't exist yet.

- [ ] **Step 3: Implement the handlers**

`GET` returns `where: { accountId }`. `POST` validates `name` (non-empty string), then in one `prisma.$transaction`: `updateMany({ where: { accountId, isCurrent: true }, data: { isCurrent: false } })` followed by `event.create({ data: { accountId, name, isCurrent: true, orderingOpen: true, staffDiscountPct: <account's current staffDiscountPct> } })`. `PATCH` loads the event, `404`s on account mismatch; validates `staffDiscountPct` (`Number.isInteger`, `0..100`) when given; if `isCurrent: true` is given, runs the same unset-others-then-set transaction; if `isCurrent: false` is given and this event is currently the account's only current one, return `400` without writing (a plain `findFirst` check for another `isCurrent: true` row on the account, outside the transaction, is enough — no concurrent-event-creation race matters here since this is an owner-only, not-time-critical admin action).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-admin-events.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/events tests/api-admin-events.test.ts
git commit -m "feat: add owner-scoped event CRUD routes preserving one-current invariant"
```

---

### Task 5: Account settings

**Files:**
- Create: `src/app/api/admin/account/route.ts` (PATCH)
- Test: `tests/api-admin-account.test.ts`

**Interfaces:**
- Consumes: `requireOwner`, `readSessionCookie` from Task 2.
- Produces: nothing further tasks consume directly.

- [ ] **Step 1: Write the failing tests**

```ts
describe('PATCH /api/admin/account', () => {
  it('updates name, currency, staffDiscountPct and codePrefix', async () => { /* ... */ })
  it('rejects staffDiscountPct outside 0-100', async () => { /* 400 */ })
  it('rejects a codePrefix that is not exactly 2 characters', async () => { /* 400 */ })
  it("never touches the other account's row", async () => { /* Choco cookie patches name; Morabba3-9's row unchanged */ })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-admin-account.test.ts`
Expected: FAIL — route file doesn't exist yet.

- [ ] **Step 3: Implement the handler**

Validate each present field: `name` non-empty string, `currency` non-empty string, `staffDiscountPct` integer `0..100`, `codePrefix` exactly 2 characters (uppercase it before storing). `prisma.account.update({ where: { id: accountId }, data: { ...only the given fields } })` — `where: { id: accountId }` from the session is the whole tenant guard here; there is no separate resource id to mismatch, so no 404 path exists for this route.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-admin-account.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/account tests/api-admin-account.test.ts
git commit -m "feat: add owner-scoped account settings route"
```

---

### Task 6: Admin screens

**Files:**
- Modify: `src/app/[slug]/admin/page.tsx` (becomes a redirect-only server component)
- Create: `src/app/[slug]/admin/menu/page.tsx`
- Create: `src/app/[slug]/admin/staff/page.tsx`
- Create: `src/app/[slug]/admin/events/page.tsx`
- Create: `src/app/[slug]/admin/settings/page.tsx`

**Interfaces:**
- Consumes: all five route groups from Tasks 1–5, called via `fetch` from client components.
- Produces: nothing further tasks consume. No dedicated Vitest test — see Global Constraints; verified by the build step below, consistent with Phase 2's stub-screen precedent.

- [ ] **Step 1: Rewrite `src/app/[slug]/admin/page.tsx`**

Keep the existing `requireOwner`/`TenantMismatchError` resolution exactly as the current stub does it (so an unknown or cross-tenant slug still 404s before any redirect), then `redirect(`/${slug}/admin/menu`)` on success instead of rendering text.

- [ ] **Step 2: Build each tab as a client component**

Each of `menu`, `staff`, `events`, `settings` is a server component shell (same `requireOwner` resolution as the existing stub, passing `slug` and the owner's `displayName` to a client component) rendering a client component that `fetch`s its route(s) from Tasks 1–5 on mount, and on every create/update/delete. Menu: list with inline price/name edit, an availability switch, add-item form, delete-with-confirm. Staff: list showing username/displayName/role/active/lastLoginAt, add-cashier-or-owner form (username, displayName, role, starting password), per-row reset-password and toggle-active actions. Events: list, "New event" button, a per-row "Close ordering" switch (`orderingOpen`) and "Make current" action. Settings: a form for `name`, `currency`, `staffDiscountPct`, `codePrefix`. Surface the route's error message on failure (toast or inline text — no specific component is prescribed).

- [ ] **Step 3: Run the build**

Run: `npm run build`
Expected: Compiles successfully, no type errors.

- [ ] **Step 4: Commit**

```bash
git add src/app/[slug]/admin
git commit -m "feat: add owner admin screens for menu, staff, events and settings"
```

---

## Self-Review

**Spec coverage:** Menu CRUD (Task 2), staff CRUD (Task 3), events (Task 4), account settings (Task 5), all four owner-admin screens (Task 6), and the Phase 2 partial-unique-index requirement is confirmed already satisfied (noted in Task 4's Interfaces, no new migration). `codePrefix` and `archived` — not in the spec's literal API table but required by its Screens section and its "soft-delete if it appears on any order" line respectively — are covered in Task 1/2.

**Type consistency:** `requireOwner`'s return shape (`{ userId, accountId, role, displayName }`) is used identically across Tasks 2–5. `readSessionCookie` is defined once (Task 2) and reused by name in Tasks 3–5.

**Proportion:** six tasks, each a handful of routes or screens behind one auth helper already built in Phase 2 — in line with Phase 2's own size.
