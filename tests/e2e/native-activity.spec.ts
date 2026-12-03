import {test,expect} from '@playwright/test';
import {login} from './helpers';

test('Native foreground work preserves the session and genuine inactivity still locks it',async({page})=>{
  await page.addInitScript(()=>{
    (window as Window & {AutoPartsNative?:unknown}).AutoPartsNative={};
  });
  await login(page,'owner');
  await page.clock.install();
  await page.clock.runFor(170000);
  await page.evaluate(()=>window.dispatchEvent(new Event('autoparts-native-activity')));
  await page.clock.runFor(30000);
  await expect(page.getByTestId('login-password')).toHaveCount(0);
  await page.clock.runFor(190000);
  await expect(page.getByTestId('login-password')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
});
