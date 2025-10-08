# Express + TypeScript + Prisma + Stripe Billing (Credits) — Boilerplate

Production‑ready starter that ships:
- **Express + TypeScript** with domain‑driven modules
- **Prisma + PostgreSQL**
- **Custom auth** (email/password), Zod‑validated env, unified responses/errors
- **Stripe billing** (one‑time top‑ups, subscriptions, upgrades/downgrades, cancel/resume)
- **Credits wallet** (invoice‑driven), **per‑currency multipliers**
- **Idempotent webhooks** with raw‑body verification
- **Docker** (deployable to AWS ECR/ECS/Fargate)
- **DDD module layout** (`src/modules/*`) and clean separation of controller/service

> Tested with Node 20+, Prisma 5.x, Stripe API `2025-08-27.basil` (tested).

---

## Table of contents
- [Stack](#stack)
- [Features](#features)
- [Directory structure](#directory-structure)
- [Prerequisites](#prerequisites)
- [Quickstart (local dev)](#quickstart-local-dev)
- [Environment variables](#environment-variables)
- [Database & Prisma](#database--prisma)
- [Auth notes](#auth-notes)
- [Billing & Credits Overview](#billing--credits-overview)
- [Stripe setup (Test)](#stripe-setup-test)
- [API Reference](#api-reference)
- [Testing flows](#testing-flows)
- [Docker & AWS ECR](#docker--aws-ecr)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Stack
- **Runtime**: Node.js 20+ (ESM), TypeScript
- **Web**: Express
- **ORM**: Prisma
- **DB**: PostgreSQL
- **Validation**: Zod
- **Payments**: Stripe (Checkout, Billing Portal, Webhooks)
- **Auth**: JWT (access/refresh), bcrypt
- **Misc**: rate‑limit, CORS, dotenv, tsx for dev, raw‑body for webhooks

---

## Features
- ✅ Ready‑to‑use **auth** (login/register) with error helpers and controller/service separation
- ✅ **Domain‑driven** modules: `auth`, `users`, `billing`, `shared` (utils/middleware)
- ✅ **Credits wallet** added from Stripe invoices & top‑ups
- ✅ **Subscriptions**: start, change (upgrade/downgrade), cancel at period end, resume
- ✅ **Scheduled downgrades** (monthly & yearly) with `PendingPlanChange` for UI
- ✅ **Currency guard** (no in‑place currency switch)
- ✅ **Per‑currency multipliers** (e.g., $1 ⇒ 100 credits, ₹1 ⇒ 1 credit)
- ✅ **Idempotency** for webhooks to prevent double crediting
- ✅ **Plans API** (3 plans, grouped; currency toggle; no Stripe IDs leaked)
- ✅ **Dockerized** and ready for ECR/ECS

---

## Directory structure
```
src/
  env.ts
  server.ts
  prisma/ (client init)
  modules/
    auth/
      auth.controller.ts
      auth.service.ts
      auth.routes.ts
      auth.schema.ts
    users/
      users.service.ts
    billing/
      billing.controller.ts
      billing.service.ts
      billing.routes.ts
      billing.schema.ts
      webhook.controller.ts
      stripe.client.ts
    shared/
      middlewares/
        auth.ts
      utils/
        response.ts
        handleError.ts
prisma/
  schema.prisma
  seed.ts      # optional, seeds Plan from Stripe prices
```

---

## Prerequisites
- Node 20+
- PostgreSQL 14+ (Docker or local)
- Stripe account (Test mode)
- Stripe CLI (for local webhooks)

---

## Quickstart (local dev)

1) **Clone & install**
```bash
npm i
```

2) **Create `.env`** (see full list below). Example (Test):
```env
NODE_ENV=development
PORT=8080
CORS_ORIGIN=http://localhost:3000

DATABASE_URL=postgresql://postgres:postgres@localhost:5432/payway?schema=public

JWT_ACCESS_SECRET=change_me_32_chars_minimum________________
JWT_REFRESH_SECRET=change_me_32_chars_minimum________________

STRIPE_SECRET_KEY=sk_test_xxx
STRIPE_PUBLISHABLE_KEY=pk_test_xxx
STRIPE_WEBHOOK_SECRET=whsec_xxx

CHECKOUT_SUCCESS_URL=http://localhost:3000/billing/success
CHECKOUT_CANCEL_URL=http://localhost:3000/billing/cancel

# Price IDs (Test)
STRIPE_PRICE_BASIC_MONTHLY_USD=price_xxx
STRIPE_PRICE_BASIC_YEARLY_USD=price_xxx
STRIPE_PRICE_PRO_MONTHLY_USD=price_xxx
STRIPE_PRICE_PRO_YEARLY_USD=price_xxx
STRIPE_PRICE_BUSINESS_MONTHLY_USD=price_xxx
STRIPE_PRICE_BUSINESS_YEARLY_USD=price_xxx
# (optional INR)
# STRIPE_PRICE_BASIC_MONTHLY_INR=price_xxx
# STRIPE_PRICE_BASIC_YEARLY_INR=price_xxx
# STRIPE_PRICE_PRO_MONTHLY_INR=price_xxx
# STRIPE_PRICE_PRO_YEARLY_INR=price_xxx
# STRIPE_PRICE_BUSINESS_MONTHLY_INR=price_xxx
# STRIPE_PRICE_BUSINESS_YEARLY_INR=price_xxx

# Credits multipliers
CREDITS_PER_MAJOR_USD=100
CREDITS_PER_MAJOR_INR=1
```

3) **DB & Prisma**
```bash
npx prisma migrate dev
# optional: seed Plan table from Stripe
npx prisma db seed
```

4) **Stripe CLI** (new terminal)
```bash
stripe login
stripe listen --forward-to http://localhost:8080/api/billing/webhook   --events checkout.session.completed,invoice.payment_succeeded,customer.subscription.updated,customer.subscription.deleted
# copy Signing secret to STRIPE_WEBHOOK_SECRET in .env
```

5) **Run API**
```bash
npm run dev
```

> Ensure raw body middleware is set in `server.ts` for webhooks:
```ts
app.use(express.json({ limit: '1mb', verify: (req:any,_res,buf)=>{ req.rawBody = buf; } }));
```

---

## Environment variables

See `.env` example above. All are Zod‑validated in `src/env.ts`. Notable fields:

- `DATABASE_URL` — URL‑encode special characters in password (e.g., `harry@24` → `harry%4024`).  
- `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` — use **Test** keys in dev.
- `STRIPE_WEBHOOK_SECRET` — from Stripe CLI `stripe listen` output.
- `STRIPE_PRICE_*` — per tier/interval/currency price IDs from Stripe.
- `CREDITS_PER_MAJOR_*` — business policy for credits per 1 major unit.

---

## Database & Prisma

- Run migrations: `npx prisma migrate dev`
- Generate client: `npx prisma generate`
- Seed plans (optional): `npx prisma db seed`
- Inspect DB: `npx prisma studio`

**Key models** (simplified):
- `Plan` — monetary price + Stripe price id; unique by `(key, interval, currency)`.
- `Subscription` — mirrors Stripe sub; includes `cancelReason`, `canceledAt`, `pendingPlanChange?` relation.
- `PendingPlanChange` — one per subscription to show scheduled downgrade in UI.
- `StripeEvent` — processed event IDs for idempotency.

---

## Auth notes
- Email/password with bcrypt; JWT access/refresh via secrets.
- `handleError` + `sendSuccessResponse` unify error/success payloads.
- Controllers validate inputs via Zod schemas.

---

## Billing & Credits Overview

- **Plans API**: FE fetches `/api/billing/plans?currency=usd|inr` (3 cards with month/year). No Stripe IDs leaked.
- **Checkout**: FE posts to `/checkout/subscription` or `/checkout/one-time`; server returns Stripe Checkout URL.
- **Credits**: Added on `invoice.payment_succeeded` (subs/renewals/prorations) and on `checkout.session.completed` for one‑time payments. Formula uses **per‑currency multipliers**.
- **Change plan**: Upgrades default **now** (proration charged), downgrades **always** scheduled at **period end** and recorded in `PendingPlanChange`.
- **Cancel/Resume**: Cancel defaults to period end (`cancelReason=USER_REQUESTED` preserved); resume clears the flag.
- **Portal**: `/portal` endpoint creates a Stripe Billing Portal session for card updates & invoices.

---

## Stripe setup (Test)

1. **Switch to Test mode** in Dashboard.  
2. **Products & Prices**: create `Basic`, `Pro`, `Business` products; add **USD Monthly & Yearly** prices (and **INR** if needed). Optionally set lookup keys like `basic:usd:month`.
3. **Customer Portal**: Settings → Billing → Customer portal → Save (required to avoid 400s).
4. **API keys**: copy `pk_test_…` (FE) and `sk_test_…` (backend `.env`).
5. **Stripe CLI**: `stripe login` then `stripe listen --forward-to http://localhost:8080/api/billing/webhook …` and set `STRIPE_WEBHOOK_SECRET`.
6. **Seed**: put `STRIPE_PRICE_*` IDs into `.env`, run `npx prisma db seed` (or rely on lazy backfill if implemented).

**Test cards**: success `4242 4242 4242 4242`, 3DS `4000 0027 6000 3184`, declined `4000 0000 0000 0002`.

**Renewal/expiry**: use **Test Clocks** to advance time and observe webhooks/credits.

---

## API Reference

Base path: `/api/billing`

**Public**
- `GET /plans?currency=usd|inr` → `[{ key, currency, options: { month, year } }]`

**Authenticated**
- `GET /me` → `{ creditBalance, subscription { status, period, plan, nextPlan? } }`
- `POST /checkout/one-time` → body `{ currency, amount }` → `{ url }`
- `POST /checkout/subscription` → body `{ plan, interval, currency }` → `{ url }`
- `POST /subscription/change` → body `{ plan, interval, currency, timing? }` → schedules downgrades; upgrades now
- `POST /subscription/cancel` → body `{ when?: 'period_end'|'now', reason?, message? }`
- `POST /subscription/resume`
- `POST /portal` → `{ url }`
- `POST /webhook` → Stripe only (raw body + signature)
- `POST /dev/sync-checkout` → **non‑prod only** webhook fallback

**Unified envelope**: `{ statusCode, success, data?, message? }`

---

## Testing flows

- **Subscribe**: call subscription checkout → pay → check `/me` (active sub). Credits add on invoice success.
- **Upgrade (now)**: change to higher tier → Stripe creates proration invoice → pay → credits added.
- **Downgrade**: change to lower tier → scheduled at period end (no immediate refund) → `nextPlan` visible.
- **Cancel/Resume**: cancel at period end → show cancel reason/date in `/me`; resume removes it.
- **Portal**: open portal, update card, view invoices, optionally cancel (webhook marks `PORTAL` reason).

---

## Docker & AWS ECR

**Build & run locally**
```bash
# build
docker build -t myapp:latest .
# run (example env file)
docker run --env-file .env -p 8080:8080 myapp:latest
```

**Push to ECR** (example)
```bash
AWS_ACCOUNT_ID=123456789012
AWS_REGION=ap-south-1
REPO=myapp

aws ecr get-login-password --region $AWS_REGION |   docker login --username AWS --password-stdin $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com

docker tag myapp:latest $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest

docker push $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest
```
Deploy on ECS/Fargate or your preferred orchestrator; set env vars and DB/Stripe secrets in task definition or secret manager.

---

## Troubleshooting
- **Webhook signature failed**: ensure raw body middleware runs **before** routes; `STRIPE_WEBHOOK_SECRET` matches current `stripe listen` session.
- **Portal 400**: save Portal config in Dashboard (Test); or pass `configuration` when creating session.
- **No such price**: using wrong account/mode; verify Test vs Live and correct env Price IDs.
- **No credits after upgrade**: proration invoice not paid yet; check `invoice.payment_succeeded` event logs.
- **DB auth failed**: URL‑encode special characters in `DATABASE_URL` password.

---

## License
MIT (adapt as needed).
