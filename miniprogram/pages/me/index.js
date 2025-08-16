const db = wx.cloud.database();

Page({
  data: {
    openid: "",
    durationMin: 60
  },

  // 获取 OPENID（云函数名兼容两种：open 或 getOpenId）
  async checkLogin() {
    try {
      let res;
      try {
        res = await wx.cloud.callFunction({ name: 'open' });
      } catch (_) {
        res = await wx.cloud.callFunction({ name: 'getOpenId' });
      }
      console.log('checkLogin ->', res);
      const r = res.result || {};
      const openid = r.OPENID || r.openid || '';
      if (openid) {
        this.setData({ openid });
        wx.showToast({ title: '已获取 OpenID', icon: 'success' });
      } else {
        wx.showToast({ title: '未获取到 OpenID', icon: 'none' });
      }
    } catch (e) {
      console.error('cloud call failed:', e);
      wx.showToast({ title: '调用失败', icon: 'none' });
    }
  },

  // 进页加载账号配置
  async onShow() {
    await this.loadProfile();
  },

  async loadProfile() {
    try {
      const res = await db.collection('profiles')
        .where({ _openid: '{openid}' })
        .limit(1)
        .get();

      if (res.data && res.data.length > 0) {
        const sec = res.data[0].defaultDurationSec || 3600;
        this.profileId = res.data[0]._id;
        this.setData({ durationMin: Math.floor(sec / 60) });
      } else {
        this.profileId = null;
        this.setData({ durationMin: 60 });
      }
    } catch (e) {
      console.error('加载 profile 失败', e);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  // 输入分钟（带兜底）
  onInputMin(e) {
    const raw = Number(e.detail.value);
    const min = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 60) : 60;
    this.setData({ durationMin: min });
  },

  // 保存到云端（跟账号走）
  async saveDefault() {
    const sec = this.data.durationMin * 60;
    try {
      if (this.profileId) {
        const upd = await db.collection('profiles')
          .where({ _id: this.profileId, _openid: '{openid}' })
          .update({ data: { defaultDurationSec: sec } });
        if (!upd.stats || upd.stats.updated === 0) {
          wx.showToast({ title: '无权限或记录不存在', icon: 'none' });
          return;
        }
      } else {
        const addRes = await db.collection('profiles').add({
          data: { defaultDurationSec: sec }
        });
        this.profileId = addRes._id;
      }
      wx.showToast({ title: '已保存', icon: 'success' });
    } catch (e) {
      console.error('保存失败', e);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  }
});