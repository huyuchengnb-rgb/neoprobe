// Cloudflare Worker for players.s0yor1n.cv. Public list only, no caller-supplied targets.
//
// /v1/players 按需查询公开服，独立于 Pages 快照和定时任务。
// 定时器每 5 分钟检查一次，快照满 12 分钟或读取失败时触发 Pages，成功后冷却 10 分钟。

export const addresses = [
  "43.249.193.77:27076", "43.249.193.77:27265", "43.249.193.77:27852",
  "202.189.23.252:27045", "202.189.23.252:27235", "202.189.23.252:27265",
  "202.189.21.228:27076", "202.189.21.228:27265", "202.189.21.228:27852",
  "202.189.10.95:27852", "202.189.10.95:27045", "202.189.10.95:27265",
  "202.189.21.228:31284",
  // n!n 服（桌面端已有，网页端补上）
  "43.249.195.159:30303", "43.249.195.159:50304",
  "202.189.10.44:20202", "202.189.10.44:10101",
];
const origin = "https://s0yor1n.cv";
const refreshMs = 30000;
const keepMs = 120000;

export const SNAPSHOT_URL = origin + "/data/state.json";
export const DEFAULT_REPO = "huyuchengnb-rgb/neoprobe";
export const DEFAULT_WORKFLOW = "pages.yml";
export const DEFAULT_REF = "main";
export const DEFAULT_MIN_AGE = 720;
// 刚触发过的冷却。Pages 构建要 1~2 分钟，冷却期内再触发只会白排一次队。
export const DEFAULT_COOLDOWN = 600;

const CRON_CACHE_KEY = "https://players.s0yor1n.cv/cache/cron-v1";
const CRON_KV_KEY = "cron-state";

export async function query(address) {
  const checked = Date.now();
  const response = await fetch("https://api.qgshosting.com/status/index.php/source/" + address, {
    headers: { "User-Agent": "rxsend/1.0 (+https://s0yor1n.cv)", Accept: "application/json" },
    redirect: "manual", signal: AbortSignal.timeout(5200),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("HTTP " + response.status);
  }
  const data = await response.json();
  const { online, max } = data?.players || {};
  if (data?.status !== "online" || data.game_name !== "garrysmod" ||
      data.address + ":" + data.port !== address ||
      !Number.isInteger(online) || !Number.isInteger(max) ||
      max < 1 || max > 255 || online < 0 || online > max) {
    throw new Error("invalid status");
  }
  const name = typeof data.server_name === "string" ? data.server_name.trim().slice(0, 200) : "";
  const map = typeof data.map_name === "string" ? data.map_name.trim().slice(0, 80) : "";
  return { players: online, max_players: max, checked_at: Math.floor(checked / 1000), name, map };
}

export async function collect(previous) {
  const results = await Promise.allSettled(addresses.map(query));
  const now = Date.now();
  const servers = {};
  let fresh = 0;
  const errors = {};
  results.forEach((result, i) => {
    const key = addresses[i];
    if (result.status === "fulfilled") {
      servers[key] = result.value;
      fresh++;
    } else {
      const code = /^HTTP [0-9]+$|^invalid status$/.test(result.reason.message)
        ? result.reason.message : result.reason.name;
      errors[code] = (errors[code] || 0) + 1;
      const old = previous?.servers?.[key];
      if (old && now - old.checked_at * 1000 < keepMs) servers[key] = old;
    }
  });
  return { source: "rxsend-a2s", generated_at: Math.floor(now / 1000), fresh, servers, errors };
}

/** 线上快照多少秒没更新。取不到（Pages 挂了 / 网络失败）返回 null，按"过期"处理。 */
export async function snapshotAge(now = Date.now()) {
  try {
    const resp = await fetch(SNAPSHOT_URL + "?_=" + Math.floor(now / 1000), {
      headers: { "Cache-Control": "no-cache", "User-Agent": "rxsend-cron/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      await resp.body?.cancel();
      return null;
    }
    const data = await resp.json();
    if (!Number.isFinite(data?.generated_at)) return null;
    return Math.max(0, now / 1000 - data.generated_at);
  } catch {
    return null;
  }
}

/**
 * 定时器状态。优先写 KV：Cache API 只在当前 colo 可见，/v1/cron 从别处读不到
 * （首版就踩了：触发成功，自检却一直是空的）。没绑 KV 时退回缓存，功能不受影响。
 */
async function readCronState(env = {}) {
  if (env.CRON_STATE?.get) {
    try {
      return await env.CRON_STATE.get(CRON_KV_KEY, "json");
    } catch {
      /* 落到缓存 */
    }
  }
  try {
    const hit = await caches.default.match(CRON_CACHE_KEY);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function writeCronState(env = {}, state = {}) {
  if (env.CRON_STATE?.put) {
    try {
      await env.CRON_STATE.put(CRON_KV_KEY, JSON.stringify(state), { expirationTtl: 86400 });
      return;
    } catch {
      /* 落到缓存 */
    }
  }
  try {
    // 缓存 1 天，只是给下一次定时器看；丢了最多多触发一次
    await caches.default.put(CRON_CACHE_KEY, Response.json(state, {
      headers: { "Cache-Control": "public, max-age=86400" },
    }));
  } catch {
    /* 缓存写失败不影响本次触发 */
  }
}

// Never fall back to a developer's broad GitHub CLI credential.
function dispatchToken(env) {
  const token = env?.PAGES_DISPATCH_TOKEN;
  return typeof token === "string" && token.startsWith("github_pat_") ? token : null;
}

/**
 * 快照过期就触发一次 Pages 工作流。
 * 返回 { dispatched, reason, age }；不抛异常——定时任务失败不该把 Worker 打挂。
 */
export async function maybeDispatch(env = {}, now = Date.now(), deps = {}) {
  const token = dispatchToken(env);
  const writeState = deps.writeState || ((state) => writeCronState(env, state));
  if (!token) {
    await writeState({
      checked_at: Math.floor(now / 1000), last_check: "missing-token", last_result: "disabled",
    });
    return { dispatched: false, reason: "missing-token" };
  }

  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const workflow = env.GITHUB_WORKFLOW || DEFAULT_WORKFLOW;
  const ref = env.GITHUB_REF || DEFAULT_REF;
  const minAge = Number(env.MIN_AGE_SECONDS) > 0 ? Number(env.MIN_AGE_SECONDS) : DEFAULT_MIN_AGE;
  const cooldown = Number(env.COOLDOWN_SECONDS) > 0 ? Number(env.COOLDOWN_SECONDS) : DEFAULT_COOLDOWN;
  const readState = deps.readState || (() => readCronState(env));
  const measure = deps.snapshotAge || snapshotAge;

  const last = await readState();
  const since = last?.last_dispatch_at ? now / 1000 - last.last_dispatch_at : Infinity;
  if (since < cooldown) {
    // 冷却期也写心跳：否则 /v1/cron 的 checked_at 会停在上一轮，
    // 分不清"定时器还在跑、只是在等冷却"和"定时器已经死了"。
    await writeState({
      ...last,
      checked_at: Math.floor(now / 1000),
      last_check: "cooling",
      cooling_left: Math.round(cooldown - since),
    });
    return { dispatched: false, reason: "cooling", age: last?.last_age ?? null };
  }

  const age = await measure(now);
  if (age != null && age < minAge) {
    await writeState({
      ...last,
      checked_at: Math.floor(now / 1000),
      last_age: Math.round(age),
      last_check: "fresh",
      cooling_left: 0,
    });
    return { dispatched: false, reason: "fresh", age };
  }

  const resp = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "rxsend-cron/1.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref }),
    });
  await resp.body?.cancel();
  const ok = resp.status === 204;
  await writeState({
    checked_at: Math.floor(now / 1000),
    last_age: age == null ? null : Math.round(age),
    last_result: ok ? "dispatched" : "HTTP " + resp.status,
    last_check: ok ? "dispatched" : "failed",
    cooling_left: ok ? cooldown : 0,
    // 只有真的触发成功才进冷却，失败了下轮还得再试
    last_dispatch_at: ok ? Math.floor(now / 1000) : last?.last_dispatch_at || null,
    target: `${repo}/${workflow}@${ref}`,
  });
  return { dispatched: ok, reason: ok ? "stale" : "HTTP " + resp.status, age, status: resp.status };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const sameOrigin = !request.headers.has("Origin") || request.headers.get("Origin") === origin;
    if (url.pathname === "/v1/cron") {
      if (request.method !== "GET") return new Response(null, {status: 405});
      if (!sameOrigin) return new Response(null, {status: 403});
      const state = (await readCronState(env)) || {};
      return Response.json({
        ...state,
        configured: Boolean(dispatchToken(env)),
        store: env?.CRON_STATE ? "kv" : "cache",
        target: `${env?.GITHUB_REPO || DEFAULT_REPO}/${env?.GITHUB_WORKFLOW || DEFAULT_WORKFLOW}@${env?.GITHUB_REF || DEFAULT_REF}`,
        min_age_seconds: Number(env?.MIN_AGE_SECONDS) > 0 ? Number(env.MIN_AGE_SECONDS) : DEFAULT_MIN_AGE,
        cooldown_seconds: Number(env?.COOLDOWN_SECONDS) > 0 ? Number(env.COOLDOWN_SECONDS) : DEFAULT_COOLDOWN,
      }, {
        headers: {"Access-Control-Allow-Origin": origin, "Cache-Control": "no-store"},
      });
    }
    if (url.pathname !== "/v1/players" || url.search) return new Response(null, {status: 404});
    if (request.method !== "GET") return new Response(null, {status: 405});
    if (!sameOrigin) return new Response(null, {status: 403});
    const key = new Request("https://players.s0yor1n.cv/cache/counts-v4");
    const cache = caches.default;
    const cached = await cache.match(key);
    let snapshot = cached && await cached.json();
    if (!snapshot || Date.now() - snapshot.generated_at * 1000 >= refreshMs) {
      snapshot = await collect(snapshot);
      ctx.waitUntil(cache.put(key, Response.json(snapshot, {
        headers: {"Cache-Control": "public, max-age=120"},
      })));
    }
    // Add time after cache lookup so a cache hit never renews the samples themselves.
    return Response.json({ ...snapshot, server_time: Date.now() / 1000 }, { headers: {
      "Access-Control-Allow-Origin": origin,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }});
  },

  async scheduled(controller, env, ctx) {
    const result = await maybeDispatch(env);
    console.log("cron", JSON.stringify(result));
  },
};
