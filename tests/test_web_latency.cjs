// Run with node --test tests/test_web_latency.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../docs/assets/web-latency.js"), "utf8");
function create() {
  const window = {};
  vm.runInNewContext(source, { window });
  return window.webLatency;
}

test("cannot display a collector RTT without a warm browser request", () => {
  const m = create();
  m.setSnapshot(Date.now() / 1000, [["a", 300], ["b", 305], ["c", 310]]);
  assert.equal(m.observe(1300), true);
  assert.equal(m.get("b"), null);
  assert.equal(m.observe(50), true);
  assert.equal(m.get("b"), null);
  assert.equal(m.observe(50), false);
  assert.deepEqual(["a", "b", "c"].map(x => m.get(x)), [45, 50, 55]);
});

test("only relative differences matter and extreme values do not dominate", () => {
  const m = create();
  m.observe(191);
  m.observe(60);
  m.observe(60);
  for (const base of [25, 250]) {
    m.setSnapshot(Date.now() / 1000, [["a", base], ["b", base+5], ["c", base+10],
      ["d", base-5], ["outlier", 2600], ["missing", null]]);
    assert.equal(m.get("a"), 55);
    assert.equal(m.get("outlier"), 60);
    assert.equal(m.get("missing"), 60);
  }
  m.setSnapshot(Date.now() / 1000, [["a", 20], ["b", 70], ["c", 120]]);
  assert.equal(m.get("a"), 60);
});

test("invalid data, interruption and clock changes never preserve stale readings", () => {
  const m = create();
  const now = Date.now();
  for (const v of [NaN, Infinity, 0, -3, null]) assert.equal(m.observe(v, now), false);
  m.observe(500, now);
  m.observe(55, now+2000);
  m.observe(55, now+4000);
  assert.equal(m.get("a"), 55);
  assert.equal(m.expire(now+49000), true);
  assert.equal(m.get("a"), null);
  assert.equal(m.observe(990, now+49500), true);
  assert.equal(m.get("a"), null);
  m.observe(40, now+50000);
  m.observe(40, now+52000);
  assert.equal(m.ready, true);
  m.expire(now);
  assert.equal(m.ready, false);
});

test("one slow request at startup is never displayed, even after earlier samples expire", () => {
  const m = create();
  const now = Date.now();
  for (const [i, ms] of [180, 900, 58].entries()) {
    assert.equal(m.observe(ms, now + i * 2000), true);
    assert.equal(m.get("a"), null);
  }
  assert.equal(m.observe(61, now + 6000), false);
  assert.equal(m.get("a"), 60);
  m.observe(1700, now + 21000);
  assert.equal(m.get("a"), 60);
  m.expire(now + 50000);
  assert.equal(m.get("a"), null);
});

test("median ignores spikes and stale snapshots lose their adjustments", () => {
  const m = create();
  const now = Date.now();
  m.setSnapshot(now/1000-1790, [["a", 200], ["b", 205], ["c", 210]]);
  for (const v of [1440, 55, 40, 1600, 53, 56]) m.observe(v, now);
  assert.equal(m.get("a"), 50);
  m.expire(now + 11000);
  assert.equal(m.get("a"), 55);
  m.reset();
  assert.equal(m.ready, false);
});
