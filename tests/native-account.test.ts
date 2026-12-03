import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError, lockNativeCopy, nativeLocale, nativePendingLocale, acknowledgeNativeLocale } from '../apps/business/src/api.js';

test('Android copies survive network failures and require confirmed logout or session rejection to clear', async () => {
  const previousWindow = globalThis.window, previousFetch = globalThis.fetch;
  let cleared = 0, locked = 0;
  globalThis.window = { AutoPartsNative: { signedOut: () => { cleared++; }, locked: () => { locked++; } }, dispatchEvent: () => true } as unknown as Window & typeof globalThis;
  try {
    globalThis.fetch = async () => { throw Error('Simulated lost connection'); };
    await assert.rejects(api('/me'), (error: unknown) => error instanceof ApiError && error.code === 'NETWORK_ERROR');
    assert.equal(cleared, 0, 'offline startup must retain the last complete copy');
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS' }), { status: 401 });
    await assert.rejects(api('/auth/login', { method: 'POST', body: {} }));
    assert.equal(cleared, 0, 'a mistyped login is not a confirmed session revocation');
    await assert.rejects(api('/me'));
    assert.equal(cleared, 1, 'a real unauthorized response invalidates saved company access');
    globalThis.fetch = async () => new Response('{}');
    lockNativeCopy();
    assert.equal(locked, 1); assert.equal(cleared, 1, 'local lock preserves encrypted records');
    await api('/auth/logout', { method: 'POST', body: {} });
    assert.equal(cleared, 2, 'confirmed logout clears the native copy');
    globalThis.window = { dispatchEvent: () => true } as unknown as Window & typeof globalThis;
    await assert.doesNotReject(api('/me'), 'ordinary browsers need no native bridge');
    assert.equal(nativeLocale(), null);
    const acknowledgements: string[][]=[];
    globalThis.window = { AutoPartsNative: {getLanguage:()=> 'fr',getPendingLanguage:(id:string)=>id==='saved-user'?'ar':'invalid',localeSaved:(id:string,locale:string)=>acknowledgements.push([id,locale])} } as unknown as Window & typeof globalThis;
    assert.equal(nativeLocale(),'fr');
    assert.equal(nativePendingLocale('saved-user'),'ar');
    assert.equal(nativePendingLocale('other-user'),null);
    acknowledgeNativeLocale('saved-user','ar');
    assert.deepEqual(acknowledgements,[['saved-user','ar']]);
  } finally { globalThis.fetch = previousFetch; globalThis.window = previousWindow; }
});

test('Android API cancellation works without modern AbortSignal methods and truncated success stays recoverable',async()=>{
  const originalFetch=globalThis.fetch;
  const methods=['any','timeout'].map(name=>[name,Object.getOwnPropertyDescriptor(AbortSignal,name)] as const);
  try{
    for(const [name] of methods)Object.defineProperty(AbortSignal,name,{configurable:true,value:undefined});
    const parent=new AbortController();let child:AbortSignal|undefined;
    globalThis.fetch=async(_input,options)=>new Promise((_resolve,reject)=>{
      child=options?.signal as AbortSignal;
      child.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
    });
    const request=api('/products',{signal:parent.signal});parent.abort();
    await assert.rejects(request,(error:unknown)=>error instanceof ApiError&&error.code==='NETWORK_ERROR');
    assert.equal(child?.aborted,true);
    globalThis.fetch=async()=>new Response('{"id":',{status:200,headers:{'X-Request-ID':'truncated-fixture'}});
    await assert.rejects(api('/sales',{method:'POST',body:{},key:'fixture-key'}),
      (error:unknown)=>error instanceof ApiError&&error.code==='NETWORK_ERROR'&&error.requestId==='truncated-fixture');
  }finally{
    globalThis.fetch=originalFetch;
    for(const [name,descriptor] of methods)if(descriptor)Object.defineProperty(AbortSignal,name,descriptor);
  }
});
