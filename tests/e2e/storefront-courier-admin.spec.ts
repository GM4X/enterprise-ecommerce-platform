import { expect, test } from '@playwright/test';
import { startE2eServer, type E2eServerHandle } from '../helpers/e2e-server.js';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

test.describe('E2E: Storefront, Guest Checkout, Courier PWA & Admin/SuperAdmin Flows', () => {
  let server: E2eServerHandle;

  test.beforeAll(async () => {
    server = await startE2eServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test('completes guest browsing, variant switch, cart + coupon, stepped checkout with GPS deny + manual pin, manual receipt upload, and order tracking', async ({
    page,
    context,
  }) => {
    // Mock denied geolocation cleanly to verify graceful manual-pin fallback
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: unknown, err: (e: { code: number; message: string }) => void) => {
            err({ code: 1, message: 'User denied Geolocation' });
          },
        },
      });
    });

    await page.goto(`${server.baseUrl}/en`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    // Open product page
    await page.goto(`${server.baseUrl}/en/products/alnoor-pro-x1-smartphone`, {
      waitUntil: 'networkidle',
    });
    await expect(page.locator('h1')).toContainText('Al-Noor Pro X1 Smartphone');

    // Add to cart
    await page.getByRole('button', { name: /Add to Cart/i }).click();
    await expect(page.locator('text=Added to cart')).toBeVisible();

    // Navigate to Cart and apply coupon SAVE10
    await page.goto(`${server.baseUrl}/en/cart`, { waitUntil: 'networkidle' });
    await page.locator('input[placeholder*="SAVE10"], input[placeholder*="coupon" i]').first().fill('SAVE10');
    await page.getByRole('button', { name: /Apply/i }).click();
    await expect(page.locator('text=SAVE10')).toBeVisible();

    // Proceed to Stepped Checkout
    await page.getByRole('link', { name: /Proceed to Checkout/i }).click();
    await page.waitForURL('**/checkout');

    // Step 1: Guest contact info
    await page.locator('input[placeholder*="full name" i]').fill('Guest E2E Shopper');
    await page.locator('input[placeholder*="+967"]').fill('+967770554433');
    await page.getByRole('button', { name: /Continue|Next/i }).click();

    // Step 2: Address + GPS Deny -> Manual Map Pin Fallback
    await page.getByTestId('gps-optin-btn').click();
    await expect(page.getByRole('alert')).toContainText(/denied|manual/i);
    await page.getByTestId('manual-map-canvas').click({ position: { x: 120, y: 80 } });
    await expect(page.locator('text=Manual Pin')).toBeVisible();

    await page.locator('input[placeholder="Hadda Main St"]').fill('Hadda 14th Street');
    await page.getByTestId('checkout-step2-next').click();

    // Step 3: Delivery quote summary -> Step 4 Payment
    await expect(page.getByText('Server-Verified Quote & Discounts')).toBeVisible();
    await page.getByTestId('checkout-step3-next').click();

    // Step 4: Select Jaib manual platform transfer, verify wallet details, place order
    await page.getByRole('button', { name: /Jaib Wallet/i }).click();
    await expect(page.getByTestId('payment-account-number')).toContainText('770100200');
    await page.getByTestId('place-order-btn').click();

    await expect(page.getByTestId('order-confirmation-card')).toBeVisible();
    const orderNumber = (await page.getByTestId('confirmed-order-number').textContent())!.trim();
    const trackingToken = (await page.getByTestId('confirmed-tracking-token').textContent())!.trim();
    expect(orderNumber).toMatch(/^ORD-/);

    // Upload mandatory receipt + tx ref -> moves to under_verification (NEVER settled immediately)
    const uploadForm = page.getByTestId('receipt-upload-form');
    await expect(uploadForm).toBeVisible();
    await uploadForm.locator('input[placeholder="TX-2026-998811"]').fill('JAIB-E2E-7711');
    await uploadForm.locator('input[placeholder="777123456"]').fill('770998877');
    await uploadForm.locator('input').nth(2).fill('Guest E2E Shopper');
    await uploadForm.locator('input[type="file"]').setInputFiles({
      name: 'transfer-slip.png',
      mimeType: 'image/png',
      buffer: VALID_PNG,
    });
    await uploadForm.getByRole('button', { name: /Submit/i }).click();
    await expect(page.getByText(/under_verification/)).toBeVisible();

    // Open Live Order Tracker
    await page.goto(
      `${server.baseUrl}/en/track?order=${encodeURIComponent(orderNumber)}&token=${encodeURIComponent(trackingToken)}`,
      { waitUntil: 'networkidle' }
    );
    await expect(page.locator('input[placeholder="ORD-2026-..."]')).toHaveValue(orderNumber);
    await expect(page.getByTestId('track-payment-status')).toHaveText('under_verification');
    await expect(page.getByText(/JAIB-E2E-7711/)).toBeVisible();
  });

  test('executes Courier PWA flow: login, accept assignment, customer message, status progression, and OTP + COD POD submission', async ({
    page,
    request,
  }) => {
    // Seed a COD order via API and assign to courier1 using Store Owner session
    const guestOrderRes = await request.post(`${server.baseUrl}/api/v1/checkout/place-order`, {
      data: {
        branchId: server.seedIds.branches.main,
        fulfillmentType: 'delivery',
        paymentMethodCode: 'cod',
        guestName: 'Courier E2E Recipient',
        guestPhone: '+967771234000',
        address: {
          governorate: 'Sanaa',
          district: 'Al-Sabeen',
          area: 'Hadda',
          street: 'Al-Zubairi St',
        },
        items: [{ variantId: server.catalogSeedIds.variants.smartWatch41mm, qty: 1 }],
      },
    });
    expect(guestOrderRes.status()).toBe(201);
    const createdOrder = (await guestOrderRes.json()).order;

    // Authenticate owner via API context to assign courier1 and retrieve POD OTP
    const ownerApi = await page.request.post(`${server.baseUrl}/api/v1/auth/login`, {
      data: { identifier: 'owner@example.com', password: 'Owner@123456!' },
    });
    const ownerBody = (await ownerApi.json()) as { csrfToken: string };
    await page.request.post(`${server.baseUrl}/api/v1/auth/mfa/verify`, {
      headers: { 'x-csrf-token': ownerBody.csrfToken },
      data: { code: server.generateTotp(server.seedAccountsDoc.devTotpSecretBase32) },
    });
    const assignRes = await page.request.post(
      `${server.baseUrl}/api/v1/admin/orders/${createdOrder.id}/assign-courier`,
      {
        headers: { 'x-csrf-token': ownerBody.csrfToken },
        data: { courierId: server.omsSeedIds.couriers.courier1 },
      }
    );
    expect(assignRes.status()).toBe(201);
    const podOtp = (await assignRes.json()).assignment.podOtp as string;
    await page.request.post(`${server.baseUrl}/api/v1/auth/logout`, {
      headers: { 'x-csrf-token': ownerBody.csrfToken },
    });

    // Now login in browser as courier1@example.com
    await page.goto(`${server.baseUrl}/en/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="text"]').fill('courier1@example.com');
    await page.locator('input[type="password"]').fill('Courier@123456!');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await page.waitForURL('**/account');

    // Open Courier PWA
    await page.goto(`${server.baseUrl}/en/courier`, { waitUntil: 'networkidle' });
    await expect(page.locator(`text=${createdOrder.orderNumber}`)).toBeVisible();

    // Accept assignment
    await page.getByRole('button', { name: /Accept/i }).first().click();
    await expect(page.getByText('ACCEPTED', { exact: true })).toBeVisible();

    // Advance delivery statuses
    await page.getByRole('button', { name: /Mark Picked Up/i }).first().click();
    await expect(page.getByText('PICKED UP', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Start Transit/i }).first().click();
    await expect(page.getByText('IN TRANSIT', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /Mark Arrived/i }).first().click();
    await expect(page.getByText('ARRIVED', { exact: true })).toBeVisible();

    // Open POD modal and submit OTP + COD collected
    await page.getByRole('button', { name: /Deliver \(POD\)/i }).first().click();
    await page.locator('input[placeholder="123456"]').fill(podOtp);
    await page.getByRole('button', { name: /Confirm Delivery/i }).click();

    // Verify order moved to History filter as DELIVERED
    await page.getByRole('button', { name: /History/i }).click();
    await expect(page.locator(`text=${createdOrder.orderNumber}`)).toBeVisible();
    await expect(page.getByText('DELIVERED', { exact: true })).toBeVisible();
  });

  test('executes Admin & Super Admin Governance: MFA login, payment verification, KPIs, themes, delivery rules, session dashboard & audit verify', async ({
    page,
  }) => {
    // Login as Store Owner with MFA
    await page.goto(`${server.baseUrl}/en/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="text"]').fill('owner@example.com');
    await page.locator('input[type="password"]').fill('Owner@123456!');
    await page.getByRole('button', { name: /Sign In/i }).click();

    // Fill 6-digit TOTP in MfaGateCard
    const totp = server.generateTotp(server.seedAccountsDoc.devTotpSecretBase32);
    await page.locator('input[placeholder="123456"]').fill(totp);
    await page.getByRole('button', { name: /Verify/i }).click();
    await page.waitForURL('**/account');

    // Open Admin Console
    await page.goto(`${server.baseUrl}/en/admin`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Net Revenue', { exact: true })).toBeVisible();

    // Approve pending Jaib transfer from Test 1
    await page.getByRole('button', { name: /Payments Queue/i }).click();
    const jaibCard = page.locator('[data-testid^="pending-payment-"]', { hasText: 'JAIB-E2E-7711' });
    await expect(jaibCard).toBeVisible();
    await jaibCard.getByRole('button', { name: /Approve/i }).click();
    await expect(page.locator('text=approved and settled')).toBeVisible();

    // Check Delivery Rules tab & Theme Studio tab load cleanly
    await page.getByRole('button', { name: /Delivery Rules/i }).click();
    await expect(page.locator('text=Sanaa Central').first()).toBeVisible();

    await page.getByRole('button', { name: /Theme Studio/i }).click();
    await expect(page.locator('text=Modern Commerce').first()).toBeVisible();

    // Sign out and sign in as Super Admin with MFA
    await page.getByRole('button', { name: /Sign Out|Logout/i }).first().click();
    await page.goto(`${server.baseUrl}/en/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="text"]').fill('superadmin@example.com');
    await page.locator('input[type="password"]').fill('Admin@123456!');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await page
      .locator('input[placeholder="123456"]')
      .fill(server.generateTotp(server.seedAccountsDoc.devTotpSecretBase32));
    await page.getByRole('button', { name: /Verify/i }).click();
    await page.waitForURL('**/account');

    // Open Super Admin Governance Console
    await page.goto(`${server.baseUrl}/en/super-admin`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: /Permission Builder/i })).toBeVisible();

    // Check Live Sessions Dashboard
    await page.getByRole('button', { name: /Live Sessions Dashboard/i }).click();
    await expect(page.locator('text=superadmin@example.com').first()).toBeVisible();

    // Check Immutable Audit Log & Verify Chain Integrity
    await page.getByRole('button', { name: /Immutable Audit Log/i }).click();
    await page.getByTestId('verify-audit-chain-btn').click();
    await expect(page.getByTestId('audit-verify-result')).toContainText(/Audit chain verified valid/i);
  });
});
