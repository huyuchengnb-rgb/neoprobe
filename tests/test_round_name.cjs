// 服名里嵌入的实时状态（n!n 服）：只读解析，不猜语义。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "docs/assets/round-name.js"), "utf8"), { window });
const raw = window.roundName.parse;
// vm 里造出来的对象原型不同，deepEqual 前转成本 realm 的普通对象
const parse = (name) => { const r = raw(name); return r && JSON.parse(JSON.stringify(r)); };

test("剩余 countdown and 回合 come from the real observed name format", () => {
  assert.deepEqual(parse("[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2"),
    { phase: "回合中", remaining: 268, round: 2 });
  // 有的服在 | 前多一个空格
  assert.deepEqual(parse("[CN]Neo RXBreach n!n 正式服 #2 |剩余00:00|回合10"),
    { phase: "", remaining: 0, round: 10 });
});

test("zero countdown does not claim any phase", () => {
  const r = parse("[CN]Neo RXBreach n!n 正式服 #2 |剩余00:00|回合10");
  assert.equal(r.phase, "");
  assert.equal(r.remaining, 0);
});

test("an event with its own countdown keeps its label", () => {
  assert.deepEqual(parse("[CN]Neo RXBreach n!n 正式服 #3|叙事打击 01:56|回合4"),
    { phase: "叙事打击", remaining: 116, round: 4 });
});

test("an event without countdown is a status only", () => {
  assert.deepEqual(parse("[CN]Neo RXBreach n!n 正式服 #3|特殊事件进行中|回合4"),
    { phase: "特殊事件进行中", remaining: null, round: 4 });
});

test("round number alone still parses", () => {
  assert.deepEqual(parse("x|回合7"), { phase: "", remaining: null, round: 7 });
});

test("ordinary servers (QQ group suffix or plain name) yield null", () => {
  assert.equal(parse("[CN]Neo RXBreach mio服①服|Q群:491888598"), null);
  assert.equal(parse("[CN]Neo RXBreach 兑换服"), null);
  assert.equal(parse(""), null);
  assert.equal(parse(null), null);
  assert.equal(parse(undefined), null);
});

test("malformed clock fields are ignored, not shown as bogus countdowns", () => {
  // 秒数越界的倒计时整段丢弃，但同一段里合法的回合号仍保留
  assert.deepEqual(parse("x|剩余12:99|回合1"), { phase: "", remaining: null, round: 1 });
  assert.equal(parse("x|剩余12:99"), null);
  assert.deepEqual(parse("x|剩余99:59|回合999"), { phase: "回合中", remaining: 5999, round: 999 });
  assert.deepEqual(parse("x|剩余00:00"), { phase: "", remaining: 0, round: null });
});
