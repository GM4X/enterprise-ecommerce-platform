# Phase 0 Engineering Specification — Enterprise E-Commerce & Commerce Operations Platform

- **Workspace**: `enterprise_ecommerce_platform` (npm workspaces: `packages/shared`, `apps/api`, `apps/web`)
- **Supported Locales**: Bilingual Arabic (`ar`, `dir="rtl"`) and English (`en`, `dir="ltr"`)
- **Database Engines**: SQLite (`node:sqlite` `DatabaseSync` with WAL + in-process async FIFO mutex) for local/single-node runtime; PostgreSQL 16 (`pg` Pool) for clustered production deployment
- **Phases Covered**: Phase 0 (Engineering Analysis) through Phases P0–P5

---

## 1. Product Requirements Document (PRD)

### 1.1 Objectives
Deliver a commercial-grade, database-driven, multi-branch e-commerce and commerce operations platform uniting:
1. **Bilingual Storefront & Theme Engine**: Arabic RTL / English LTR storefront, database-driven Business Setup Wizard, multi-template Theme Studio (colors, typography, button/card styles, header/footer/product/checkout layouts, homepage section ordering, light/dark mode, draft/preview/publish/rollback).
2. **Multi-Branch Catalog & Concurrency-Safe Inventory**: Multi-level categories, products and SKU/barcode variants with independent pricing/stock per branch, atomic reservation and deduction preventing overselling the last unit under concurrent requests.
3. **Stepped Checkout, Optional Geolocation & Delivery Pricing**: Full address capture with strictly opt-in GPS and manual map-pin fallback (never mandatory or background-tracked for customers), configurable delivery zones/geofences and pricing rules (`flat`, `distance_per_km`, `weight_tiered`, `free_threshold`, urgent surcharge, branch pickup), and server-side price recalculation.
4. **Decoupled Payment Architecture**: Cash on Delivery (COD), manual electronic/bank/wallet transfers (Jaib, Jawali, Floosak, Kuraimi, OneCash, Bank Transfer) displaying account/wallet number, holder name, and QR payload while requiring receipt upload + transaction reference + staff verification (receipt upload never auto-settles), and HMAC-SHA256 signed, idempotent external webhook adapters with strict amount/currency validation.
5. **Order Management, Courier PWA, Messaging & Notifications**: Independent order/payment/delivery/return lifecycles, Arabic/English PDF invoices & packing slips, installable Mobile-First Courier PWA (accept/reject with reason, timeout auto-reassignment, COD collection, OTP/signature/photo POD, opt-in active-delivery GPS only), order-linked messaging with WhatsApp template support, and persistent queued notifications with retries and deduplication.
6. **Store Owner & Super Admin Governance**: Branch-isolated analytics with accurate net-revenue calculations (excluding cancelled/refunded orders), XLSX/PDF/CSV exports, promotions/coupons/flash sales/loyalty, dynamic Permission Builder, live Session Management Dashboard with immediate revocation, immutable hash-chained Audit Log, and time-bounded audited impersonation.

---

## 2. System Architecture

### 2.1 Monorepo Structure
```
enterprise_ecommerce_platform/
├── packages/shared/          # Shared TypeScript types, ErrorCodes, state machines, Zod schemas, currency/date helpers
├── apps/api/                 # Fastify 5 API server, services, security, integrations, background worker, backup/restore CLI
│   ├── assets/fonts/         # Embedded Arabic-capable TTF fonts (tahoma.ttf, tahomabd.ttf) for PDFKit
│   ├── src/config/           # Zod-validated environment configuration (env.ts)
│   ├── src/db/               # DbClient interface, SqliteDbClient (FIFO mutex), PostgresDbClient, migrate.ts, migrations/{sqlite,pg}/, seed*.ts
│   ├── src/security/         # argon2.ts, mfa.ts, sessions.ts, csrf.ts, rbac.ts, audit.ts, impersonation.ts, upload-validator.ts
│   ├── src/integrations/     # payments/, maps/, notifications/, storage/
│   ├── src/services/         # business, theme, catalog, inventory, cart, delivery-pricing, checkout, payment, oms, courier, messaging, notifications, pdf-docs, returns, promotions, loyalty, analytics, exports
│   ├── src/routes/           # Modular Fastify route plugins registered via routes/index.ts
│   ├── src/workers/          # job-runner.ts (notification dispatch + reservation/assignment expiration sweeps)
│   └── src/cli/              # backup.ts & restore.ts
├── apps/web/                 # React 19 + Vite + Tailwind CSS v4 + React Router + Courier PWA (manifest.webmanifest + sw.js)
├── nginx/                    # Production TLS reverse proxy configuration
├── Dockerfile                # Multi-stage build (builder, web-nginx, api)
├── docker-compose.yml        # PostgreSQL 16 + Redis 7 + API + Nginx TLS stack
└── docs/                     # Phase 0 & production documentation
```

### 2.2 High-Concurrency Database Abstraction (`DbClient`)
- All queries and mutations pass through `DbClient` (`query`, `get`, `run`, `exec`, `transaction`).
- **SQLite (`SqliteDbClient`)**: Uses Node's built-in `node:sqlite` `DatabaseSync` with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`. `SqliteDbClient.transaction()` acquires an in-process `AsyncFifoMutex` before issuing `BEGIN IMMEDIATE` and supports nested transactions via SQL `SAVEPOINT`s, ensuring concurrent async Fastify handlers serialize deterministically without `SQLITE_BUSY` interleaving.
- **PostgreSQL (`PostgresDbClient`)**: Uses `pg.Pool`, translates `?` placeholders cleanly to `$1..$n` (respecting quoted strings), and acquires dedicated pooled connections for `BEGIN ... COMMIT/ROLLBACK` transactions with savepoint nesting.

---

## 3. Database ERD & Schema Summary

All monetary fields use integer minor units (`*_minor`, e.g., `100` = `1.00`). All timestamps use ISO-8601 UTC (`TEXT` in SQLite, `TIMESTAMPTZ`/`TEXT` in PG). Migrations `001`–`004` are synchronized across `apps/api/src/db/migrations/sqlite/` and `apps/api/src/db/migrations/pg/`:

1. **`001_core.sql` (Identity, Branches, Security & Audit)**:
   - `uploaded_files` (created first so downstream tables can FK-reference it)
   - `business_profile` (bilingual identity, tax rate in bps, loyalty earn/redeem rates, working hours & policies JSON)
   - `branches` (multi-branch locations, coordinates, pickup/delivery flags)
   - `users` (Argon2id PHC hash, status `active|suspended|locked`, MFA secret AES-256-GCM + recovery hashes, failed attempts/lockout, optional `branch_id`)
   - `roles`, `permissions`, `role_permissions`, `user_roles` (supports branch-scoped role bindings)
   - `impersonation_sessions`, `sessions` (SHA-256 token hash, `csrf_token`, `mfa_state`, `impersonator_user_id`, `revoked_at`)
   - `audit_logs` (monotonic integer `id`, `prev_hash`, `entry_hash` SHA-256 chain; `BEFORE UPDATE` & `BEFORE DELETE` triggers enforce immutability)
   - `customer_addresses` (saved addresses with optional `latitude`/`longitude` and `pin_source`)
2. **`002_catalog_themes.sql` (Catalog, Branch Inventory & Theme Studio)**:
   - `categories` (self-referencing `parent_id` tree)
   - `products`, `product_variants` (unique `sku`, optional unique `barcode`, independent `price_minor` and `weight_grams`)
   - `branch_inventory` (`UNIQUE(branch_id, variant_id)`, `CHECK(stock_qty >= 0)`, `CHECK(reserved_qty >= 0)`)
   - `theme_configs` (separate `draft_*` vs `published_*` columns so draft edits never affect live storefront), `theme_versions` (immutable snapshots for rollback), `banners`
3. **`003_promos_cart_orders.sql` (Promotions, Carts, Orders & Inventory Reservations)**:
   - `coupons` (`percent`, `fixed`, `free_shipping`), `promotions` (`category_discount`, `cart_threshold`, `bogo`), `flash_sales`
   - `carts`, `cart_items` (`user_id` or `guest_token`)
   - `orders` (independent `order_status`, `payment_status`, `delivery_status`, cryptographic `tracking_token`, `idempotency_key`), `order_items`
   - `inventory_reservations` (`active`, `committed`, `released`, `expired` with `expires_at`)
   - `loyalty_accounts`, `loyalty_ledger`
   - `order_status_history` (records `domain`: `order|payment|delivery|return`, `from_status`, `to_status`, `actor_user_id`)
4. **`004_payments_delivery_messaging_returns.sql` (Payments, Delivery, Couriers, Messaging & Returns)**:
   - `returns`, `return_items`
   - `payment_methods` (`cod|manual_transfer|external_api`), `payment_transactions` (partial unique index on `(provider_code, transaction_reference)` for active transactions), `payment_receipts`
   - `payment_webhook_events` (`UNIQUE(provider_code, provider_event_id)` for idempotency)
   - `delivery_zones` (governorate/district/area + optional GeoJSON polygon or center+radius geofence), `delivery_rules` (`flat`, `distance_per_km`, `weight_tiered`, `free_threshold`, `urgent_surcharge_minor`)
   - `couriers`, `courier_assignments` (includes `accept_deadline_at`, `cod_collected_minor`, `pod_type`, `pod_otp_hash`, `pod_signature_data`, `pod_file_id`), `courier_locations`
   - `order_messages` (`in_app` / `whatsapp`), `notifications`, `notification_jobs` (`dedup_key`, `locked_at`, `attempts`, `max_attempts`, `next_run_at`)

---

## 4. Roles & Permissions Matrix

51 seeded permission codes (`<resource>:<action>`) govern all API routes and UI panels:

| Role (`slug`) | Scope | MFA Required | Key Permissions |
|---|---|---|---|
| `super_admin` | Global | Yes | All 51 permissions including `rbac:manage`, `roles:*`, `permissions:*`, `users:*`, `sessions:*`, `audit:read`, `impersonation:start` |
| `store_owner` | Global | Yes | `business:*`, `branches:*`, `themes:*`, `banners:*`, `catalog:*`, `inventory:*`, `delivery:*`, `orders:*`, `couriers:*`, `payments:*`, `returns:*`, `promotions:*`, `reports:*`, `messages:*`, `notifications:*`, `users:read/write/suspend` |
| `branch_manager` | `branch_id` | No | `branches:read`, `catalog:read`, `inventory:read/adjust`, `orders:read/manage`, `couriers:read/assign`, `returns:read/manage`, `reports:read`, `messages:*`, `notifications:read`, `files:read_all/upload` (enforced per assigned branch) |
| `finance_verifier` | Global | Yes | `orders:read`, `payments:read/verify/refund`, `returns:read/approve`, `reports:read/export`, `files:read_all` |
| `catalog_manager` | Global | No | `catalog:read/write`, `banners:read/write`, `inventory:read`, `files:upload` |
| `support_agent` | Global | No | `orders:read`, `messages:read/write`, `returns:read/manage`, `notifications:read`, `files:read_all` |
| `courier` | Assigned | No | `courier:self`, `orders:read`, `messages:read/write`, `notifications:read`, `files:upload` |
| `customer` | Own data | No | `account:self`, `files:upload` |
| `guest` | Token-scoped | No | Anonymous cart (`X-Guest-Token`/`guest_cart` cookie), checkout, and order tracking/receipt/messaging/return via `order_number` + `tracking_token` |

Custom roles created via `/api/v1/super-admin/roles` immediately participate in `assertPermission()` / `assertAnyPermission()` server-side checks.

---

## 5. Order, Payment, Delivery & Return Lifecycles

Defined in `packages/shared/src/state-machines.ts`:

- **Order (`ORDER_TRANSITIONS`)**:
  `pending_confirmation` -> `confirmed` | `cancelled` -> `preparing` -> `ready_for_dispatch` -> `out_for_delivery` | `delivered` (pickup) -> `delivered` | `delivery_failed` -> `completed` | `returned`.
- **Payment (`PAYMENT_TRANSITIONS`)**:
  - COD: `cod_pending` -> `cod_collected` -> `paid` | `cancelled`
  - Manual Transfer: `awaiting_transfer` -> `under_verification` -> `paid` | `declined` | `expired` | `cancelled`
  - External Gateway: `pending_gateway` -> `authorized` | `paid` | `declined` | `expired` | `cancelled`
  - Refunds: `paid` -> `partially_refunded` | `refunded`
- **Delivery Assignment (`DELIVERY_TRANSITIONS`)**:
  `unassigned` -> `assigned` -> `accepted` | `rejected` | `timed_out`; `accepted` -> `picked_up` -> `in_transit` -> `arrived` -> `delivered` | `failed`; `rejected`/`timed_out`/`failed` -> `assigned` (reassignment).
- **Return (`RETURN_TRANSITIONS`)**:
  `requested` -> `approved` | `rejected`; `approved` -> `item_received` | `refund_pending`; `item_received` -> `refund_pending` | `refunded`; `refund_pending` -> `refunded`.

### Inventory Reservation & Concurrency Protocol
Inside `db.transaction()`:
1. Requested `(branchId, variantId)` items are sorted deterministically by `variantId` to prevent lock ordering deadlocks.
2. Each line executes an atomic conditional update:
   `UPDATE branch_inventory SET stock_qty = stock_qty - ?, reserved_qty = reserved_qty + ?, updated_at = ? WHERE branch_id = ? AND variant_id = ? AND stock_qty >= ?`
3. If `changes !== 1`, `InsufficientStockError` (`409 INSUFFICIENT_STOCK`) aborts and rolls back the entire transaction.
4. `inventory_reservations` stores `status = 'active'` with `expires_at` (30 minutes). Background sweep (`runScheduledSweeps`) releases expired reservations idempotently (`WHERE status = 'active'`).

---

## 6. Integration Architecture

- **Payments (`apps/api/src/integrations/payments/`)**: `PaymentProviderAdapter` registry (`cod`, `manual_transfer`, `webhook_gateway`, `stripe_webhook_stub`).
- **Maps & Geocoding (`apps/api/src/integrations/maps/`)**: `MapsGeocodingAdapter` with exact Haversine distance (`computeHaversineKm`), `LocalMapsGeocodingAdapter` (`builtin` known locations), and frontend `MapPinPicker` with opt-in one-shot GPS + manual pin fallback.
- **Notifications (`apps/api/src/integrations/notifications/`)**: `NotificationChannelAdapter` for `in_app`, `web_push`, `sms`, `email` (`EmailWebhookAdapter`), and `whatsapp` (`WhatsAppBusinessAdapter` targeting Meta WhatsApp Cloud API with local outbox fallback when unconfigured).
- **Storage (`apps/api/src/integrations/storage/`)**: `StorageAdapter` implemented by `LocalDiskStorageAdapter` (stores under `STORAGE_ROOT`, outside web root) and `S3StorageAdapter` interface stub for S3-compatible buckets.

---

## 7. Security Architecture

1. **Password Hashing**: `node:crypto.argon2Sync('argon2id', { memory: 65536, passes: 3, parallelism: 1, tagLength: 32 })` stored in PHC format (`$argon2id$v=19$m=65536,t=3,p=1$...`) and verified with `crypto.timingSafeEqual`.
2. **TOTP MFA**: RFC 6238 (`otpauth`), secret encrypted at rest using AES-256-GCM (`APP_ENCRYPTION_KEY`), 8 single-use recovery codes hashed with HMAC-SHA256. Enforced via `sessions.mfa_state` (`pending_setup` / `pending_verify` / `verified`) for `super_admin`, `store_owner`, and `finance_verifier`.
3. **Server-Side Sessions & Revocation**: Opaque random session token stored only as SHA-256 `token_hash` in `sessions`. Revocation sets `revoked_at` and invalidates the very next request.
4. **CSRF Protection**: `X-CSRF-Token` verified via `timingSafeEqual` against `sessions.csrf_token` on all mutating requests carrying a session cookie (including `/auth/logout`), with explicit exemptions only for `/auth/login`, `/auth/register`, and HMAC-verified `/webhooks/payments/:providerCode`.
5. **Audited Impersonation**: `super_admin`-only, mandatory reason, time-bounded (`IMPERSONATION_MAX_MINUTES`, default 30m), blocks nested impersonation (`403 NESTED_IMPERSONATION_FORBIDDEN`) and impersonation of another `super_admin` (`403 CANNOT_IMPERSONATE_SUPER_ADMIN`), dual-attributes `actor_user_id` and `effective_user_id` in `audit_logs`.
6. **Immutable Hash-Chained Audit Log**: Each row computes `entry_hash = sha256(prev_hash + canonical_json)` inside the serialized transaction; DB triggers block `UPDATE` and `DELETE`; `GET /api/v1/super-admin/audit-logs/verify` verifies the full chain.
7. **Secure File Uploads**: 5 MB cap, strict magic-byte detection (`JPEG`, `PNG`, `WEBP`, `PDF` for receipts only), MIME-match validation, sanitized metadata filename, served via authorized `/api/v1/files/:id` with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`.
8. **Rate Limiting**: Global Fastify rate-limit (`300/min`, `1000/min` in `test`), plus stricter endpoint limits on `/auth/login` (`30/min`), `/auth/register` (`30/min`), `/auth/mfa/verify` (`20/min`), `/auth/mfa/recover` (`10/min`), `/checkout/place-order` (`40/min`), and `/webhooks/payments/:providerCode` (`120/min`).

---

## 8. Implementation Roadmap (P0–P5)

| Phase | Milestone | Implemented Scope |
|---|---|---|
| **P0** | M1 | Monorepo, `DbClient` (SQLite WAL+mutex & PG), migrations `001`–`004`, Argon2id, MFA, Sessions, CSRF, RBAC, Hash-Chained Audit, Impersonation, Upload Validator, Local Disk Storage |
| **P1** | M2 | Business Profile & Multi-Branch setup, Theme Studio (draft/preview/publish/rollback + banners), Multi-level Catalog, Variants, Branch Inventory, Bilingual AR/EN Storefront UI |
| **P2** | M3 | Cart (user + guest merge-on-login), Delivery Zones/Geofencing & Pricing Rules, Maps/Haversine Adapter, Stepped Checkout + Server Recalculation, COD + Manual Platform Transfers + Signed Idempotent Webhooks |
| **P3** | M4 | OMS + State Machines, Inventory Reservations, Returns/Refunds, Arabic/English PDF Invoices & Packing Slips, Installable Courier PWA (`manifest.webmanifest` + `sw.js`), Order Messaging + WhatsApp Adapter, Notification Job Runner |
| **P4** | M5 | Store Owner Analytics (net-revenue formula), XLSX/PDF/CSV Exports, Coupons/Promotions/Flash Sales/Loyalty, Super Admin Permission Builder, Live Sessions Dashboard, Audit Log Viewer & Impersonation UI |
| **P5** | M6 | Multi-stage `Dockerfile`, `docker-compose.yml` (PG16 + Redis7 + API + Nginx TLS), `nginx/nginx.conf`, SQLite `VACUUM INTO` + `tar` SHA-256 Backup/Restore CLI, 10 Automated Test Suites & Full Documentation |
