// Cloudflare 定时器：快照过期才触发 Actions，判定逻辑单测（不联网）。
import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MIN_AGE, addresses, maybeDispatch } from "../tools/population/worker.mjs";

const NOW = 1_800_000_000_000;          // 固定时刻，避免依赖真实时钟
const nowSec = Math.floor(NOW / 1000);

/** 记录每次 fetch，并按路径返回预设响应。 */
function stubFetch({ snapshotAge = null, snapshotFails = false, dispatchStatus = 204 } = {}) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("/data/state.json")) {
      if (snapshotFails) throw new Error("network down");
      return Response.json({ generated_at: Math.floor(nowSec - snapshotAge) });
    }
    if (url.includes("/actions/workflows/")) {
      return new Response(null, { status: dispatchStatus });
    }
    throw new Error("unexpected fetch " + url);
  };
  return calls;
}

const dispatches = calls => calls.filter(c => c.url.includes("/actions/workflows/"));

function harness(initial = null) {
  const store = { value: initial };
  return {
    store,
    deps: {
      readState: async () => store.value,
      writeState: async (s) => { store.value = s; },
      snapshotAge: undefined,   // 由 stubFetch 控制，走真实实现
    },
  };
}

test("stale snapshot dispatches the Pages workflow with a bearer token", async () => {
  const calls = stubFetch({ snapshotAge: 3600 });
  const { store, deps } = harness();
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, deps);

  assert.equal(result.dispatched, true);
  assert.equal(result.reason, "stale");
  const [call] = dispatches(calls);
  assert.ok(call, "应调用 workflow dispatch");
  assert.equal(call.url, "https://api.github.com/repos/huyuchengnb-rgb/neoprobe/actions/workflows/pages.yml/dispatches");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers.Authorization, "Bearer github_pat_test");
  assert.deepEqual(JSON.parse(call.init.body), { ref: "main" });
  assert.equal(store.value.last_result, "dispatched");
  assert.equal(store.value.last_dispatch_at, nowSec);
});

test("fresh snapshot costs nothing but a HEAD-like read", async () => {
  const calls = stubFetch({ snapshotAge: 60 });
  const { store, deps } = harness();
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, deps);

  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "fresh");
  assert.equal(dispatches(calls).length, 0);
  assert.equal(store.value.last_age, 60);
});

test("threshold is the configured 12 minutes by default", async () => {
  const calls = stubFetch({ snapshotAge: DEFAULT_MIN_AGE - 1 });
  await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, harness().deps);
  assert.equal(dispatches(calls).length, 0, "刚好没到阈值就不该触发");

  const calls2 = stubFetch({ snapshotAge: DEFAULT_MIN_AGE + 1 });
  const r = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, harness().deps);
  assert.equal(r.dispatched, true);
  assert.equal(dispatches(calls2).length, 1);
});

test("cooldown keeps a second tick from queueing another deploy", async () => {
  const calls = stubFetch({ snapshotAge: 3600 });
  const { deps } = harness({ last_dispatch_at: nowSec - 60, last_age: 900 });
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, deps);

  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "cooling");
  assert.equal(calls.length, 0, "冷却期内连快照都不该去拉");
});

test("cooling still writes a heartbeat (dead cron vs. waiting cron)", async () => {
  stubFetch({ snapshotAge: 3600 });
  const { store, deps } = harness({ last_dispatch_at: nowSec - 120, last_age: 900 });
  await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, deps);
  assert.equal(store.value.checked_at, nowSec, "冷却期也要更新心跳时间");
  assert.equal(store.value.last_check, "cooling");
  assert.equal(store.value.cooling_left, 480);
  assert.equal(store.value.last_dispatch_at, nowSec - 120, "心跳不能覆盖上次触发时间");
});

test("snapshot unreachable still dispatches (data would otherwise stay stale)", async () => {
  stubFetch({ snapshotFails: true });
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test" }, NOW, harness().deps);
  assert.equal(result.dispatched, true);
  assert.equal(result.age, null);
});

test("failed dispatch is reported and does not start the cooldown", async () => {
  stubFetch({ snapshotAge: 3600, dispatchStatus: 403 });
  const { store, deps } = harness();
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_bad" }, NOW, deps);

  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "HTTP 403");
  assert.equal(result.status, 403);
  assert.equal(store.value.last_dispatch_at, null, "失败不该记成已触发");

  // 下一次仍然会重试
  stubFetch({ snapshotAge: 3600 });
  const retry = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_bad" }, NOW + 300_000, deps);
  assert.equal(retry.dispatched, true);
});

test("without a token nothing is dispatched and nothing throws", async () => {
  const calls = stubFetch({ snapshotAge: 3600 });
  const result = await maybeDispatch({}, NOW, harness().deps);
  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "missing-token");
  assert.equal(calls.length, 0);
});

// ---- /v1/players 与 /v1/cron：原有行为不能被定时器改动带坏 ----

function stubEdge({ counts = 42 } = {}) {
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(key) { return store.get(key.url || String(key)) || null; },
      async put(key, value) { store.set(key.url || String(key), value); },
    },
  };
  globalThis.fetch = async (input) => {
    const address = String(input).split("/source/")[1];
    const [ip, port] = address.split(":");
    return Response.json({
      status: "online", address: ip, port: Number(port), game_name: "garrysmod",
      players: { online: counts, max: 70, bots: 0 },
    });
  };
  return store;
}

const request = (path, origin = "https://s0yor1n.cv") =>
  new Request("https://players.s0yor1n.cv" + path, { headers: origin ? { Origin: origin } : {} });

// ---- 定时器状态：KV 优先（跨 colo 可见），没绑定才退回 Cache API ----

function kvStub(initial = null) {
  const box = { value: initial, puts: 0 };
  return {
    box,
    ns: {
      async get(key, type) {
        assert.equal(key, "cron-state");
        assert.equal(type, "json");
        return box.value;
      },
      async put(key, value, opts) {
        assert.equal(key, "cron-state");
        box.puts += 1;
        box.value = JSON.parse(value);
        assert.ok(opts?.expirationTtl > 0, "KV 状态应带过期时间");
      },
    },
  };
}

test("cron state lives in KV so /v1/cron can read it from any colo", async () => {
  stubFetch({ snapshotAge: 60 });
  const { box, ns } = kvStub(null);
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test", CRON_STATE: ns }, NOW);
  assert.equal(result.reason, "fresh");
  assert.equal(box.puts, 1);
  assert.equal(box.value.last_age, 60);
});

test("KV cooldown survives a fresh isolate (that was the bug)", async () => {
  const calls = stubFetch({ snapshotAge: 3600 });
  const { ns } = kvStub({ last_dispatch_at: nowSec - 120, last_age: 900 });
  const result = await maybeDispatch({ PAGES_DISPATCH_TOKEN: "github_pat_test", CRON_STATE: ns }, NOW);
  assert.equal(result.reason, "cooling", "KV 里刚触发过就该冷却，不能几分钟内重复排队");
  assert.equal(result.dispatched, false);
  assert.equal(dispatches(calls).length, 0);
});

test("/v1/players still answers the shape the page validates", async () => {
  stubEdge({ counts: 42 });
  const { default: worker } = await import("../tools/population/worker.mjs");
  const res = await worker.fetch(request("/v1/players"), {}, { waitUntil() {} });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.source, "rxsend-a2s");
  assert.equal(data.generated_at, Math.floor(Date.now() / 1000));
  assert.equal(Object.keys(data.servers).length, addresses.length);
  assert.equal(data.servers["202.189.10.95:27852"].players, 42);
  for (const nin of ["43.249.195.159:30303", "43.249.195.159:50304", "202.189.10.44:20202", "202.189.10.44:10101"]) {
    assert.ok(addresses.includes(nin) && data.servers[nin], "网页人数接口应包含 n!n 服 " + nin);
  }
});

test("/v1/players keeps the origin lock", async () => {
  stubEdge();
  const { default: worker } = await import("../tools/population/worker.mjs");
  const res = await worker.fetch(request("/v1/players", "https://evil.example"), {}, { waitUntil() {} });
  assert.equal(res.status, 403);
});

test("/v1/cron reports the last tick without leaking the token", async () => {
  stubEdge();
  const { default: worker } = await import("../tools/population/worker.mjs");
  const res = await worker.fetch(request("/v1/cron"), { PAGES_DISPATCH_TOKEN: "github_pat_secret-value" }, { waitUntil() {} });
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.configured, true);
  assert.equal(JSON.stringify(data).includes("github_pat_secret-value"), false);
  const denied = await worker.fetch(request("/v1/cron", "https://evil.example"), {}, {});
  assert.equal(denied.status, 403);
});

test("the former CLI binding and non-fine-grained credentials cannot dispatch", async () => {
  const calls = stubFetch({ snapshotAge: 3600 });
  for (const env of [{ GITHUB_TOKEN: "github_pat_test" }, { PAGES_DISPATCH_TOKEN: "gho_test" }]) {
    const { store, deps } = harness();
    const result = await maybeDispatch(env, NOW, deps);
    assert.equal(result.reason, "missing-token");
    assert.equal(store.value.last_check, "missing-token");
  }
  assert.equal(calls.length, 0);
});

test("an edge cache hit dates the response without renewing the cached batch", async () => {
  const store = stubEdge();
  const { default: worker } = await import("../tools/population/worker.mjs");
  const ctx = { waitUntil() {} };
  await worker.fetch(request("/v1/players"), {}, ctx);
  const [key] = store.keys();
  const old = Math.floor(Date.now() / 1000) - 25;
  store.set(key, Response.json({ generated_at: old, servers: {} }));
  const response = await worker.fetch(request("/v1/players"), {}, ctx);
  const data = await response.json();
  assert.equal(data.generated_at, old);
  assert.ok(data.server_time - old >= 25);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
