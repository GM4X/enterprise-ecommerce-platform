# External Integrations & Production Readiness Checklist

Use this checklist before cutting over to live commercial traffic.

---

## 1. Database & Cache Infrastructure (PostgreSQL 16 + Redis 7)
- [ ] **PostgreSQL 16** provisioned with automated snapshots/PITR and strong `POSTGRES_PASSWORD`.
- [ ] Set `DB_DIALECT=postgres` and `DATABASE_URL=postgres://<user>:<pass>@<host>:5432/<db>`.
- [ ] Verify migrations `001`–`004` (`apps/api/src/db/migrations/pg/`) applied cleanly via `node dist/db/migrate.js`.
- [ ] **Redis 7** provisioned (`REDIS_URL=redis://<host>:6379`) with `--appendonly yes` (and password/ACL if exposed beyond internal Docker network).
- [ ] If running multiple API replicas behind a load balancer, wire `@fastify/rate-limit` to Redis store so rate limits are shared cluster-wide.

## 2. TLS, Reverse Proxy & Security Secrets
- [ ] Generate unique high-entropy secrets (`>= 32 bytes`) for `SESSION_SECRET`, `APP_ENCRYPTION_KEY` (64 hex chars), and `PREVIEW_SIGNING_SECRET`.
- [ ] Confirm `NODE_ENV=production` and `SEED_DEV_MFA=false`.
- [ ] Enroll real TOTP MFA devices for every `super_admin`, `store_owner`, and `finance_verifier` user and store recovery codes offline.
- [ ] Install valid TLS certificates at `nginx/certs/fullchain.pem` and `nginx/certs/privkey.pem` (e.g., Let's Encrypt Certbot).
- [ ] Set `CORS_ORIGIN` strictly to your production HTTPS origin(s).
- [ ] Verify `/sw.js` returns `Cache-Control: no-cache, no-store, must-revalidate` through Nginx.

## 3. Payment Gateways & Manual Platforms
- [ ] Review/update seeded manual platform account numbers, account holder names, and QR images (`jaib`, `jawali`, `floosak`, `kuraimi`, `onecash`, `bank_transfer`) in `/admin` -> **Payments Queue / Methods**.
- [ ] For each live external payment gateway (`external_api`), set `PAYMENT_WEBHOOK_SECRET_<PROVIDER_CODE>` in the runtime environment (never in the database).
- [ ] Implement and register any provider-specific `PaymentProviderAdapter` in `apps/api/src/integrations/payments/registry.ts` if hosted payment redirects or server-to-server capture APIs are needed.
- [ ] Test webhook signature verification, duplicate event idempotency, and amount/currency mismatch rejection against gateway sandbox.

## 4. WhatsApp Business Cloud API
- [ ] Create a Meta WhatsApp Business App and obtain a permanent System User access token + Phone Number ID endpoint.
- [ ] Set `WHATSAPP_API_URL=https://graph.facebook.com/v20.0/<PHONE_NUMBER_ID>/messages` and `WHATSAPP_API_TOKEN=<token>`.
- [ ] Register and get Meta approval for bilingual (`ar` / `en`) templates matching `apps/api/src/services/messaging.ts`:
  - `order_update`
  - `courier_arriving`
  - `delivery_otp`
  - `payment_reminder`

## 5. Email (SMTP / Webhook) & SMS Providers
- [ ] Configure `EMAIL_WEBHOOK_URL`, `EMAIL_WEBHOOK_SECRET`, and `EMAIL_FROM` for `EmailWebhookAdapter` — OR wire `nodemailer` using `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.
- [ ] Implement an SMS `NotificationChannelAdapter` (e.g., Twilio, Unifonic, or regional SMS gateway) in `apps/api/src/integrations/notifications/` and register it under `sms`.
- [ ] If Web Push notifications are enabled in browsers, generate VAPID keys and wire `web-push` under the `web_push` adapter.

## 6. Maps, Geocoding & Delivery Geofencing
- [ ] Confirm `delivery_zones` polygons/radii and `delivery_rules` fees/thresholds for every active branch in `/admin` -> **Delivery Rules**.
- [ ] If live address-to-coordinate lookup beyond `LocalMapsGeocodingAdapter` (`builtin`) is required, implement a Nominatim or Google Geocoding adapter in `apps/api/src/integrations/maps/` (setting `MAPS_PROVIDER=nominatim|google` and `MAPS_API_KEY`).
- [ ] Ensure Nginx `Content-Security-Policy` allows your chosen map tile/geocoding domains if embedding external map tiles.

## 7. Object Storage (`STORAGE_DRIVER`)
- [ ] For single-node Docker (`STORAGE_DRIVER=local`), verify `api_storage` volume is backed up regularly and never exposed directly via Nginx static routes.
- [ ] For multi-node/cloud deployments (`STORAGE_DRIVER=s3`), install `@aws-sdk/client-s3`, complete `apps/api/src/integrations/storage/s3-stub.ts`, and configure bucket name, region, endpoint, and IAM credentials.

## 8. Backups, Monitoring & Operations
- [ ] Schedule automated daily runs of `npm run backup` (or `pg_dump` + uploads archive) and test `npm run restore` quarterly on a staging host.
- [ ] Monitor `GET /api/v1/health`, `notification_jobs` (`status = 'failed'`), and `GET /api/v1/super-admin/audit-logs/verify` for operational health and audit chain integrity.
