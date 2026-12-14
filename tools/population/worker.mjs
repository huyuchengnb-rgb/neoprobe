// Cloudflare Worker for players.s0yor1n.cv. Public list only, no caller-supplied targets.
export const addresses = [
  "43.249.193.77:27076", "43.249.193.77:27265", "43.249.193.77:27852",
  "202.189.23.252:27045", "202.189.23.252:27235", "202.189.23.252:27265",
  "202.189.21.228:27076", "202.189.21.228:27265", "202.189.21.228:27852",
  "202.189.10.95:27852", "202.189.10.95:27045", "202.189.10.95:27265",
  "202.189.21.228:31284",
];
const origin = "https://s0yor1n.cv";
const refreshMs = 30000;
const keepMs = 120000;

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
  return { players: online, max_players: max, checked_at: Math.floor(checked / 1000) };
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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/v1/players" || url.search) return new Response(null, {status: 404});
    if (request.method !== "GET") return new Response(null, {status: 405});
    if (request.headers.has("Origin") && request.headers.get("Origin") !== origin) {
      return new Response(null, {status: 403});
    }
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
    return Response.json(snapshot, { headers: {
      "Access-Control-Allow-Origin": origin,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }});
  },
};
