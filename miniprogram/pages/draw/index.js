// pages/draw/index.js
Page({
    data: {
      loading: false,
      pick: null,
      durationSec: 3600,
      durationMin: 60
    },
    onDurationInput(e) {
        const raw = Number(e.detail.value);
        // 兜底：空字符串或非法输入都回到默认 60 分钟，并做范围限制
        const min = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 60) : 60;
        this.setData({ durationMin: min, durationSec: min * 60 });
      },

    onShow() {
      const d = wx.getStorageSync('defaultDurationSec') || 3600;
      this.setData({ durationSec: d, durationMin: Math.floor(d / 60) });
    },
  
    async onDraw() {
      this.setData({ loading: true, pick: null });
      try {
        const res = await wx.cloud.callFunction({ name: 'drawEvent', data: {} }); // 文档示例用法 :contentReference[oaicite:8]{index=8}
        console.log('drawEvent ->', res); // ✅ 打印看看 pick/_id 是否存在
        const r = res.result || {};
        if (!r.ok) {
          wx.showToast({ title: r.msg || `抽取失败(${r.code || 'NO_CODE'})`, icon: 'none' });
          this.setData({ loading: false });
          return;
        }
        this.setData({ pick: r.pick, loading: false });
      } catch (e) {
        console.error('drawEvent 调用失败：', e);
        wx.showToast({ title: '抽取失败(调用异常)', icon: 'none' });
        this.setData({ loading: false });
      }
    },
  
    async confirmStart() {
      if (!this.data.pick) return;
      try {
        const res = await wx.cloud.callFunction({
          name: 'startSession',
          data: { eventId: this.data.pick._id, durationSec: this.data.durationSec }
        });
        console.log('startSession ->', res); // ✅ 关键：看到 code/msg
        const r = res.result || {};
        if (!r.ok) {
          wx.showToast({ title: r.msg || `开启失败(${r.code || 'NO_CODE'})`, icon: 'none' });
          return;
        }
        wx.showToast({ title: '已开启', icon: 'success' });
        setTimeout(() => wx.switchTab({ url: '/pages/active/index' }), 300);
      } catch (e) {
        console.error('startSession 调用失败：', e);
        wx.showToast({ title: '开启失败(调用异常)', icon: 'none' });
      }
    }
  });