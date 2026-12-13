const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync(require("node:path").join(
  __dirname, "../docs/assets/mio-reader.js"), "utf8");
const url = "https://www.kdocs.cn/l/";
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  const elements = new Map(), events = {}, loads = [], store = new Map();
  const env = { onLine:true, id:"cgGHaGrTnZvj", queries:0 };
  function get(id) {
    if (!elements.has(id)) elements.set(id, {
      dataset:{}, classList:{toggle(){},contains(){return false;}},
      setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];}
    });
    return elements.get(id);
  }
  const frame = get("rules-frame");
  Object.defineProperty(frame, "src", {
    set(v){ loads.push(v); }, get(){ return loads.at(-1); }
  });
  get("mio-rules").dataset.url = url + env.id;
  get("mio-announcement").dataset.url = url + "cdFj0kIcjmUO";
  const win = {addEventListener(k,fn){events[k]=fn;}};
  const context = {
    window:win, document:{...win,getElementById:get}, navigator:env,
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    fetch:async()=>{env.queries++;return {ok:true,json:async()=>({rules:env.id})};},
    setTimeout,clearTimeout,AbortController,
    setInterval(fn,ms){assert.equal(ms,300000);env.check=fn;},clearInterval(){env.check=null;}
  };
  vm.runInNewContext(source,context);
  return {reader:context.createRulesReader(),env,events,loads,get,frame};
}

test("lazy live session survives tab switches and unchanged configuration",async()=>{
  const {reader,env,loads,get}=setup();
  reader.setVisible(false);
  assert.equal(env.queries,0);
  assert.equal(loads.length,0);
  reader.setVisible(true);await tick();
  await env.check();
  reader.setVisible(false);assert.equal(env.check,null);
  reader.setVisible(true);await tick();
  assert.deepEqual(loads,[url+env.id]);
  get("rules-reload").onclick();await tick();
  assert.deepEqual(loads,[url+env.id,url+env.id]);
});

test("a changed share ID takes effect without accepting arbitrary redirects",async()=>{
  const {reader,env,loads,get}=setup();
  reader.setVisible(true);await tick();
  env.id="https://invalid.example/";await env.check();
  assert.equal(loads.length,1);
  assert.match(get("rules-status").textContent,/检查失败/);
  env.id="newRules2026";await env.check();
  assert.equal(loads.at(-1),url+env.id);
  get("mio-announcement").onclick();
  env.id="nextRules2027";await env.check();
  assert.equal(loads.at(-1),url+"cdFj0kIcjmUO");
  get("mio-rules").onclick();
  assert.equal(loads.at(-1),url+env.id);
});

test("offline notice never presents a stale announcement as rules, online reconnects",async()=>{
  const {reader,events,env,loads,get,frame}=setup();
  reader.setVisible(true);await tick();
  get("mio-announcement").onclick();
  env.onLine=false;events.offline();
  get("mio-rules").onclick();
  assert.equal(frame.hidden,true);
  get("rules-policy").onclick();
  assert.equal(get("rules-note").hidden,false);
  env.onLine=true;events.online();await tick();
  assert.equal(loads.length,2);
  get("mio-rules").onclick();
  assert.equal(loads.at(-1),url+env.id);
  assert.equal(frame.hidden,false);
  env.onLine=false;events.offline();env.onLine=true;events.online();await tick();
  assert.equal(loads.length,4);
});
