// 云函数：startSession —— 以服务器时间创建一条“进行中”会话
const cloud = require('wx-server-sdk');

// ✅ 使用当前函数所在环境，避免环境不一致
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV }); // 官方建议这么写 :contentReference[oaicite:3]{index=3}

const db = cloud.database();

exports.main = async (event, context) => {
  try {
    const { OPENID } = cloud.getWXContext(); // 可信登录态（取 openid） :contentReference[oaicite:4]{index=4}
    const { eventId, durationSec } = event || {};
    if (!eventId) return { ok: false, code: 'MISSING_EVENT_ID', msg: '缺少事件ID' };

    const dur = Number(durationSec) > 0 ? Number(durationSec) : 3600;

    // 1) 文档ID查询改造：限定 _id + _openid（确认这条事件属于当前用户）
    const { data: checkArr } = await db.collection('events')
      .where({ _id: eventId, _openid: OPENID })   // 规则/最佳实践要求带 openid 条件 :contentReference[oaicite:5]{index=5}
      .limit(1)
      .get();

    if (!checkArr || !checkArr[0]) {
      return {
        ok: false,
        code: 'NO_PERMISSION_OR_NOT_FOUND',
        msg: '这条事件不属于你或不存在（请用前端新建一条再试）'
      };
    }

    // 2) 同一时间仅允许一个 active
    const { data: actives } = await db.collection('sessions')
      .where({ _openid: OPENID, status: 'active' })
      .limit(1).get();

    if (actives && actives[0]) {
      return { ok: false, code: 'ALREADY_ACTIVE', msg: '已有进行中的会话' };
    }
    
    const evt = checkArr[0]; // 就是你查到的事件文档

const startAt = Date.now();
const endAt = startAt + dur * 1000;

const addRes = await db.collection('sessions').add({
  data: {
    _openid: OPENID,              // 显式记录归属
    eventId: evt._id,
    eventTitle: evt.title || '',  // ✅ 冗余保存，方便统计
    tagName: evt.tagName || '',   // ✅ 冗余保存，方便统计
    startAt,
    endAt,
    durationSec: dur,
    status: 'active',
    createdAt: startAt
  }
});

    return { ok: true, id: addRes._id, startAt, endAt, durationSec: dur };
  } catch (err) {
    // 捕获异常，把错误带回前端
    return { ok: false, code: 'EXCEPTION', msg: '云函数异常', detail: String(err && err.message || err) };
  }
};