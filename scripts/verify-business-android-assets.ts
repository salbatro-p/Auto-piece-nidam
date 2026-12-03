import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';

export function verifyAndroidAssets(apk: Uint8Array) {
  const entries = unzipSync(apk);
  const names = Object.keys(entries).filter(name => name.startsWith('assets/business'));
  if (names.some(name => name.includes('\\') || name.split('/').includes('..'))) throw Error('ANDROID_ASSET_PATH_INVALID');
  const index = entries['assets/business/index.html'];
  if (!index) throw Error('ANDROID_BUSINESS_INDEX_MISSING');
  const html = strFromU8(index);
  if (!html.includes('id="root"')) throw Error('ANDROID_BUSINESS_ROOT_MISSING');
  const referenced = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(match => 'assets/business' + match[1]);
  if (!referenced.some(name => name.endsWith('.js')) || !referenced.some(name => name.endsWith('.css'))) throw Error('ANDROID_BUSINESS_ENTRYPOINTS_MISSING');
  for (const name of referenced) if (!entries[name]?.length) throw Error('ANDROID_BUSINESS_REFERENCE_MISSING: ' + name);
  return { result: 'PASS', referenced, files: names.filter(name => !name.endsWith('/')).map(name => ({
    name, bytes: entries[name].length, sha256: createHash('sha256').update(entries[name]).digest('hex'),
  })) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = verifyAndroidAssets(await readFile(process.argv[2]));
  if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(result, null, 2));
  console.log('Android-readable Business bundle verified: ' + result.files.length + ' files.');
}
