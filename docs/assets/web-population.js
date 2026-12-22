// Overlay public A2S counts without changing the saved snapshot or desktop data.
window.webPopulation = (() => {
  // A cached batch keeps its original generated_at. Only a response clock can date it.
  function createClock() {
    let anchor = null;
    function now() {
      return anchor === null ? Date.now() / 1000 : anchor + performance.now() / 1000;
    }
    function sync(serverTime) {
      if (!Number.isFinite(serverTime) || serverTime <= 0) return;
      anchor = serverTime - performance.now() / 1000;
    }
    return { now, sync, synced: () => anchor !== null };
  }

  function valid(info) {
    return Number.isInteger(info?.players) && Number.isInteger(info?.max_players) &&
      info.players >= 0 && info.max_players > 0 && info.max_players <= 255 &&
      info.players <= info.max_players;
  }

  function fresh(at, now, ttl) {
    return Number.isFinite(at) && at > 0 && at <= now + 30 && now - at < ttl;
  }

  // Different edge locations may miss a server or return older data after a network change.
  function combine(previous, batch, now = Date.now() / 1000) {
    const servers = {};
    for (const data of [previous, batch]) {
      if (data?.source !== "rxsend-a2s") continue;
      for (const [address, row] of Object.entries(data.servers || {})) {
        if (valid(row) && fresh(row.checked_at, now, 120) &&
            row.checked_at >= (servers[address]?.checked_at || 0)) servers[address] = row;
      }
    }
    return { source: "rxsend-a2s", servers };
  }

  function merge(snapshot, batch, now = Date.now() / 1000) {
    const counts = batch?.source === "rxsend-a2s" ? batch.servers : null;
    return (snapshot?.servers || []).map(row => {
      const live = counts?.[row.address];
      const at = row.checked_at ?? snapshot.generated_at;
      const snapshotOK = row.state === "ok" && valid(row.info) && fresh(at, now, 900);
      if (valid(live) && fresh(live.checked_at, now, 120) && (!snapshotOK || live.checked_at >= at)) {
        // 上游还带回服名与地图；服名里可能带"|剩余MM:SS|回合N"之类的实时状态（见 round-name.js），
        // 所以连同一个 nameAt 一起交给界面，用来给倒计时走秒。
        const info = { ...row.info, players: live.players, max_players: live.max_players };
        if (typeof live.name === "string" && live.name) info.name = live.name;
        if (typeof live.map === "string" && live.map) info.map = live.map;
        return {
          ...row, state: "ok", error: null, info,
          nameAt: live.checked_at,
          populationSource: "live", populationAt: live.checked_at,
        };
      }
      if (snapshotOK) return { ...row, populationSource: "snapshot", populationAt: at, nameAt: at };
      return {
        ...row, state: "unknown", populationSource: "unknown", populationAt: null,
        info: row.info ? { ...row.info, players: null } : null,
        error: row.error || (valid(row.info) ? "人数快照已过期" : "人数暂不可用"),
      };
    });
  }

  function canTrigger(row, queue, now = Date.now() / 1000) {
    // The first clock sync may happen after the user started waiting.
    const started = Number.isFinite(queue.startedTick)
      ? now - (performance.now() - queue.startedTick) / 1000 : queue.started_at;
    return row?.state === "ok" && valid(row.info) && fresh(row.populationAt, now, 120) &&
      row.populationAt <= now && row.populationAt > Math.max(started, queue.lastSample || 0);
  }

  return { createClock, combine, merge, valid, canTrigger };
})();
