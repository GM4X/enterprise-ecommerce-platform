# Courier PWA Operations Guide

---

## 1. Courier Onboarding & Account Setup
1. **Create User & Assign Role**: A Super Admin (or Store Owner) creates a user account in `/super-admin` (or `/admin`) and assigns the `courier` role scoped to a `branch_id`.
2. **Create Courier Profile**: In `/admin` -> **Orders & Couriers**, register the courier (`POST /api/v1/admin/couriers`) with `userId`, `branchId`, `vehicleType` (e.g. `motorcycle`, `van`), `plateNumber`, `nationalId`, and `isAvailable`.
3. **Login & Locale**: The courier signs in at `/login` (or `/ar/login` for Arabic RTL) using their email/phone and password, then navigates to `/courier` (or `/ar/courier`).

---

## 2. Installable PWA Setup & Offline Behavior
- **Manifest**: `apps/web/public/manifest.webmanifest` (`name: "Enterprise Commerce Courier PWA"`, `start_url: "/courier"`, `display: "standalone"`, `192x192` & `512x512` maskable icons).
- **Service Worker**: `apps/web/public/sw.js` registers automatically on `/courier`:
  - Caches the app shell (`/`, `/courier`, `/manifest.webmanifest`, icons) with network-first fallback.
  - **Never caches `/api/` or mutating (`POST`/`PUT`/`PATCH`/`DELETE`) requests**, ensuring assignment state, COD balances, and POD submissions are always authoritative.
  - Nginx serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` so updates activate promptly.
- **Installation**: On Android Chrome/Edge or Desktop Edge, tap the **Install App** button shown when `beforeinstallprompt` fires (or browser **Add to Home Screen / Install** menu).

---

## 3. Assignment Lifecycle: Accept, Reject & Timeout Reassignment
1. **Receiving Orders**: When staff assigns an order (`POST /api/v1/admin/orders/:id/assign-courier`), the assignment starts in `assigned` with `accept_deadline_at` (default 10 minutes) and `couriers.active_order_count` is incremented.
2. **Accept (`POST /api/v1/courier/assignments/:id/accept`)**:
   - Transitions assignment `assigned` -> `accepted` and order `ready_for_dispatch` -> `out_for_delivery`.
   - Generates a 6-digit **Delivery OTP**, stores its SHA-256 `pod_otp_hash` on the assignment, and queues an `order_delivery_otp` notification to the customer.
3. **Reject with Reason (`POST /api/v1/courier/assignments/:id/reject`)**:
   - Requires a non-empty `reason` (min 2 chars).
   - Transitions assignment to `rejected`, decrements `active_order_count`, and **automatically reassigns** the order to the next available branch courier with the lowest `active_order_count`, excluding couriers who already rejected or timed out on that order.
4. **Timeout Auto-Reassignment (`job-runner.ts`)**:
   - If the courier does not respond before `accept_deadline_at`, the background sweep marks the assignment `timed_out`, decrements `active_order_count`, and invokes `reassignOrderToNextCourier`.

---

## 4. Delivery Updates, COD Collection & Proof of Delivery (POD)
1. **Status Updates (`POST /api/v1/courier/assignments/:id/status`)**:
   - Advance through `picked_up` -> `in_transit` -> `arrived` (or `failed` with `failureReason`, which sets order `delivery_failed` and decrements `active_order_count`).
2. **In-App & WhatsApp Order Messaging**:
   - On the **Chat** tab in `/courier`, the courier can message the order's customer (`POST /api/v1/orders/:orderNumber/messages`) in-app or via WhatsApp template (`courier_arriving`, `delivery_otp`, `order_update`).
3. **Proof of Delivery (`POST /api/v1/courier/assignments/:id/pod`)**:
   Choose one of three supported POD modes:
   - **OTP (`podType: "otp"`)**: Customer provides the 6-digit OTP; server verifies against `pod_otp_hash` using `crypto.timingSafeEqual`.
   - **Signature (`podType: "signature"`)**: Customer signs on the touch canvas (`PodModal.tsx`), sending `signatureData`.
   - **Photo (`podType: "photo"`)**: Courier uploads a photo (`multipart/form-data` `file`), validated via magic bytes (`JPEG`/`PNG`/`WEBP` <= 5 MB) and stored via `StorageAdapter`.
4. **COD Cash Collection**:
   - If the order's payment method is `cod`, the courier **must** submit `codCollectedMinor` equal to `order.total_minor` (exact amount validation enforced server-side). Payment transitions `cod_pending` -> `cod_collected`, order transitions to `delivered`, and inventory reservations are committed.

---

## 5. Privacy-First Opt-In Active-Delivery GPS Sharing
- **Explicit Opt-In Only**: Couriers control `locationSharingEnabled` via the toggle in `/courier` (`POST /api/v1/courier/availability`).
- **Active-Delivery Enforcement**: `POST /api/v1/courier/location` checks **both**:
  1. `courier.location_sharing_enabled === true`, AND
  2. The specified `orderId` has an assignment for that courier in `['accepted', 'picked_up', 'in_transit', 'arrived']`.
- Outside active delivery or when toggled off, location updates are rejected server-side (`403` / `409`).
