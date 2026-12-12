// 只读取桌面已测得的公开服 RTT，绝不以 HTTP 耗时或快照 RTT 补位。
window.localLatency = (() => {
  let samples = new Map();
  let status = "正在检测桌面版";
  let pending = null;
  let next = 0;
  let validUntil = 0;

  async function read(onChange) {
    const values = new Map();
    let label = "请开桌面端并授权";
    const expired = Date.now() >= validUntil && samples.size > 0;
    try {
      const res = await fetch("http://127.0.0.1:8778/api/latency", {
        cache: "no-store", credentials: "omit", redirect: "error",
        referrerPolicy: "no-referrer", signal: AbortSignal.timeout(samples.size ? 4000 : 15000),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.source !== "neoprobe-a2s" || !data.rtt) throw new Error();
      for (const [key, ms] of Object.entries(data.rtt)) {
        if (Number.isFinite(ms) && ms >= 0) values.set(key, Math.round(ms));
      }
      label = data.paused ? "桌面测速已暂停" : values.size ? "本机测速已连接" : "等待本机测量";
      next = Date.now() + (values.size ? 4000 : 1000);
      validUntil = Date.now() + 10000;
    } catch {
      next = Date.now() + 15000;
    }
    const changed = expired || status !== label || samples.size !== values.size ||
      [...values].some(([key, ms]) => samples.get(key) !== ms);
    samples = values;
    status = label;
    if (changed) onChange();
  }

  return {
    get: address => Date.now() < validUntil ? samples.get(address) ?? null : null,
    get status() { return status; },
    poll(onChange, force = false) {
      if (pending || document.hidden || (!force && Date.now() < next)) return pending;
      pending = read(onChange).finally(() => { pending = null; });
      return pending;
    },
  };
})();
