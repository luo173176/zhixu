import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import net from 'node:net';

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h === '::1') return true;
  if (net.isIP(h)) {
    return (
      h.startsWith('127.') ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      h.startsWith('169.254.') ||
      h.startsWith('0.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('fe80:')
    );
  }
  return false;
}

function corsProxyPlugin(): Plugin {
  const handler = (req: any, res: any, next: any) => {
    if (!req.url || !req.url.startsWith('/__cors-proxy')) return next();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const targetStr = parsed.searchParams.get('url');
      if (!targetStr) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'missing url parameter' }));
        return;
      }
      const target = new URL(targetStr);
      if (!['http:', 'https:'].includes(target.protocol) || isPrivateHost(target.hostname)) {
        res.statusCode = 403;
        res.end(JSON.stringify({ error: 'target host not allowed' }));
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const lib = target.protocol === 'https:' ? https : http;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers)) {
          if (!v || typeof v !== 'string') continue;
          const lk = k.toLowerCase();
          if (['host', 'origin', 'referer', 'connection', 'content-length', 'cookie', 'accept-encoding'].includes(lk)) continue;
          if (lk === 'x-proxy-origin') continue;
          headers[k] = v;
        }
        headers['User-Agent'] = headers['User-Agent'] || 'ZhixuApp/1.0';
        headers['Accept-Encoding'] = 'identity';
        const upstream = lib.request(
          {
            hostname: target.hostname,
            port: target.port || (target.protocol === 'https:' ? 443 : 80),
            path: target.pathname + target.search,
            method: req.method || 'GET',
            headers,
            timeout: 25000,
          },
          (up) => {
            let status = up.statusCode || 502;
            let location = up.headers.location;
            // Follow one redirect server-side so RSS endpoints returning 301/302 work cleanly
            if (location && status >= 300 && status < 400) {
              try {
                const nextUrl = new URL(location, targetStr);
                if (!isPrivateHost(nextUrl.hostname)) {
                  up.resume();
                  const nlib = nextUrl.protocol === 'https:' ? https : http;
                  const nreq = nlib.request(
                    {
                      hostname: nextUrl.hostname,
                      port: nextUrl.port || (nextUrl.protocol === 'https:' ? 443 : 80),
                      path: nextUrl.pathname + nextUrl.search,
                      method: req.method || 'GET',
                      headers,
                      timeout: 25000,
                    },
                    (nres) => {
                      const bufs: Buffer[] = [];
                      nres.on('data', (c: Buffer) => bufs.push(c));
                      nres.on('end', () => {
                        res.statusCode = nres.statusCode || 502;
                        res.setHeader('Content-Type', nres.headers['content-type'] || 'application/octet-stream');
                        if (nres.headers['retry-after']) res.setHeader('retry-after', nres.headers['retry-after']);
                        res.end(Buffer.concat(bufs));
                      });
                    },
                  );
                  nreq.on('error', () => {
                    res.statusCode = 502;
                    res.end(JSON.stringify({ error: 'upstream redirect error' }));
                  });
                  nreq.end(body);
                  return;
                }
              } catch {
                /* fall through */
              }
            }
            up.on('data', (c: Buffer) => chunksSafePush(up, c));
            const bufs: Buffer[] = [];
            function chunksSafePush(_u: any, c: Buffer) {
              bufs.push(c);
            }
            up.on('end', () => {
              res.statusCode = status;
              res.setHeader('Content-Type', up.headers['content-type'] || 'application/octet-stream');
              if (up.headers['retry-after']) res.setHeader('retry-after', up.headers['retry-after']);
              res.end(Buffer.concat(bufs));
            });
          },
        );
        upstream.on('timeout', () => {
          upstream.destroy();
          if (!res.headersSent) {
            res.statusCode = 504;
            res.end(JSON.stringify({ error: 'upstream timeout' }));
          }
        });
        upstream.on('error', (e) => {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.end(JSON.stringify({ error: e.message }));
          }
        });
        if (body.length) upstream.write(body);
        upstream.end();
      });
    } catch (e: any) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e?.message || 'proxy error' }));
    }
  };
  return {
    name: 'zhixu-cors-proxy',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), corsProxyPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    host: '127.0.0.1',
    port: 5188,
  },
  preview: {
    host: '127.0.0.1',
    port: 4188,
  },
});
