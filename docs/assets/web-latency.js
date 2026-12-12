// 只处理网页已有的请求样本。HTTPS 首包时间含接口处理开销，不能视为 A2S 实测。
window.webLatency = (() => {
  const lifetime = 45000;
  const snapshotLifetime = 30 * 60 * 1000;
  const samples = [];
  const offsets = new Map();
  let lastResponse = null;
  let baseline = null;
  let snapshotAt = null;

  function median(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function reset() {
    lastResponse = null;
    samples.length = 0;
    baseline = null;
  }

  function updateBaseline() {
    // 单次慢请求可能包含排队、重连或接口阻塞。两次结果分歧较大时等第三次复核。
    const values = samples.map(sample => sample.ms);
    if (values.length < 2 || (values.length === 2 && Math.max(...values) > 1.5 * Math.min(...values))) {
      baseline = null;
      return;
    }
    // 偶数样本取较低的中间值，避免把偶发等待时间平均进正常请求。
    values.sort((a, b) => a - b);
    baseline = values[Math.floor((values.length - 1) / 2)];
  }

  function expire(now = Date.now()) {
    const before = baseline;
    const adjusted = offsets.size;
    if (lastResponse !== null && (now < lastResponse || now - lastResponse >= lifetime)) reset();
    if (samples.length && now - samples[0].at >= lifetime) {
      while (samples.length && now - samples[0].at >= lifetime) samples.shift();
      updateBaseline();
    }
    if (snapshotAt !== null && (now < snapshotAt || now - snapshotAt >= snapshotLifetime)) {
      offsets.clear();
      snapshotAt = null;
    }
    return before !== baseline || adjusted !== offsets.size;
  }

  // 首次连接或长时间中断后先预热，返回 true 提示页面稍后再采一次。
  function observe(ms, now = Date.now()) {
    expire(now);
    if (!Number.isFinite(ms) || ms <= 0) return false;
    const cold = lastResponse === null;
    lastResponse = now;
    if (cold) return true;
    samples.push({ at: now, ms });
    if (samples.length > 5) samples.shift();
    updateBaseline();
    return baseline === null;
  }

  // 只保留同批在线服相对中位数的差值。用中位绝对偏差剔除异常点。
  function setSnapshot(generatedAt, entries) {
    offsets.clear();
    snapshotAt = null;
    const stamp = generatedAt * 1000;
    const age = Date.now() - stamp;
    if (!Number.isFinite(stamp) || age < 0 || age >= snapshotLifetime) return;
    const valid = entries.filter(([, ms]) => Number.isFinite(ms) && ms > 0);
    if (valid.length < 3) return;
    const center = median(valid.map(([, ms]) => ms));
    const mad = median(valid.map(([, ms]) => Math.abs(ms - center)));
    for (const [address, ms] of valid) {
      const diff = ms - center;
      if (Math.abs(diff) <= 3 * mad) offsets.set(address, diff);
    }
    snapshotAt = stamp;
  }

  function get(address) {
    if (baseline === null) return null;
    const delta = offsets.get(address) || 0;
    // 采集节点的线路差异不能主导结果。以 5 ms 为粒度显示，避免虚假精度。
    const ms = baseline + (Math.abs(delta) <= baseline / 4 ? delta : 0);
    return Math.max(5, Math.round(ms / 5) * 5);
  }

  return { observe, setSnapshot, get, expire, reset, get ready() { return baseline !== null; } };
})();
