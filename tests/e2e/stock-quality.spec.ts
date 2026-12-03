import { capture } from './helpers';
import {randomUUID} from 'node:crypto';
import {expect,test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {translate as t} from '../../packages/i18n/src/business';
import {currentSession,login,navigate,switchLanguage} from './helpers';

test('Stock quality keeps multilingual drafts, protects returns and posts decisions to the selected bin',async({page})=>{
  const config=await page.request.get('/api/config');
  expect(config.ok()).toBe(true);
  expect((await config.json()).demo).toBe(true);
  test.setTimeout(180_000);
  await login(page,'owner');
  await switchLanguage(page,'en');
  const session=await currentSession(page);
  const warehouse=(await (await page.request.get('/api/warehouses')).json()).items[0];
  const sku='QUALITY-LONG-AXLE-BEARING-'+randomUUID()+'-R';
  async function post(path:string,data:object) {
    const response=await page.request.post('/api'+path,{data,headers:{
      'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID(),
    }});
    expect(response.ok(),path+' '+response.status()).toBe(true);
    return response.json();
  }
  const product=await post('/products',{sku,brand:'QA',category:'HARDWARE_BEARING',packSize:1,priceMinor:100,
    costMinor:0,status:'ACTIVE_INTERNAL',names:{ar:'قطعة اختبار الجودة',fr:'Pièce de contrôle',en:'Quality test part'}});
  const bin=await post('/bins',{warehouseId:warehouse.id,code:'QC-'+randomUUID()});
  const stock={productId:product.id,warehouseId:warehouse.id,binId:bin.id};
  await post('/inventory/receipts',{...stock,quantity:6,unit:'PCS',reference:sku});
  const sale=await post('/sales',{warehouseId:warehouse.id,lines:[{productId:product.id,quantity:1}],locale:'en'});
  await post('/inventory/returns',{...stock,saleId:sale.id,quantity:1,reason:'Customer return under inspection'});
  await post('/inventory/reservations',{warehouseId:warehouse.id,lines:[{productId:product.id,quantity:2}]});

  await page.setViewportSize({width:320,height:760});
  await navigate(page,'inventory');
  await page.getByTestId('quality-open').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel(t('en','search'),{exact:true}).fill(sku);
  await dialog.getByTestId('quality-product').selectOption(product.id);
  await dialog.getByLabel(t('en','search'),{exact:true}).fill('QUALITY-LONG');
  const selectedSku=dialog.getByTestId('quality-selected-sku');
  const location=dialog.getByTestId('quality-bin'),amount=dialog.getByTestId('quality-quantity');
  const reason=dialog.getByTestId('quality-reason'),submit=dialog.getByTestId('quality-submit');
  await location.selectOption(bin.id);await amount.fill('4');await reason.fill('Inspect physical stock');
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({width,height: width < 500 ? 844 : 900});
    for(const lang of ['fr','ar','en'] as const){
      await switchLanguage(page,lang);
      await expect(dialog).toHaveAccessibleName(t(lang,'stockQuality'));
      await expect(location).toHaveValue(bin.id);await expect(amount).toHaveValue('4');
      await expect(reason).toHaveValue('Inspect physical stock');
      await expect(selectedSku).toHaveText(sku);
      await expect(selectedSku).toHaveAttribute('dir','ltr');
      expect(await selectedSku.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      await expect(submit).toHaveText(t(lang,'qualityHold'));
      expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      const accessibility=await new AxeBuilder({page}).include('dialog[open]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      expect(accessibility.violations.map(v=>v.id)).toEqual([]);
      await capture(page, 'quality-hold-' + width + '-' + lang);
    }
  }
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText(t('en','INSUFFICIENT_STOCK'));
  await amount.fill('3');
  let holdRequests=0;
  await page.route('**/api/inventory/quality/hold',async route=>{
    holdRequests++;
    const recorded=await route.fetch();
    expect(recorded.ok()).toBe(true);
    await route.abort('failed');
  });
  await submit.click();
  await expect(submit).toHaveText(t('en','retry'));
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:t('en','close'),exact:true})).toBeDisabled();
  await switchLanguage(page,'ar');
  await expect(submit).toHaveText(t('ar','retry'));
  await submit.click();await expect(reason).toHaveValue('');
  expect(holdRequests).toBe(1);
  await switchLanguage(page,'en');
  async function dispose(condition:'SELLABLE'|'DAMAGED',quantity:string){
    await dialog.getByTestId('quality-operation').selectOption(condition);await location.selectOption(bin.id);
    await amount.fill(quantity);await reason.fill('Counted and checked in this bin');await submit.click();
  }
  await dispose('SELLABLE','1');await expect(reason).toHaveValue('');
  await dispose('DAMAGED','2');await expect(reason).toHaveValue('');
  await dispose('DAMAGED','1');
  await expect(dialog.getByRole('alert')).toContainText(t('en','QUARANTINE_RESERVED_FOR_RETURN'));
  const list=await (await page.request.get('/api/bins?warehouseId='+warehouse.id+'&productId='+product.id)).json();
  expect(list.items.find((b:{id:string})=>b.id===bin.id)).toMatchObject({onHand:3,quarantine:1,damaged:2});
  const part=await (await page.request.get('/api/products/'+product.id)).json();
  expect(part.stock.find((b:{warehouseId:string})=>b.warehouseId===warehouse.id)).toMatchObject({reserved:2,available:1});
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
