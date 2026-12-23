# Phase 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the Next.js 15 + Prisma project, create the six-table
schema against a real Postgres (Neon) database, and seed two isolated
tenants (Choco, Morabba3-9) so that every later phase has real multi-tenant
data to build and test against.

**Architecture:** A single Next.js 15 App Router project with TypeScript
and Tailwind, using Prisma as the only database access layer. No app
routes/screens are built in this phase — Phase 1 produces the project
skeleton, the schema, a Prisma client singleton, and a seed script. Vitest
is added as the test runner and exercises the seeded data directly through
Prisma (no HTTP layer exists yet).

**Tech Stack:** Next.js 15 (App Router, TypeScript, Tailwind), Prisma +
`@prisma/client`, PostgreSQL (Neon in production; any reachable Postgres
for local dev), argon2 for password hashing, tsx (seed script runner),
Vitest (test runner).

**Spec:** `docs/spec.md` (see especially "Data model" and "Build order →
1. Foundation", and "Resolved open questions" for the two decisions made
before this plan was written)

## Global Constraints

- Stack is fixed: Next.js 15 App Router, TypeScript, Tailwind, Prisma,
  Postgres (Neon), deployed to Vercel. No other framework substitutions.
- Money is always an integer number of piastres/cents (`priceCents`,
  `totalCents`, etc.) — never a float, anywhere in the schema or code.
- Tenant isolation is the first rule: every tenant-owned row carries
  `accountId`, and every query that touches `User`, `MenuItem`, `Event`,
  `Order` or `OrderLine` must be scoped by it. (No queries exist yet in
  this phase, but the schema must support this for every later phase.)
- `accountId` is denormalised directly onto `Order` (not reached only
  through `Event`), per the spec's own stated rationale.
- Passwords are hashed with `argon2id`, minimum 8 characters, no
  composition rules.
- `username` is unique per account (`@@unique([accountId, username])`),
  never globally unique.
- Env vars for the whole project: `DATABASE_URL`, `SESSION_SECRET`,
  `NEXT_PUBLIC_BASE_URL`, `INVITE_CODE`. Only `DATABASE_URL` is read in
  this phase; the rest are declared in `.env.example` now so later phases
  don't need to revisit env setup.
- Users are deactivated (`active: false`), never deleted.
- Timezone: store UTC (Prisma's default `DateTime`), render Cairo time —
  no rendering exists yet in this phase, so this is a forward note only.

## Review Focus

- A re-run of the seed script during local development must not duplicate
  accounts, users, or menu items — it should be safe to run repeatedly.
  Test added to Task 3.
- The same username (e.g. `owner`) must be usable in two different
  accounts at once, proving the uniqueness constraint is per-account and
  not global — this is the concrete mechanism behind "ahmed can exist
  under both Choco and Morabba3-9." Test added to Task 3.
- Two accounts must never be able to share a `slug` — this is the entire
  basis of path-based tenant routing in every later phase. Test added to
  Task 3.
- Every seeded `priceCents` value must be a plain integer, never a float,
  matching the "money is integer piastres" global constraint. Test added
  to Task 3.
- The Prisma client helper must hand back the same singleton instance on
  repeated use, so Next.js dev-mode hot reload never opens a new pool of
  connections to Neon on every file save. Test added to Task 3.

---

## Task 1: Project scaffold

**Files:**
- Create (via `create-next-app` into a temp dir, then copied into the
  project root): `package.json`, `tsconfig.json`, `next.config.ts`,
  `postcss.config.mjs`, `src/app/layout.tsx`, `src/app/page.tsx`,
  `src/app/globals.css`, `public/`, `.eslintrc.json` or `eslint.config.mjs`,
  `next-env.d.ts`, `.gitignore`
- Create: `.gitignore` additions (append `.env` if `create-next-app`'s
  default doesn't already cover a bare `.env`)

**Interfaces:**
- Produces: a working Next.js 15 project at the repository root that
  builds with `npm run build`, with Tailwind already wired into
  `globals.css` and `app/layout.tsx`. Later tasks add `prisma/`, `src/lib/`
  and `tests/` alongside it.

- [ ] **Step 1: Scaffold a fresh Next.js 15 app in a scratch directory**

Run (from the scratchpad directory, not the project root, so the project
root — which already holds `docs/` and the original spec PDF — is never
treated as a non-empty target by the CLI):

```bash
npx create-next-app@latest casheir-scaffold --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --no-turbopack --use-npm --yes
```

- [ ] **Step 2: Copy the generated project files into the project root**

Copy everything `create-next-app` produced (`package.json`,
`package-lock.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`,
`src/`, `public/`, the eslint config, `next-env.d.ts`, `.gitignore`) from
`casheir-scaffold/` into `c:\Users\miche\OneDrive\Desktop\casheir`,
without touching the existing `docs/` folder or the original spec PDF.

- [ ] **Step 3: Install dependencies in the project root**

Run: `npm install`
Expected: completes with no errors, creates/updates `node_modules/` and
`package-lock.json` in the project root.

- [ ] **Step 4: Append `.env` to `.gitignore` if it isn't already ignored**

Check `.gitignore` for a line that already matches a bare `.env` (not just
`.env*.local`). If none exists, append a `.env` line — Task 2 will put real
database credentials in that file and it must never be committed.

- [ ] **Step 5: Initialize git and make the first commit**

```bash
git init
git add -A
git commit -m "chore: scaffold Next.js 15 project"
```

- [ ] **Step 6: Verify the scaffold builds**

Run: `npm run build`
Expected: build succeeds (exit code 0), producing a default Next.js home
page.

- [ ] **Step 7: Commit the spec docs if not already included**

The `docs/` folder (including `docs/spec.md` and the original spec PDF)
should already be present in the repository root from before this task
started. Confirm with `git status` that it was captured by Step 5's
`git add -A` / commit; if git shows it as untracked (e.g. because it was
added after Step 5 ran), stage and commit it now:

```bash
git add docs
git commit -m "docs: add build spec"
```

---

## Task 2: Prisma schema, env vars, and migration

**Files:**
- Modify: `package.json` (add `prisma`, `@prisma/client`, `argon2`
  dependencies; `tsx`, `vitest` dev dependencies; add `"prisma": {"seed":
  "tsx prisma/seed.ts"}` block and `test`, `prisma:migrate`, `prisma:seed`
  scripts)
- Create: `prisma/schema.prisma`
- Create: `.env.example`
- Create: `.env` (not committed — holds the real `DATABASE_URL` for local
  development)

**Interfaces:**
- Consumes: the Next.js project from Task 1.
- Produces: a validated Prisma schema with models `Account`, `User`,
  `Event`, `MenuItem`, `Order`, `OrderLine` and enums `Role`,
  `OrderStatus`, migrated into a real Postgres database, ready for
  `@prisma/client` to be imported against in Task 3.

- [ ] **Step 1: Install Prisma, the Prisma client, and argon2**

```bash
npm install prisma @prisma/client argon2
npm install -D tsx vitest
```

- [ ] **Step 2: Add `.env.example`**

```
DATABASE_URL="postgresql://user:password@host/dbname?sslmode=require"
SESSION_SECRET="replace-with-a-long-random-string"
NEXT_PUBLIC_BASE_URL="http://localhost:3000"
INVITE_CODE="replace-with-an-invite-code"
```

- [ ] **Step 3: Create a local `.env` with a real `DATABASE_URL`**

This step needs a real reachable Postgres connection string before it can
be completed — a Neon branch for this project, or any local Postgres
instance for development (Prisma's `postgresql` provider works
identically against either; Neon is only the production target). **Pause
here and get this value from the user if it is not already available**
before continuing to Step 6.

Copy `.env.example` to `.env` and fill in the real `DATABASE_URL`. Leave
the other three variables as placeholders for now — nothing reads them
until Phase 2.

- [ ] **Step 4: Write `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Account {
  id               String   @id @default(cuid())
  name             String
  slug             String   @unique
  currency         String   @default("EGP")
  staffDiscountPct Int      @default(30)
  createdAt        DateTime @default(now())

  users     User[]
  menuItems MenuItem[]
  events    Event[]
  orders    Order[]
}

enum Role {
  OWNER
  CASHIER
}

model User {
  id                 String    @id @default(cuid())
  accountId          String
  username           String
  passwordHash       String
  displayName        String
  role               Role      @default(CASHIER)
  active             Boolean   @default(true)
  mustChangePassword Boolean   @default(true)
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
  name             String
  orderingOpen     Boolean  @default(true)
  staffDiscountPct Int
  isCurrent        Boolean  @default(false)
  createdAt        DateTime @default(now())

  account Account @relation(fields: [accountId], references: [id], onDelete: Cascade)
  orders  Order[]

  @@index([accountId, isCurrent])
}

model MenuItem {
  id         String   @id @default(cuid())
  accountId  String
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
  id             String      @id @default(cuid())
  accountId      String
  eventId        String
  token          String      @unique
  code           String
  status         OrderStatus @default(PLACED)
  version        Int         @default(0)
  idempotencyKey String      @unique
  staffDiscount  Boolean     @default(false)
  discountPct    Int         @default(0)
  subtotalCents  Int         @default(0)
  giftCents      Int         @default(0)
  discountCents  Int         @default(0)
  totalCents     Int         @default(0)
  note           String?
  claimedById    String?
  paidById       String?
  cancelledById  String?
  placedAt       DateTime    @default(now())
  claimedAt      DateTime?
  paidAt         DateTime?
  cancelledAt    DateTime?
  updatedAt      DateTime    @updatedAt

  account     Account     @relation(fields: [accountId], references: [id], onDelete: Cascade)
  event       Event       @relation(fields: [eventId], references: [id], onDelete: Cascade)
  claimedBy   User?       @relation("claimedBy", fields: [claimedById], references: [id], onDelete: SetNull)
  paidBy      User?       @relation("paidBy", fields: [paidById], references: [id], onDelete: SetNull)
  cancelledBy User?       @relation("cancelledBy", fields: [cancelledById], references: [id], onDelete: SetNull)
  lines       OrderLine[]

  @@unique([eventId, code])
  @@index([accountId, eventId, status, placedAt])
  @@index([accountId, updatedAt])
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

- [ ] **Step 5: Validate the schema (no database connection required)**

```bash
npx prisma format
npx prisma validate
```

Expected: both succeed with no errors — this checks schema syntax only,
not connectivity.

- [ ] **Step 6: Run the initial migration against the real database**

Requires Step 3's `DATABASE_URL` to be set to a reachable Postgres
instance.

```bash
npx prisma migrate dev --name init
```

Expected: succeeds, creates `prisma/migrations/<timestamp>_init/`, and the
six tables plus two enum types exist in the target database.

- [ ] **Step 7: Add npm scripts**

In `package.json`, add:

```json
{
  "scripts": {
    "prisma:migrate": "prisma migrate dev",
    "prisma:seed": "tsx prisma/seed.ts",
    "test": "vitest run"
  },
  "prisma": {
    "seed": "tsx prisma/seed.ts"
  }
}
```

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json prisma/schema.prisma prisma/migrations .env.example .gitignore
git commit -m "feat: add Prisma schema and initial migration"
```

(`.env` is intentionally not staged — it is gitignored per Task 1 Step 4.)

---

## Task 3: Prisma client singleton, seed script, and isolation smoke test

**Files:**
- Create: `src/lib/prisma.ts`
- Create: `prisma/seed.ts`
- Create: `vitest.config.ts`
- Create: `tests/seed-isolation.test.ts`

**Interfaces:**
- Consumes: the migrated schema from Task 2 (`PrismaClient` generated
  types: `Account`, `User`, `Event`, `MenuItem`, `Order`, `OrderLine`,
  `Role`, `OrderStatus`).
- Produces: `export const prisma: PrismaClient` from `src/lib/prisma.ts`,
  imported by every later phase's route handlers and by this phase's
  tests. Produces two seeded `Account` rows reachable by
  `slug: "choco"` and `slug: "morabba3-9"`, each with exactly one `OWNER`
  user (`username: "owner"`), one `CASHIER` user (`"omar"` for Choco,
  `"ahmed"` for Morabba3-9), six `MenuItem` rows, and one `Event` with
  `isCurrent: true`, `name: "First event"`. Later phases' auth tests sign
  in as these exact seeded users.

- [ ] **Step 1: Write the failing test file `tests/seed-isolation.test.ts`**

```ts
import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { prisma } from '../src/lib/prisma'

const SLUGS = ['choco', 'morabba3-9'] as const

describe('seed data: tenant isolation', () => {
  it('creates exactly two accounts with the expected slugs', async () => {
    const accounts = await prisma.account.findMany({
      where: { slug: { in: [...SLUGS] } },
    })
    expect(accounts).toHaveLength(2)
  })

  it('gives each account exactly one owner and one cashier', async () => {
    for (const slug of SLUGS) {
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const owners = await prisma.user.count({ where: { accountId: account.id, role: 'OWNER' } })
      const cashiers = await prisma.user.count({ where: { accountId: account.id, role: 'CASHIER' } })
      expect(owners).toBe(1)
      expect(cashiers).toBe(1)
    }
  })

  it('allows the same username "owner" to exist in both accounts', async () => {
    const owners = await prisma.user.findMany({ where: { username: 'owner' } })
    expect(owners).toHaveLength(2)
    expect(new Set(owners.map((u) => u.accountId)).size).toBe(2)
  })

  it('refuses to create a second account with an existing slug', async () => {
    await expect(
      prisma.account.create({ data: { name: 'Fake Choco', slug: 'choco' } })
    ).rejects.toThrow()
  })

  it('gives each account exactly 6 menu items with no name overlap between accounts', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const chocoItems = await prisma.menuItem.findMany({ where: { accountId: choco.id } })
    const morabba3Items = await prisma.menuItem.findMany({ where: { accountId: morabba3.id } })
    expect(chocoItems).toHaveLength(6)
    expect(morabba3Items).toHaveLength(6)
    const chocoNames = new Set(chocoItems.map((i) => i.name))
    expect(morabba3Items.filter((i) => chocoNames.has(i.name))).toHaveLength(0)
  })

  it('stores every menu item price as an integer number of piastres', async () => {
    const items = await prisma.menuItem.findMany()
    for (const item of items) {
      expect(Number.isInteger(item.priceCents)).toBe(true)
    }
  })

  it('gives each account exactly one current event named "First event"', async () => {
    for (const slug of SLUGS) {
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const current = await prisma.event.findMany({ where: { accountId: account.id, isCurrent: true } })
      expect(current).toHaveLength(1)
      expect(current[0].name).toBe('First event')
    }
  })

  it('re-running the seed script does not duplicate rows', () => {
    execSync('npm run prisma:seed', { stdio: 'inherit' })
  })

  it('still has exactly 2 accounts, 4 users and 12 menu items after reseeding', async () => {
    expect(await prisma.account.count()).toBe(2)
    expect(await prisma.user.count()).toBe(4)
    expect(await prisma.menuItem.count()).toBe(12)
  })
})

describe('prisma client singleton', () => {
  it('returns the same instance on repeated import', async () => {
    const mod1 = await import('../src/lib/prisma')
    const mod2 = await import('../src/lib/prisma')
    expect(mod1.prisma).toBe(mod2.prisma)
  })
})
```

- [ ] **Step 2: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 15000,
  },
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `tests/seed-isolation.test.ts` cannot resolve
`../src/lib/prisma` (module does not exist yet), and even once that
import resolves, the first assertion fails because no accounts have been
seeded.

- [ ] **Step 4: Implement `src/lib/prisma.ts`**

Standard Next.js Prisma singleton: cache the client on `globalThis` in
non-production so hot reload reuses the same instance, and construct a
plain `new PrismaClient()` in production.

```ts
import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? new PrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}
```

- [ ] **Step 5: Implement `prisma/seed.ts`**

Use `prisma.account.upsert` keyed on `slug`, `prisma.user.upsert` keyed on
the `@@unique([accountId, username])` compound key, and
`prisma.menuItem.upsert` / `prisma.event.upsert` keyed on a stable natural
key (e.g. `accountId` + `name` for the event, since there is only one
seeded event per account) so the script is idempotent. Hash passwords with
`argon2.hash`. Seed exactly these fixtures:

- Account `{ name: "Choco", slug: "choco" }`:
  - Event `{ name: "First event", isCurrent: true, orderingOpen: true, staffDiscountPct: 30 }`
  - User `{ username: "owner", displayName: "Choco Owner", role: OWNER, password: "<SEED_CHOCO_OWNER_PASSWORD>", mustChangePassword: false }`
  - User `{ username: "omar", displayName: "Omar", role: CASHIER, password: "<SEED_CHOCO_CASHIER_PASSWORD>", mustChangePassword: true }`
  - 6 MenuItems: `Hot Chocolate` (4500), `Iced Mocha` (5500), `Caramel Latte` (5000), `Americano` (3500), `Chai Latte` (4000), `Cappuccino` (4500)
- Account `{ name: "Morabba3-9", slug: "morabba3-9" }`:
  - Event `{ name: "First event", isCurrent: true, orderingOpen: true, staffDiscountPct: 30 }`
  - User `{ username: "owner", displayName: "Morabba3-9 Owner", role: OWNER, password: "<SEED_MORABBA3_OWNER_PASSWORD>", mustChangePassword: false }`
  - User `{ username: "ahmed", displayName: "Ahmed", role: CASHIER, password: "<SEED_MORABBA3_CASHIER_PASSWORD>", mustChangePassword: true }`
  - 6 MenuItems: `Apricot Juice` (3500), `Rose Lemonade` (3000), `Hibiscus Tea` (3000), `Mint Lemonade` (3500), `Guava Juice` (4000), `Tamarind Drink` (3000)

Close the Prisma connection (`await prisma.$disconnect()`) when the script
finishes, including on error.

- [ ] **Step 6: Run the seed script**

```bash
npm run prisma:seed
```

Expected: completes without error, prints confirmation of the two
accounts created/updated.

- [ ] **Step 7: Run the test suite and verify it passes**

Run: `npm test`
Expected: PASS — all cases in `tests/seed-isolation.test.ts` green.

- [ ] **Step 8: Manual check with Prisma Studio**

Run: `npx prisma studio`
Expected (manual, visual — this is the spec's own stated Phase 1 "done"
condition): the `Account` table shows both `choco` and `morabba3-9`; each
account's related `User`, `Event` and `MenuItem` rows are visible and
distinct from the other account's.

- [ ] **Step 9: Commit**

```bash
git add src/lib/prisma.ts prisma/seed.ts vitest.config.ts tests/seed-isolation.test.ts package.json
git commit -m "feat: add Prisma client singleton, two-tenant seed script, and isolation tests"
```

---

## Self-Review Notes

- **Spec coverage:** "Foundation" in the spec asks for the Next.js app,
  Tailwind, the schema, a migration against a real Postgres database, and
  a seed script creating two tenants each with an owner, a cashier, six
  drinks and a current event — all covered by Tasks 1–3. The spec's
  "done" condition (`prisma studio` shows both) is Task 3 Step 8.
- **Step scan:** every code step names an exact file and signature (or,
  for the schema and seed fixture values, the exact values the spec/this
  plan pins); every verification step names its command and expected
  result. No "TBD" or "handle edge cases" placeholders remain.
- **Type consistency:** `prisma` is exported with that exact name from
  `src/lib/prisma.ts` in Task 3 Step 4 and imported under that same name
  in the Task 3 Step 1 test file and will be imported the same way by
  every later phase's route handlers.
- **Review Focus:** all five items (idempotent reseed, per-account
  username uniqueness, slug uniqueness, integer money, singleton
  identity) each have a dedicated test in Task 3 Step 1.
- **Proportion:** the plan is longer than the "Foundation" paragraph of
  the spec because it carries the full schema (pinned verbatim by the
  spec, not decided here) and the full test file (needed so the
  implementer writes exactly these assertions, per TDD); excluding those
  two verbatim blocks, the decisions made here (file layout, seed
  fixtures, npm scripts) are a small fraction of the document.

---

**Note on scope:** this plan deliberately does not touch `/signup`,
`/[slug]/staff`, sessions, or the `INVITE_CODE` check — those land in the
Phase 2 plan ("Accounts and auth"), written after this phase's code
exists for real, per the chosen "one plan per phase, written as we go"
approach.
