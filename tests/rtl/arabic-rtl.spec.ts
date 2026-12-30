import { expect, test } from '@playwright/test';
import { startE2eServer, type E2eServerHandle } from '../helpers/e2e-server.js';

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

test.describe('Arabic RTL Layout & Localization Verification', () => {
  let server: E2eServerHandle;

  test.beforeAll(async () => {
    server = await startE2eServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test('renders /ar storefront, product, cart, checkout, track, courier, and admin routes with dir="rtl", lang="ar", Arabic text, and zero horizontal overflow', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    const publicRoutes = [
      '/ar',
      '/ar/products/alnoor-pro-x1-smartphone',
      '/ar/cart',
      '/ar/track',
      '/ar/login',
    ];

    for (const route of publicRoutes) {
      await page.goto(`${server.baseUrl}${route}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

      const bodyText = await page.locator('body').innerText();
      expect(bodyText).toMatch(ARABIC_CHAR_RE);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }

    // Add an item to cart so /ar/checkout renders the full stepped checkout in Arabic RTL
    await page.goto(`${server.baseUrl}/ar/products/alnoor-pro-x1-smartphone`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('button', { name: /أضف إلى السلة|إضافة/i }).click();
    await page.goto(`${server.baseUrl}/ar/checkout`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('body')).toContainText(/إتمام الطلب|الفرع/);
    const chkOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(chkOverflow.scrollWidth).toBeLessThanOrEqual(chkOverflow.clientWidth);

    // Login as superadmin and verify /ar/admin and /ar/super-admin
    await page.goto(`${server.baseUrl}/ar/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="text"]').fill('superadmin@example.com');
    await page.locator('input[type="password"]').fill('Admin@123456!');
    await page.locator('button[type="submit"]').click();
    await page
      .locator('input[placeholder="123456"]')
      .fill(server.generateTotp(server.seedAccountsDoc.devTotpSecretBase32));
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/account');

    for (const adminRoute of ['/ar/admin', '/ar/super-admin']) {
      await page.goto(`${server.baseUrl}${adminRoute}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      const text = await page.locator('body').innerText();
      expect(text).toMatch(ARABIC_CHAR_RE);

      const ov = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(ov.scrollWidth).toBeLessThanOrEqual(ov.clientWidth);
    }

    // Login as courier1 via UI (/ar/login) and verify /ar/courier
    await page.goto(`${server.baseUrl}/ar/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type="text"]').fill('courier1@example.com');
    await page.locator('input[type="password"]').fill('Courier@123456!');
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/account');
    await page.goto(`${server.baseUrl}/ar/courier`, { waitUntil: 'networkidle' });
    if (pageErrors.length > 0) {
      throw new Error(`Page errors on /ar/courier: ${pageErrors.join('; ')}`);
    }
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('body')).toContainText(/المندوب|المهام|التوصيل/);
    const courierOv = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(courierOv.scrollWidth).toBeLessThanOrEqual(courierOv.clientWidth);
  });
});
