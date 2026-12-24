import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Problem, check } from './common';
import { admin, publicApi } from './library';
import { cleanup } from './uploads';

async function identity(req: Request, env: Env) {
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  check(
    token &&
      env.ACCESS_AUD &&
      env.ADMIN_EMAILS &&
      /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_ISSUER),
    401,
    '请通过 Access 登录',
  );
  const issuer = env.ACCESS_ISSUER;
  try {
    const keys = createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'));
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'email'],
    });
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    if (
      email &&
      payload.type === 'app' &&
      env.ADMIN_EMAILS.toLowerCase()
        .split(',')
        .map((x) => x.trim())
        .includes(email)
    )
      return email;
  } catch {
    throw new Problem(401, '登录已失效，请重新登录');
  }
  throw new Problem(403, '无管理权限');
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url),
      site = req.headers.get('Origin'),
      isApi = url.origin === env.API_ORIGIN;
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Origin',
    });
    try {
      check(isApi || url.origin === env.ADMIN_ORIGIN, 404, '地址无效');
      check(!site || site === (isApi ? env.SITE_ORIGIN : env.ADMIN_ORIGIN), 403, '请求来源无效');
      if (isApi && site) {
        headers.set('Access-Control-Allow-Origin', site);
        headers.set('Access-Control-Allow-Methods', 'GET, HEAD');
        headers.set('Access-Control-Allow-Headers', 'Range');
        headers.set('Access-Control-Expose-Headers', 'Content-Range, ETag, Content-Disposition');
      }
      // Ephemeral per-client limiter only. Never write addresses to D1 or logs.
      const client = req.headers.get('CF-Connecting-IP') || 'local';
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(Math.floor(Date.now() / 60000) + '/' + client),
      );
      const key = (isApi ? 'public:' : 'admin:') + Array.from(new Uint8Array(digest)).join('.');
      check((await env.LIMIT.limit({ key })).success, 429, '请求太频繁，请稍后重试');
      let result: Response;
      if (isApi) {
        if (req.method === 'OPTIONS' && site) return new Response(null, { status: 204, headers });
        check(['GET', 'HEAD'].includes(req.method), 405, '只允许读取');
        result = await publicApi(req, url, env);
      } else {
        const email = await identity(req, env);
        if (!['GET', 'HEAD'].includes(req.method)) check(site === env.ADMIN_ORIGIN, 403, '请求来源无效');
        if (url.pathname.startsWith('/v1/admin/')) {
          // Metadata editing remains available if the repository secret has not been provisioned.
          const needsFiles =
            /^\/v1\/admin\/(uploads(?:\/|$)|mods\/[^/]+\/(?:publish|versions|cover)(?:\/|$))/.test(
              url.pathname,
            );
          check(!needsFiles || env.RELEASES_TOKEN, 503, '发行仓库尚未授权，暂时只能管理作品资料');
          if (req.method === 'POST' && url.pathname === '/v1/admin/uploads') ctx.waitUntil(cleanup(env));
          result = await admin(req, url, env, email);
        } else {
          check(
            ['GET', 'HEAD'].includes(req.method) && !url.pathname.startsWith('/v1/'),
            404,
            '地址无效',
          );
          headers.set(
            'Content-Security-Policy',
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:",
          );
          result = await env.ASSETS.fetch(req);
        }
      }
      const response = new Response(req.method === 'HEAD' ? null : result.body, result);
      headers.forEach((value, key) => response.headers.set(key, value));
      return response;
    } catch (e) {
      const p = e instanceof Problem ? e : new Problem(500, '服务暂时不可用');
      return Response.json(
        { error: { status: p.status, message: p.message } },
        { status: p.status, headers },
      );
    }
  },
} satisfies ExportedHandler<Env>;
