# Enterprise E-Commerce & Commerce Operations Platform

A production-ready, bilingual (Arabic RTL / English LTR) Enterprise E-Commerce & Commerce Operations Platform built as a TypeScript monorepo.

## Architecture & Packages

- `packages/shared` — Shared domain types, error codes, RBAC constants, and validation helpers.
- `apps/api` — Fastify 5 backend API with SQLite (`node:sqlite` WAL + transaction mutex) & PostgreSQL 16 migrations (`apps/api/src/db/migrations/{sqlite,pg}/001..004.sql`), Argon2id auth, TOTP MFA, CSRF protection, rate limiting, delivery pricing engine, decoupled payment adapters, inventory concurrency control, notifications job runner, and hash-chained audit logs.
- `apps/web` — React 19 + Vite + Tailwind CSS storefront, Business Setup Wizard, Theme Studio, Store Owner dashboard, Platform Super Admin console, and installable Mobile-First Courier PWA (`/courier`).

## Quick Start (Local)

```bash
npm install
cp .env.example .env
npm run db:migrate
npm run db:seed
npm run dev:api
npm run dev:web
```

## Verification & Tests

```bash
npm run typecheck
npm run build
npm test
```

## Deployment

### 1. Frontend on Vercel (`apps/web`)
This repository includes a root `vercel.json` configured for the monorepo:
- **Install Command:** `npm ci`
- **Build Command:** `npm run build`
- **Output Directory:** `apps/web/dist`
- **SPA Rewrites:** Routes non-API/non-asset paths to `/index.html`.

Import the GitHub repository into Vercel and set:
- `VITE_API_BASE_URL` — Public URL of your deployed backend API (for example `https://api.example.com`).

### 2. Backend API (`apps/api`) & Database
Deploy `apps/api` using the included `Dockerfile` / `docker-compose.yml` (on Google Cloud Run, Render, Railway, or a VPS) backed by PostgreSQL 16 (e.g., Neon, Supabase, or managed Postgres), and set:
- `NODE_ENV=production`
- `DB_DIALECT=postgres` and `DATABASE_URL=...`
- `CORS_ORIGIN=https://your-vercel-domain.vercel.app`
- `SESSION_SECRET`, `APP_ENCRYPTION_KEY`, `PREVIEW_SIGNING_SECRET`

See [`docs/OPERATIONS_DEPLOYMENT_GUIDE.md`](./docs/OPERATIONS_DEPLOYMENT_GUIDE.md) and [`docs/EXTERNAL_INTEGRATIONS_CHECKLIST.md`](./docs/EXTERNAL_INTEGRATIONS_CHECKLIST.md) for full details.
