const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const window = {};
vm.runInNewContext(read("docs/assets/web-population.js"), { window });
const { valid, combine, merge, canTrigger } = window.webPopulation;
const fish = "202.189.10.95:27852";
const now = 50000;
const info = (players, checked_at = now) => ({ players, max_players: 70, checked_at });
const live = servers => ({ source: "rxsend-a2s", servers });
const snapshot = {
  generated_at: now - 36000,
  servers: [
    { address: fish, state: "ok", info: { ...info(0), name: "大肥鱼测试服" }, players: [] },
    { address: "empty", state: "error", info: null, error: "timeout" },
    { address: "missing", state: "ok", info: info(70) },
  ],
};

test("new counts replace a 10-hour old zero and recover failed rows without fabricating rosters", () => {
  const [row, empty, missing] = merge(snapshot, live({ [fish]: info(69), empty: info(0) }), now);
  assert.equal(row.info.players, 69);
  assert.equal(row.info.name, "大肥鱼测试服");
  assert.equal(row.players.length, 0);
  assert.equal(snapshot.servers[0].info.players, 0);
  assert.equal(empty.info.players, 0);
  assert.equal(empty.state, "ok");
  assert.equal(empty.error, null);
  assert.equal(missing.state, "unknown");
  assert.equal(missing.info.players, null);
  for (const bad of [-1, 71, 0.5, "0", NaN, null]) assert.equal(valid(info(bad)), false);
});

test("per-server recency and expiry control display and queue checks", () => {
  const a = live({ [fish]: info(69), empty: info(0) });
  const b = live({ [fish]: info(52, now - 3) });
  const counts = combine(a, b, now + 1);
  assert.equal(counts.servers.empty.players, 0);
  assert.equal(counts.servers[fish].players, 69);
  const recent = { ...snapshot, generated_at: now - 20 };
  const row = merge(recent, counts, now + 1)[0];
  assert.equal(canTrigger(row, { started_at: now - 1 }, now + 1), true);
  assert.equal(canTrigger(row, { started_at: now }, now + 1), false);
  assert.equal(canTrigger(row, { started_at: now - 1, lastSample: now }, now + 1), false);
  assert.equal(canTrigger(row, { started_at: now - 1 }, now + 120), false);
  assert.equal(merge(recent, counts, now + 120)[0].populationSource, "snapshot");
  assert.equal(merge(recent, counts, now + 880)[0].populationSource, "unknown");
  assert.equal(merge({ ...recent, generated_at: now + 1 }, counts, now + 2)[0].info.players, 0);
  assert.equal(merge(snapshot, live({ [fish]: info(50, now + 60) }), now)[0].state, "unknown");
});

test("only the public catalog can be queried and one bad response does not zero other rows", async t => {
  const { addresses, collect, default: worker } = await import("../tools/population/worker.mjs");
  const catalog = [...read("neoprobe/public_servers.py").matchAll(/"address":\s*"([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...addresses].sort(), catalog.sort());
  const url = "https://players.s0yor1n.cv/v1/players";
  assert.equal((await worker.fetch(new Request(url + "?ip=x"))).status, 404);
  assert.equal((await worker.fetch(new Request(url, { method: "POST" }))).status, 405);
  assert.equal((await worker.fetch(new Request(url, { headers: { Origin: "https://example.com" } }))).status, 403);
  t.mock.method(globalThis, "fetch", async url => {
    const key = url.split("/").pop();
    assert.ok(addresses.includes(key));
    if (key === addresses[0]) throw new Error("timeout");
    const [address, port] = key.split(":");
    return Response.json({
      address, port: key === addresses[1] ? 0 : Number(port),
      status: key === addresses[2] ? "offline" : "online", game_name: "garrysmod",
      players: { online: key === fish ? 70 : 0, max: 70 },
    });
  });
  const at = Math.floor(Date.now() / 1000);
  const data = await collect(live({ [addresses[0]]: info(5, at - 25), [addresses[1]]: info(1, at - 121) }));
  assert.equal(data.fresh, addresses.length - 3);
  assert.equal(data.servers[fish].players, 70);
  assert.equal(data.servers[addresses[0]].players, 5);
  assert.equal(data.servers[addresses[1]], undefined);
  assert.equal(data.servers[addresses[2]], undefined);
  assert.equal(data.servers[addresses[3]].players, 0);
});

test("clock skew, cache age and a queue started before synchronization", () => {
  for (const skew of [-60, 60, -300, 300]) {
    let elapsed = 0;
    const context = {
      window: {}, Date: { now: () => (now + skew) * 1000 },
      performance: { now: () => elapsed * 1000 },
    };
    vm.runInNewContext(read("docs/assets/web-population.js"), context);
    const api = context.window.webPopulation;
    const clock = api.createClock();
    const queue = { started_at: clock.now(), startedTick: 0 };
    const cached = live({ [fish]: info(69, now - 28) });
    elapsed = 2;
    clock.sync(now + 2);
    assert.equal(clock.now(), now + 2);
    const [row] = api.merge(snapshot, cached, clock.now());
    assert.equal(row.info.players, 69);
    assert.equal(api.canTrigger(row, queue, clock.now()), false);
    const [newRow] = api.merge(snapshot, live({ [fish]: info(68, now + 1) }), clock.now());
    assert.equal(api.canTrigger(newRow, queue, clock.now()), true);
    assert.equal(api.canTrigger({ ...row, populationAt: now + 3 }, queue, clock.now()), false);
    elapsed = 92;
    assert.equal(api.merge(snapshot, cached, clock.now())[0].state, "unknown");
  }
});

test("live name and map ride along so the round column can read the server name", () => {
  const withName = { ...info(9, now), name: "[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2", map: "rx_site19_cn_beta_final_nin_v3" };
  const [row] = merge({
    generated_at: now - 60,
    servers: [{ address: fish, state: "ok", info: { ...info(0), name: "[CN]old name", map: "old_map" }, players: [] }],
  }, live({ [fish]: withName }), now);
  assert.equal(row.info.players, 9);
  assert.equal(row.info.name, withName.name);
  assert.equal(row.info.map, withName.map);
  assert.equal(row.nameAt, now);

  // 快照路径也带 nameAt，取值于快照采集时间
  const [snapRow] = merge({ generated_at: now - 60, servers: [{ address: fish, state: "ok", info: { ...info(30), name: "x" }, players: [] }] },
    live({}), now);
  assert.equal(snapRow.populationSource, "snapshot");
  assert.equal(snapRow.nameAt, snapRow.checked_at ?? snapRow.populationAt ?? snapRow.nameAt);
  assert.equal(snapRow.nameAt, now - 60);

  // 上游不带 name/map 时不影响原有字段
  const [plain] = merge({
    generated_at: now - 60,
    servers: [{ address: fish, state: "ok", info: { ...info(30), name: "keep me" }, players: [] }],
  }, live({ [fish]: info(31, now) }), now);
  assert.equal(plain.info.name, "keep me");
});
