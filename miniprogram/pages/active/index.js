// pages/active/index.js
const db = wx.cloud.database();

let timer = null;

Page({
  data: {
    session: null,
    remainText: ''
  },

  onShow() {
    this.fetchActive();
  },

  onHide() { this.clearTimer(); },
  onUnload() { this.clearTimer(); },

  clearTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  },

  // 读取“本人”的 active 会话并关联事件标题/标签
  async fetchActive() {
    try {
      // 1) 找到本人 active 的 session
      const sRes = await db.collection('sessions')
        .where({ _openid: '{openid}', status: 'active' })
        .limit(1).get();                               // 规则下必须带 _openid :contentReference[oaicite:8]{index=8}

      const s = (sRes.data && sRes.data[0]) || null;
      if (!s) { this.setData({ session: null }); this.clearTimer(); return; }

      // 2) 取事件标题（按文档 ID 查询改造）
      const eRes = await db.collection('events')
        .where({ _id: s.eventId, _openid: '{openid}' }) // 文档 ID + _openid :contentReference[oaicite:9]{index=9}
        .limit(1).get();
      const evt = (eRes.data && eRes.data[0]) || {};

      const session = { ...s, title: evt.title || '（已删除事件）', tagName: evt.tagName || '-' };
      this.setData({ session });

      // 3) 本地倒计时（每秒刷新一次）
      this.clearTimer();
      timer = setInterval(() => {
        const remainMs = Math.max(0, session.endAt - Date.now());
        const sec = Math.floor(remainMs / 1000);
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s2 = sec % 60;
        const text = `${h}小时${m}分${s2}秒`;
        this.setData({ remainText: text });
        if (remainMs <= 0) this.clearTimer();
      }, 1000);
    } catch (e) {
      console.error('读取 active 失败：', e);
      wx.showToast({ title: '读取失败', icon: 'none' });
    }
  },

  // 提前结束：把 status 改为 completed（文档 ID 更新需改 where）
  async endNow() {
    if (!this.data.session) return;
    try {
      const upd = await db.collection('sessions')
        .where({ _id: this.data.session._id, _openid: '{openid}' }) // 文档 ID 查询改造 :contentReference[oaicite:10]{index=10}
        .update({ data: { status: 'completed', completedAt: Date.now() } });

      if (!upd.stats || upd.stats.updated === 0) {
        wx.showToast({ title: '无权限或记录不存在', icon: 'none' });
        return;
      }
      wx.showToast({ title: '已结束', icon: 'success' });
      this.fetchActive(); // 刷新
    } catch (e) {
      console.error('结束失败：', e);
      wx.showToast({ title: '结束失败', icon: 'none' });
    }
  }
});
