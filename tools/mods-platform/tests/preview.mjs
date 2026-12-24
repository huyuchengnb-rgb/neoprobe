import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtime, admin, site, api } from './runtime.mjs';

// Test harness only. A fresh, isolated database, in-memory repository and signing key per run.
export const localAdmin = 'http://127.0.0.1:8788',
  localApi = 'http://127.0.0.1:8787',
  localSite = 'http://127.0.0.1:8800';
export async function preview() {
  const r = await runtime(),
    servers = [];
  const close = async () => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
    await r.close();
  };
  try {
    for (const origin of [localAdmin, localApi, localSite]) {
      const server = createServer(async (req, res) => {
        try {
          if (
            req.headers.host !== new URL(origin).host ||
            !req.url.startsWith('/') ||
            req.url.startsWith('//')
          ) {
            res.writeHead(403).end();
            return;
          }
          const url = new URL(req.url, origin);
          if (origin === localSite) {
            const root = resolve('../../_site'),
              file = resolve(
                root,
                '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)),
              );
            if (!file.startsWith(root + sep)) throw Error();
            const mime = {
              '.js': 'text/javascript',
              '.css': 'text/css',
              '.json': 'application/json',
              '.html': 'text/html; charset=utf-8',
              '.png': 'image/png',
              '.ttf': 'font/ttf',
              '.svg': 'image/svg+xml',
            }[extname(file)];
            res
              .writeHead(200, { 'Content-Type': mime || 'application/octet-stream' })
              .end(await readFile(file));
            return;
          }
          const priv = origin === localAdmin,
            headers = new Headers();
          if (priv) headers.set('Cf-Access-Jwt-Assertion', r.jwt);
          for (const h of ['content-type', 'range', 'if-range'])
            if (req.headers[h]) headers.set(h, req.headers[h]);
          const source = req.headers.origin;
          if (source)
            headers.set(
              'Origin',
              source === localAdmin ? admin : source === localSite ? site : 'https://invalid.test',
            );
          const chunks = [];
          for await (const c of req) chunks.push(c);
          let response = await r.fetch((priv ? admin : api) + url.pathname + url.search, {
            method: req.method,
            redirect: 'manual',
            headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          });
          if (response.status === 302 && !priv)
            response = r.github.download(response.headers.get('location'), req.headers.range);
          const out = Object.fromEntries(response.headers);
          if (out['access-control-allow-origin'] === site)
            out['access-control-allow-origin'] = localSite;
          res.writeHead(response.status, out);
          if (response.body) Readable.fromWeb(response.body).pipe(res);
          else res.end();
        } catch {
          if (!res.headersSent) res.writeHead(404);
          res.end();
        }
      });
      servers.push(server);
      await new Promise((ok, fail) =>
        server.once('error', fail).listen(Number(new URL(origin).port), '127.0.0.1', ok),
      );
    }
    return { close, r };
  } catch (e) {
    await close();
    throw e;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const instance = await preview();
  console.log('Temporary sandbox', localAdmin, localSite + '/#rx');
  process.on('SIGINT', async () => {
    await instance.close();
    process.exit();
  });
}
