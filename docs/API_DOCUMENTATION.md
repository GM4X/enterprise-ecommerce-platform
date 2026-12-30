# API Documentation (`/api/v1`)

Base URL (local): `http://localhost:4000/api/v1`  
Base URL (production behind Nginx): `https://<your-domain>/api/v1`

---

## 1. Authentication, MFA, CSRF & Guest Authorization Rules

### 1.1 Session Cookie & MFA Gate
- Login/Registration sets an `HttpOnly`, `SameSite=Lax` (`Secure` in production) cookie named `sid`.
- Users holding sensitive roles (`super_admin`, `store_owner`, `finance_verifier`) receive `mfaState`:
  - `'pending_verify'` (if MFA is already enrolled): must call `POST /auth/mfa/verify` or `POST /auth/mfa/recover`.
  - `'pending_setup'` (if MFA is not yet enrolled): must call `POST /auth/mfa/setup` then `POST /auth/mfa/enable`.
- While `mfaState !== 'verified'`, only `/auth/me`, `/auth/logout`, `/auth/csrf`, `/auth/mfa/setup`, `/auth/mfa/enable`, `/auth/mfa/verify`, and `/auth/mfa/recover` are permitted. All other authenticated routes return `403 MFA_REQUIRED` or `403 MFA_SETUP_REQUIRED`.

### 1.2 CSRF Protection
- Every `POST`, `PUT`, `PATCH`, or `DELETE` request carrying a valid `sid` cookie **must** include `X-CSRF-Token: <csrfToken>` (returned on login/register/me/`/auth/csrf`).
- This applies to **`POST /api/v1/auth/logout`** as well.
- Explicit exemptions: `POST /api/v1/auth/login`, `POST /api/v1/auth/register`, `POST /api/v1/webhooks/payments/:providerCode` (HMAC-verified), and unauthenticated guest calls without a `sid` cookie.
- Missing/invalid CSRF returns `403 CSRF_INVALID`.

### 1.3 Guest Cart & Guest Order Tracking
- **Cart**: Guests use `X-Guest-Token` header or `guest_cart` `HttpOnly` cookie (auto-issued by `GET /cart`, `POST /cart/items`, `POST /cart/coupon`). On `POST /auth/login` or `POST /auth/register`, any guest cart merges atomically into the authenticated user's cart.
- **Order Tracking / Receipts / Messages / PDFs / Returns**: Guests authorize using `orderNumber` + `trackingToken` (via `?token=...` query parameter, `X-Tracking-Token` / `X-Order-Number` headers, or multipart/JSON fields).

### 1.4 Standard Error Response Envelope
```json
{
  "error": {
    "code": "STRING_ERROR_CODE",
    "message": "Human-readable description",
    "details": {}
  }
}
```
Common error codes (`packages/shared/src/errors.ts`):
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `INVALID_CREDENTIALS` (401), `MFA_INVALID_CODE` (401), `FORBIDDEN` (403), `CSRF_INVALID` (403), `MFA_REQUIRED` (403), `MFA_SETUP_REQUIRED` (403), `BRANCH_SCOPE_DENIED` (403), `NESTED_IMPERSONATION_FORBIDDEN` (403), `CANNOT_IMPERSONATE_SUPER_ADMIN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `INSUFFICIENT_STOCK` (409), `INVALID_STATE_TRANSITION` (409), `PAYMENT_EXPIRED` (409/410), `UPLOAD_TOO_LARGE` (413), `UPLOAD_UNSUPPORTED_TYPE` (415), `UPLOAD_MAGIC_MISMATCH` (415), `OUTSIDE_DELIVERY_ZONE` (422), `AMOUNT_MISMATCH` (422), `CURRENCY_MISMATCH` (422), `ACCOUNT_LOCKED` (423), `RATE_LIMITED` (429).

---

## 2. Health & Bootstrap

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Returns `{ status: "ok" | "degraded", dbDialect, timestamp }` (`200` or `503`). |
| `GET` | `/api/v1/bootstrap` | Public (or `themes:read`/`themes:write` or signed `previewToken` for `?previewThemeId=`) | Returns `{ businessProfile, branches, theme, categories, categoryTree, banners }`. Live storefront always receives published theme tokens unless previewing. |

---

## 3. Auth, MFA & Customer Account

| Method | Path | Auth | Request Body / Params | Response |
|---|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | `{ email?, phone?, fullName, password, preferredLocale?: "ar"|"en" }` | `201` `{ user, csrfToken, mfaState }` + sets `sid` cookie |
| `POST` | `/api/v1/auth/login` | Public | `{ identifier, password, deviceLabel? }` | `200` `{ user, csrfToken, mfaState }` + sets `sid` cookie |
| `POST` | `/api/v1/auth/logout` | Auth (+CSRF) | `{}` | `200` `{ ok: true }` (revokes session) |
| `GET` | `/api/v1/auth/me` | Auth | — | `200` `{ user, csrfToken }` |
| `GET` | `/api/v1/auth/csrf` | Optional Auth | — | `200` `{ csrfToken: string | null }` |
| `POST` | `/api/v1/auth/mfa/setup` | Auth | `{}` | `200` `{ secretBase32, otpauthUri }` |
| `POST` | `/api/v1/auth/mfa/enable` | Auth | `{ code }` | `200` `{ enabled: true, mfaState: "verified", recoveryCodes: string[] }` |
| `POST` | `/api/v1/auth/mfa/verify` | Auth | `{ code }` | `200` `{ verified: true, mfaState: "verified" }` |
| `POST` | `/api/v1/auth/mfa/recover` | Auth | `{ recoveryCode }` | `200` `{ verified: true, mfaState: "verified", remainingRecoveryCodesCount }` |
| `GET` | `/api/v1/account/addresses` | Auth | — | `200` `{ addresses }` |
| `POST` | `/api/v1/account/addresses` | Auth | `{ label, governorate, district, area, street, building?, notes?, latitude?, longitude?, pinSource?, isDefault? }` | `201` `{ address }` |
| `PATCH` | `/api/v1/account/addresses/:id` | Auth | Partial address payload | `200` `{ address }` |
| `DELETE` | `/api/v1/account/addresses/:id` | Auth | — | `200` `{ ok: true }` |

---

## 4. Public Storefront & Catalog

| Method | Path | Auth | Query / Params | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/branches` | Public | — | `200` `{ branches }` (active branches) |
| `GET` | `/api/v1/categories` | Public | — | `200` `{ categories, tree }` |
| `GET` | `/api/v1/products` | Public | `?categoryId=&categorySlug=&branchId=&q=&minPriceMinor=&maxPriceMinor=&featured=&sort=newest|price_asc|price_desc|name&page=1&limit=20` | `200` `{ items, total, page, limit, totalPages }` (searches title, SKU, barcode) |
| `GET` | `/api/v1/products/:slug` | Public | `?branchId=` | `200` `{ product }` (with variants & branch stock) |
| `GET` | `/api/v1/banners` | Public | `?placement=hero|mid|promo_strip` | `200` `{ banners }` |

---

## 5. Cart, Delivery Quote & Checkout

| Method | Path | Auth | Body / Headers | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/cart` | Auth or Guest (`X-Guest-Token`/`guest_cart`) | `?branchId=` | `200` `{ cart }` |
| `POST` | `/api/v1/cart/items` | Auth or Guest | `{ variantId, qty, branchId? }` | `200` `{ cart }` |
| `PATCH` | `/api/v1/cart/items/:id` | Auth or Guest | `{ qty }` | `200` `{ cart }` |
| `DELETE` | `/api/v1/cart/items/:id` | Auth or Guest | — | `200` `{ cart }` |
| `POST` | `/api/v1/cart/coupon` | Auth or Guest | `{ code: string | null }` | `200` `{ cart }` |
| `POST` | `/api/v1/checkout/quote` | Auth or Guest | `{ branchId, fulfillmentType: "delivery"|"branch_pickup", address?: { governorate, district, area, street, building?, notes?, latitude?, longitude?, pinSource?: "gps"|"manual"|"none" }, isUrgent?, couponCode?, redeemLoyaltyPoints? }` | `200` `{ quote }` (server-side subtotal, promo, coupon, loyalty, delivery fee, tax, total) |
| `POST` | `/api/v1/checkout/place-order` | Auth or Guest | Same as quote + `{ paymentMethodCode, guestEmail?, guestPhone?, guestName?, idempotencyKey? }` (+ optional `Idempotency-Key` header) | `201` (or `200` replay) `{ order, paymentTransaction, paymentInstructions, trackingToken, idempotentReplay }` |

---

## 6. Orders, Tracking, Messaging, PDFs, Returns & Files

| Method | Path | Auth | Details |
|---|---|---|---|
| `GET` | `/api/v1/orders` | Auth | `?page=1&limit=20` — Lists authenticated customer's orders. |
| `GET` | `/api/v1/orders/:orderNumber/track` | Auth or Tracking Token (`?token=`) | Full order detail, items, status history, payment transactions, courier assignment, and latest active courier location (if sharing enabled). |
| `GET` | `/api/v1/orders/:orderNumber/messages` | Customer / Guest Token / Assigned Courier / Branch Staff | Lists `order_messages` chronologically. |
| `POST` | `/api/v1/orders/:orderNumber/messages` | Customer / Guest Token / Assigned Courier / Branch Staff | `{ body, channel?: "in_app"|"whatsapp", whatsappTemplateName?, whatsappParams? }` -> `201` `{ message }`. |
| `GET` | `/api/v1/orders/:orderNumber/invoice.pdf` | Auth or Tracking Token | Returns Arabic/English PDF invoice (`Content-Type: application/pdf`). |
| `GET` | `/api/v1/orders/:orderNumber/packing-slip.pdf` | Auth or Tracking Token | Returns Arabic/English PDF packing slip. |
| `POST` | `/api/v1/orders/:orderNumber/returns` | Auth or Tracking Token | `{ reason, restockInventory?, items: [{ orderItemId, qty, conditionNote? }] }` -> `201` `{ returnRequest }`. |
| `GET` | `/api/v1/files/:id` | Public (if `is_public`), Auth (`files:read_all`/owner), or Guest Token (`?orderNumber=&token=` for order's receipts/POD) | Streams file with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`. |

---

## 7. Payments & Webhook HMAC Contract

| Method | Path | Auth | Details |
|---|---|---|---|
| `GET` | `/api/v1/payment-methods` | Public | Lists active payment methods (account number, holder name, instructions, QR config). |
| `POST` | `/api/v1/payments/:txId/receipt` | Auth or Guest Tracking Token | `multipart/form-data`: `file` (JPEG/PNG/WEBP/PDF <= 5 MB), `transaction_reference`, `payer_account`, `payer_name`, optional `order_number`, `tracking_token`. Transitions to `under_verification` (never `paid`). |
| `POST` | `/api/v1/payments/:txId/retry` | Auth or Guest Tracking Token | `{ paymentMethodCode?, orderNumber?, trackingToken? }` -> `201` creates retry tx for `declined` payment while reservation is still active. |
| `POST` | `/api/v1/webhooks/payments/:providerCode` | HMAC-SHA256 Signed (`X-Provider-Signature`) | **Webhook Contract** (see below). |

### Webhook HMAC Contract (`POST /api/v1/webhooks/payments/:providerCode`)
- **Headers**:
  - `Content-Type: application/json`
  - `X-Provider-Signature: <64-char hex HMAC-SHA256>` (optional `sha256=` prefix supported) computed over the **exact raw UTF-8 request body** using `PAYMENT_WEBHOOK_SECRET_<PROVIDER_CODE>` or `PAYMENT_WEBHOOK_SECRET` (or `dev-payment-webhook-secret` in non-production).
- **Body**:
  ```json
  {
    "eventId": "evt_12345",
    "idempotencyKey": "idem_12345",
    "txId": "<payment_transaction_uuid>",
    "orderNumber": "ORD-2026-000001",
    "status": "paid",
    "amountMinor": 15250,
    "currency": "USD",
    "transactionReference": "GW-REF-9981"
  }
  ```
- **Verification Guarantees**:
  1. Invalid/missing HMAC signature -> `401 WEBHOOK_SIGNATURE_INVALID` (logged in `payment_webhook_events` as `rejected`).
  2. Duplicate `(providerCode, eventId)` -> `200 { ok: true, duplicate: true }` without mutating payment/order state (`ignored_duplicate`).
  3. Amount mismatch (`amountMinor !== tx.amount_minor`) -> `422 AMOUNT_MISMATCH`.
  4. Currency mismatch (`currency !== tx.currency`) -> `422 CURRENCY_MISMATCH`.
  5. Expired transaction -> `409 PAYMENT_EXPIRED`.

---

## 8. Courier PWA (`/api/v1/courier`)

All endpoints require `courier:self` permission.

| Method | Path | Request Body / Query | Description |
|---|---|---|---|
| `GET` | `/api/v1/courier/assignments` | `?status=` | Returns `{ courier, assignments }` for authenticated courier. |
| `POST` | `/api/v1/courier/assignments/:id/accept` | `{}` | Accepts assignment; transitions order to `out_for_delivery` and sends delivery OTP notification if applicable. |
| `POST` | `/api/v1/courier/assignments/:id/reject` | `{ reason }` | Rejects assignment, decrements `active_order_count`, and auto-reassigns to next eligible branch courier. |
| `POST` | `/api/v1/courier/assignments/:id/status` | `{ status: "picked_up"|"in_transit"|"arrived"|"failed", failureReason? }` | Updates delivery lifecycle status. |
| `POST` | `/api/v1/courier/assignments/:id/pod` | JSON or `multipart/form-data`: `podType` (`"otp"|"signature"|"photo"`), `otp` / `signatureData` / `file`, optional `codCollectedMinor` | Submits Proof of Delivery; for COD orders validates `codCollectedMinor === order.total_minor`; marks delivered & commits inventory reservation. |
| `POST` | `/api/v1/courier/location` | `{ orderId, latitude, longitude, accuracyMeters? }` | **Opt-in active-delivery only**: rejects unless `courier.location_sharing_enabled === true` AND assignment is in `['accepted','picked_up','in_transit','arrived']`. |
| `POST` | `/api/v1/courier/availability` | `{ isAvailable?, locationSharingEnabled? }` | Updates courier availability & GPS sharing opt-in toggle. |

---

## 9. Notifications (`/api/v1/notifications`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | Auth | `?unreadOnly=true&limit=30&offset=0` -> `{ items, unreadCount }`. |
| `POST` | `/api/v1/notifications/:id/read` | Auth | Marks notification read (`is_read = true`). |
| `POST` | `/api/v1/notifications/read-all` | Auth | Marks all user notifications read. |

---

## 10. Store Owner & Staff Operations (`/api/v1/admin`)

| Area | Endpoints & Required Permissions |
|---|---|
| **Business & Branches** | `GET /admin/business-profile` (`business:read`), `PUT /admin/business-profile` (`business:write`), `GET /admin/branches` (`branches:read`), `POST/PUT/DELETE /admin/branches/:id` (`branches:write`) |
| **Theme Studio & Banners** | `GET /admin/themes`, `GET /admin/themes/:id` (`themes:read`), `POST /admin/themes`, `PUT /admin/themes/:id` (`themes:write`), `POST /admin/themes/:id/preview-token` (`themes:read|write`), `POST /admin/themes/:id/publish`, `POST /admin/themes/:id/rollback` (`themes:publish`, body `{ version_id, note? }`), `GET /admin/banners` (`banners:read`), `POST/PUT/DELETE /admin/banners/:id` (`banners:write`) |
| **Catalog & Inventory** | `GET /admin/categories`, `GET /admin/products` (`catalog:read`), `POST/PUT/DELETE /admin/categories/:id`, `products/:id`, `variants/:id` (`catalog:write`), `GET /admin/inventory` (`inventory:read`, branch-scoped), `PUT /admin/inventory` (`inventory:adjust`, branch-scoped) |
| **Delivery Zones & Rules** | `GET /admin/delivery-zones`, `GET /admin/delivery-rules` (`delivery:read`), `POST/PUT/DELETE /admin/delivery-zones/:id`, `delivery-rules/:id` (`delivery:write`) |
| **Payment Methods & Verification** | `GET /admin/payment-methods` (`payments:read|configure`), `POST/PUT /admin/payment-methods/:id` (`payments:configure`), `GET /admin/payments/pending` (`payments:read|verify`), `POST /admin/payments/:txId/verify` (`payments:verify`, body `{ decision: "approve"|"decline", expectedReference?, note?, reason? }`), `POST /admin/payments/:txId/refund` (`payments:refund`, body `{ amountMinor, reason, returnId? }`) |
| **Orders, Couriers & Returns** | `GET /admin/orders` (`orders:read`), `POST /admin/orders/:id/status` (`orders:manage`), `POST /admin/orders/:id/assign-courier` (`couriers:assign`), `GET /admin/couriers` (`couriers:read`), `POST/PUT/DELETE /admin/couriers/:id` (`couriers:write`), `GET /admin/returns` (`returns:read`), `POST /admin/returns/:id/decide` (`returns:approve`) |
| **Promos, Flash Sales & Loyalty** | `GET /admin/coupons`, `promotions`, `flash-sales`, `loyalty` (`promotions:read`), `POST/PUT/DELETE /admin/coupons/:id`, `promotions/:id`, `flash-sales/:id`, `PUT /admin/loyalty/settings`, `POST /admin/loyalty/accounts/:userId/adjust` (`promotions:write`) |
| **Analytics & Exports** | `GET /admin/analytics/summary?branchId=&from=&to=` (`reports:read`), `GET /admin/analytics/export?format=xlsx|csv|pdf&locale=en|ar&branchId=&from=&to=` (`reports:export`) |

---

## 11. Super Admin Governance (`/api/v1/super-admin`)

| Method | Path | Permission(s) | Description |
|---|---|---|---|
| `GET` | `/api/v1/super-admin/permissions` | `permissions:read` \| `roles:read` \| `rbac:manage` | Lists all permission codes. |
| `GET/POST/PUT/DELETE` | `/api/v1/super-admin/roles(/:id)` | `roles:read` / `roles:write` \| `rbac:manage` | Custom Permission Builder CRUD (system roles cannot be deleted). |
| `GET/POST/PUT` | `/api/v1/super-admin/users(/:id)` | `users:read` / `users:write` \| `rbac:manage` | User management (suspending revokes all active sessions). |
| `PUT` | `/api/v1/super-admin/users/:id/roles` | `permissions:assign` \| `rbac:manage` | `{ roles: [{ role_id, branch_id? }] }` assigns global or branch-scoped roles. |
| `POST` | `/api/v1/super-admin/users/:id/suspend` | `users:suspend` \| `rbac:manage` | `{ suspended: true|false, reason? }` suspends/reactivates user & revokes sessions. |
| `GET` | `/api/v1/super-admin/sessions` | `sessions:read` \| `rbac:manage` | Lists active/revoked sessions (`?includeRevoked=true&userId=`). |
| `POST` | `/api/v1/super-admin/sessions/:id/revoke` | `sessions:revoke` \| `rbac:manage` | Immediately revokes target session server-side. |
| `GET` | `/api/v1/super-admin/audit-logs` | `audit:read` | Paginated filterable immutable audit log (`?action=&resourceType=&actorUserId=&from=&to=&page=&limit=`). |
| `GET` | `/api/v1/super-admin/audit-logs/verify` | `audit:read` | Verifies SHA-256 hash chain across all `audit_logs` rows. |
| `POST` | `/api/v1/super-admin/impersonation/start` | `impersonation:start` (`super_admin` only) | `{ targetUserId, reason, ttlMinutes? }` -> issues bounded impersonation session (`sid` cookie + `csrfToken`). |
| `POST` | `/api/v1/super-admin/impersonation/stop` | Authenticated (active impersonation session) | Ends impersonation session and clears cookie. |
