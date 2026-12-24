import { found, sql } from './common';
function range(header: string, total: number) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
  return start <= end ? { offset: start, length: end - start + 1 } : null;
}
export async function download(req: Request, env: Env, slug: string, version: string) {
  const v = found(
    await sql(
      env,
      `SELECT v.id,v.filename,v.object_key,v.size FROM mod_versions v JOIN mods m ON m.id=v.mod_id
 WHERE m.slug=? AND v.version=? AND m.status='published' AND v.status='published'`,
      slug,
      version,
    ).first<{ id: string; filename: string; object_key: string; size: number }>(),
  );
  const head = found(await env.FILES.head(v.object_key));
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    ETag: head.httpEtag,
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="download.${v.filename.split('.').pop()!.toLowerCase()}"; filename*=UTF-8''${encodeURIComponent(v.filename).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`,
  });
  const requested = req.headers.get('Range'),
    tag = req.headers.get('If-Range');
  const partial = requested && (!tag || tag === head.httpEtag) ? range(requested, head.size) : undefined;
  if (partial === null)
    return Response.json(
      { error: { status: 416, message: '请求范围无效' } },
      { status: 416, headers: { 'Content-Range': 'bytes */' + head.size } },
    );
  if (partial)
    headers.set(
      'Content-Range',
      `bytes ${partial.offset}-${partial.offset + partial.length - 1}/${head.size}`,
    );
  headers.set('Content-Length', String(partial?.length ?? head.size));
  const init = { headers, status: partial ? 206 : 200 };
  if (req.method === 'HEAD') return new Response(null, init);
  const obj = found(await env.FILES.get(v.object_key, partial ? { range: partial } : {}));
  if (!partial?.offset)
    await sql(env, 'UPDATE mod_versions SET download_count=download_count+1 WHERE id=?', v.id).run();
  return new Response(obj.body, init);
}
