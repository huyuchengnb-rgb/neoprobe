// Overlay public A2S counts without changing the saved snapshot or desktop data.
window.webPopulation = (() => {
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
        return {
          ...row, state: "ok", error: null,
          info: { ...row.info, players: live.players, max_players: live.max_players },
          populationSource: "live", populationAt: live.checked_at,
        };
      }
      if (snapshotOK) return { ...row, populationSource: "snapshot", populationAt: at };
      return {
        ...row, state: "unknown", populationSource: "unknown", populationAt: null,
        info: row.info ? { ...row.info, players: null } : null,
        error: row.error || (valid(row.info) ? "人数快照已过期" : "人数暂不可用"),
      };
    });
  }

  function canTrigger(row, queue, now = Date.now() / 1000) {
    return row?.state === "ok" && valid(row.info) && fresh(row.populationAt, now, 120) &&
      row.populationAt > Math.max(queue.started_at, queue.lastSample || 0);
  }

  return { combine, merge, valid, canTrigger };
})();
