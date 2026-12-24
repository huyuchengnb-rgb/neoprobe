import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { mockGitHub } from './github.mjs';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
export const admin = 'https://admin.test',
  api = 'https://api.test',
  site = 'https://s0yor1n.cv';
export async function runtime({ storage = true } = {}) {
  const issuer = 'https://test.cloudflareaccess.com',
    email = 'first@example.test';
  const pair = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
  async function token(overrides = {}, key = pair.privateKey) {
    return new SignJWT({
      iss: issuer,
      aud: 'test',
      sub: 'one',
      email,
      type: 'app',
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...overrides,
    })
      .setIssuedAt()
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .sign(key);
  }
  const jwt = await token();
  const { outputFiles } = await build({
    entryPoints: ['worker/index.ts'],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'browser',
    target: 'es2022',
  });
  const github = mockGitHub();
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'mods',
      modules: true,
      script: outputFiles[0].text,
      compatibilityDate: '2026-12-17',
      bindings: {
        ...(storage ? { RELEASES_TOKEN: 'test-only' } : {}),
        ADMIN_ORIGIN: admin,
        API_ORIGIN: api,
        SITE_ORIGIN: site,
        ACCESS_ISSUER: issuer,
        ACCESS_AUD: 'test',
        ADMIN_EMAILS: email + ',second@example.test',
      },
      d1Databases: ['DB'],

      ratelimits: { LIMIT: { namespace_id: '624801', simple: { limit: 180, period: 60 } } },
      assets: {
        directory: 'dist',
        binding: 'ASSETS',
        run_worker_first: true,
        routerConfig: { has_user_worker: true },
      },
      outboundService: (request) =>
        request.url === issuer + '/cdn-cgi/access/certs'
          ? Response.json({ keys: [jwk] })
          : github.outbound(request),
    }),
  );
  try {
    const db = await mf.getD1Database('DB');
    const statements = ['0001_library', '0002_releases', '0003_visibility']
      .map((name) => readFileSync('migrations/' + name + '.sql', 'utf8'))
      .join('\n')
      .replace(/^--.*$/gm, '')
      .split(';')
      .filter((s) => s.trim());
    await db.batch(statements.map((s) => db.prepare(s)));
    const fetch = (url, init = {}) => mf.dispatchFetch(url, init);
    function call(path, method = 'GET', data, auth = jwt, headers = {}) {
      const raw = method === 'PUT';
      return fetch(admin + '/v1/admin/' + path, {
        method,
        headers: {
          Origin: admin,
          'cf-access-jwt-assertion': auth,
          'content-type': raw ? 'application/octet-stream' : 'application/json',
          ...headers,
        },
        body: raw ? data : JSON.stringify(data),
      });
    }
    return { mf, db, token, jwt, fetch, call, github, close: () => mf.dispose() };
  } catch (e) {
    await mf.dispose();
    throw e;
  }
}
