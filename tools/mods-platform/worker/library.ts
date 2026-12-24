import { audit, body, check, field, found, metadata, sql } from './common';
import { config, uploads } from './uploads';
import { coverResponse, synchronize } from './github';
import { download } from './download';

type Mod = {
  id: string;
  slug: string;
  metadata: string;
  status: string;
  cover_key: string | null;
  active_version_id: string | null;
  updated_at: number;
  published_at: number;
};
const versionFields = 'version,filename,size,changelog,published_at,download_count';
function present(row: Mod, admin: boolean) {
  const data = JSON.parse(row.metadata);
  return {
    ...data,
    slug: row.slug,
    cover: !!row.cover_key,
    updated: admin ? row.updated_at : row.published_at,
    ...(admin ? { id: row.id, status: row.status, active: row.active_version_id } : {}),
  };
}
function pageNumber(v: string | null, def: number, max: number) {
  const n = v === null ? def : Number(v);
  check(Number.isInteger(n) && n > 0 && n <= max);
  return n;
}
async function list(env: Env, url: URL, admin: boolean) {
  const p = url.searchParams,
    page = pageNumber(p.get('page'), 1, 10000),
    limit = pageNumber(p.get('limit'), 12, 50);
  const meta = admin ? 'metadata' : 'live_metadata',
    cover = admin ? 'cover_key' : 'live_cover_key';
  const where = admin ? ['1'] : ["status='published'"],
    args: string[] = [];
  for (const [key, expr, max] of [
    ['q', `EXISTS(SELECT 1 FROM json_each(${meta}) WHERE instr(lower(value),lower(?))>0)`, 100],
    ['category', `json_extract(${meta},'$.category')=?`, 40],
    ['status', 'status=?', 16],
  ] as const) {
    const v = field(p.get(key) ?? '', max);
    if (v && (admin || key !== 'status')) {
      where.push(expr);
      args.push(v);
    }
  }
  const order =
    p.get('sort') === 'title'
      ? `json_extract(${meta},'$.title') COLLATE NOCASE`
      : p.get('sort') === 'downloads'
        ? 'downloads DESC'
        : admin
          ? 'updated_at DESC'
          : 'published_at DESC';
  const query = ' FROM mods WHERE ' + where.join(' AND ');
  const [items, count, cats] = await env.DB.batch<Record<string, unknown>>([
    sql(
      env,
      `SELECT id,slug,${meta} AS metadata,${cover} AS cover_key,status,active_version_id,updated_at,published_at,
 (SELECT version FROM mod_versions WHERE id=mods.active_version_id AND status='published') AS recommended,
 COALESCE((SELECT SUM(download_count) FROM mod_versions WHERE mod_id=mods.id AND status='published'),0) AS downloads
 ${query} ORDER BY ${order},id LIMIT ? OFFSET ?`,
      ...args,
      limit,
      (page - 1) * limit,
    ),
    sql(env, 'SELECT count(*) AS total' + query, ...args),
    sql(
      env,
      `SELECT DISTINCT json_extract(${meta},'$.category') AS category FROM mods ${admin ? '' : "WHERE status='published'"} ORDER BY category LIMIT 250`,
    ),
  ]);
  return Response.json({
    items: items.results.map((x) => ({
      ...present(x as Mod, admin),
      downloads: x.downloads,
      recommended: x.recommended,
    })),
    total: count.results[0].total,
    categories: cats.results.map((x) => x.category),
    page,
    limit,
    ...(admin ? { config, storageReady: Boolean(env.RELEASES_TOKEN) } : {}),
  });
}
async function detail(env: Env, id: string, admin: boolean, cover = false) {
  const row = found(
    await sql(
      env,
      admin
        ? 'SELECT * FROM mods WHERE id=?'
        : "SELECT id,slug,live_metadata AS metadata,live_cover_key AS cover_key,active_version_id,published_at FROM mods WHERE slug=? AND status='published'",
      id,
    ).first<Mod>(),
  );
  if (cover) {
    return coverResponse(env, found(row.cover_key));
  }
  const versions = await sql(
    env,
    `SELECT ${versionFields}, ${admin ? 'id,status,' : ''} id IS ? AS recommended FROM mod_versions WHERE mod_id=? ${admin ? '' : "AND status='published'"} ORDER BY recommended DESC,created_at DESC,id`,
    row.active_version_id,
    row.id,
  ).all();
  const pending =
    admin &&
    row.status !== 'published' &&
    !!(await sql(
      env,
      'SELECT 1 FROM upload_sessions WHERE mod_id=? AND may_be_public=1 LIMIT 1',
      row.id,
    ).first());
  return Response.json({
    ...present(row, admin),
    versions: versions.results,
    ...(admin ? { pending } : {}),
  });
}
export async function publicApi(req: Request, url: URL, env: Env) {
  if (url.pathname === '/v1/health') return Response.json({ ok: true });
  const path = url.pathname.split('/').slice(1);
  check(path.slice(0, 3).join('/') === 'v1/public/mods', 404, '地址无效');
  const slug = path[3];
  if (path.length === 3) return list(env, url, false);
  if (path.length === 4) return detail(env, slug, false);
  if (path.length === 5 && path[4] === 'cover') return detail(env, slug, false, true);
  if (path.length === 7 && path[4] === 'versions' && path[6] === 'download')
    return download(req, env, slug, path[5]);
  check(false, 404, '地址无效');
}
export async function admin(req: Request, url: URL, env: Env, email: string) {
  const path = url.pathname.slice('/v1/admin/'.length).split('/'),
    [resource, id, action] = path,
    method = req.method;
  if (resource === 'uploads') return uploads(req, env, email, path);
  check(
    resource === 'mods' &&
      (path.length <= 3 || (method === 'PATCH' && action === 'versions' && path.length === 4)),
    404,
    '地址无效',
  );
  if (method === 'GET') {
    if (path.length === 1) return list(env, url, true);
    check(path.length === 2 || action === 'cover', 404);
    return detail(env, id, true, action === 'cover');
  }
  check(method === 'POST' || method === 'PATCH', 405, '不支持此操作');
  const input = await body(req),
    now = Date.now();
  if (path.length === 1 && method === 'POST') {
    const slug = field(input.slug, 64, true),
      uuid = crypto.randomUUID();
    check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug), 400, '标识只支持小写英文、数字和连字符');
    check(!(await sql(env, 'SELECT id FROM mods WHERE slug=?', slug).first()), 409, '标识已使用');
    await env.DB.batch<Record<string, unknown>>([
      sql(
        env,
        'INSERT INTO mods(id,slug,metadata,created_at,updated_at) VALUES(?,?,?,?,?)',
        uuid,
        slug,
        JSON.stringify(metadata(input)),
        now,
        now,
      ),
      audit(env, email, 'create', uuid),
    ]);
    return Response.json({ id: uuid }, { status: 201 });
  }
  check(id, 404);
  const row = found(await sql(env, 'SELECT * FROM mods WHERE id=?', id).first<Mod>());
  const record = (op: string, target = id) => audit(env, email, op, target);
  if (method === 'PATCH' && path.length === 2) {
    const data = metadata({ ...JSON.parse(row.metadata), ...input });
    await env.DB.batch<Record<string, unknown>>([
      sql(env, 'UPDATE mods SET metadata=?,updated_at=? WHERE id=?', JSON.stringify(data), now, id),
      record('edit'),
    ]);
  } else if (method === 'PATCH' && action === 'versions' && path.length === 4) {
    const version = field(input.version, 48, true),
      log = field(input.changelog ?? '', 3000);
    check(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version), 400, '请检查版本号');
    const target = path[3];
    const [result] = await env.DB.batch([
      sql(
        env,
        "UPDATE OR IGNORE mod_versions SET version=?,changelog=? WHERE id=? AND mod_id=? AND status='draft'",
        version,
        log,
        target,
        id,
      ),
      sql(
        env,
        "INSERT INTO admin_audit_logs(actor,action,target,created_at) SELECT ?,'version.edit',?,? WHERE changes()=1",
        email,
        target,
        now,
      ),
    ]);
    check(result.meta.changes, 409, '只能编辑未发布的版本，版本号不能重复');
  } else if (method === 'POST' && action === 'versions') {
    const version = field(input.version, 48, true),
      log = field(input.changelog ?? '', 3000);
    check(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(version), 400, '请检查版本号');
    check(row.status !== 'archived', 409, '作品已归档');
    const file = found(
      await sql(
        env,
        "SELECT * FROM upload_sessions WHERE id=? AND mod_id=? AND creator=? AND kind='package' AND state='complete'",
        field(input.uploadId, 36, true),
        id,
        email,
      ).first<Record<string, unknown>>(),
    );
    const exists = await sql(
      env,
      'SELECT id,object_key,version FROM mod_versions WHERE (mod_id=? AND version=?) OR object_key=?',
      id,
      version,
      file.object_key,
    ).first();
    if (exists) {
      check(
        exists.object_key === file.object_key && exists.version === version,
        409,
        '版本号或文件已使用',
      );
      return Response.json({ id: exists.id, version, size: file.size });
    }
    const uuid = crypto.randomUUID();
    await env.DB.batch<Record<string, unknown>>([
      sql(
        env,
        `INSERT INTO mod_versions(id,mod_id,version,object_key,filename,mime,size,etag,changelog,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        uuid,
        id,
        version,
        file.object_key,
        file.filename,
        file.mime,
        file.size,
        file.etag,
        log,
        now,
      ),
      record('version.create', uuid),
    ]);
    return Response.json({ id: uuid, version, size: file.size }, { status: 201 });
  } else if (method === 'POST' && action === 'publish') {
    const version = field(input.versionId, 36, true);
    found(await sql(env, 'SELECT id FROM mod_versions WHERE id=? AND mod_id=?', version, id).first());
    await synchronize(env, id, version, () =>
      env.DB.batch([
        sql(
          env,
          "UPDATE mod_versions SET status='published',published_at=coalesce(published_at,?) WHERE id=?",
          now,
          version,
        ),
        sql(
          env,
          `UPDATE mods SET status='published',active_version_id=?,live_metadata=metadata,live_cover_key=cover_key,published_at=?,updated_at=? WHERE id=?`,
          version,
          now,
          now,
          id,
        ),
        record('publish', id),
        record('version.activate', version),
      ]),
    );
  } else if (method === 'POST' && (action === 'archive' || action === 'unpublish')) {
    await synchronize(env, id, null, () =>
      env.DB.batch([
        sql(
          env,
          'UPDATE mods SET status=?,updated_at=? WHERE id=?',
          action === 'archive' ? 'archived' : 'draft',
          now,
          id,
        ),
        record(action),
      ]),
    );
  } else check(false, 405, '不支持此操作');
  return Response.json({ id });
}
