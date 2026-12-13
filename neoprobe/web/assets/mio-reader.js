// The embedded document owns the live session. Only the share ID is polled,
// so edits never require a page reload or a new desktop release.
function createRulesReader() {
  "use strict";
  const byId = id => document.getElementById(id);
  const view = byId("view-rules");
  const frame = byId("rules-frame");
  const rules = byId("mio-rules");
  const announcement = byId("mio-announcement");
  const note = byId("rules-policy");
  const expand = byId("rules-expand");
  const reload = byId("rules-reload");
  const endpoint = "https://s0yor1n.cv/assets/mio-source.json";
  const storageKey = "mio.source.v1";
  const valid = id => typeof id === "string" && /^[a-zA-Z0-9_-]{6,64}$/.test(id);
  let source = rules.dataset.url;
  try {
    const id = localStorage.getItem(storageKey);
    if (valid(id)) source = "https://www.kdocs.cn/l/" + id;
  } catch {}
  let active = rules;
  let visible = false;
  let timer = null;
  let pending = null;
  let reconnect = false;
  let unavailable = false;

  function status() {
    const offline = !navigator.onLine;
    byId("rules-status").textContent = active === note ? "0.7.9.7 公告摘录 · 离线可读"
      : offline ? "已离线 · 无法接收修订"
      : active === announcement ? "0.7.9.7 版本更新公告"
      : unavailable ? "服规地址检查失败 · 沿用已知地址" : "完整服规 · 原文由金山文档同步";
    byId("rules-help").textContent = active === note ? "完整规定以在线服规为准。"
      : offline ? "可切换到美化包提示，恢复联网后会自动重连。"
      : "如出现协作邀请，可关闭提示继续阅读。";
  }

  function show(force = false) {
    const local = active === note;
    for (const button of [rules, announcement, note]) {
      button.setAttribute("aria-pressed", String(active === button));
      button.classList.toggle("go", active === button);
    }
    byId("rules-note").hidden = !local;
    const url = active === rules ? source : announcement.dataset.url;
    frame.hidden = local || (!navigator.onLine && frame.getAttribute("src") !== url);
    reload.disabled = local;
    status();
    if (local || !visible) return;
    if (!navigator.onLine) { reconnect = true; return; }
    if (force || reconnect || frame.getAttribute("src") !== url) {
      frame.title = active === rules ? "MIO 服务器规则原文" : "MIO 0.7.9.7 版本更新公告";
      frame.src = url;
      reconnect = false;
    }
  }

  async function checkSource() {
    if (!visible || document.hidden || !navigator.onLine || pending) return;
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), 8000);
    try {
      const response = await fetch(endpoint, {
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: request.signal
      });
      if (!response.ok) throw new Error("source unavailable");
      const { rules: id } = await response.json();
      if (!valid(id)) throw new Error("invalid share ID");
      unavailable = false;
      const next = "https://www.kdocs.cn/l/" + id;
      if (next !== source) {
        source = next;
        try { localStorage.setItem(storageKey, id); } catch {}
        if (active === rules) show();
      }
    } catch {
      unavailable = true;
    } finally {
      clearTimeout(timeout);
      pending = null;
      status();
    }
  }

  function setExpanded(value) {
    view.classList.toggle("expanded", value);
    expand.setAttribute("aria-pressed", String(value));
    expand.textContent = value ? "收起阅读" : "展开阅读";
  }
  expand.onclick = () => setExpanded(!view.classList.contains("expanded"));
  document.addEventListener("keydown", e => {
    if (visible && e.key === "Escape") setExpanded(false);
  });
  for (const button of [rules, announcement, note]) {
    button.onclick = () => { active = button; show(); };
  }
  reload.onclick = () => { show(true); checkSource(); };
  window.addEventListener("offline", () => { reconnect = true; show(); });
  window.addEventListener("online", () => { if (visible) { show(); checkSource(); } });
  document.addEventListener("visibilitychange", () => {
    if (visible && !document.hidden) { show(); checkSource(); }
  });

  return {
    setVisible(value) {
      if (visible === value) return;
      visible = value;
      clearInterval(timer);
      if (!visible) { setExpanded(false); return; }
      active = rules;
      show();
      checkSource();
      timer = setInterval(checkSource, 5 * 60 * 1000);
    }
  };
}
