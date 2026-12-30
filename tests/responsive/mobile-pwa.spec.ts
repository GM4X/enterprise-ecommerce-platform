import { expect, test } from '@playwright/test';
import { startE2eServer, type E2eServerHandle } from '../helpers/e2e-server.js';

test.describe('Responsive Mobile Layout & Courier PWA Manifest / Service Worker', () => {
  let server: E2eServerHandle;

  test.beforeAll(async () => {
    server = await startE2eServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  for (const vp of [
    { name: 'iPhone SE 375x812', width: 375, height: 812 },
    { name: 'Modern Mobile 390x844', width: 390, height: 844 },
  ]) {
    test(`maintains zero horizontal overflow and accessible tap targets at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ['/en', '/en/products/alnoor-pro-x1-smartphone', '/en/cart']) {
        await page.goto(`${server.baseUrl}${route}`, { waitUntil: 'networkidle' });
        const ov = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(ov.scrollWidth).toBeLessThanOrEqual(ov.clientWidth);
      }

      // Add item to cart and check /en/checkout responsiveness
      await page.goto(`${server.baseUrl}/en/products/alnoor-pro-x1-smartphone`, {
        waitUntil: 'networkidle',
      });
      const addToCartBtn = page.getByRole('button', { name: /Add to Cart/i });
      const btnBox = await addToCartBtn.boundingBox();
      expect(btnBox).not.toBeNull();
      expect(btnBox!.height).toBeGreaterThanOrEqual(36);
      await addToCartBtn.click();

      await page.goto(`${server.baseUrl}/en/checkout`, { waitUntil: 'networkidle' });
      const chkOv = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(chkOv.scrollWidth).toBeLessThanOrEqual(chkOv.clientWidth);

      // Login as courier and check /courier mobile view
      await page.request.post(`${server.baseUrl}/api/v1/auth/login`, {
        data: { identifier: 'courier1@example.com', password: 'Courier@123456!' },
      });
      await page.goto(`${server.baseUrl}/en/courier`, { waitUntil: 'networkidle' });
      const courierOv = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(courierOv.scrollWidth).toBeLessThanOrEqual(courierOv.clientWidth);
    });
  }

  test('serves valid PWA manifest.webmanifest and registers Service Worker (/sw.js) on /courier', async ({
    page,
  }) => {
    const manifestRes = await page.request.get(`${server.baseUrl}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.short_name).toBe('Courier PWA');
    expect(manifest.start_url).toBe('/courier');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);

    const swRes = await page.request.get(`${server.baseUrl}/sw.js`);
    expect(swRes.status()).toBe(200);

    await page.goto(`${server.baseUrl}/courier`, { waitUntil: 'networkidle' });
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.register('/sw.js');
      return Boolean(reg && reg.scope);
    });
    expect(swRegistered).toBe(true);
  });
});
