import { defineConfig } from 'playwright/test';

/**
 * Playwright config for billing-web end2end-ui browser tests.
 *
 * Dual-mode baseURL per the observer 0.0.27+ staging-vs-preview
 * contract (see leartech-pipeline-catalog/tasks/end2end-ui and
 * ~/leartech/hub/shared-rules):
 *   - PR preview: catalog task sets PREVIEW_URL
 *   - Staging dispatch: arrivals-observer sets STAGING_URL
 *   - Local dev: fall back to ng serve at :4200
 *
 * STAGING_URL takes precedence when both are set (staging dispatch
 * may run in environments that also have PREVIEW_URL set from the
 * pipeline pod, but staging is the more specific signal).
 *
 * Tests the actual auth UI: page loads, login form renders,
 * login flow completes, token displayed.
 */
const baseURL =
  process.env['STAGING_URL'] ||
  process.env['PREVIEW_URL'] ||
  'http://localhost:4200';

// Tests read these via process.env.* — exported here only for
// diagnostic logging. The host base (STAGING_HOST_BASE in staging,
// PREVIEW_HOST_BASE in preview) is what specs use to compose peer
// service URLs when needed (e.g. an audience-binding spec that
// targets `https://leartech-billing-web-${HOST_BASE}` directly).
const hostBase =
  process.env['STAGING_HOST_BASE'] ||
  process.env['PREVIEW_HOST_BASE'] ||
  '';

const mode = process.env['STAGING_URL']
  ? 'staging'
  : process.env['PREVIEW_URL']
    ? 'preview'
    : 'local';

// eslint-disable-next-line no-console
console.log(`[playwright] mode=${mode} baseURL=${baseURL} hostBase=${hostBase || '<unset>'}`);

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  // 60s (was 30s): the multi-flow specs (login THEN revoke/reload or sign-out
  // redirect chain) legitimately need >30s of test-body time on GCP staging,
  // where the in-cluster chromium is software-rendered (swiftshader) and each
  // Hydra round-trip is slower. The ~25s browser-launch overhead is charged
  // separately, so simpler specs still finish well inside this.
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL,
    headless: true,
    screenshot: 'on',
    video: 'on',
    trace: 'on',
  },
  reporter: [['list']],
  outputDir: 'test-results',
});
