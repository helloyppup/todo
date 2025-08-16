// 云函数：getUsageStats —— 按“实际计时时长”统计（支持提前结束），并生成按天时序
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

/**
 * 把 [st, ed) 区间（毫秒）按“自然日”切分，返回 Map<yyyy-mm-dd, ms>
 */
function splitByDay(stMs, edMs) {
  const map = new Map();
  let cur = stMs;
  while (cur < edMs) {
    const d = new Date(cur);
    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const endOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const segEnd = Math.min(endOfDay, edMs);
    const delta = segEnd - cur;
    map.set(dayKey, (map.get(dayKey) || 0) + delta);
    cur = segEnd;
  }
  return map;
}

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();

  // 1) 参数：range=7d/30d/90d，group='tag' or 'event'
  const range = (event && event.range) || '7d';
  const group = (event && event.group) || 'tag';
  const now = Date.now();
  const days = range === '90d' ? 90 : range === '30d' ? 30 : 7;
  const winStart = now - days * 24 * 3600 * 1000;
  const winEnd = now;

  // 2) 拉取“本人”的会话，筛选和窗口有交集的
  // 条件：startAt <= winEnd AND endAt >= winStart
  const { data: sessions } = await db.collection('sessions')
    .where({
      _openid: OPENID,
      startAt: _.lte(winEnd),
      endAt: _.gte(winStart)
    }).get();

  if (!sessions || sessions.length === 0) {
    // 输出空结构（给前端一个稳定结构）
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now - i * 24 * 3600 * 1000);
      const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      series.push({ day: key, ms: 0, min: 0 });
    }
    return { ok: true, range, group, totalMs: 0, byGroup: [], series };
  }

  // 3) 对于没有冗余 eventTitle/tagName 的老会话，回查 events 补齐
  const needIds = [];
  for (const s of sessions) {
    if (!s.eventTitle || !s.tagName) needIds.push(s.eventId);
  }
  let eventMap = {};
  if (needIds.length > 0) {
    const { data: evts } = await db.collection('events')
      .where({ _id: _.in(Array.from(new Set(needIds))), _openid: OPENID })
      .get();
    eventMap = evts.reduce((acc, e) => (acc[e._id] = e, acc), {});
  }

  // 4) 汇总：按维度累计毫秒，并按天切分累计
  const groupMap = new Map(); // name -> ms
  const dayMap = new Map();   // yyyy-mm-dd -> ms（窗口内每一天）
  // 初始化 dayMap 0 值，保证时序完整
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * 24 * 3600 * 1000);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    dayMap.set(key, 0);
  }

  let totalMs = 0;

  for (const s of sessions) {
    // 计算该会话在窗口内的“有效时段” [effStart, effEnd)
    const effStart = Math.max(s.startAt, winStart);
    // 如果提前结束，优先用 completedAt；否则用 endAt；再与窗口上界比较
    const rawEnd = (s.status === 'completed' && s.completedAt) ? s.completedAt : s.endAt;
    const effEnd = Math.min(rawEnd, winEnd);
    if (!(effEnd > effStart)) continue; // 无交集

    const ms = effEnd - effStart;
    totalMs += ms;

    // 维度名称：用冗余字段；若缺失，用 eventMap 补齐；再兜底
    const evt = eventMap[s.eventId] || {};
    const name = (group === 'event')
      ? (s.eventTitle || evt.title || '(未命名事件)')
      : (s.tagName || evt.tagName || '(未分组标签)');

    groupMap.set(name, (groupMap.get(name) || 0) + ms);

    // 切分到按天时序
    const segs = splitByDay(effStart, effEnd); // Map<day, ms>
    for (const [day, segMs] of segs.entries()) {
      if (dayMap.has(day)) dayMap.set(day, (dayMap.get(day) || 0) + segMs);
    }
  }

  // 5) 输出：byGroup（按 ms 降序），series（天序从旧到新），同时带上分钟
  const byGroup = Array.from(groupMap.entries())
    .map(([name, ms]) => ({ name, ms, min: Math.round(ms / 60000) }))
    .sort((a, b) => b.ms - a.ms);

  const series = Array.from(dayMap.entries())
    .map(([day, ms]) => ({ day, ms, min: Math.round(ms / 60000) }));

  return {
    ok: true,
    range,
    group,
    totalMs,
    totalMin: Math.round(totalMs / 60000),
    byGroup,
    series
  };
};
