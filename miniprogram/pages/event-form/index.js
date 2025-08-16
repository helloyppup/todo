// 连接云数据库
const db = wx.cloud.database();

// 一些默认颜色（新建 tag 时轮询使用）
const DEFAULT_TAG_COLORS = ['#3B82F6', '#10B981', '#8B5CF6', '#F59E0B', '#EF4444'];

Page({
  data: {
    // 是否编辑模式：有 id 则为编辑
    isEdit: false,
    id: '',
    // 受控表单对象
    form: {
      title: '',
      tagName: '',     // 现在允许“自由输入”
      weight: 50,
      onShelf: true,
      notes: ''
    },
    // tags 建议列表（只读当前账号可见的数据，规则会限制到本人）
    tags: [],
    tagNames: [],
    tagIndex: 0
  },

  // 页面加载：先读 tags，再看是否编辑模式
  async onLoad(options) {
    await this.loadTags(); // 先加载建议 tags

    if (options && options.id) {
      // 编辑模式
      this.setData({ isEdit: true, id: options.id });
      await this.loadEventDetail(options.id); // 再把该记录拉出来填表单
      wx.setNavigationBarTitle({ title: '编辑事件' });
    } else {
      // 新增模式
      wx.setNavigationBarTitle({ title: '新增事件' });
    }
  },

  // 读取当前账号下的所有 tags（仅“自己”的数据）
  async loadTags() {
    try {
      // ★ 关键：自定义安全规则下，查询必须显式带 _openid:'{openid}'
      const res = await db
        .collection('tags')
        .where({ _openid: '{openid}' })
        .orderBy('order', 'asc')
        .get();

      const tags = res.data || [];
      const tagNames = tags.map(t => t.name);
      this.setData({ tags, tagNames });

      // 如果还没输入 tag，默认给第一个建议
      if (tags.length > 0 && !this.data.form.tagName) {
        this.setData({ 'form.tagName': tags[0].name, tagIndex: 0 });
      }
    } catch (e) {
      console.error('加载 tags 失败：', e);
      wx.showModal({
        title: '没有权限读取标签',
        content: '请确认集合规则为仅创建者可读写，并且查询包含 {_openid:\'{openid}\'}。',
        showCancel: false
      });
    }
  },

  // 读取事件详情（编辑时）：doc(id) → where({_id, _openid}) + limit(1) + get()
  async loadEventDetail(id) {
    try {
      const res = await db
        .collection('events')
        .where({ _id: id, _openid: '{openid}' }) // ★ 同时限定文档ID与创建者
        .limit(1)
        .get();

      const doc = (res.data && res.data[0]) || null; // where 返回数组，取第 1 项
      if (!doc) {
        wx.showToast({ title: '记录不存在或无权限', icon: 'none' });
        return;
      }

      // 填充到表单
      this.setData({
        form: {
          title: doc.title || '',
          tagName: doc.tagName || '',
          weight: doc.weight || 50,
          onShelf: doc.onShelf !== false,
          notes: doc.notes || ''
        }
      });
    } catch (e) {
      console.error('加载事件详情失败：', e);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  // 监听“自由输入”——实时把值写入 form.tagName（去除首尾空格）
  onTagInput(e) {
    const v = (e.detail.value || '').trim();
    this.setData({ 'form.tagName': v });
  },

  // 点击建议气泡：把建议项填入输入框
  pickSuggestion(e) {
    const name = e.currentTarget.dataset.name || '';
    this.setData({ 'form.tagName': name });
  },

  // 上架开关
  onToggleShelf(e) {
    this.setData({ 'form.onShelf': !!e.detail.value });
  },

  // 返回上一页
  goBack() {
    wx.navigateBack();
  },

  // 确保“当前账号”下存在该 tag：若不存在就创建
  async ensureTagExists(name) {
    // 1) 规范化：折叠多空格并去首尾空格
    const norm = (name || '').replace(/\s+/g, ' ').trim();

    // 2) 在“你的账号空间”内查重（必须带 _openid 条件）
    const existed = await db.collection('tags')
      .where({ name: norm, _openid: '{openid}' })
      .limit(1)
      .get();

    if (existed.data && existed.data.length > 0) {
      // 已存在：直接返回
      return existed.data[0];
    }

    // 3) 不存在则新增（小程序端 add 会自动写入 _openid，标记创建者）
    const color = DEFAULT_TAG_COLORS[Math.floor(Math.random() * DEFAULT_TAG_COLORS.length)];
    const order = Date.now();

    const addRes = await db.collection('tags').add({
      data: { name: norm, color, order }
    });

    // 返回一个最小对象（带 _id）
    return { _id: addRes._id, name: norm, color, order };
  },

  // 表单提交（新增或更新）
  async onSubmit(e) {
    const values = e.detail.value || {};
    const title = (values.title || '').trim();
    const weight = Number(values.weight || 0);
    const onShelf = !!this.data.form.onShelf;
    const notes = (values.notes || '').trim();
    const tagName = (this.data.form.tagName || '').trim();

    // 基础校验
    if (!title) { wx.showToast({ title: '请填写事件名称', icon: 'none' }); return; }
    if (!tagName) { wx.showToast({ title: '请填写或选择标签', icon: 'none' }); return; }
    if (!Number.isInteger(weight) || weight < 1 || weight > 999) {
      wx.showToast({ title: '权重必须是 1-999 的整数', icon: 'none' });
      return;
    }

    try {
      // ★ 先确保 tag 存在（必要时自动创建，且在“你的账号空间”）
      const tagDoc = await this.ensureTagExists(tagName);

      // 组装要保存的数据（依旧用 tagName；后续我们会迁到 tagId）
      const payload = { title, tagName: tagDoc.name, weight, onShelf, notes };

      if (this.data.isEdit) {
        // 编辑：把 doc(id).update 改为 where({_id, _openid}).update
        const upd = await db.collection('events')
          .where({ _id: this.data.id, _openid: '{openid}' })
          .update({ data: payload });

        if (!upd.stats || upd.stats.updated === 0) {
          // 0 行更新 → 不是你的文档或记录不存在（常见于“控制台创建的数据”）
          wx.showToast({ title: '无权限或记录不存在', icon: 'none' });
          return;
        }
        wx.showToast({ title: '已更新', icon: 'success' });
      } else {
        // 新增：客户端 add() 会自动写入 _openid
        await db.collection('events').add({ data: payload });
        wx.showToast({ title: '已新增', icon: 'success' });
      }

      // 成功后返回列表页
      setTimeout(() => this.goBack(), 300);

    } catch (e2) {
      console.error('保存失败：', e2);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  }
});
