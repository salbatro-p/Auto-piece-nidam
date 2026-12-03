import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { verifyAndroidAssets } from '../scripts/verify-business-android-assets.js';

test('Android Business bundle rejects Windows path separators and missing entrypoints before signing', () => {
  const entries = {
    'assets/business/index.html': strToU8('<div id="root"></div><script src="/assets/main.js"></script><link rel="stylesheet" href="/assets/main.css">'),
    'assets/business/assets/main.js': strToU8('const original = "\\\\unchanged";'),
    'assets/business/assets/main.css': strToU8('body{color:#123}'),
  };
  const good = verifyAndroidAssets(zipSync(entries));
  assert.equal(good.result, 'PASS');
  assert.equal(good.files.length, 3);
  assert.equal(good.referenced.length, 2);
  const windowsNames = Object.fromEntries(Object.entries(entries).map(([name, bytes]) => [name.replace('assets/business/', 'assets/business\\').replaceAll('/assets/', '\\assets\\'), bytes]));
  assert.throws(() => verifyAndroidAssets(zipSync(windowsNames)), /ANDROID_ASSET_PATH_INVALID/);
  assert.throws(() => verifyAndroidAssets(zipSync({ ...entries, 'assets/business/assets/main.css': new Uint8Array() })), /ANDROID_BUSINESS_REFERENCE_MISSING/);
  assert.throws(() => verifyAndroidAssets(zipSync({ 'assets/business/index.html': strToU8('<div id="root"></div>') })), /ANDROID_BUSINESS_ENTRYPOINTS_MISSING/);
});
