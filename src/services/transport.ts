import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface TransportRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  stream?: boolean;
  onData?: (chunk: string) => void;
}

export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  text: string;
}

export type TransportFn = (req: TransportRequest) => Promise<TransportResponse>;

export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let out = String(input ?? '');
  for (const s of extraSecrets) {
    if (s && s.length >= 3) {
      out = out.split(s).join('***REDACTED***');
    }
  }
  out = out
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{6,}/gi, '$1***REDACTED***')
    .replace(/\b(sk-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1***')
    .replace(/\b(tvly-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1***')
    .replace(/\b(fc-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1***')
    .replace(/([?&](?:api_key|apikey|key|token)=)[^&\s"']+/gi, '$1***REDACTED***')
    .replace(/("(?:api[_-]?key|apiKey|Authorization|X-API-Key|x-api-key)"\s*:\s*")[^"]*(")/gi, '$1***REDACTED***$2');
  return out.slice(0, 1200);
}

export class HttpTimeoutError extends Error {
  constructor(message = 'Request timed out') {
    super(message);
    this.name = 'HttpTimeoutError';
  }
}

export function isAbortLikeError(e: any): boolean {
  return e?.name === 'AbortError' || e?.name === 'HttpTimeoutError';
}

let runtimeCorsProxyPrefix = '';

export function setRuntimeCorsProxyPrefix(prefix: string) {
  runtimeCorsProxyPrefix = (prefix || '').trim();
}

export function getRuntimeCorsProxyPrefix() {
  return runtimeCorsProxyPrefix;
}

function buildProxyTargetUrl(proxyPrefix: string, targetUrl: string): string {
  if (proxyPrefix.includes('{{url}}')) return proxyPrefix.replace('{{url}}', encodeURIComponent(targetUrl));
  if (proxyPrefix.includes('url=')) return proxyPrefix + encodeURIComponent(targetUrl);
  return `${proxyPrefix}${proxyPrefix.includes('?') ? '&' : '?'}url=${encodeURIComponent(targetUrl)}`;
}

async function fetchViaBrowser(opts: TransportRequest, proxyPrefix: string): Promise<TransportResponse> {
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 30000;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const externalAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener('abort', externalAbort, { once: true });
  }

  const headers: Record<string, string> = { ...(opts.headers || {}) };
  const finalUrl = proxyPrefix ? buildProxyTargetUrl(proxyPrefix, opts.url) : opts.url;

  try {
    const res = await fetch(finalUrl, {
      method: opts.method || 'GET',
      headers,
      body: opts.body,
      signal: controller.signal,
    });
    const outHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      outHeaders[k.toLowerCase()] = v;
    });
    let text = '';
    if (opts.stream && res.ok && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        text += chunk;
        opts.onData?.(chunk);
      }
      text += decoder.decode();
      opts.onData?.('');
    } else {
      text = await res.text();
    }
    return { status: res.status, headers: outHeaders, text };
  } catch (e: any) {
    if (timedOut && !opts.signal?.aborted) throw new HttpTimeoutError(`请求超时（${timeoutMs}ms）`);
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', externalAbort);
  }
}

async function fetchViaCapacitor(opts: TransportRequest): Promise<TransportResponse> {
  const timeoutMs = opts.timeoutMs ?? 30000;
  let timer: any;
  let onAbort: (() => void) | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HttpTimeoutError(`请求超时（${timeoutMs}ms）`)), timeoutMs);
    if (opts.signal) {
      onAbort = () => {
        const err = new Error('请求已取消');
        err.name = 'AbortError';
        reject(err);
      };
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  try {
    if (opts.signal?.aborted) {
      const err = new Error('请求已取消');
      err.name = 'AbortError';
      throw err;
    }
    let data: any = opts.body;
    if (typeof opts.body === 'string' && (opts.headers || {})['Content-Type'] !== 'application/json') {
      try {
        const parsed = JSON.parse(opts.body);
        if (parsed && typeof parsed === 'object') data = parsed;
      } catch {
        /* keep string */
      }
    }
    const reqPromise = CapacitorHttp.request({
      url: opts.url,
      method: opts.method || 'GET',
      headers: { ...(opts.headers || {}) },
      data,
      responseType: 'text',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const res = await Promise.race([reqPromise, timeoutPromise]);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers || {})) headers[k.toLowerCase()] = String(v);
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    if (opts.signal?.aborted) {
      const err = new Error('请求已取消');
      err.name = 'AbortError';
      throw err;
    }
    if (opts.stream && text) {
      opts.onData?.(text);
    }
    return { status: res.status, headers, text };
  } finally {
    clearTimeout(timer);
    if (onAbort && opts.signal) opts.signal.removeEventListener('abort', onAbort);
  }
}

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export const defaultTransport: TransportFn = async (opts) => {
  if (isCapacitorNative()) {
    return fetchViaCapacitor(opts);
  }
  try {
    return await fetchViaBrowser(opts, '');
  } catch (e: any) {
    const isTypeError = e instanceof TypeError || /Failed to fetch|NetworkError|CORS/i.test(String(e?.message || ''));
    if (isTypeError && !opts.signal?.aborted) {
      const port = typeof location !== 'undefined' ? location.port : '';
      const prefix =
        runtimeCorsProxyPrefix ||
        (import.meta.env?.DEV || import.meta.env?.MODE === 'production-preview' || port === '4188' || port === '5188'
          ? '/__cors-proxy?url='
          : '');
      if (prefix) {
        try {
          const viaProxy = await fetchViaBrowser(opts, prefix);
          viaProxy.headers = { ...viaProxy.headers, 'x-zhixu-via-proxy': '1' };
          return viaProxy;
        } catch {
          throw e;
        }
      }
    }
    throw e;
  }
};
