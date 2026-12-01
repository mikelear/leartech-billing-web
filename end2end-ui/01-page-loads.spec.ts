import { test, expect } from 'playwright/test';

/**
 * Smoke tests: the billing SPA loads without JS errors against the preview URL.
 * An unauthenticated visit to / triggers the OIDC redirect to Hydra; we assert the
 * app booted (no TypeError from env.api timing) rather than driving a full login.
 */
test.describe('page loads', () => {
  test('no JavaScript errors on initial load (/)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/', { waitUntil: 'networkidle', timeout: 15_000 });

    // OIDC redirect + CORS/network noise is expected when Hydra isn't wired in a
    // preview; a real app error (e.g. TypeError: env.api undefined) is not.
    const unexpected = errors.filter(
      (e) => !e.includes('CORS') && !e.includes('net::ERR_FAILED') && !e.includes('oidc'),
    );
    expect(unexpected).toEqual([]);
  });
});
