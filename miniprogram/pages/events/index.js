// 连接云数据库
const db = wx.cloud.database();

Page({
  data: {
    list: [],
    loading: true,
    totalWeight: 0,
    tagColorMap: {}
  },

  onShow() {
    this.fetchAll();
  },

  // 一次取 tags + events，并计算概率
  async fetchAll() {
    this.setData({ loading: true });
    try {
      // 1) 读取“当前账号”的 tags
      //    关键：加 {_openid:'{openid}'}，向规则引擎证明只读到自己的数据
      const tagRes = await db
        .collection('tags')
        .where({ _openid: '{openid}' })     // ★ 必加
        .orderBy('order', 'asc')             // 有 order 字段的话可以排序
        .get();

      const tagColorMap = {};
      (tagRes.data || []).forEach(t => {
        tagColorMap[t.name] = t.color || '#999999';
      });

      // 2) 读取“当前账号”的在架事件
      //    同样带 _openid，且加 onShelf 条件（更贴合业务）
      const evtRes = await db
        .collection('events')
        .where({ _openid: '{openid}', onShelf: true })  // ★ 必加
        .get();

      const raw = evtRes.data || [];

      // 3) 计算总权重
      const total = raw.reduce((sum, it) => sum + (Number(it.weight) || 0), 0);

      // 4) 计算每条概率并贴 tag 颜色
      const list = raw.map(it => {
        const weight = Number(it.weight) || 0;
        const prob = total > 0 ? (weight / total) : 0;  // 避免除零
        return {
          ...it,
          probPctText: (prob * 100).toFixed(1) + '%',
          tagColor: tagColorMap[it.tagName] || '#999999'
        };
      });

      this.setData({ tagColorMap, list, totalWeight: total, loading: false });
    } catch (e) {
      console.error('加载 tags/events 失败：', e);
      this.setData({ loading: false });
      // 如果还是权限错，给出更明确的提示
      if (String(e?.errMsg || '').toLowerCase().includes('permission denied')) {
        wx.showModal({
          title: '无权限读取',
          content: '请检查：1) 查询条件是否包含 {_openid:\'{openid}\'}；2) 集合规则是否为仅创建者可读写并已保存；3) 这些文档是否由你的小程序端创建（带有 _openid）。',
          showCancel: false
        });
      } else {
        wx.showToast({ title: '加载失败', icon: 'none' });
      }
    }
  },

  goCreate() {
    wx.navigateTo({ url: '/pages/event-form/index' });
  },

  goEdit(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/event-form/index?id=${id}` });
  }
});