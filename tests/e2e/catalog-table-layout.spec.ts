import { test, expect } from '@playwright/test';
import { login, navigate, switchLanguage, jsonEvidence, capture } from './helpers';

test('Catalog table keeps readable content without viewport-sized empty rows across engines and languages', async ({ page }, testInfo) => {
  await login(page, 'owner');
  await navigate(page, 'catalog');
  const rows = page.locator('.catalog-table tbody tr');
  await expect(rows.first()).toBeVisible();
  const observations = [];
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const locale of ['ar', 'fr', 'en'] as const) {
      await switchLanguage(page, locale);
      const layout = await rows.evaluateAll(elements => elements.map(row => ({
        height: row.getBoundingClientRect().height,
        cells: Array.from(row.children).map(cell => ({
          text: cell.textContent,
          height: cell.getBoundingClientRect().height,
          children: Array.from(cell.children).map(child => ({
            tag: child.tagName, className: child.className,
            width: child.getBoundingClientRect().width, height: child.getBoundingClientRect().height,
            display: getComputedStyle(child).display,
          })),
        })),
      })));
      observations.push({ width, locale, rows: layout });
      await jsonEvidence('catalog-table-layout', { engine: testInfo.project.use.browserName ?? 'chromium', observations });
      // The six-column table may scroll horizontally on phones; rows must remain
      // content-sized and retain the reference, price, stock and review controls.
      expect(Math.max(...layout.map(row => row.height))).toBeLessThan(240);
      await expect(rows.first().locator('.product-cell')).toBeVisible();
      await expect(rows.first().locator('.catalog-unit-price')).not.toHaveText('');
      await expect(rows.first().locator('.stock-badge')).toBeAttached();
      expect(await page.locator('.catalog-table .button, .catalog-table .text-button').evaluateAll(
        buttons => buttons.every(button => button.scrollWidth <= button.clientWidth + 1),
      )).toBe(true);
      if (width === 390) await capture(page, `catalog-table-${locale}-${testInfo.project.use.browserName ?? 'chromium'}`);
    }
  }
});
