import { defineConfig, devices } from '@playwright/test';

// The api is mocked per test with page.route, so no database is needed here
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: 'http://localhost:4190' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite --port 4190 --strictPort',
    url: 'http://localhost:4190',
    env: { VITE_FIREBASE_API_KEY: '', VITE_PUSHER_KEY: '' },
  },
});
