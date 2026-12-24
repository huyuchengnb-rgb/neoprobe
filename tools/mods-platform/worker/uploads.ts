import { audit, check, field, found, sql, body } from './common';
import { draft, inspect, putAsset, discard, readAsset } from './github';
const MiB = 1024 * 1024;
const formats: Record<string, string[]> = {
  zip: ['application/zip', 'application/x-zip-compressed'],
  '7z': ['application/x-7z-compressed'],
  rar: ['application/vnd.rar', 'application/x-rar-compressed'],
  gma: ['application/octet-stream'],
  vpk: ['application/octet-stream'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
  avif: ['image/avif'],
};
export const config = { partSize: 8 * MiB, maxSize: 2048 * MiB - 1, maxCover: 8 * MiB, formats };
function matches(ext: string, b: Uint8Array) {
  const hex = Array.from(b.subarray(0, 32), (x) => x.toString(16).padStart(2, '0')).join('');
  const signatures: Record<string, RegExp> = {
    zip: /^504b(0304|0506|0708)/,
    '7z': /^377abcaf271c/,
    rar: /^526172211a07(00|0100)/,
    gma: /^474d4144/,
    vpk: /^3412aa55/,
    png: /^89504e470d0a1a0a/,
    jpg: /^ffd8ff/,
    jpeg: /^ffd8ff/,
    webp: /^52494646.{8}57454250/,
    avif: /^.{8}66747970(61766966|61766973)/,
  };
  return signatures[ext]?.test(hex);
}
type Session = {
  id: string;
  mod_id: string;
  kind: string;
  object_key: string;
  filename: string;
  size: number;
  mime: string;
  fingerprint: string;
  part_size: number;
  parts: number;
  upload_id: string;
  staging_id: string | null;
  state: string;
  expires_at: number;
};
async function create(req: Request, env: Env, email: string) {
  const data = await body(req),
    mod = field(data.modId, 36, true),
    name = field(data.filename, 180, true),
    size = data.size;
  const ext = name.split('.').pop()!.toLowerCase();
  check(
    name.includes('.') && !/[/\\:\x00-\x1f\x7f]/.test(name) && Object.hasOwn(formats, ext),
    415,
    '不支持此文件名或格式',
  );
  const mime = formats[ext][0],
    cover = mime.startsWith('image/');
  check(
    data.kind === (cover ? 'cover' : 'package') &&
      ((typeof data.mime === 'string' && formats[ext].includes(data.mime)) ||
        data.mime === 'application/octet-stream'),
    415,
    '文件类型与扩展名不匹配',
  );
  check(
    typeof size === 'number' &&
      Number.isSafeInteger(size) &&
      size > 0 &&
      size <= (cover ? config.maxCover : config.maxSize),
    413,
    '文件大小超出限制',
  );
  const fingerprint = field(data.fingerprint, 64, true);
  check(/^[0-9a-f]{64}$/.test(fingerprint));
  found(await sql(env, "SELECT id FROM mods WHERE id=? AND status!='archived'", mod).first());
  const id = crypto.randomUUID();
  const key = 'rx-' + id;
  // Keep each chunk below the Free request limit and cap assembly at 22 CDN fetch pairs.
  const partSize = Math.max(config.partSize, Math.ceil(size / 22));
  const parts = Math.ceil(size / partSize);
  const release = await draft(env, key, 'RXSend · ' + name);
  let staging: string | null = null;
  try {
    if (parts > 1) staging = await draft(env, key + '-parts', 'Temporary parts · ' + id);
    await env.DB.batch([
      sql(
        env,
        `INSERT INTO upload_sessions(id,mod_id,creator,kind,object_key,filename,mime,size,fingerprint,part_size,parts,upload_id,staging_id,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        mod,
        email,
        data.kind,
        key,
        name,
        mime,
        size,
        fingerprint,
        partSize,
        parts,
        release,
        staging,
        Date.now() + 86400000,
      ),
      audit(env, email, 'upload.create', id),
    ]);
  } catch (e) {
    if (staging) await discard(env, staging, key + '-parts');
    await discard(env, release, key);
    throw e;
  }
  return Response.json({ id, parts, partSize, done: [], state: 'open' }, { status: 201 });
}

function partList(env: Env, id: string) {
  return sql(
    env,
    'SELECT part_number AS partNumber,etag FROM upload_parts WHERE session_id=? ORDER BY part_number',
    id,
  )
    .all<{ partNumber: number; etag: string }>()
    .then((r) => r.results);
}
async function locked(env: Env, s: Session, fn: () => Promise<Response>) {
  const lease = crypto.randomUUID(),
    now = Date.now();
  const acquired = await sql(
    env,
    "UPDATE upload_sessions SET lease=?,lease_until=? WHERE id=? AND state='open' AND (lease IS NULL OR lease_until<?)",
    lease,
    now + 900000,
    s.id,
    now,
  ).run();
  check(acquired.meta.changes, 409, '会话忙，请稍后重试');
  try {
    return await fn();
  } finally {
    await sql(
      env,
      'UPDATE upload_sessions SET lease=NULL,lease_until=NULL WHERE id=? AND lease=?',
      s.id,
      lease,
    ).run();
  }
}
async function clearParts(env: Env, s: Session) {
  if (!s.staging_id) return;
  await discard(env, s.staging_id, s.object_key + '-parts');
  await sql(env, 'UPDATE upload_sessions SET staging_id=NULL WHERE id=?', s.id).run();
}
async function abort(env: Env, s: Session, email: string) {
  await clearParts(env, s);
  await discard(env, s.upload_id, s.object_key);
  await env.DB.batch([
    sql(env, "UPDATE upload_sessions SET state='aborted' WHERE id=?", s.id),
    audit(env, email, 'upload.abort', s.id),
  ]);
  return Response.json({ state: 'aborted' });
}
export async function cleanup(env: Env) {
  const stale = await sql(
    env,
    "SELECT * FROM upload_sessions WHERE (state='open' AND expires_at<?) OR (state='complete' AND staging_id IS NOT NULL) ORDER BY expires_at LIMIT 3",
    Date.now(),
  ).all<Session>();
  for (const s of stale.results) {
    if (s.state === 'complete') await clearParts(env, s).catch(() => null);
    else await locked(env, s, () => abort(env, s, 'system')).catch(() => null);
  }
}
function filename(s: Session) {
  const ext = s.filename.split('.').pop()!.toLowerCase();
  const stem = s.filename
    .slice(0, -ext.length - 1)
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 95);
  return (stem || 'rxsend-' + s.id.slice(0, 8)) + '.' + ext;
}
async function incoming(req: Request, n: number, s: Session, length: number) {
  check(req.body, 413);
  if (n !== 1) return req.body;
  const reader = req.body.getReader();
  const prefix = new Uint8Array(Math.min(32, length));
  const first: Uint8Array[] = [];
  let offset = 0;
  while (offset < prefix.length) {
    const { done, value } = await reader.read();
    check(!done && value, 413);
    first.push(value);
    const part = value.subarray(0, prefix.length - offset);
    prefix.set(part, offset);
    offset += part.length;
  }
  reader.releaseLock();
  check(matches(s.filename.split('.').pop()!.toLowerCase(), prefix), 415, '文件头与扩展名不符');
  const stream = new FixedLengthStream(length);
  const feed = async () => {
    const writer = stream.writable.getWriter();
    for (const chunk of first) await writer.write(chunk);
    writer.releaseLock();
    await req.body!.pipeTo(stream.writable);
  };
  // A broken producer aborts the GitHub POST. No whole-file buffer is kept.
  void feed().catch(() => stream.writable.abort().catch(() => {}));
  return stream.readable;
}
async function assemble(env: Env, parts: { etag: string }[], size: number) {
  const stream = new FixedLengthStream(size);
  const feed = async () => {
    for (const { etag } of parts) {
      const src = await readAsset(env, etag);
      await src.pipeTo(stream.writable, { preventClose: true });
    }
    await stream.writable.close();
  };
  void feed().catch(() => stream.writable.abort().catch(() => {}));
  return stream.readable;
}
export async function uploads(req: Request, env: Env, email: string, path: string[]) {
  const [, id, action, num] = path;
  if (path.length === 1 && req.method === 'POST') return create(req, env, email);
  check(id && path.length <= 4, 404);
  const s = found(
    await sql(env, 'SELECT * FROM upload_sessions WHERE id=? AND creator=?', id, email).first<Session>(),
  );
  if (req.method === 'GET' && path.length === 2) {
    const done = (await partList(env, id)).map((x) => x.partNumber);
    return Response.json({
      id,
      state: s.state,
      modId: s.mod_id,
      filename: s.filename,
      size: s.size,
      fingerprint: s.fingerprint,
      partSize: s.part_size,
      parts: s.parts,
      expires: s.expires_at,
      done,
    });
  }
  check(s.state === 'open' && s.expires_at > Date.now(), 409, '会话已完成或过期');
  return locked(env, s, async () => {
    if (req.method === 'PUT' && action === 'parts' && path.length === 4) {
      const n = Number(num);
      check(Number.isInteger(n) && n >= 1 && n <= s.parts);
      const length = n === s.parts ? s.size - (n - 1) * s.part_size : s.part_size;
      check(
        req.headers.get('content-type') === 'application/octet-stream' &&
          !req.headers.has('content-encoding'),
        415,
      );
      check(Number(req.headers.get('content-length')) === length, 413, '分片长度错误');
      const existing = await sql(
        env,
        'SELECT etag FROM upload_parts WHERE session_id=? AND part_number=?',
        id,
        n,
      ).first();
      if (!existing) {
        const asset = await putAsset(
          env,
          s.staging_id || s.upload_id,
          s.object_key + (s.staging_id ? '-parts' : ''),
          s.staging_id ? 'part-' + n + '.bin' : filename(s),
          length,
          s.staging_id ? 'application/octet-stream' : s.mime,
          () => incoming(req, n, s, length),
        );
        await sql(env, 'INSERT INTO upload_parts VALUES(?,?,?)', id, n, String(asset.id)).run();
      }
      return Response.json({ partNumber: n });
    }
    check(req.method === 'POST' && path.length === 3, 405);
    await body(req);
    if (action === 'abort') return abort(env, s, email);
    check(action === 'complete', 404);
    const parts = await partList(env, id);
    check(parts.length === s.parts, 409, '分片尚未传完');
    const name = filename(s);
    const obj = s.staging_id
      ? await putAsset(env, s.upload_id, s.object_key, name, s.size, s.mime, () =>
          assemble(env, parts, s.size),
        )
      : (await inspect(env, s.upload_id, s.object_key)).assets.find(
          (a) => String(a.id) === parts[0].etag,
        );
    check(
      obj &&
        obj.size === s.size &&
        obj.name === name &&
        obj.state === 'uploaded' &&
        /^sha256:[a-f0-9]{64}$/.test(obj.digest),
      409,
      'GitHub 附件核验失败',
    );
    const writes = [
      sql(
        env,
        "UPDATE upload_sessions SET state='complete',completed_at=?,etag=?,asset_id=?,asset_name=? WHERE id=?",
        Date.now(),
        obj.digest,
        String(obj.id),
        obj.name,
        id,
      ),
    ];
    if (s.kind === 'cover')
      writes.push(
        sql(
          env,
          'UPDATE mods SET cover_key=?,updated_at=? WHERE id=?',
          s.object_key,
          Date.now(),
          s.mod_id,
        ),
      );
    await env.DB.batch([...writes, audit(env, email, 'upload.complete', id)]);
    if (s.staging_id) await clearParts(env, s).catch(() => null);
    return Response.json({ id, size: obj.size, state: 'complete' });
  });
}
