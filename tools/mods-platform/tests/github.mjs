import { Response } from 'miniflare';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const repo = 'huyuchengnb-rgb/rxsend-mods-assets';
const prefix = '/repos/' + repo + '/releases';
export function mockGitHub() {
  const releases = new Map(),
    bytes = new Map();
  let next = 100;
  const missing = () => new Response(null, { status: 404 });
  const faults = { patch: 0, upload: 0 };
  async function outbound(req) {
    const url = new URL(req.url),
      verb = req.method;
    if (url.hostname === 'release-assets.githubusercontent.com') {
      assert.equal(req.headers.has('Authorization'), false);
      const data = bytes.get(Number(url.pathname.slice(1)));
      return data ? new Response(data) : missing();
    }
    assert.ok(['api.github.com', 'uploads.github.com'].includes(url.hostname));
    assert.equal(req.headers.get('Authorization'), 'Bearer test-only');
    assert.ok(url.pathname.startsWith(prefix));
    const [id, sub] = url.pathname.slice(prefix.length + 1).split('/');
    if (id === 'assets' && verb === 'GET') {
      return bytes.has(Number(sub))
        ? new Response(null, {
            status: 302,
            headers: { Location: 'https://release-assets.githubusercontent.com/' + sub },
          })
        : missing();
    }
    if (!id && verb === 'POST') {
      const data = await req.json();
      assert.equal(data.draft, true);
      const row = { ...data, id: next++, assets: [] };
      releases.set(row.id, row);
      return Response.json(row, { status: 201 });
    }
    const rel = releases.get(Number(id));
    if (!rel) return missing();
    if (sub === 'assets' && verb === 'POST') {
      assert.ok(rel.draft);
      if (faults.upload-- > 0) return new Response(null, { status: 502 });
      const file = Buffer.from(await req.arrayBuffer());
      assert.equal(+req.headers.get('content-length'), file.length);
      const asset = {
        id: next++,
        name: url.searchParams.get('name'),
        size: file.length,
        state: 'uploaded',
        digest: 'sha256:' + createHash('sha256').update(file).digest('hex'),
      };
      if (rel.assets.some((x) => x.name === asset.name)) return new Response(null, { status: 422 });
      bytes.set(asset.id, file);
      rel.assets.push(asset);
      return Response.json(asset, { status: 201 });
    }
    if (verb === 'DELETE') {
      assert.ok(rel.draft);
      for (const a of rel.assets) bytes.delete(a.id);
      releases.delete(rel.id);
      return new Response(null, { status: 204 });
    }
    if (verb === 'PATCH') {
      if (faults.patch-- > 0) return new Response(null, { status: 403 });
      Object.assign(rel, await req.json());
    }
    return Response.json(rel);
  }
  function download(location, range) {
    const url = new URL(location);
    assert.equal(url.origin, 'https://github.com');
    assert.ok(url.pathname.startsWith('/' + repo + '/releases/download/'));
    const [tag, name] = url.pathname.split('/').slice(-2);
    const asset = [...releases.values()]
      .find((x) => !x.draft && x.tag_name === tag)
      ?.assets.find((x) => x.name === name);
    if (!asset) return missing();
    let data = bytes.get(asset.id);
    const headers = { 'Content-Disposition': 'attachment; filename="' + asset.name + '"' };
    if (range) {
      const [start, end] = range.slice(6).split('-');
      const offset = start ? Number(start) : data.length - Number(end);
      headers['Content-Range'] =
        'bytes ' + offset + '-' + (start && end ? Number(end) : data.length - 1) + '/' + data.length;
      data = data.subarray(offset, start && end ? Number(end) + 1 : data.length);
    }
    return new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < data.length; i += 65536) c.enqueue(data.subarray(i, i + 65536));
          c.close();
        },
      }),
      { status: range ? 206 : 200, headers },
    );
  }
  return { outbound, download, releases, faults };
}
