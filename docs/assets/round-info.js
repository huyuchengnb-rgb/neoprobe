// Neobreach 2.0.0.5 event ID -> display name and bundled icon. Variants may share a name.
const ROUND_EVENTS = new Map([
  ["bad_security", { name: "摆烂的内部审查", icon: "mtf" }],
  ["bad_warhead", { name: "劣质核弹头", icon: "event_icon" }],
  ["caishen_xinchun", { name: "财神到!", icon: "event_icon" }],
  ["chaos_nocar", { name: "APC损坏", icon: "chaos" }],
  ["department_support", { name: "战术应对二部", icon: "mtf" }],
  ["department_support_5k", { name: "清扫作业", icon: "mtf" }],
  ["elite_qrt", { name: "精锐小队", icon: "obr" }],
  ["famine_classd", { name: "饥荒", icon: "class_d" }],
  ["faultline_agreement", { name: "断层线协定", icon: "fbi" }],
  ["friendly_gru", { name: "盟友的请求", icon: "p_department" }],
  ["gifts_of_079", { name: "SCP-079的恩赐", icon: "event_icon" }],
  ["glitch_portal", { name: "故障传送门", icon: "dz" }],
  ["goc_foundation", { name: "支援协商", icon: "goc" }],
  ["good_security", { name: "资深警长", icon: "mtf" }],
  ["grup_wrong_teleport", { name: "未完全失败的传送", icon: "p_department" }],
  ["hammer_insite", { name: "驻站落锤小队", icon: "nu7_faction" }],
  ["hammer_insite_5k", { name: "驻站落锤小队", icon: "nu7_buck" }],
  ["health_action", { name: "健康行动", icon: "sci" }],
  ["kindness_of_079", { name: "SCP-079的仁慈", icon: "event_icon" }],
  ["light_fog", { name: "小雾来了", icon: "event_icon" }],
  ["limit_fixing", { name: "极限维修", icon: "smnu7_2" }],
  ["long_night_5k", { name: "长日将尽，长夜将明", icon: "alpha9" }],
  ["mio_arrival", { name: "MIO之神降临", icon: "mio_cult" }],
  ["more_heavy_weapon", { name: "我们需要重火力武器", icon: "event_icon" }],
  ["mtf_new_suit", { name: "新式制服", icon: "mtf" }],
  ["mtf_new_suit_5k", { name: "新式制服", icon: "mtf" }],
  ["nice_meals", { name: "味真族", icon: "class_d" }],
  ["nice_meals_5k", { name: "味真族", icon: "class_d" }],
  ["nothing_happen", { name: "无事发生", icon: "event_icon" }],
  ["ntf_out", { name: "直升机坠毁", icon: "ntf" }],
  ["ntf_revolter", { name: "归乡", icon: "ntf" }],
  ["nu7_rescure_train", { name: "救援火车", icon: "nu7_faction" }],
  ["nu7_trainning", { name: "MTF特种训练", icon: "mtf" }],
  ["o5_stupid", { name: "健忘的O5", icon: "event_icon" }],
  ["qrt_conscript", { name: "动员兵政策", icon: "mtf" }],
  ["rhd_periphery_warfare", { name: "外围战事", icon: "ci_at" }],
  ["road_film", { name: "公路片", icon: "event_icon" }],
  ["scarlet_gift", { name: "深红恩泽", icon: "scarlet" }],
  ["scp1440", { name: "灾厄洪流", icon: "nu22" }],
  ["scp999_dropped", { name: "SCP-999被丢下啦！", icon: "mtf" }],
  ["security_ron", { name: "严阵以待", icon: "sb" }],
  ["security_ron_5k", { name: "严阵以待", icon: "sb" }],
  ["sh_portal_mission", { name: "传送门失踪", icon: "dz" }],
  ["steroid_planet", { name: "类固醇星球", icon: "class_d" }],
  ["the_flesh", { name: "憎恨之血肉", icon: "event_icon" }],
  ["the_fourth_scp", { name: "第四个SCP", icon: "event_icon" }],
  ["uiu_foundation", { name: "联邦基金会", icon: "fbi" }],
  ["underwater_photography", { name: "海底摄影", icon: "alpha9" }],
  ["weakness_defense", { name: "脆弱的防线", icon: "chaos" }],
  ["woa32", { name: "从前的罪恶 一", icon: "event_icon" }],
  ["woa32_5k", { name: "不可直视之物", icon: "event_icon" }],
  ["wrong_pos", { name: "错误的坐标", icon: "p_department" }],
]);

// A missing asset must not obscure the event label or leave a broken image.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!img.matches?.("img.round-event-icon")) return;
  if (img.getAttribute("src") === "./assets/round-events/event_icon.png") {
    img.hidden = true;
    img.closest(".round-event")?.classList.add("icon-missing");
    return;
  }
  img.src = "./assets/round-events/event_icon.png";
}, true);

function parseRoundInfo(item, serverTime, ttl, now) {
  const updatedAt = Number(item.updated_at) || 0;
  const age = updatedAt > 0 ? Math.max(0, (serverTime || now) - updatedAt) : ttl;
  let events = null;
  if (Array.isArray(item.current_events)) {
    events = new Set();
    for (const id of item.current_events) {
      if (typeof id !== "string" || !id.length || id.length > 64 || /[^\p{L}\p{Nd}_-]/u.test(id)) continue;
      events.add(id);
      if (events.size === 16) break;
    }
  }
  return {
    mode_name: typeof item.mode_name === "string" ? item.mode_name.trim() : "",
    current_events: events ? Array.from(events) : null,
    details_expires_at: now + Math.max(0, ttl - age),
  };
}

function roundFieldHtml(content, round, expiredText) {
  const expiresAt = Number(round.details_expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000) return esc(expiredText);
  return `<span data-round-expires="${expiresAt}" data-expired-text="${esc(expiredText)}">${content}</span>`;
}

function roundModeText(round) {
  const mode = round?.mode_name;
  return mode && mode.toLowerCase() !== "scp_plus+" ? mode : "—";
}

function roundModeHtml(round) {
  const mode = roundModeText(round);
  return mode === "—" ? mode : roundFieldHtml(esc(mode), round, "—");
}

function roundEventsHtml(round, compact = false) {
  const events = round?.current_events;
  if (!Array.isArray(events)) return compact ? "—" : "未提供战局事件";
  const items = events.map((id) => {
    const entry = ROUND_EVENTS.get(id);
    const label = esc(entry?.name || id);
    // Only bundled filenames can be used in URLs, never server-supplied IDs.
    const icon = entry?.icon || "event_icon";
    return `<span class="round-event" role="listitem" title="${label}">
      <img class="round-event-icon" src="./assets/round-events/${icon}.png" alt="" width="24" height="24" draggable="false">
      <span class="round-event-name">${label}</span>
    </span>`;
  }).join("");
  const content = items ? `<span class="round-event-list" role="list">${items}</span>`
    : compact ? "暂无" : "本回合暂无事件";
  return roundFieldHtml(content, round, compact ? "—" : "战局事件数据已过期");
}

function roundDetailsHtml(gameMode, round) {
  return `<div class="round-box round-info">
    <div><span>游戏模式</span><b>${esc(gameMode)}</b></div>
    <div><span>回合模式</span><b>${roundModeHtml(round)}</b></div>
    <div class="round-events"><span>战局事件</span><b>${roundEventsHtml(round)}</b></div>
  </div>`;
}

function tickRoundInfo(now) {
  document.querySelectorAll("[data-round-expires]").forEach((field) => {
    if (now < Number(field.dataset.roundExpires)) return;
    field.textContent = field.dataset.expiredText;
    field.removeAttribute("data-round-expires");
  });
}
