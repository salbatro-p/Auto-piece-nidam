let csrfToken = '';
type NativeAccountActions = { signedOut?: () => void; locked?: () => void; networkUnavailable?: () => void; connected?: () => void;
  getLanguage?: () => string; getPendingLanguage?: (userId: string) => string; localeSaved?: (userId: string, locale: string) => void };
function nativeBridge() { return (window as Window & { AutoPartsNative?: NativeAccountActions }).AutoPartsNative; }
function validLocale(value: unknown): 'ar' | 'fr' | 'en' | null { return value === 'ar' || value === 'fr' || value === 'en' ? value : null; }
export function nativeLocale() { return validLocale(nativeBridge()?.getLanguage?.()); }
export function nativePendingLocale(userId: string) { return validLocale(nativeBridge()?.getPendingLanguage?.(userId)); }
export function acknowledgeNativeLocale(userId: string, locale: string) { nativeBridge()?.localeSaved?.(userId, locale); }
function nativeAccount(action: 'signedOut' | 'locked' | 'networkUnavailable' | 'connected') {
  const bridge = (window as Window & { AutoPartsNative?: NativeAccountActions }).AutoPartsNative;
  bridge?.[action]?.();
}
export function lockNativeCopy() { nativeAccount('locked'); }
export function setCsrf(value: string) {
  csrfToken = value;
}
export class ApiError extends Error {
  constructor(
    public code: string,
    public requestId?: string,
    public status?: number,
  ) {
    super(code);
  }
}
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; key?: string; signal?: AbortSignal; onUploadProgress?:(percent:number)=>void } = {},
): Promise<T> {
  let response: Response;
  let data: { code?: string; requestId?: string };
  // Older Android WebViews support AbortController but not AbortSignal.any/timeout.
  const controller = new AbortController();
  const cancel = () => controller.abort(options.signal?.reason);
  const timeout = setTimeout(() => controller.abort(), options.onUploadProgress ? 60000 : 15000);
  if (options.signal?.aborted) cancel();
  else options.signal?.addEventListener('abort',cancel,{once:true});
  try {
    const init={
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    };
    response=options.onUploadProgress?await new Promise<Response>((resolve,reject)=>{
      const xhr=new XMLHttpRequest();xhr.open(init.method,`/api${path}`);xhr.timeout=60000;
      const abort=()=>xhr.abort();
      const done=()=>controller.signal.removeEventListener('abort',abort);
      if(controller.signal.aborted){reject(new Error('NETWORK_ERROR'));return;}
      controller.signal.addEventListener('abort',abort,{once:true});
      for(const [key,value] of Object.entries(init.headers))xhr.setRequestHeader(key,value);
      xhr.upload.onprogress=e=>{if(e.lengthComputable)options.onUploadProgress?.(Math.round(e.loaded/e.total*100));};
      xhr.onerror=xhr.ontimeout=xhr.onabort=()=>{done();reject(new Error('NETWORK_ERROR'));};
      xhr.onload=()=>{done();resolve(new Response(xhr.responseText,{status:xhr.status,headers:{'Content-Type':'application/json'}}));};xhr.send(init.body);
    }):await fetch(`/api${path}`,{...init,credentials:'same-origin'});
    try {
      data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid API envelope');
    } catch {
      if (response.ok) throw new ApiError('NETWORK_ERROR',response.headers.get('X-Request-ID') ?? undefined);
      data = {};
    }
  } catch (error) {
    if (path === '/me') nativeAccount('networkUnavailable');
    if (error instanceof ApiError) throw error;
    throw new ApiError('NETWORK_ERROR');
  } finally {
    clearTimeout(timeout); options.signal?.removeEventListener('abort',cancel);
  }
  if (path === '/me' || path === '/config') nativeAccount('connected');
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) nativeAccount('signedOut');
    if (response.status === 401 && !path.startsWith('/auth/') && path !== '/me')
      window.dispatchEvent(new Event('autoparts-session-expired'));
    throw new ApiError(data.code ?? 'INTERNAL_ERROR', data.requestId, response.status);
  }
  if (path === '/auth/logout') nativeAccount('signedOut');
  if (path === '/auth/lock') nativeAccount('locked');
  return data as T;
}
export const mutationKey = () => crypto.randomUUID();
