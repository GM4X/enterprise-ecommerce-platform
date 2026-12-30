# Payment Architecture & Provider Adapter Guide

---

## 1. Architectural Principles
1. **Strict Separation of Order & Payment States**: `orders.order_status` and `orders.payment_status` follow independent state machines (`ORDER_TRANSITIONS` vs `PAYMENT_TRANSITIONS` in `packages/shared/src/state-machines.ts`).
2. **No Live External API Assumed**: Cash on Delivery (`cod`) and regional manual platforms (`jaib`, `jawali`, `floosak`, `kuraimi`, `onecash`, `bank_transfer`) operate 100% end-to-end without external payment gateway credentials.
3. **Receipt Upload Is Never Final Settlement**: Submitting a manual transfer receipt transitions `payment_transactions.status` from `awaiting_transfer` to `under_verification` — **never** `paid`. Settlement requires explicit authorization by a user holding `payments:verify` (e.g., `finance_verifier` or `store_owner`).
4. **Integer Minor Units**: All monetary amounts are stored and compared in integer minor units (`amount_minor`, e.g., `1500` = `15.00`).
5. **Partial Unique Reference Guard**: Active/settled manual transactions enforce uniqueness on `(provider_code, transaction_reference)` (`idx_payment_tx_active_ref`), preventing duplicate reference replay while allowing retries if a previous attempt was `declined`, `expired`, or `cancelled`.

---

## 2. Built-in Payment Modes & Adapters (`apps/api/src/integrations/payments/`)

### 2.1 Cash on Delivery (`CodPaymentAdapter`, `mode: 'cod'`)
- **Initiation**: Creates `payment_transactions` with `tx_type = 'cod_collection'`, `status = 'cod_pending'`, `expires_at = null`.
- **Collection**: When the courier submits Proof of Delivery (`POST /api/v1/courier/assignments/:id/pod`), `services/courier.ts` strictly enforces `codCollectedMinor === order.total_minor`, transitions payment to `cod_collected`, and on staff/finance confirmation (or settlement workflow) transitions `cod_collected` -> `paid`.

### 2.2 Manual Platform Wallets & Bank Transfers (`ManualTransferPaymentAdapter`, `mode: 'manual_transfer'`)
Seeded platforms (`apps/api/src/db/seed-logistics.ts`):
- `jaib` (Jaib Wallet), `jawali` (Jawali Wallet), `floosak` (Floosak Wallet), `kuraimi` (Kuraimi Bank / Mfloos), `onecash` (OneCash Wallet), `bank_transfer` (Direct Bank Transfer).
- **Customer Checkout Flow**:
  1. `placeOrder` calls `adapter.initiatePayment()`, returning `accountNumber`, `accountHolderName`, `qrImageFileId` / `qrPayload`, bilingual `instructionsEn`/`instructionsAr`, and `expiresAt` (24 hours).
  2. Customer uploads receipt (`POST /api/v1/payments/:txId/receipt` with `multipart/form-data`: `file`, `transaction_reference`, `payer_account`, `payer_name`).
  3. `upload-validator.ts` inspects magic bytes (`JPEG`, `PNG`, `WEBP`, `PDF` <= 5 MB) and stores the file outside the web root via `StorageAdapter`.
  4. `adapter.submitCustomerProof()` transitions the transaction to `under_verification`.
- **Staff Verification Flow (`POST /api/v1/admin/payments/:txId/verify`)**:
  - Requires `payments:verify` permission.
  - Supports `{ decision: 'approve' | 'decline', expectedReference?, note?, reason? }`.
  - If `expectedReference` is provided, mismatches reject with `422 REFERENCE_MISMATCH`.
  - On `approve`: transitions to `paid`, records `verified_by`, `verified_at`, writes `order_status_history` and `audit_logs`, and enqueues customer notification.
  - On `decline`: transitions to `declined` with `rejection_reason`; customer may retry via `POST /api/v1/payments/:txId/retry` while `inventory_reservations` remains active.

### 2.3 Signed & Idempotent Webhook Gateway (`WebhookGatewayPaymentAdapter`, `mode: 'external_api'`)
- Registered under `webhook_gateway`, `stripe_webhook_stub`, and `external_api`.
- **Webhook Processing (`POST /api/v1/webhooks/payments/:providerCode`)**:
  1. Encapsulated Fastify content-type parser captures the exact raw `Buffer` before JSON parsing.
  2. `verifyWebhookSignature` checks `X-Provider-Signature` (64-hex HMAC-SHA256, optional `sha256=` prefix) via `crypto.timingSafeEqual` against `PAYMENT_WEBHOOK_SECRET_<PROVIDER_CODE>` -> `PAYMENT_WEBHOOK_SECRET` -> `method.config.webhookSecret` (or dev default outside production). Invalid signatures return `401 WEBHOOK_SIGNATURE_INVALID`.
  3. Inserts/checks `payment_webhook_events` (`UNIQUE(provider_code, provider_event_id)`). Duplicate events return `200 { ok: true, duplicate: true }` without mutating state.
  4. Validates `normalized.amountMinor === tx.amount_minor` (`422 AMOUNT_MISMATCH`) and `normalized.currency === tx.currency` (`422 CURRENCY_MISMATCH`), and checks expiration (`409 PAYMENT_EXPIRED`).
  5. Transitions payment and order status (`paid` / `authorized` / `declined`) inside a DB transaction with audit logging.

---

## 3. Adding a New `PaymentProviderAdapter`

1. **Implement the interface** in `apps/api/src/integrations/payments/<my-provider>-adapter.ts`:
   ```ts
   import type { PaymentProviderAdapter } from './types.js';

   export class MyGatewayAdapter implements PaymentProviderAdapter {
     public readonly code = 'my_gateway';
     public readonly mode = 'external_api' as const;

     initiatePayment(ctx) { /* return txType, initialStatus, expiresAt, instructions */ }
     verifyWebhookSignature(params) { /* timing-safe HMAC check over params.rawBody */ }
     parseWebhookPayload(rawPayload) { /* normalize eventId, txId/orderNumber, status, amountMinor, currency */ }
   }
   ```
2. **Register it** in `apps/api/src/integrations/payments/registry.ts` inside `PaymentAdapterRegistry`:
   ```ts
   this.register(new MyGatewayAdapter());
   ```
3. **Configure Payment Method** in Admin (`POST /api/v1/admin/payment-methods` or seed):
   - Set `code: 'my_gateway'`, `mode: 'external_api'`, `providerAdapter: 'my_gateway'`, and keep webhook secrets exclusively in environment variables (`PAYMENT_WEBHOOK_SECRET_MY_GATEWAY`), never in `config_json`.
4. **Add Tests** in `tests/payment/` covering initiation, HMAC rejection on tampered body, idempotent replay, amount/currency mismatch rejection, and settlement.
