# Casheir

A multi-tenant ordering and till platform: customers order and pay from
their phone, or a waiter/cashier rings the order up, and the business's own
till hands drinks over. Built with Next.js (App Router), Prisma and Neon
Postgres, deployed on Vercel. See [docs/spec.md](docs/spec.md) for the full
build spec, data model and decisions.

## Local setup

1. Copy `.env.example` to `.env` and fill it in:
   - `DATABASE_URL` / `DIRECT_URL` — a Neon **development** branch, never
     production. Keep `-pooler` in `DATABASE_URL` only.
   - `DEV_DB_ENDPOINT` — the Neon endpoint id (the `ep-...` part, without
     `-pooler`) that both URLs above must point at. The seed script and the
     test setup (`src/lib/devDbGuard.ts`) refuse to run if either URL's
     endpoint doesn't match this, so a misconfigured `.env` can't
     accidentally seed or test against production.
   - `SESSION_SECRET` — any long random string; signs the staff session JWT.
   - `INVITE_CODE` — required by `/signup`.
   - `NEXT_PUBLIC_BASE_URL` — `http://localhost:3000` locally. Ticket QR
     codes fall back to the page's own origin if this is ever unset, but
     set it anyway so links shared outside the browser are correct.
   - `ALLOW_SEED` and the `SEED_*` passwords — required by
     `npm run prisma:seed` (see below). `ALLOW_SEED=1` is a deliberate
     guard: the seed script refuses to run at all without it.
2. Install dependencies: `npm install` (runs `prisma generate`).
3. Apply migrations to your dev database: `npx prisma migrate dev`.
4. Seed two demo businesses (Choco and Morabba3-9), each with an owner, a
   cashier and a waiter: `npm run prisma:seed`.
5. `npm run dev`, then open `http://localhost:3000`.

## Tests

`npm test` runs the full suite against whatever database `.env` points at
— `devDbGuard` refuses to run against anything but `DEV_DB_ENDPOINT`. The
suite takes several minutes against a remote database; while iterating on
one area, run just that file (`npx vitest run tests/<file>.test.ts`) and
run the full suite once before committing.

## Deploying

Vercel's build (`npm run build`) runs `prisma generate && prisma migrate
deploy && next build` — a new migration in `prisma/migrations/` is applied
automatically on the next deploy, against whatever `DATABASE_URL`/
`DIRECT_URL` are set in that Vercel project's environment variables. Set
those, `SESSION_SECRET`, `INVITE_CODE` and `NEXT_PUBLIC_BASE_URL` (the
deployed URL, e.g. `https://casheir-psi.vercel.app`) there — never set
`ALLOW_SEED` or `DEV_DB_ENDPOINT` in production, and never run
`npm run prisma:seed` against it.

`npm run admin:create` (`scripts/create-admin.ts`) creates a cross-business
platform-admin login (sees every business it's linked to, at `/admin`),
separate from each business's own owner/cashier/waiter logins.
