// 部分服务器（如 n!n 服）把实时状态写进了服务器名称，A2S_INFO 的 name 里能看到：
//   "[CN]Neo RXBreach n!n 正式服 #1|剩余04:28|回合2"
//   "[CN]Neo RXBreach n!n 正式服 #3|叙事打击 01:56|回合4"
//   "[CN]Neo RXBreach n!n 正式服 #3|特殊事件进行中|回合4"
// 社区 status.php 不收录这些服，这里按名称里的字段做只读解析，解不出就返回 null。
window.roundName = (() => {
  const MAX_SECONDS = 99 * 60 + 59;

  function parse(name) {
    if (typeof name !== "string" || !name.includes("|")) return null;
    // 第一段是服务器本名；插件追加的状态都在后面的 | 片段里。
    const segments = name.split("|").slice(1).map((s) => s.trim()).filter(Boolean);
    if (!segments.length) return null;

    let remaining = null;
    let round = null;
    let eventLabel = "";
    let statusText = "";

    for (const seg of segments) {
      let m = /^剩余\s*(\d{1,2}):(\d{2})$/.exec(seg);
      if (m) {
        const sec = Number(m[1]) * 60 + Number(m[2]);
        if (Number(m[2]) < 60 && sec <= MAX_SECONDS) remaining = sec;
        continue;
      }
      m = /^回合\s*(\d{1,3})$/.exec(seg);
      if (m) {
        round = Number(m[1]);
        continue;
      }
      // "叙事打击 01:56" 这类带倒计时的事件名
      m = /^([^\d:|]{1,12}?)\s+(\d{1,2}):(\d{2})$/.exec(seg);
      if (m && Number(m[3]) < 60) {
        const sec = Number(m[2]) * 60 + Number(m[3]);
        if (sec <= MAX_SECONDS) {
          eventLabel = m[1].trim();
          remaining = sec;
        }
        continue;
      }
      // "特殊事件进行中" 这类没有倒计时的状态文本
      if (seg.length <= 16 && /进行中$/.test(seg)) statusText = seg;
    }

    if (remaining == null && round == null && !eventLabel && !statusText) return null;

    // 只有"剩余"且归零时不下结论（可能是等玩家/结算），不编造阶段名。
    const phase = eventLabel || statusText || (remaining != null && remaining > 0 ? "回合中" : "");
    return { phase, remaining, round };
  }

  return { parse };
})();
