# Operations & Deployment Guide

---

## 1. Local Windows Development Runbook

### Prerequisites
- Node.js `v24.7+` / `v26.x` (built-in `node:sqlite` + `node:crypto.argon2Sync`)
- npm `v10+`
- Microsoft Edge (for Playwright E2E/RTL/Responsive verification via `channel: 'msedge'`)

### 1.1 First-Time Setup
```powershell
cd C:\Users\PC\teamwork_projects\enterprise_ecommerce_platform
Copy-Item .env.example .env
npm install
npm run build --workspace @ecommerce/shared
npm run db:migrate
npm run db:seed
```

### 1.2 Running Locally
- **API server + Background Job Runner** (port `4000`):
  ```powershell
  npm run dev:api
  ```
- **Web Storefront + Courier PWA + Admin Consoles** (port `5173`, proxies `/api` to `127.0.0.1:4000`):
  ```powershell
  npm run dev:web
  ```
- **Production-like single-process local run** (API serving compiled `apps/web/dist`):
  ```powershell
  npm run build
  npm run start:api
  ```

### 1.3 Seeded Development Accounts
When `SEED_DEV_MFA=true` (development/test only), MFA-protected accounts (`superadmin@example.com`, `owner@example.com`, `finance@example.com`) use TOTP Base32 secret `JBSWY3DPEHPK3PXP`.

| Email | Role | Password | MFA |
|---|---|---|---|
| `superadmin@example.com` | `super_admin` | `Admin@123456!` | Required |
| `owner@example.com` | `store_owner` | `Owner@123456!` | Required |
| `manager.main@example.com` | `branch_manager` (`MAIN`) | `Manager@123456!` | Optional |
| `manager.south@example.com` | `branch_manager` (`SOUTH`) | `Manager@123456!` | Optional |
| `finance@example.com` | `finance_verifier` | `Finance@123456!` | Required |
| `catalog@example.com` | `catalog_manager` | `Catalog@123456!` | Optional |
| `support@example.com` | `support_agent` | `Support@123456!` | Optional |
| `courier1@example.com` | `courier` (`MAIN`) | `Courier@123456!` | Optional |
| `courier2@example.com` | `courier` (`MAIN`) | `Courier@123456!` | Optional |
| `customer@example.com` | `customer` | `Customer@123456!` | Optional |

---

## 2. Production Environment Variables & Secret Isolation

Never commit `.env` files or production secrets. In `NODE_ENV=production`, `apps/api/src/config/env.ts` **throws on startup** if default `SESSION_SECRET` (`change-me`) or `APP_ENCRYPTION_KEY` (`0123456789abcdef...`) values are used.

| Variable | Required in Prod | Description |
|---|---|---|
| `NODE_ENV` | Yes | Set to `production`. |
| `HOST` / `PORT` | Yes | `0.0.0.0` / `4000`. |
| `CORS_ORIGIN` | Yes | Comma-separated allowed origins (e.g. `https://shop.example.com`). |
| `DB_DIALECT` | Yes | `postgres` (clustered prod) or `sqlite` (single-node). |
| `DATABASE_URL` | If `postgres` | `postgres://user:pass@postgres:5432/ecommerce`. |
| `SQLITE_PATH` | If `sqlite` | Path to SQLite DB file (e.g. `/app/apps/api/storage/prod.sqlite`). |
| `REDIS_URL` | Prod Stack | `redis://redis:6379`. |
| `SESSION_SECRET` | Yes | Minimum 32-char high-entropy secret for cookie signing & recovery code HMAC. |
| `APP_ENCRYPTION_KEY` | Yes | 64 hex chars (32 bytes) or 32-byte base64 key for AES-256-GCM MFA secret encryption. |
| `PREVIEW_SIGNING_SECRET` | Yes | High-entropy secret for HMAC-signed theme preview tokens. |
| `STORAGE_DRIVER` | Yes | `local` (persistent volume) or `s3` (with AWS SDK wired). |
| `STORAGE_ROOT` | If `local` | Directory outside public web root (e.g. `/app/apps/api/storage/uploads`). |
| `SEED_DEV_MFA` | Yes (`false`) | **MUST be `false` in production** so deterministic TOTP secrets are never seeded. |
| `PAYMENT_WEBHOOK_SECRET` | Recommended | Global or per-provider `PAYMENT_WEBHOOK_SECRET_<CODE>` HMAC secret. |
| `SESSION_TTL_HOURS` | Optional | Default `72`. |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES` | Optional | Defaults `5` attempts / `15` minutes. |
| `IMPERSONATION_MAX_MINUTES` | Optional | Default `30` (hard-capped between 5 and 120). |

Generate strong production secrets:
```bash
node -e "console.log('SESSION_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('APP_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('PREVIEW_SIGNING_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
```

---

## 3. Production Docker & Nginx TLS Deployment

The production stack is defined in `Dockerfile`, `docker-compose.yml`, and `nginx/nginx.conf`.

### 3.1 Architecture
1. **`postgres` (`postgres:16-alpine`)**: Primary ACID datastore with `pg_data` named volume and `pg_isready` healthcheck.
2. **`redis` (`redis:7-alpine`)**: Append-only persistent Redis with `redis_data` named volume and `redis-cli ping` healthcheck.
3. **`api` (Node 26 Alpine multi-stage build)**: Runs `node dist/db/migrate.js && node dist/index.js` on startup, mounts `api_storage` volume, exposes port `4000`, healthcheck at `/api/v1/health`.
4. **`nginx` (`nginx:1.27-alpine` + built `apps/web/dist`)**:
   - Terminates TLS 1.2/1.3 using `/etc/nginx/certs/fullchain.pem` & `privkey.pem` (HTTP `:80` redirects to HTTPS `:443`, keeping `/.well-known/acme-challenge/` open for Let's Encrypt).
   - Enforces security headers (`HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`).
   - Enforces `client_max_body_size 10m` and proxies `/api/` to `api:4000`.
   - Serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` so Courier PWA updates propagate immediately.
   - Serves `/assets/` with immutable 1-year caching and falls back `/` routes (`/ar/...`, `/en/...`, `/courier`, `/admin`, `/super-admin`) to `/index.html`.

### 3.2 Launching the Production Stack
1. Prepare TLS certificates in `./nginx/certs/fullchain.pem` and `./nginx/certs/privkey.pem` (via Let's Encrypt/Certbot or corporate PKI; for staging, generate a self-signed cert with `openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout nginx/certs/privkey.pem -out nginx/certs/fullchain.pem -subj "/CN=localhost"`).
2. Create a `.env` file alongside `docker-compose.yml` containing `POSTGRES_PASSWORD`, `SESSION_SECRET`, `APP_ENCRYPTION_KEY`, `PREVIEW_SIGNING_SECRET`, `CORS_ORIGIN`, etc.
3. Build and start:
   ```bash
   docker compose up -d --build
   docker compose ps
   docker compose logs -f api nginx
   ```
4. For initial production seeding (if desired, then immediately enroll real MFA for admin accounts):
   ```bash
   docker compose exec api node -e "console.log('Run seed carefully only on fresh DB')"
   ```

---

## 4. Background Job Runner Operations

`apps/api/src/workers/job-runner.ts` starts automatically inside `apps/api/src/index.ts` (`startJobRunner(db, 5000, config)`), running every 5 seconds with single-flight overlap protection:
1. **`processNotificationBatch`**:
   - Reclaims stale `processing` jobs whose `locked_at` is older than 5 minutes.
   - Claims up to 20 due `queued` jobs (`next_run_at <= NOW()`) atomically.
   - Dispatches via channel adapter (`in_app`, `web_push`, `email`, `sms`, `whatsapp`).
   - Retries failures with exponential backoff (`2^attempts * 10s`) up to `max_attempts` (default `5`), then marks `failed`.
   - Deduplicates via unique `notification_jobs.dedup_key`.
2. **`runScheduledSweeps`**:
   - **Payment & Reservation Expiration**: Transitions `awaiting_transfer` / `pending_gateway` transactions past `expires_at` to `expired` and atomically releases active `inventory_reservations` (`stock_qty += qty`, `reserved_qty -= qty`).
   - **Courier Acceptance Timeout**: Transitions unaccepted `assigned` courier assignments past `accept_deadline_at` to `timed_out` and automatically reassigns to the next available branch courier (excluding couriers who already rejected or timed out on that order).

---

## 5. Backup & Restore Procedures

Both CLIs use pure-JS `tar` (zero external `tar`/`zip` OS binaries) and verify SHA-256 checksums for every archived artifact.

### 5.1 Creating a Backup (`apps/api/src/cli/backup.ts`)
- **SQLite**: Uses `VACUUM INTO '<tempSnapshot>'` for a consistent online snapshot without stopping the API server, records applied `_migrations`, hashes the DB snapshot and all files in `STORAGE_ROOT`, writes `manifest.json`, and writes a `.tar.gz` archive.
- **PostgreSQL**: Uses `pg_dump --no-owner --no-privileges` when `DB_DIALECT=postgres`.

```powershell
# Default output: apps/api/storage/backups/backup-<timestamp>.tar.gz
npm run backup

# Custom archive path
npm run backup -- --out ./storage/backups/prod-manual.tar.gz

# Custom DB & storage paths
npx tsx apps/api/src/cli/backup.ts --db ./apps/api/storage/dev.sqlite --storage ./apps/api/storage/uploads --out ./backups/snap.tar.gz
```

### 5.2 Restoring a Backup (`apps/api/src/cli/restore.ts`)
1. Extracts the `.tar.gz` into an isolated staging directory.
2. Validates `manifest.json` schema, checks path traversal safety, and verifies **every file's byte size and SHA-256 checksum BEFORE touching any target file**.
3. For SQLite: validates `PRAGMA integrity_check`, table count (`sqlite_master`), and `_migrations` consistency before atomically swapping the DB (removing stale `-wal`/`-shm` sidecars) and atomically swapping the uploads directory.

```powershell
# Stop API server before restoring production DB
npm run restore -- --in ./storage/backups/prod-manual.tar.gz

# Or restore to explicit target paths
npx tsx apps/api/src/cli/restore.ts --in ./backups/snap.tar.gz --db ./apps/api/storage/dev.sqlite --storage ./apps/api/storage/uploads
```
