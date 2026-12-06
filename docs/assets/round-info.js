// Shared by the desktop and Pages interfaces. Event names follow Neobreach 2.0.0.5.
const ROUND_EVENT_NAMES = new Map(Object.entries({
  bad_security: "摆烂的内部审查",
  bad_warhead: "劣质核弹头",
  caishen_xinchun: "财神到!",
  chaos_nocar: "APC损坏",
  department_support: "战术应对二部",
  department_support_5k: "清扫作业",
  elite_qrt: "精锐小队",
  famine_classd: "饥荒",
  faultline_agreement: "断层线协定",
  friendly_gru: "盟友的请求",
  gifts_of_079: "SCP-079的恩赐",
  glitch_portal: "故障传送门",
  goc_foundation: "支援协商",
  good_security: "资深警长",
  grup_wrong_teleport: "未完全失败的传送",
  hammer_insite: "驻站落锤小队",
  hammer_insite_5k: "驻站落锤小队",
  health_action: "健康行动",
  kindness_of_079: "SCP-079的仁慈",
  light_fog: "小雾来了",
  limit_fixing: "极限维修",
  long_night_5k: "长日将尽，长夜将明",
  mio_arrival: "MIO之神降临",
  more_heavy_weapon: "我们需要重火力武器",
  mtf_new_suit: "新式制服",
  mtf_new_suit_5k: "新式制服",
  nice_meals: "味真族",
  nice_meals_5k: "味真族",
  nothing_happen: "无事发生",
  ntf_out: "直升机坠毁",
  ntf_revolter: "归乡",
  nu7_rescure_train: "救援火车",
  nu7_trainning: "MTF特种训练",
  o5_stupid: "健忘的O5",
  qrt_conscript: "动员兵政策",
  rhd_periphery_warfare: "外围战事",
  road_film: "公路片",
  scarlet_gift: "深红恩泽",
  scp1440: "灾厄洪流",
  scp999_dropped: "SCP-999被丢下啦！",
  security_ron: "严阵以待",
  security_ron_5k: "严阵以待",
  sh_portal_mission: "传送门失踪",
  steroid_planet: "类固醇星球",
  the_flesh: "憎恨之血肉",
  the_fourth_scp: "第四个SCP",
  uiu_foundation: "联邦基金会",
  underwater_photography: "海底摄影",
  weakness_defense: "脆弱的防线",
  woa32: "从前的罪恶 一",
  woa32_5k: "不可直视之物",
  wrong_pos: "错误的坐标",
}));

const ROUND_EVENT_ICONS = new Map();
for (const [icon, ids] of [
  ["⚑", ["bad_security", "department_support", "department_support_5k", "elite_qrt",
    "friendly_gru", "goc_foundation", "good_security", "hammer_insite", "hammer_insite_5k",
    "nu7_trainning", "qrt_conscript", "rhd_periphery_warfare", "security_ron",
    "security_ron_5k", "uiu_foundation", "weakness_defense"]],
  ["⚠", ["bad_warhead", "light_fog", "ntf_out", "scp1440", "wrong_pos"]],
  ["⚙", ["chaos_nocar", "limit_fixing", "more_heavy_weapon", "mtf_new_suit", "mtf_new_suit_5k"]],
  ["✚", ["famine_classd", "health_action", "nice_meals", "nice_meals_5k", "steroid_planet"]],
  ["◉", ["gifts_of_079", "glitch_portal", "grup_wrong_teleport", "kindness_of_079", "mio_arrival",
    "scarlet_gift", "scp999_dropped", "sh_portal_mission", "the_flesh", "the_fourth_scp",
    "woa32", "woa32_5k"]],
  ["✦", ["caishen_xinchun", "long_night_5k", "ntf_revolter", "nu7_rescure_train",
    "road_film", "underwater_photography"]],
  ["−", ["nothing_happen"]],
]) {
  for (const id of ids) ROUND_EVENT_ICONS.set(id, icon);
}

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

function roundEventsHtml(round) {
  const events = round?.current_events;
  if (!Array.isArray(events)) return "未提供战局事件";
  const items = events.map((id) => `<span class="round-event" role="listitem">
    <span class="round-event-icon" aria-hidden="true" data-icon="${ROUND_EVENT_ICONS.get(id) || "◆"}"></span>
    <span>${esc(ROUND_EVENT_NAMES.get(id) || id)}</span>
  </span>`).join("");
  const content = items ? `<span class="round-event-list" role="list">${items}</span>` : "本回合暂无事件";
  return roundFieldHtml(content, round, "战局事件数据已过期");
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
