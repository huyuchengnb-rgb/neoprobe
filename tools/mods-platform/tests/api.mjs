import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair } from 'jose';
import { runtime, admin, site, api } from './runtime.mjs';
let r, other;
before(async () => {
  r = await runtime();
  other = await r.token({ email: 'second@example.test', sub: 'two' });
});
after(() => r?.close());
async function json(p, status = 200) {
  const res = await p,
    data = await res.text();
  assert.equal(res.status, status, data.slice(0, 250));
  return JSON.parse(data);
}
const direct = (suffix = '', options) =>
  r.fetch(api + '/v1/public/mods' + suffix, { ...options, redirect: 'manual' });
const pub = async (suffix = '', options) => {
  const response = await direct(suffix, options);
  return response.status === 302
    ? r.github.download(response.headers.get('Location'), options?.headers?.Range)
    : response;
};
const post = (path, data = {}, status = 200) => json(r.call(path, 'POST', data), status);
const make = async (slug) =>
  (await post('mods', { slug, title: '信浓 ' + slug, category: '外观', tags: '九尾狐' }, 201)).id;
const chunk = 8 * 1024 * 1024;
function start(modId, size, extra = {}, status = 201) {
  return post(
    'uploads',
    {
      modId,
      size,
      filename: '测试.zip',
      mime: 'application/zip',
      fingerprint: 'a'.repeat(64),
      kind: 'package',
      ...extra,
    },
    status,
  );
}
const put = (id, n, data, status = 200) =>
  json(r.call('uploads/' + id + '/parts/' + n, 'PUT', data), status);
const zip = Buffer.from('504b030401020304', 'hex');
test('Access covers static assets and every management path, including origin checks', async () => {
  for (const path of ['/', '/_astro/unknown.js', '/v1/admin/mods', '/v1/admin/uploads/1']) {
    assert.equal(
      (await r.fetch(admin + path, { headers: { 'X-Auth-Email': 'first@example.test' } })).status,
      401,
    );
  }
  for (const [method, path] of [
    ['GET', 'mods'],
    ['POST', 'mods'],
    ['PATCH', 'mods/id'],
    ['POST', 'mods/id/versions'],
    ['POST', 'mods/id/publish'],
    ['POST', 'mods/id/unpublish'],
    ['POST', 'mods/id/archive'],
    ['GET', 'uploads/id'],
    ['POST', 'uploads'],
    ['POST', 'uploads/id/complete'],
    ['POST', 'uploads/id/abort'],
    ['PUT', 'uploads/id/parts/1'],
  ]) {
    assert.equal((await r.call(path, method, undefined, '')).status, 401);
  }
  const wrong = await generateKeyPair('RS256');
  for (const bad of [
    'invalid',
    await r.token({}, wrong.privateKey),
    await r.token({ iss: 'invalid' }),
    await r.token({ exp: 1 }),
    await r.token({ aud: 'elsewhere' }),
  ])
    await json(r.call('mods', 'GET', undefined, bad), 401);
  await json(r.call('mods', 'GET', undefined, await r.token({ email: 'no@example.test' })), 403);
  await json(r.call('mods', 'POST', {}, undefined, { Origin: site }), 403);
  assert.equal(
    (await r.fetch(api + '/v1/admin/mods', { headers: { 'cf-access-jwt-assertion': r.jwt } })).status,
    404,
  );
  const home = await r.fetch(admin + '/', { headers: { 'cf-access-jwt-assertion': r.jwt } });
  assert.equal(home.status, 200);
  await home.text();
  assert.match(home.headers.get('cache-control'), /no-store/);
});
test('CORS, error redaction, size and format limits, cancellation and ownership', async () => {
  const list = await pub('', { headers: { Origin: site } });
  await list.text();
  assert.equal(list.headers.get('access-control-allow-origin'), site);
  await json(pub('', { headers: { Origin: site + '.invalid' } }), 403);
  const error = await json(pub('?limit=51'), 400);
  assert.doesNotMatch(JSON.stringify(error), /stack|SELECT|error:|secret|cloudflareaccess/i);
  const id = await make('validation');
  await start(id, 8, { filename: 'run.exe' }, 415);
  await start(id, 8, { mime: 'image/png' }, 415);
  await start(id, 3 * 1024 ** 3, {}, 413);
  const s = await start(id, 8);
  for (const [verb, path, data] of [
    ['GET', '', undefined],
    ['PUT', '/parts/1', zip],
    ['POST', '/complete', {}],
    ['POST', '/abort', {}],
  ]) {
    await json(r.call('uploads/' + s.id + path, verb, data, other), 404);
  }
  await put(s.id, 1, Buffer.alloc(8), 415);
  await put(s.id, 1, zip.subarray(0, 4), 413);
  await post('uploads/' + s.id + '/abort');
  await put(s.id, 1, zip, 409);
});
test('multipart retry, publication snapshots, private drafts, streaming range and rollback', async () => {
  const id = await make('demo'),
    path = 'mods/' + id;
  const data = Buffer.alloc(chunk + 13, 42);
  zip.copy(data);
  async function upload(v, bytes) {
    const s = await start(id, bytes.length),
      u = 'uploads/' + s.id;
    await put(s.id, 1, bytes.subarray(0, chunk));
    if (s.parts > 1) {
      await put(s.id, 2, Buffer.alloc(1), 413);
      await post(u + '/complete', {}, 409);
      assert.deepEqual((await json(r.call(u))).done, [1]);
      await put(s.id, 2, bytes.subarray(chunk));
    }
    assert.equal((await post(u + '/complete')).size, bytes.length);
    const ver = await post(
      path + '/versions',
      { version: v, uploadId: s.id, changelog: '更新 ' + v },
      201,
    );
    assert.equal(ver.size, bytes.length);
    return ver.id;
  }
  const v1 = await upload('1.0', data);
  const dl = '/demo/versions/1.0/download';
  await json(r.call(path + '/versions/' + v1, 'PATCH', { version: '1.0', changelog: '初版' }));
  await json(pub(dl), 404);
  await json(pub('/demo'), 404);
  assert.equal((await json(pub())).total, 0);
  await post(path + '/publish', { versionId: v1 });
  await json(r.call(path + '/versions/' + v1, 'PATCH', { version: '9.9' }), 409);
  assert.equal((await json(pub('?q=summary'))).total, 0);
  const list = await json(pub('?q=demo&category=' + encodeURIComponent('外观')));
  assert.equal(list.total, 1);
  assert.equal(list.items[0].recommended, '1.0');
  const head = await pub(dl, { method: 'HEAD' });
  assert.equal(+head.headers.get('content-length'), data.length);
  const get = await pub(dl);
  assert.match(get.headers.get('content-disposition'), /attachment/);
  const location = (await direct(dl, { method: 'GET', headers: { Range: 'bytes=1-' } })).headers.get(
    'location',
  );
  assert.match(
    location,
    /^https:\/\/github\.com\/huyuchengnb-rgb\/rxsend-mods-assets\/releases\/download\/rx-/,
  );
  assert.ok(![...r.github.releases.values()].some((release) => release.tag_name.endsWith('-parts')));
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), data);
  for (const [range, start] of [
    ['bytes=8388605-', chunk - 3],
    ['bytes=-7', data.length - 7],
  ]) {
    const part = await pub(dl, { headers: { Range: range } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${data.length - 1}/${data.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), data.subarray(start));
  }
  await json(pub(dl, { headers: { Range: 'bytes=999999999-' } }), 416);
  const v2 = await upload('2', zip);
  await json(r.call(path, 'PATCH', { title: '待发布' }));
  await json(pub('/demo/versions/2/download'), 404);
  const detail = await json(pub('/demo'));
  assert.equal(detail.versions.length, 1);
  assert.equal(detail.versions[0].download_count, 1);
  assert.doesNotMatch(
    JSON.stringify(detail),
    /待发布|object_key|upload_id|@example|etag|draft|package\//,
  );
  await post(path + '/publish', { versionId: v2 });
  assert.equal((await json(pub('/demo'))).title, '待发布');
  assert.equal((await json(pub('/demo'))).versions[0].version, '2');
  assert.equal((await (await pub(dl)).arrayBuffer()).byteLength, data.length);
  assert.equal(
    (await r.db.prepare('SELECT COUNT(DISTINCT object_key) AS n FROM mod_versions').first()).n,
    2,
  );
  await post(path + '/publish', { versionId: v1 });
  assert.equal((await json(pub('/demo'))).versions[0].version, '1.0');
  await post(path + '/unpublish');
  assert.equal(r.github.download(location).status, 404);
  await json(pub(dl), 404);
  await post(path + '/archive');
  await json(pub('/demo'), 404);
  assert.equal((await json(pub())).total, 0);
});

test('stream 32 MiB in four parts and verify head, suffix and invalid ranges', async () => {
  const id = await make('large');
  const s = await start(id, chunk * 4);
  const bytes = Buffer.alloc(chunk, 11);
  zip.copy(bytes);
  for (let n = 1; n <= 4; n++) await put(s.id, n, bytes);
  await post('uploads/' + s.id + '/complete');
  const ver = await post('mods/' + id + '/versions', { version: '3', uploadId: s.id }, 201);
  await post('mods/' + id + '/publish', { versionId: ver.id });
  const url = '/large/versions/3/download';
  const response = await pub(url);
  assert.equal(response.status, 200);
  let total = 0,
    blocks = 0;
  for await (const b of response.body) {
    total += b.byteLength;
    blocks++;
  }
  assert.equal(total, chunk * 4);
  assert.ok(blocks > 1);
  const suffix = await pub(url, { headers: { Range: 'bytes=-12' } });
  assert.equal(suffix.status, 206);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), Buffer.alloc(12, 11));
  await json(pub(url, { headers: { Range: 'bytes=2-1' } }), 416);
  await json(pub(url, { headers: { Range: 'bytes=0-2,7-11' } }), 416);
  await post('mods/' + id + '/archive');
});
test('cleanup, cover draft isolation, stable pagination and audit log', async () => {
  const id = await make('images');
  const expired = await start(id, zip.length);
  await r.db.prepare('UPDATE upload_sessions SET expires_at=1 WHERE id=?').bind(expired.id).run();
  await put(expired.id, 1, zip, 409);
  const s = await start(id, zip.length);
  await put(s.id, 1, zip);
  await post('uploads/' + s.id + '/complete');
  assert.equal((await json(r.call('uploads/' + expired.id))).state, 'aborted');
  const ver = await post('mods/' + id + '/versions', { version: '1', uploadId: s.id }, 201);
  const uploadCover = async (suffix) => {
    const img = Buffer.from('89504e470d0a1a0a' + suffix, 'hex');
    const session = await start(id, img.length, {
      filename: 'cover.png',
      mime: 'image/png',
      kind: 'cover',
    });
    await put(session.id, 1, img);
    await post('uploads/' + session.id + '/complete');
    return img;
  };
  const img = await uploadCover('01');
  await json(pub('/images/cover'), 404);
  await post('mods/' + id + '/publish', { versionId: ver.id });
  const next = await uploadCover('02');
  assert.deepEqual(Buffer.from(await (await pub('/images/cover')).arrayBuffer()), img);
  assert.deepEqual(Buffer.from(await (await r.call('mods/' + id + '/cover')).arrayBuffer()), next);
  await post('mods/' + id + '/publish', { versionId: ver.id });
  assert.deepEqual(Buffer.from(await (await pub('/images/cover')).arrayBuffer()), next);
  const pages = await Promise.all([1, 2].map((n) => json(r.call('mods?limit=1&sort=title&page=' + n))));
  assert.notEqual(pages[0].items[0].id, pages[1].items[0].id);
  const audit = await r.db.prepare('SELECT DISTINCT action FROM admin_audit_logs').all();
  for (const name of [
    'create',
    'edit',
    'publish',
    'version.edit',
    'version.activate',
    'upload.create',
    'upload.abort',
    'upload.complete',
    'archive',
    'unpublish',
  ])
    assert.ok(
      audit.results.some((x) => x.action === name),
      name,
    );
});

test('GitHub failures allow retry without exposing drafts or re-opening withdrawn downloads', async () => {
  const id = await make('retry'),
    path = 'mods/' + id,
    s = await start(id, zip.length);
  r.github.faults.upload = 1;
  await put(s.id, 1, zip, 502);
  assert.deepEqual((await json(r.call('uploads/' + s.id))).done, []);
  await put(s.id, 1, zip);
  await post('uploads/' + s.id + '/complete');
  const v = await post(path + '/versions', { version: '1', uploadId: s.id }, 201);
  r.github.faults.patch = 1;
  await post(path + '/publish', { versionId: v.id }, 502);
  await json(pub('/retry'), 404);
  await post(path + '/publish', { versionId: v.id });
  const dl = '/retry/versions/1/download';
  const location = (await direct(dl)).headers.get('Location');
  assert.equal(r.github.download(location).status, 200);
  r.github.faults.patch = 1;
  await post(path + '/archive', {}, 502);
  await json(pub(dl), 404);
  assert.equal((await json(r.call(path))).pending, true);
  await post(path + '/archive');
  assert.equal(r.github.download(location).status, 404);
  assert.equal((await json(r.call(path))).pending, false);
  await post(path + '/publish', { versionId: v.id });
  assert.equal((await direct(dl)).status, 302);
  await post(path + '/unpublish');
});

test('Without a repository token, drafts work and file operations fail closed', async () => {
  const instance = await runtime({ storage: false });
  try {
    const list = await json(instance.call('mods'));
    assert.equal(list.storageReady, false);
    const { id } = await json(
      instance.call('mods', 'POST', { slug: 'draft-test', title: '资料', category: '测试' }),
      201,
    );
    await json(instance.call('mods/' + id, 'PATCH', { title: '未公开' }));
    for (const path of ['uploads', 'mods/' + id + '/publish', 'mods/' + id + '/versions'])
      await json(instance.call(path, 'POST', {}), 503);
    const visible = await json(instance.fetch(api + '/v1/public/mods'));
    assert.equal(visible.total, 0);
    assert.ok(!('storageReady' in visible));
    await json(instance.call('mods/' + id + '/archive', 'POST', {}));
  } finally {
    await instance.close();
  }
});
