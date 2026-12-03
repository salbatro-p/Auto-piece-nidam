import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// These unchanged workflow assertions run in WebKit with touch/mobile semantics.
// Chromium keeps the complete suite, including its PDF and clipboard instrumentation.
export default defineConfig({
  ...base,
  grep: /I18N-05|I18N-02|Counter staff can distinguish|Counter accepts consecutive scanner|Counter explains warehouse limits|Mobile sales navigation|Catalog table keeps/,
  outputDir: 'test-results/phone-webkit',
  reporter: [
    ['list'],
    ['json', { outputFile: 'docs/evidence/phone-webkit-results.json' }],
    ['html', { outputFolder: 'playwright-report/phone-webkit', open: 'never' }],
  ],
  use: { ...base.use, browserName: 'webkit', isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
});
