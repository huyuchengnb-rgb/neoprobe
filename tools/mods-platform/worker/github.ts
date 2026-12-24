import { check, Problem, sql, found } from './common';

const repo = 'huyuchengnb-rgb/rxsend-mods-assets';
const root = 'https://api.github.com/repos/' + repo + '/releases';
export type Asset = { id: number; name: string; size: number; state: string; digest: string };
type Release = { id: number; tag_name: string; draft: boolean; assets: Asset[] };

async function github(
  env: Env,
  url: string,
  method = 'GET',
  data?: BodyInit,
  mime = 'application/json',
  binary = false,
) {
  check(env.RELEASES_TOKEN, 503, '尚未配置 GitHub 发行仓库授权');
  const res = await fetch(url, {
    method,
    redirect: 'manual',
    headers: {
      Authorization: 'Bearer ' + env.RELEASES_TOKEN,
      Accept: binary ? 'application/octet-stream' : 'application/vnd.github+json',
      'Cache-Control': 'no-cache',
      'User-Agent': 'RXSend-Mods',
      'Content-Type': mime,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: data,
  });
  if (res.ok || (binary && res.status === 302) || (method === 'DELETE' && res.status === 404))
    return res;
  await res.body?.cancel();
  if (res.status === 404) throw new MissingRelease(502, 'GitHub 未找到资源，请检查仓库授权或发行记录');
  throw new Problem(502, `GitHub 请求失败（${res.status}），请检查仓库权限或稍后重试`);
}
class MissingRelease extends Problem {}
export async function draft(env: Env, tag: string, title: string) {
  const release = await (
    await github(env, root, 'POST', JSON.stringify({ tag_name: tag, name: title, draft: true }))
  ).json<Release>();
  check(
    release.draft && release.tag_name === tag && Number.isSafeInteger(release.id),
    502,
    'GitHub 草稿创建失败',
  );
  return String(release.id);
}
export async function inspect(env: Env, id: string, tag: string) {
  check(/^\d+$/.test(id), 409, '发行记录无效');
  const result = await (await github(env, root + '/' + id)).json<Release>();
  check(String(result.id) === id && result.tag_name === tag, 409, '发行标签不匹配');
  return result;
}
export async function discard(env: Env, id: string, tag: string) {
  const release = await inspect(env, id, tag).catch(async (e) => {
    if (!(e instanceof MissingRelease)) throw e;
    // A 404 can also mean the token lost access. Verify repository access before ignoring it.
    await (await github(env, root + '?per_page=1')).body?.cancel();
    return null;
  });
  if (!release) return;
  check(release.draft, 409, '禁止删除公开发行版');
  await github(env, root + '/' + id, 'DELETE');
}
export async function putAsset(
  env: Env,
  id: string,
  tag: string,
  name: string,
  size: number,
  mime: string,
  stream: () => Promise<BodyInit>,
) {
  const release = await inspect(env, id, tag);
  check(release.draft, 409, '禁止修改已发行文件');
  const existing = release.assets.find((v) => v.name === name);
  if (existing?.state === 'starter' && existing.size === 0)
    await github(env, root + '/assets/' + existing.id, 'DELETE');
  else if (existing) {
    check(existing.state === 'uploaded' && existing.size === size, 409, '同名附件不一致');
    return existing;
  }
  const url =
    'https://uploads.github.com/repos/' +
    repo +
    '/releases/' +
    id +
    '/assets?name=' +
    encodeURIComponent(name);
  const asset = await (await github(env, url, 'POST', await stream(), mime)).json<Asset>();
  check(
    asset.size === size &&
      asset.name === name &&
      asset.state === 'uploaded' &&
      Number.isSafeInteger(asset.id),
    502,
    '附件核验失败',
  );
  return asset;
}
export async function readAsset(env: Env, id: string) {
  check(/^\d+$/.test(id), 404);
  let res = await github(env, root + '/assets/' + id, 'GET', undefined, 'application/json', true);
  if (res.status === 302) {
    const target = new URL(res.headers.get('Location') || 'https://invalid.test');
    check(
      target.protocol === 'https:' &&
        [
          'release-assets.githubusercontent.com',
          'objects.githubusercontent.com',
          'github-releases.githubusercontent.com',
        ].includes(target.hostname),
      502,
      '附件地址无效',
    );
    // Do not forward repository credentials to the signed storage URL.
    res = await fetch(target, { redirect: 'manual' });
  }
  check(res.status === 200 && res.body, 502, 'GitHub 附件读取失败');
  return res.body;
}
export function downloadURL(tag: string, name: string) {
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
}
export async function coverResponse(env: Env, key: string) {
  const file = found(
    await sql(
      env,
      "SELECT asset_id,mime,size FROM upload_sessions WHERE object_key=? AND kind='cover' AND state='complete'",
      key,
    ).first<{ asset_id: string; mime: string; size: number }>(),
  );
  return new Response(await readAsset(env, file.asset_id), {
    headers: { 'Content-Type': file.mime, 'Content-Length': String(file.size) },
  });
}

type Item = {
  upload_id: string;
  object_key: string;
  asset_id: string;
  asset_name: string;
  etag: string;
  size: number;
  version: string;
};
async function change(env: Env, item: Item, publish: boolean, title: string) {
  const rel = await inspect(env, item.upload_id, item.object_key);
  if (publish) {
    const a = rel.assets[0];
    check(
      rel.assets.length === 1 &&
        a.state === 'uploaded' &&
        String(a.id) === item.asset_id &&
        a.name === item.asset_name &&
        a.size === item.size &&
        a.digest === item.etag,
      409,
      '附件已变更，请重新上传',
    );
  }
  if (rel.draft !== publish) return false;
  const update = publish
    ? {
        draft: false,
        name: title + ' · ' + item.version,
        body: '作品简介和安装说明请见 https://s0yor1n.cv/#rx',
        make_latest: 'false',
      }
    : { draft: true };
  const updated = await (
    await github(env, root + '/' + item.upload_id, 'PATCH', JSON.stringify(update))
  ).json<Release>();
  check(updated.draft !== publish, 502, 'GitHub 发行状态未同步');
  return true;
}

async function withdraw(env: Env, item: Item) {
  await change(env, item, false, '');
  await sql(env, 'UPDATE upload_sessions SET may_be_public=0 WHERE object_key=?', item.object_key).run();
}

// Serialize publication per work. Persist intent before PATCH so interrupted attempts can be withdrawn.
export async function synchronize(
  env: Env,
  id: string,
  version: string | null,
  commit: () => Promise<unknown>,
) {
  const lock = crypto.randomUUID(),
    now = Date.now();
  const got = await sql(
    env,
    'UPDATE mods SET publish_lock=?,lock_until=? WHERE id=? AND (publish_lock IS NULL OR lock_until<?)',
    lock,
    now + 300000,
    id,
    now,
  ).run();
  check(got.meta.changes, 409, '正在同步发布，请稍后重试');
  const changed: Item[] = [];
  try {
    const mod = found(
      await sql(
        env,
        "SELECT json_extract(metadata,'$.title') AS title,status FROM mods WHERE id=?",
        id,
      ).first<{ title: string; status: string }>(),
    );
    const select = `SELECT u.upload_id,u.object_key,u.asset_id,u.asset_name,u.etag,u.size,v.version,v.id,v.status
 FROM mod_versions v JOIN upload_sessions u ON v.object_key=u.object_key
 WHERE v.mod_id=? AND u.state='complete' AND `;
    if (version) {
      const items = await sql(
        env,
        select + "(v.id=? OR (v.status='published' AND ?!='published'))",
        id,
        version,
        mod.status,
      ).all<Item & { id: string; status: string }>();
      check(
        items.results.some((i) => i.id === version),
        409,
        '缺少版本附件',
      );
      for (const item of items.results) {
        if (mod.status !== 'published' || item.status !== 'published') {
          await sql(
            env,
            'UPDATE upload_sessions SET may_be_public=1 WHERE object_key=?',
            item.object_key,
          ).run();
          changed.push(item);
        }
        await change(env, item, true, mod.title);
      }
      await commit();
    } else {
      // Block the site immediately. Retry only outstanding withdrawals, including interrupted releases.
      await commit();
      const items = await sql(env, select + 'u.may_be_public=1 LIMIT 21', id).all<Item>();
      for (const item of items.results.slice(0, 20)) {
        try {
          await withdraw(env, item);
        } catch {
          throw new Problem(502, '站点已下架，GitHub 撤回未完成，请检查仓库授权后重试');
        }
      }
      check(items.results.length <= 20, 409, '站点已下架，请继续撤回剩余的 GitHub 版本');
    }
  } catch (e) {
    let failed = false;
    for (const item of changed)
      try {
        await withdraw(env, item);
      } catch {
        failed = true;
      }
    if (failed) throw new Problem(502, '发布回滚不完整，请重试撤回并检查 GitHub 仓库');
    throw e;
  } finally {
    await sql(
      env,
      'UPDATE mods SET publish_lock=NULL,lock_until=NULL WHERE id=? AND publish_lock=?',
      id,
      lock,
    ).run();
  }
}
