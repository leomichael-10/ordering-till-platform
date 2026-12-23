# Phase 2: Accounts and Auth — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a business sign up behind an invite code, let its staff sign in at `/[slug]/staff`, and make every subsequent staff request provably scoped to that business's `accountId` — never to another tenant's.

**Architecture:** A `jose`-signed JWT in an httpOnly cookie carries `{ userId, accountId, role, mustChangePassword }`. Edge middleware does the cheap, claims-only check (valid token? right role for `/admin/*`? must change password?) and redirects. Two pure, DB-backed helpers — `requireStaff(cookieValue, slug)` and `requireOwner(cookieValue, slug)` — do the expensive check every Node-runtime route/page actually needs: re-read `active` from the database, resolve the slug to an account, and compare it to the session's `accountId`. A mismatch or an unknown slug both throw the same `TenantMismatchError`, which callers turn into a `404` — so a cross-tenant request can never tell that another business's slug exists at all.

**Tech Stack:** Next.js 15 App Router (async `params`), `jose` for Edge-compatible JWT sign/verify, argon2 (already a dependency) for password hashing, Prisma 6.19.3, Vitest.

**Spec:** `docs/spec.md`

## Global Constraints

- Next.js 15: route `params` are `Promise<{ slug: string }>` in both Server Components and Route Handlers — always `await` them.
- Session cookie: httpOnly, secure, `SameSite=Lax`, holds a JWT signed with `SESSION_SECRET`, 16-hour expiry (spec, "Accounts and access").
- Passwords: argon2id, minimum 8 characters, no composition rules (spec verbatim).
- `accountId` always comes from the signed session, never from the URL slug or a request body. The slug is only ever used to look up which account to compare the session against.
- A resource belonging to another account returns `404`, never `403` (spec verbatim) — including an unknown/mistyped slug, which must be indistinguishable from a real cross-tenant mismatch.
- A wrong username and a wrong password return the same response shape and status (spec verbatim). Actual timing-attack resistance (constant-time delay) is out of scope for this phase.
- Reserved slugs blocked at signup: `api`, `signup`, `o`, `admin`, `till`, `staff`, `_next` (spec verbatim list).
- Rate-limiting (3/hour on `/api/signup`, 5/min on the session route) is explicitly deferred to a later pass across all public POST routes together — not part of this phase's done-criteria.
- Live (as-you-type) slug-availability checking on `/signup` is deferred; submit-time rejection on a taken slug is still required and in scope.
- Integration tests run against the real Neon dev database, scoped to known seeded tenant `accountId`s (Choco / Morabba3-9 from `prisma/seed.ts`), per the pattern `tests/seed-isolation.test.ts` already established. Never delete or truncate the seed fixtures; any row a test creates is cleaned up in a `finally` block.
- Seeded fixtures already exist and must not be re-created: Choco cashier `omar` / `<SEED_CHOCO_CASHIER_PASSWORD>` (`mustChangePassword: true`), Choco owner `owner` / `<SEED_CHOCO_OWNER_PASSWORD>`, Morabba3-9 cashier `ahmed` / `<SEED_MORABBA3_CASHIER_PASSWORD>`, Morabba3-9 owner `owner` / `<SEED_MORABBA3_OWNER_PASSWORD>`.

## Review Focus

- **Deactivated user, still-valid token.** A cashier deactivated mid-shift must lose access on their *next* request, not wait out the token's 16-hour expiry — the spec calls this out explicitly. Covered in Task 3.
- **Username enumeration via login responses.** An unknown username and a correct-username-wrong-password must produce the identical status and body — a naive implementation returns different messages for each. Covered in Task 4.
- **Duplicate slug at signup crashes instead of rejecting cleanly.** Submitting a slug that's already taken must return a clean validation error, not an unhandled Prisma `P2002` turning into a raw `500`. Covered in Task 5.
- **Reserved slug silently accepted.** Signing up with slug `admin` or `api` would create a business whose own path collides with the app's routes. Covered in Task 5.
- **Expired or tampered token degrades to signed-out, not a crash.** A token signed with a different secret, or past its 16-hour expiry, must make `verifySessionToken` return `null` (and callers treat that as unauthenticated) rather than throwing past the caller. Covered in Task 3 (helper level) and Task 7 (middleware level).

---

### Task 1: Session tokens

**Files:**
- Create: `src/lib/session.ts`
- Test: `tests/session.test.ts`
- Modify: `package.json` (add dependency `jose`)

**Interfaces:**
- Produces (used by every later task):
  - `SESSION_COOKIE_NAME: string` — the cookie name (`"session"`).
  - `type SessionPayload = { userId: string; accountId: string; role: 'OWNER' | 'CASHIER'; mustChangePassword: boolean }`
  - `createSessionToken(payload: SessionPayload): Promise<string>`
  - `verifySessionToken(token: string): Promise<SessionPayload | null>` — returns `null` on any failure (bad signature, malformed token, expired), never throws.

- [ ] **Step 1: Install `jose`**

Run: `npm install jose`
Expected: `package.json` dependencies gain `"jose": "^..."`. `jose` is used because it runs on both the Node and Edge runtimes — `jsonwebtoken` does not work in Next.js Edge middleware.

- [ ] **Step 2: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { createSessionToken, verifySessionToken, type SessionPayload } from '../src/lib/session'

const payload: SessionPayload = {
  userId: 'user_1', accountId: 'acct_1', role: 'CASHIER', mustChangePassword: false,
}

describe('session tokens', () => {
  it('round-trips a signed token back to the same payload', async () => {
    const token = await createSessionToken(payload)
    const result = await verifySessionToken(token)
    expect(result).toEqual(payload)
  })

  it('rejects a token signed with a different secret', async () => {
    const token = await createSessionToken(payload)
    const originalSecret = process.env.SESSION_SECRET
    process.env.SESSION_SECRET = 'a-completely-different-secret-value'
    const result = await verifySessionToken(token)
    process.env.SESSION_SECRET = originalSecret
    expect(result).toBeNull()
  })

  it('rejects garbage input instead of throwing', async () => {
    await expect(verifySessionToken('not-a-real-token')).resolves.toBeNull()
  })

  it('rejects a token past its expiry', async () => {
    const { SignJWT } = await import('jose')
    const secret = new TextEncoder().encode(process.env.SESSION_SECRET)
    const expiredToken = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(secret)
    await expect(verifySessionToken(expiredToken)).resolves.toBeNull()
  })
})
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/session.test.ts`
Expected: FAIL with "Cannot find module '../src/lib/session'" (or similar — the file doesn't exist yet).

- [ ] **Step 4: Implement `src/lib/session.ts`**

Use `jose`'s `SignJWT` (`.setProtectedHeader({ alg: 'HS256' })`, `.setExpirationTime('16h')`, `.sign(secretKey)`) and `jwtVerify`. Read `process.env.SESSION_SECRET` *inside* each function call (not once at module load) so the second test above, which mutates the env var between calls, actually exercises a fresh read — encode it with `new TextEncoder().encode(...)` each time. `verifySessionToken` wraps `jwtVerify` in try/catch and returns `null` on any thrown error; on success, pick exactly the four `SessionPayload` fields back off the verified claims (don't return `jose`'s extra standard claims like `iat`/`exp`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/session.test.ts`
Expected: PASS, 4/4.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/session.ts tests/session.test.ts
git commit -m "feat: add jose-based session token sign/verify"
```

---

### Task 2: Partial unique index for one current event, and prisma.config.ts

**Files:**
- Create: `prisma.config.ts`
- Create: `prisma/migrations/<timestamp>_event_one_current_per_account/migration.sql`
- Create: `tests/schema-constraints.test.ts`
- Modify: `package.json` (remove the `"prisma"` key)

**Interfaces:** None — this task has no code interface other tasks consume. It's schema/tooling only.

- [ ] **Step 1: Write the failing test**

The existing `tests/seed-isolation.test.ts` "clears isCurrent on any other event" test already proves the *application* resets drift on reseed. This test proves the *database itself* refuses a second current event even if some future code path forgets to reset one:

```typescript
import { describe, it, expect } from 'vitest'
import { prisma } from '../src/lib/prisma'

describe('database constraint: one current event per account', () => {
  it('rejects a second isCurrent=true event for the same account at the database level', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    let thrown: unknown = null
    let createdId: string | null = null
    try {
      const event = await prisma.event.create({
        data: { accountId: choco.id, name: 'Rogue duplicate current event', isCurrent: true, staffDiscountPct: 30 },
      })
      createdId = event.id
    } catch (error) {
      thrown = error
    } finally {
      if (createdId) await prisma.event.delete({ where: { id: createdId } })
    }
    expect(thrown).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/schema-constraints.test.ts`
Expected: FAIL — `expect(thrown).not.toBeNull()` fails because the create succeeded (no constraint exists yet), so `thrown` is still `null`.

- [ ] **Step 3: Create the empty migration**

Run: `npx prisma migrate dev --create-only --name event_one_current_per_account`
Expected: Since `schema.prisma` has no pending model changes, Prisma creates a new, empty (or comment-only) `migration.sql` under `prisma/migrations/<timestamp>_event_one_current_per_account/`. If the generated file is *not* empty (i.e. Prisma detected an unrelated schema diff), stop and investigate before continuing — do not hand-edit around an unexpected diff.

- [ ] **Step 4: Hand-write the partial unique index into that migration.sql**

Prisma's schema DSL has no `WHERE` clause for `@@unique`/`@@index`, so this constraint is added as raw SQL and deliberately **not** represented in `schema.prisma` at all (adding a plain `@@unique([accountId])` there would conflict with the existing non-unique `@@index([accountId, isCurrent])` and would describe a different, stricter constraint than what's actually enforced). Append:

```sql
-- CreateIndex
CREATE UNIQUE INDEX "Event_one_current_per_account" ON "Event"("accountId") WHERE "isCurrent" = true;
```

- [ ] **Step 5: Apply the migration**

Run: `npx prisma migrate dev`
Expected: migration applies cleanly against the Neon dev database with no drift warning.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx vitest run tests/schema-constraints.test.ts`
Expected: PASS — the `create` now rejects with a unique-constraint-violation error, caught and asserted non-null.

- [ ] **Step 7: Move the seed config into `prisma.config.ts`**

```typescript
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    seed: 'tsx prisma/seed.ts',
  },
})
```

Remove the `"prisma": { "seed": "tsx prisma/seed.ts" } }` key from `package.json` (keep the `"prisma:seed"` npm script as-is — that script just runs `tsx` directly and is unaffected by this move).

- [ ] **Step 8: Verify the seed command still resolves through the new config**

Run: `npx prisma migrate dev --help 2>&1 | head -5` to confirm no config-loading warning, then run: `npm run prisma:seed`
Expected: seed output `seeded account: Choco (choco)` / `seeded account: Morabba3-9 (morabba3-9)`, with no warning about `package.json#prisma` being deprecated (that warning should now be gone, since the deprecated key no longer exists) and no error resolving the schema path.

- [ ] **Step 9: Run the full existing suite to confirm nothing regressed**

Run: `npm test`
Expected: all previously-passing tests in `tests/seed-isolation.test.ts`, `tests/session.test.ts`, and the new `tests/schema-constraints.test.ts` still pass.

- [ ] **Step 10: Commit**

```bash
git add prisma.config.ts prisma/migrations package.json tests/schema-constraints.test.ts
git commit -m "chore: move Prisma seed config to prisma.config.ts; add partial unique index for one current event per account"
```

---

### Task 3: `requireStaff()` and `requireOwner()`

**Files:**
- Create: `src/lib/auth.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: Task 1's `SESSION_COOKIE_NAME`, `SessionPayload`, `createSessionToken`, `verifySessionToken`. The existing `prisma` singleton from `src/lib/prisma.ts`.
- Produces (used by Tasks 6 and 8):
  - `class UnauthenticatedError extends Error {}` — missing, malformed, or expired session.
  - `class TenantMismatchError extends Error {}` — valid session, but the slug resolves to a different account than the session's (or the slug resolves to no account at all).
  - `class ForbiddenRoleError extends Error {}` — valid session, correct tenant, but role isn't `OWNER` where `requireOwner` demands it.
  - `requireStaff(cookieValue: string | undefined, slug: string): Promise<{ userId: string; accountId: string; role: 'OWNER' | 'CASHIER'; displayName: string }>`
  - `requireOwner(cookieValue: string | undefined, slug: string): Promise<{ userId: string; accountId: string; role: 'OWNER'; displayName: string }>`

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { requireStaff, requireOwner, UnauthenticatedError, TenantMismatchError, ForbiddenRoleError } from '../src/lib/auth'

async function cookieFor(slug: string, username: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  return createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: user.mustChangePassword })
}

describe('requireStaff', () => {
  it('resolves for a cashier signed in to their own account', async () => {
    const cookie = await cookieFor('choco', 'omar')
    const result = await requireStaff(cookie, 'choco')
    expect(result.role).toBe('CASHIER')
  })

  it('rejects with TenantMismatchError when the cookie is for a different account than the slug', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireStaff(cookie, 'morabba3-9')).rejects.toThrow(TenantMismatchError)
  })

  it('rejects with TenantMismatchError for a slug that does not exist', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireStaff(cookie, 'no-such-business')).rejects.toThrow(TenantMismatchError)
  })

  it('rejects with UnauthenticatedError when there is no cookie', async () => {
    await expect(requireStaff(undefined, 'choco')).rejects.toThrow(UnauthenticatedError)
  })

  it('rejects a deactivated user even with a still-valid token', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await cookieFor('choco', 'omar')
    await prisma.user.update({ where: { id: omar.id }, data: { active: false } })
    try {
      await expect(requireStaff(cookie, 'choco')).rejects.toThrow(UnauthenticatedError)
    } finally {
      await prisma.user.update({ where: { id: omar.id }, data: { active: true } })
    }
  })
})

describe('requireOwner', () => {
  it('resolves for an owner', async () => {
    const cookie = await cookieFor('choco', 'owner')
    const result = await requireOwner(cookie, 'choco')
    expect(result.role).toBe('OWNER')
  })

  it('rejects a cashier with ForbiddenRoleError', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireOwner(cookie, 'choco')).rejects.toThrow(ForbiddenRoleError)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/auth.test.ts`
Expected: FAIL with "Cannot find module '../src/lib/auth'".

- [ ] **Step 3: Implement `src/lib/auth.ts`**

`requireStaff`: if `cookieValue` is falsy, throw `UnauthenticatedError`. Call `verifySessionToken`; if it returns `null`, throw `UnauthenticatedError`. Look up the `Account` by `slug`; if none, throw `TenantMismatchError`. If `account.id !== payload.accountId`, throw `TenantMismatchError`. Look up the `User` by `payload.userId`; if missing or `active` is `false`, throw `UnauthenticatedError` (an unauthenticated-not-tenant-mismatch, since this is about the session no longer being valid, not about which business it belongs to). Return `{ userId, accountId, role, displayName }` from the fresh database row (not from the token) for `role`/`displayName`, so a role change takes effect without waiting for re-login.

`requireOwner`: call `requireStaff` first; if `role !== 'OWNER'`, throw `ForbiddenRoleError`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/auth.test.ts`
Expected: PASS, 7/7.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests across all files pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth.ts tests/auth.test.ts
git commit -m "feat: add requireStaff/requireOwner tenant-scoped auth helpers"
```

---

### Task 4: Sign-in route — `POST /api/b/[slug]/session`

**Files:**
- Create: `src/app/api/b/[slug]/session/route.ts`
- Test: `tests/api-session.test.ts`

**Interfaces:**
- Consumes: Task 1's `createSessionToken`, `SESSION_COOKIE_NAME`. The existing `prisma` singleton. `argon2` (already a dependency, used the same way as `prisma/seed.ts`).
- Produces: `POST(request: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response>` at that route path — later consumed only by the `/[slug]/staff` page in Task 8 (as an HTTP call, not a function import).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/session/route'
import { verifySessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

function sessionRequest(slug: string, body: unknown) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/session`, { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/session', () => {
  it('signs in a known cashier and sets a session cookie scoped to their account', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const response = await sessionRequest('choco', { username: 'omar', password: '<SEED_CHOCO_CASHIER_PASSWORD>' })
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('HttpOnly')
    const token = setCookie.match(/session=([^;]+)/)?.[1]
    const payload = await verifySessionToken(decodeURIComponent(token ?? ''))
    expect(payload?.accountId).toBe(choco.id)
    expect(payload?.role).toBe('CASHIER')
  })

  it('returns the same status and body shape for an unknown username as for a wrong password', async () => {
    const unknownUser = await sessionRequest('choco', { username: 'nobody', password: 'whatever123' })
    const wrongPassword = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' })
    expect(unknownUser.status).toBe(wrongPassword.status)
    expect(await unknownUser.json()).toEqual(await wrongPassword.json())
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-session.test.ts`
Expected: FAIL with "Cannot find module '../src/app/api/b/[slug]/session/route'".

- [ ] **Step 3: Implement the route handler**

Resolve `slug` from the awaited `params`. Parse the JSON body as `{ username: string; password: string }`. Resolve the `Account` by slug; if missing, fall through to the same generic-failure response used for a bad username/password (don't distinguish "no such business" from "no such user" in the response). Look up the `User` by `{ accountId, username }`; if missing, or `active` is `false`, or `argon2.verify(user.passwordHash, password)` is `false`, return a `401` with a generic body such as `{ error: 'Invalid username or password' }` — identical for every one of those causes. On success: `createSessionToken({ userId, accountId, role, mustChangePassword })`, update `lastLoginAt`, and return a `200` `Response` whose `Set-Cookie` header sets the session cookie (`httpOnly`, `secure` when `NODE_ENV === 'production'`, `SameSite=Lax`, `Path=/`, `Max-Age` matching the 16-hour token expiry) with a body such as `{ role, mustChangePassword }`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-session.test.ts`
Expected: PASS, 2/2.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/b/[slug]/session tests/api-session.test.ts
git commit -m "feat: add staff sign-in route"
```

---

### Task 5: Signup route — `POST /api/signup`

**Files:**
- Create: `src/app/api/signup/route.ts`
- Test: `tests/api-signup.test.ts`

**Interfaces:**
- Consumes: Task 1's `createSessionToken`. The existing `prisma` singleton.
- Produces: `POST(request: Request): Promise<Response>` at `/api/signup` — consumed only by the `/signup` page in Task 8 (as an HTTP call).

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/signup/route'
import { prisma } from '../src/lib/prisma'

function signupRequest(body: unknown) {
  return POST(new Request('http://localhost/api/signup', { method: 'POST', body: JSON.stringify(body) }))
}

const validInviteCode = process.env.INVITE_CODE as string

describe('POST /api/signup', () => {
  it('rejects a request with a missing or wrong invite code, and creates nothing', async () => {
    const response = await signupRequest({
      businessName: 'Test Biz', slug: 'phase2-test-biz-no-invite',
      username: 'owner', password: 'StartingPass123', inviteCode: 'wrong-code',
    })
    expect(response.status).toBe(401)
    const account = await prisma.account.findUnique({ where: { slug: 'phase2-test-biz-no-invite' } })
    expect(account).toBeNull()
  })

  it('rejects a reserved slug', async () => {
    const response = await signupRequest({
      businessName: 'Admin Biz', slug: 'admin',
      username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
    })
    expect(response.status).toBe(400)
  })

  it('rejects a slug that is already taken', async () => {
    const response = await signupRequest({
      businessName: 'Fake Choco', slug: 'choco',
      username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
    })
    expect(response.status).toBe(409)
  })

  it('creates an account, its owner, and a current "First event" with a valid invite code', async () => {
    const slug = 'phase2-test-biz-happy-path'
    try {
      const response = await signupRequest({
        businessName: 'Test Biz', slug,
        username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
      })
      expect(response.status).toBe(200)
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const owner = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username: 'owner' } } })
      expect(owner.role).toBe('OWNER')
      const events = await prisma.event.findMany({ where: { accountId: account.id } })
      expect(events).toHaveLength(1)
      expect(events[0].isCurrent).toBe(true)
      expect(events[0].name).toBe('First event')
    } finally {
      await prisma.account.deleteMany({ where: { slug: 'phase2-test-biz-happy-path' } })
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-signup.test.ts`
Expected: FAIL with "Cannot find module '../src/app/api/signup/route'".

- [ ] **Step 3: Implement the route handler**

Parse the JSON body as `{ businessName, slug, username, password, inviteCode }`. If `inviteCode !== process.env.INVITE_CODE`, return `401`. Validate `slug` against the reserved list `['api', 'signup', 'o', 'admin', 'till', 'staff', '_next']` and against a basic shape (lowercase letters, digits, hyphens) — reject non-matching with `400`. Check `prisma.account.findUnique({ where: { slug } })`; if it exists, return `409`. Validate `password.length >= 8`; reject with `400` otherwise. On success, in a single `prisma.$transaction`: create the `Account` (`name: businessName`, `slug`), create the `User` (`role: 'OWNER'`, `mustChangePassword: false` — they just chose this password themselves), and create the `Event` (`name: 'First event'`, `isCurrent: true`, `orderingOpen: true`, `staffDiscountPct` copied from the account's default `30`). Outside the transaction, `createSessionToken` for the new owner and return a `200` with the same `Set-Cookie` shape Task 4 uses, body `{ slug }`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-signup.test.ts`
Expected: PASS, 4/4.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/signup tests/api-signup.test.ts
git commit -m "feat: add invite-gated signup route"
```

---

### Task 6: Change-password route — `POST /api/me/password`

**Files:**
- Create: `src/app/api/me/password/route.ts`
- Test: `tests/api-me-password.test.ts`

**Interfaces:**
- Consumes: Task 1's `createSessionToken`, `SESSION_COOKIE_NAME`. Task 3's `requireStaff`, `UnauthenticatedError`. The existing `prisma` singleton.
- Produces: `POST(request: Request): Promise<Response>` at `/api/me/password` — consumed only by the `/[slug]/change-password` page in Task 8.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/me/password/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'
import argon2 from 'argon2'

async function passwordRequest(cookie: string, slug: string, body: unknown) {
  return POST(new Request(`http://localhost/api/me/password`, {
    method: 'POST',
    headers: { cookie: `session=${cookie}` },
    body: JSON.stringify({ ...body as object, slug }),
  }))
}

describe('POST /api/me/password', () => {
  it('rejects the wrong current password and changes nothing', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    const response = await passwordRequest(cookie, 'choco', { currentPassword: 'wrong', newPassword: 'NewPassword123' })
    expect(response.status).toBe(401)
    const stillSame = await prisma.user.findUniqueOrThrow({ where: { id: omar.id } })
    expect(stillSame.mustChangePassword).toBe(true)
  })

  it('changes the password and clears mustChangePassword on a correct current password', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    try {
      const response = await passwordRequest(cookie, 'choco', { currentPassword: '<SEED_CHOCO_CASHIER_PASSWORD>', newPassword: 'NewPassword123' })
      expect(response.status).toBe(200)
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: omar.id } })
      expect(updated.mustChangePassword).toBe(false)
      expect(await argon2.verify(updated.passwordHash, 'NewPassword123')).toBe(true)
    } finally {
      const resetHash = await argon2.hash('<SEED_CHOCO_CASHIER_PASSWORD>')
      await prisma.user.update({ where: { id: omar.id }, data: { passwordHash: resetHash, mustChangePassword: true } })
    }
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/api-me-password.test.ts`
Expected: FAIL with "Cannot find module '../src/app/api/me/password/route'".

- [ ] **Step 3: Implement the route handler**

Read the `session` cookie from the request's `cookie` header (parse it directly — no `next/headers` available outside a real Next.js request context, and this route only needs the one cookie). Also read `slug` from the JSON body (the client already knows which business's `/[slug]/change-password` page it's on; this route has no `[slug]` segment of its own). Call `requireStaff(cookieValue, slug)`; on `UnauthenticatedError` return `401`. Parse `{ currentPassword, newPassword }`. Look up the full `User` row by the `userId` `requireStaff` returned, verify `currentPassword` with `argon2.verify`; on failure return `401` and change nothing. Validate `newPassword.length >= 8` (`400` otherwise). Hash the new password, update the user (`passwordHash`, `mustChangePassword: false`). Re-sign the cookie via `createSessionToken` with `mustChangePassword: false` so a stale "must change" claim doesn't keep redirecting them, and return `200` with that `Set-Cookie` header and a body `{ role }` (the role `requireStaff` returned) so the change-password page in Task 8 can navigate straight to the right home screen.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/api-me-password.test.ts`
Expected: PASS, 2/2.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/me/password tests/api-me-password.test.ts
git commit -m "feat: add change-password route"
```

---

### Task 7: Middleware

**Files:**
- Create: `src/middleware.ts`
- Test: `tests/middleware.test.ts`

**Interfaces:**
- Consumes: Task 1's `SESSION_COOKIE_NAME`, `verifySessionToken`.
- Produces: default-exported `middleware(request: NextRequest): Promise<NextResponse>` and an exported `config = { matcher: [...] }`, both read directly by Next.js at request time — no later task imports these.

- [ ] **Step 1: Write the failing tests**

```typescript
import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import middleware from '../src/middleware'
import { createSessionToken } from '../src/lib/session'

function requestFor(path: string, cookie?: string) {
  const request = new NextRequest(new URL(path, 'http://localhost'))
  if (cookie) request.cookies.set('session', cookie)
  return request
}

describe('middleware', () => {
  it('redirects to /[slug]/staff when there is no session cookie', async () => {
    const response = await middleware(requestFor('/choco/till'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toContain('/choco/staff')
  })

  it('redirects to /[slug]/staff when the token is invalid', async () => {
    const response = await middleware(requestFor('/choco/admin', 'garbage-token'))
    expect(response.headers.get('location')).toContain('/choco/staff')
  })

  it('redirects a cashier away from /[slug]/admin/* to /[slug]/till', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'CASHIER', mustChangePassword: false })
    const response = await middleware(requestFor('/choco/admin', cookie))
    expect(response.headers.get('location')).toContain('/choco/till')
  })

  it('redirects to /[slug]/change-password when mustChangePassword is set', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'CASHIER', mustChangePassword: true })
    const response = await middleware(requestFor('/choco/till', cookie))
    expect(response.headers.get('location')).toContain('/choco/change-password')
  })

  it('passes a valid owner token through to /[slug]/admin', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'OWNER', mustChangePassword: false })
    const response = await middleware(requestFor('/choco/admin', cookie))
    expect(response.status).toBe(200)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/middleware.test.ts`
Expected: FAIL with "Cannot find module '../src/middleware'".

- [ ] **Step 3: Implement `src/middleware.ts`**

Extract `slug` from `request.nextUrl.pathname` (first path segment). Read the `session` cookie via `request.cookies.get(SESSION_COOKIE_NAME)?.value`. If missing, `NextResponse.redirect(new URL(\`/${slug}/staff\`, request.url))`. Otherwise `verifySessionToken`; if `null`, same redirect. If `payload.mustChangePassword` is `true`, redirect to `/${slug}/change-password`. If the path's second segment is `admin` and `payload.role !== 'OWNER'`, redirect to `/${slug}/till`. Otherwise `NextResponse.next()`.

```typescript
export const config = {
  matcher: ['/:slug/till/:path*', '/:slug/admin/:path*'],
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/middleware.test.ts`
Expected: PASS, 5/5.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/middleware.ts tests/middleware.test.ts
git commit -m "feat: add middleware guarding /[slug]/till and /[slug]/admin"
```

---

### Task 8: Screens — signup, staff sign-in, change-password, till/admin stubs

**Files:**
- Create: `src/app/signup/page.tsx`
- Create: `src/app/[slug]/staff/page.tsx`
- Create: `src/app/[slug]/change-password/page.tsx`
- Create: `src/app/[slug]/till/page.tsx`
- Create: `src/app/[slug]/admin/page.tsx`

**Interfaces:**
- Consumes: Task 4's `/api/b/[slug]/session` contract, Task 5's `/api/signup` contract, Task 6's `/api/me/password` contract (all called via `fetch` from client components — no function imports). Task 3's `requireStaff`/`requireOwner`/`TenantMismatchError` (imported directly, since these two pages are Server Components running in the same Node process).
- Produces: nothing further tasks consume — this is the leaf of the plan.

- [ ] **Step 1: Build `src/app/[slug]/till/page.tsx` and `src/app/[slug]/admin/page.tsx`**

Both are `async` Server Components taking `{ params }: { params: Promise<{ slug: string }> }`. Read the `session` cookie with `next/headers`'s `cookies()` (`(await cookies()).get('session')?.value`), await `params` for `slug`, then call `requireStaff(cookieValue, slug)` (till) or `requireOwner(cookieValue, slug)` (admin). Wrap the call in try/catch: on `TenantMismatchError`, call Next's `notFound()`; on any other thrown error (`UnauthenticatedError`, `ForbiddenRoleError`), redirect to `/${slug}/staff` with `redirect()` from `next/navigation` — this is defense-in-depth only, since Task 7's middleware should already have caught both cases before the request reaches here. On success, render a minimal placeholder: `Signed in as {displayName} ({role})`. These two files have no logic beyond what Tasks 3 and 7 already cover and prove with their own tests; verification for this step is the build/manual check in Step 6, not a new automated test.

- [ ] **Step 2: Build `src/app/[slug]/staff/page.tsx`**

A client component with a form (`username`, `password`). On submit, `fetch` `POST /api/b/${slug}/session` with the JSON body. On a non-`200` response, show "Invalid username or password" (the same message regardless of cause, matching Task 4's route). On `200`, read `{ role, mustChangePassword }` from the body and navigate: `mustChangePassword` → `/${slug}/change-password`; else `role === 'OWNER'` → `/${slug}/admin`; else → `/${slug}/till`.

- [ ] **Step 3: Build `src/app/[slug]/change-password/page.tsx`**

A client component with a form (`currentPassword`, `newPassword`). On submit, `fetch` `POST /api/me/password` with `{ currentPassword, newPassword, slug }`. On `200`, read `{ role }` from the body and navigate to `/${slug}/admin` for `OWNER` or `/${slug}/till` for `CASHIER` (same role-to-path mapping as Step 2's staff sign-in page).

- [ ] **Step 4: Build `src/app/signup/page.tsx`**

A client component with a form (`businessName`, `slug`, `username`, `password`, `inviteCode`). On submit, `fetch` `POST /api/signup`. On `200`, navigate to `/${slug}/admin`. On `409`, show "That business name is taken." On `401`, show "Invalid invite code." On `400`, show the slug/password validation message. No live slug-availability check (deferred per Global Constraints).

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: all tests across the whole project still pass (these pages introduce no new testable logic, so the count is unchanged from Task 7).

- [ ] **Step 6: Build check**

Run: `npm run build`
Expected: build succeeds — confirms all five pages compile, the dynamic `[slug]` routes resolve, and there's no type error from the awaited `params` pattern.

- [ ] **Step 7: Commit**

```bash
git add src/app/signup src/app/[slug]/staff src/app/[slug]/change-password src/app/[slug]/till src/app/[slug]/admin
git commit -m "feat: add signup, staff sign-in, change-password, and till/admin stub screens"
```
