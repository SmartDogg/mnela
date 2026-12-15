import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './landing-e2e',
  use: { baseURL: 'http://127.0.0.1:41783' },
  webServer: {
    command: 'python3 -m http.server 41783 --bind 127.0.0.1 --directory ../../site',
    url: 'http://127.0.0.1:41783',
    reuseExistingServer: !process.env.CI,
  },
});
