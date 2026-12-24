import { found, sql } from './common';
import { downloadURL } from './github';

export async function download(req: Request, env: Env, slug: string, version: string) {
  const v = found(
    await sql(
      env,
      `SELECT v.id,v.size,v.etag,u.object_key,u.asset_name FROM mod_versions v
 JOIN mods m ON m.id=v.mod_id JOIN upload_sessions u ON u.object_key=v.object_key
 WHERE m.slug=? AND v.version=? AND m.status='published' AND v.status='published'
 AND u.kind='package' AND u.state='complete' AND u.asset_id IS NOT NULL`,
      slug,
      version,
    ).first<{ id: string; size: number; etag: string; object_key: string; asset_name: string }>(),
  );
  const range = req.headers.get('Range');
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (
      !m ||
      (!m[1] && !Number(m[2])) ||
      Number(m[1]) >= v.size ||
      (m[2] && Number(m[2]) < Number(m[1]))
    )
      return Response.json(
        { error: { status: 416, message: '请求范围无效' } },
        { status: 416, headers: { 'Content-Range': 'bytes */' + v.size } },
      );
  }
  if (req.method === 'HEAD')
    return new Response(null, {
      headers: { 'Content-Length': String(v.size), 'Accept-Ranges': 'bytes', ETag: '"' + v.etag + '"' },
    });
  if (!range || range.startsWith('bytes=0-'))
    await sql(env, 'UPDATE mod_versions SET download_count=download_count+1 WHERE id=?', v.id).run();
  return new Response(null, {
    status: 302,
    headers: { Location: downloadURL(v.object_key, v.asset_name) },
  });
}
