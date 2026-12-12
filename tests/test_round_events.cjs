const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const roots = ["neoprobe/web", "docs"].map(dir => path.resolve(__dirname, "..", dir, "assets"));
function shared(file) {
  const [desktop, pages] = roots.map(root => fs.readFileSync(path.join(root, file)));
  assert.deepEqual(desktop, pages, file);
  return desktop;
}
const context = vm.createContext({
  document: { addEventListener() {} },
  esc: s => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
});
vm.runInContext(shared("round-info.js").toString(), context);
const catalog = vm.runInContext("ROUND_EVENTS", context);
const render = (current_events, compact = false, expires = Date.now() / 1000 + 60) =>
  context.roundEventsHtml({ current_events, details_expires_at: expires }, compact);

test("desktop and Pages ship the same 20 icons for 52 event IDs", () => {
  shared("round-info.css");
  assert.equal(catalog.size, 52);
  const icons = new Set();
  for (const [id, { name, icon }] of catalog) {
    assert.match(icon, /^[a-z0-9_]+$/);
    const html = render([id]);
    assert.ok(html.includes('title="' + name + '"'));
    assert.ok(html.includes('src="./assets/round-events/' + icon + '.png"'));
    icons.add(icon);
  }
  assert.equal(icons.size, 20);
  for (const icon of icons) {
    const png = shared("round-events/" + icon + ".png");
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [84, 84]);
  }
});

test("event IDs keep their order, including same-name 5K variants", () => {
  const ids = ["famine_classd", "rhd_periphery_warfare", "glitch_portal", "woa32",
    "hammer_insite", "hammer_insite_5k"];
  for (const compact of [false, true]) {
    const html = render(ids, compact);
    assert.deepEqual([...html.matchAll(/round-events\/(\w+)\.png/g)].map(m => m[1]),
      ["class_d", "ci_at", "dz", "event_icon", "nu7_faction", "nu7_buck"]);
  }
});

test("unknown IDs use a local fallback and cannot supply a filename", () => {
  const html = render(['../other" onerror="bad']);
  assert.ok(html.includes('src="./assets/round-events/event_icon.png"'));
  assert.ok(html.includes("&quot;"));
  assert.ok(!html.includes('onerror="bad'));
});

test("missing, empty and expired events do not leave stale icons", () => {
  assert.equal(render(undefined), "未提供战局事件");
  assert.match(render([]), /本回合暂无事件/);
  assert.equal(render(["woa32"], false, 1), "战局事件数据已过期");
  assert.equal(render(["woa32"], true, 1), "—");
});
