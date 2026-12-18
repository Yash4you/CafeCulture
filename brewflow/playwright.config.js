import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  timeout: 90000,
  expect: { timeout: 12000 },
  use: {
    baseURL: 'http://localhost:4100',
    launchOptions: { executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined },
    screenshot: 'only-on-failure',
  },
})
