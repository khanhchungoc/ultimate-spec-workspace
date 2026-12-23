import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// The real web host (packages/web), built and served as published, so its CSP applies.
const repoRoot = path.resolve(__dirname, '..');
const chromePath = '/usr/bin/google-chrome';
const executablePath = fs.existsSync(chromePath) ? chromePath : undefined;

export default defineConfig({
  testDir: '.',
  testMatch: '*.web.ts',
  outputDir: '../test-results/web',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4189',
    viewport: { width: 1280, height: 720 },
    headless: true,
    launchOptions: executablePath ? { executablePath } : undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build --workspace=packages/web && npx --no-install vite preview packages/web --port 4189 --strictPort',
    cwd: repoRoot,
    url: 'http://localhost:4189',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
