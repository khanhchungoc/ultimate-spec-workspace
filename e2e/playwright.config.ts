import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const repoRoot = path.resolve(__dirname, '..');
const chromePath = '/usr/bin/google-chrome';
const executablePath = fs.existsSync(chromePath) ? chromePath : undefined;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4179',
    viewport: { width: 1280, height: 720 },
    headless: true,
    launchOptions: executablePath ? { executablePath } : undefined,
    trace: 'on-first-retry',
  },
  webServer: {
    command:
      'npm run build --workspace=packages/ui-core && npx vite --config scripts/demo-video/vite.demo.config.mjs',
    cwd: repoRoot,
    url: 'http://localhost:4179',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
