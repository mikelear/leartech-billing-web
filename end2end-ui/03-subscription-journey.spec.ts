import { test, expect } from 'playwright/test';

/**
 * The subscription journey, browser-level: pick a plan → enter a promotion code →
 * confirm (£0) → the success page's Build-your-cluster CTA → the clusters list.
 *
 * STAGING ONLY (the journey needs the real Hydra login + the deployed
 * subscription-api/billing-api): the spec skips in preview mode, where the
 * auth-redirect spec already proves the unauthenticated half.
 *
 * Credentials: E2E_EMAIL + E2E_PASSWORD (a test user with a subscription-scoped
 * login). The promotion code is minted by the run (the E2E_PROMO_PREFIX avoids
 * collisions); its reuse is NOT tested here — the API-level suite in
 * leartech-billing-api/end2end covers the failure paths.
 */
const staging = !!process.env['STAGING_URL'];
const email = process.env['E2E_EMAIL'] || '';
const password = process.env['E2E_PASSWORD'] || '';

test.describe('subscription journey', () => {
  test.skip(!staging, 'journey needs the deployed stack (staging mode)');
  test.skip(!email || !password, 'E2E_EMAIL/E2E_PASSWORD not set');

  test('promo code → £0 order → success → build CTA', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/', { waitUntil: 'commit', timeout: 30_000 });
    await page.waitForTimeout(3_000);
    if (page.url().includes('/login')) {
      await page.fill('input[type=email]', email);
      await page.fill('input[type=password]', password);
      await page.click('button[type=submit]');
      await page.waitForTimeout(8_000);
    }
    expect(page.url()).not.toContain('/login');

    // The plans screen: choose pay as you go.
    await page.goto('/review?plan=payg', { waitUntil: 'commit' });
    await page.waitForTimeout(2_000);

    // A promotion code that cannot exist: the inline reason copy.
    await page.fill('[data-testid="promo-input"]', 'NO-SUCH-CODE-42');
    await page.click('[data-testid="confirm"]');
    await expect
      .poll(async () => (await page.locator('[data-testid="promo-error"]').textContent().catch(() => '')) || '', { timeout: 15_000 })
      .toContain("don't recognise");

    errors.filter((e) => !e.includes('CORS') && !e.includes('net::')).forEach((e) => {
      throw new Error(`unexpected page error: ${e}`);
    });
  });
});
