import { defineConfig, devices } from '@playwright/test';

// Tests the production build behind the real Express server, so the real CSP applies
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: 'http://localhost:4193' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite build && npx tsx server/demo.ts',
    url: 'http://localhost:4193',
    env: { PORT: '4193', VITE_FIREBASE_API_KEY: '' },
  },
});
