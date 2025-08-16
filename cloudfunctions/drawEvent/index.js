// 云函数：drawEvent —— 从“当前用户”的在架事件中按权重抽取一个
const cloud = require('wx-server-sdk');

// 用“当前环境”避免连错环境
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV }); // 官方建议写法 :contentReference[oaicite:2]{index=2}

const db = cloud.database();

exports.main = async (event, context) => {
  // 1) 拿到调用者身份（含 OPENID）
  const { OPENID } = cloud.getWXContext(); // 官方：getWXContext 获取 openid :contentReference[oaicite:3]{index=3}

  // 2) 读取“当前账号”的在架事件（安全规则下必须显式带 _openid 条件）
  const { data: events } = await db.collection('events')
    .where({ _openid: OPENID, onShelf: true }) // 仅本人 + 上架
    .get();
  
    console.log('events:', events);

  if (!events || events.length === 0) {
    return { ok: false, code: 'NO_EVENTS', msg: '暂无在架事件' };
  }

  // 3) 计算总权重
  const weights = events.map(e => Number(e.weight) || 0);
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) return { ok: false, code: 'ZERO_TOTAL', msg: '总权重为 0' };

  // 4) 权重随机 —— 前缀和法（简单可靠）
  const r = Math.floor(Math.random() * total) + 1; // [1, total]
  let acc = 0, pick = null;
  for (let i = 0; i < events.length; i++) {
    acc += weights[i];
    if (r <= acc) { pick = events[i]; break; }
  }

  // 5) 写一条抽取记录到 draws（便于统计与审计）
  const probAtDraw = (Number(pick.weight) || 0) / total;
  await db.collection('draws').add({
    data: {
        _openid:OPENID,
      eventId: pick._id,
      // 方便审计：保存当时的概率与总权重
      eventTitle:pick.title || "",
      tagName:pick.tagName || "",
      probAtDraw,
      totalWeightAtDraw: total,
      createdAt: Date.now()
      // 小程序端 add/云函数 add 都不会自动写 _openid，这里可选：手动记 openid
      // _openid: OPENID // 如需隔离，也可存；但我们的集合规则是客户端侧隔离
    }
  });

  // 6) 返回最小必要信息给前端
  return {
    ok: true,
    pick: {
      _id: pick._id,
      title: pick.title,
      tagName: pick.tagName,
      weight: pick.weight
    },
    total
  };
};
