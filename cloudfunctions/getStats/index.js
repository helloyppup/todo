// 云函数：getStats —— 统计“抽取记录”的次数（按 tag 或 event），并返回按天的时序
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();

  // 1) 接收前端参数：range（'7d' | '30d' | '90d'），group（'tag' | 'event'）
  const range = (event && event.range) || '7d';
  const group = (event && event.group) || 'tag';

  // 2) 把 range 转换为开始时间
  const now = Date.now();
  const days = range === '90d' ? 90 : range === '30d' ? 30 : 7;
  const startAt = now - days * 24 * 3600 * 1000;

  // 3) 读取“本人”的 draws（注意带 _openid 条件是最佳实践）
  const { data: draws } = await db.collection('draws')
    .where({
      _openid: OPENID,           // 只看本人的抽取记录
      createdAt: db.command.gte(startAt)
    })
    .get();

  // 4) 计算“分组计数”：按 tagName 或 eventTitle
  const counter = new Map();
  for (const d of draws) {
    const key = group === 'event' ? (d.eventTitle || '(未命名事件)') : (d.tagName || '(未分组标签)');
    counter.set(key, (counter.get(key) || 0) + 1);
  }

  // 5) 计算“按天时序”：把 createdAt 落到“yyyy-mm-dd”的桶里
  const fmtDay = ts => {
    const dt = new Date(ts);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };
  // 先把近 N 天的日期桶初始化为 0
  const seriesMap = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const dayTs = now - i * 24 * 3600 * 1000;
    seriesMap.set(fmtDay(dayTs), 0);
  }
  // 累加
  for (const d of draws) {
    const k = fmtDay(d.createdAt || now);
    if (seriesMap.has(k)) {
      seriesMap.set(k, (seriesMap.get(k) || 0) + 1);
    }
  }

  // 6) 输出排序后的结果
  const byGroup = Array.from(counter.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count); // 按次数降序

  const series = Array.from(seriesMap.entries())
    .map(([day, count]) => ({ day, count })); // 保持初始化时的顺序（从旧到新）

  return {
    ok: true,
    group,     // 'tag' | 'event'
    range,     // '7d' | '30d' | '90d'
    total: draws.length,
    byGroup,   // [{name, count}, ...]
    series     // [{day:'2025-08-10', count:3}, ...]
  };
};
