import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { currentSession, login, navigate, switchLanguage, checkHeader, capture, locales } from './helpers';
import { translate as t } from '../../packages/i18n/src/business';
import { quantity } from '../../packages/i18n/src/index';

test('A trilingual delivery note preserves its shelves and lines through review and a lost confirmation', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const config = await page.request.get('/api/config');
  expect((await config.json()).demo).toBe(true);
  await login(page, 'owner');
  await switchLanguage(page, 'en');
  const { csrfToken } = await currentSession(page);
  async function create(path: string, data: object) {
    const response = await page.request.post('/api' + path, {
      data, headers: { 'x-csrf-token': csrfToken, 'idempotency-key': randomUUID() },
    });
    expect(response.ok(), path + ' ' + response.status()).toBe(true);
    return response.json();
  }
  const warehouse = (await (await page.request.get('/api/warehouses')).json()).items[0];
  const ticket = randomUUID().slice(0, 8);
  const base = { brand: 'QA', names: { en: 'Shelf test part', fr: 'Pièce de test', ar: 'قطعة اختبار الرف' },
    category: 'HARDWARE_BEARING', packSize: 5, priceMinor: 1200, costMinor: 0, status: 'ACTIVE_INTERNAL' };
  const skuA = 'QA-RCV-A-' + ticket, skuB = 'QA-RCV-B-' + ticket;
  const a = await create('/products', { ...base, sku: skuA });
  const b = await create('/products', { ...base, sku: skuB });
  const shelf = await create('/bins', { warehouseId: warehouse.id, code: 'QA-' + ticket });
  const supplier = await create('/suppliers', { name: 'Receipt test ' + ticket });
  const order = await create('/purchases', {
    warehouseId: warehouse.id, supplierId: supplier.id, reference: 'PO-' + ticket,
    lines: [{ productId: a.id, quantity: 10, costMinor: 0 }, { productId: b.id, quantity: 3, costMinor: 0 }],
  });
  await navigate(page, 'inventory');
  await page.getByRole('combobox', { name: new RegExp(t('en','receiptPurchase')) }).selectOption(order.id);
  await page.getByTestId('receipt-reference').fill('BL-' + ticket);
  await page.getByTestId('receipt-add-line').click();
  async function selectProduct(identifier: string, sku: string, id: string) {
    const select = page.getByTestId(identifier);
    await page.locator('.product-picker').filter({ has: select }).getByRole('textbox').fill(sku);
    await select.selectOption(id);
  }
  await selectProduct('receipt-product', skuA, a.id);
  await selectProduct('receipt-product-2', skuB, b.id);
  await page.getByTestId('receipt-unit').selectOption('CARTON');
  await page.getByTestId('receipt-quantity').fill('2');
  await page.getByTestId('receipt-quantity-2').fill('3');
  await page.getByTestId('receipt-condition-2').selectOption('QUARANTINE');
  await page.getByTestId('receipt-bin-2').selectOption(shelf.id);
  const review = page.getByTestId('receipt-review');
  await page.getByTestId('receipt-quantity-2').fill('??');
  await page.getByTestId('receipt-preview').click();
  await expect(page.getByRole('alert').filter({hasText: t('en','INVALID_QUANTITY')})).toBeVisible();
  await expect(review).toHaveCount(0);
  await page.getByTestId('receipt-quantity-2').fill('٣');
  await page.getByTestId('receipt-preview').click();
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({width, height: width < 500 ? 844 : 900});
    for (const lang of locales) {
      await switchLanguage(page, lang);
      await checkHeader(page);
      await expect(page.getByTestId('receipt-quantity')).toHaveValue('2');
      await expect(page.getByTestId('receipt-bin-2')).toHaveValue(shelf.id);
      await expect(review.getByText(t(lang, 'receiptTotalPieces', { pieces: quantity(13, lang) }))).toBeVisible();
      await expect(review.getByText(skuA, { exact: true })).toBeVisible();
      await expect(review.getByText(skuB, { exact: true })).toBeVisible();
      await expect(review).toContainText(t(lang, 'QUARANTINE'));
      await expect(review).toContainText(shelf.code);
      const fieldsFit = await page.getByTestId('receipt-line-2').evaluate(line => {
        const outer = line.getBoundingClientRect();
        return Array.from(line.querySelectorAll('select, input')).every(control => {
          const rect = control.getBoundingClientRect();
          return rect.width > 0 && rect.left >= outer.left - 1 && rect.right <= outer.right + 1;
        });
      });
      expect(fieldsFit).toBe(true);
      const accessibility = await new AxeBuilder({ page }).include('.operation-panel')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(accessibility.violations.map(v => v.id)).toEqual([]);
      await capture(page, 'delivery-note-review-' + width + '-' + lang, testInfo);
    }
  }
  let writes = 0;
  await page.route('**/api/inventory/receipts', async route => {
    writes++;
    const posted = await route.fetch();
    expect(posted.ok(), 'Committed receipt before dropping the reply').toBe(true);
    await route.abort('failed');
  });
  await page.getByTestId('receipt-submit').click();
  await expect(page.getByTestId('receipt-submit')).toHaveText(t('en', 'retry'));
  await switchLanguage(page, 'ar');
  await page.getByTestId('receipt-submit').click();
  await expect(page.getByTestId('inventory-result')).toBeVisible();
  expect(writes).toBe(1);
  const refreshedOrders = page.getByRole('combobox', { name: new RegExp(t('ar','receiptPurchase')) });
  await expect(refreshedOrders).toBeVisible();
  await expect(refreshedOrders.locator('option[value="' + order.id + '"]')).toHaveCount(0);
  const stock = async (id: string) => (await (await page.request.get('/api/products/' + id)).json()).stock
    .find((row: { warehouseId: string }) => row.warehouseId === warehouse.id);
  expect(await stock(a.id)).toMatchObject({ onHand: 10, quarantine: 0 });
  expect(await stock(b.id)).toMatchObject({ onHand: 0, quarantine: 3 });
  const shelfStock = (await (await page.request.get('/api/bins?warehouseId=' + warehouse.id + '&productId=' + b.id)).json()).items;
  expect(shelfStock.find((row: { id: string }) => row.id === shelf.id).quarantine).toBe(3);
});
