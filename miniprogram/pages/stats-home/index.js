// pages/stats/index.js
// ========================
// 统计 Tab（主包壳页面）
// 仅做：筛选项（范围/维度）状态管理 + 把参数透传给分包组件 <charts-panel/>
// 不做：任何“手动加载分包”的操作（小程序分包按需自动加载；预下载用 app.json 的 preloadRule 配置）
//
// 配套要求（请确保你已按我们之前的指导完成）：
// 1) pages/stats/index.json 里声明异步分包组件（路径以你项目实际为准）
//    {
//      "navigationBarTitleText": "统计",
//      "usingComponents": {
//        "charts-panel": "/pkg-stats/components/charts-panel/index"
//      },
//      "componentPlaceholder": { "charts-panel": "view" } // 分包未就绪时用 <view> 占位
//    }
// 2) pages/stats/index.wxml 中直接写：
//    <view style="padding:24rpx">
//      <!-- 顶部筛选 UI（范围/维度）；见下方事件处理 --> 
//      <picker mode="selector" range="{{rangeOptions}}" value="{{rangeIndex}}" bindchange="onPickRange">
//        <view class="pill">范围：{{rangeOptions[rangeIndex]}}</view>
//      </picker>
//      <picker mode="selector" range="{{groupOptions}}" value="{{groupIndex}}" bindchange="onPickGroup">
//        <view class="pill">维度：{{groupOptions[groupIndex]}}</view>
//      </picker>
//
//      <!-- 真正的图表面板：放在分包组件中；本页只传入 props -->
//      <charts-panel range="{{range}}" group="{{group}}"/>
//    </view>
//
// 3) 统计面板（分包组件）负责：读取数据、渲染 ECharts、按 tag 颜色上色等。
// ========================

Page({
    data: {
      // —— 顶部选择器：展示文案 —— //
      // 可选时间范围（与分包组件约定：'7d' / '30d' / '90d'）
      rangeOptions: ['近7天', '近30天', '近90天'],
      // 聚合维度（与分包组件约定：'tag' / 'event'）
      groupOptions: ['按标签', '按事件'],
  
      // —— 选择器当前索引（用于 UI 展示）—— //
      rangeIndex: 0,   // 默认“近7天”
      groupIndex: 0,   // 默认“按标签”
  
      // —— 实际传给分包组件的参数（props）—— //
      // 分包组件 charts-panel 会根据这两个字段触发统计刷新
      range: '7d',     // 由 rangeIndex 推导：0->'7d', 1->'30d', 2->'90d'
      group: 'tag'     // 由 groupIndex 推导：0->'tag', 1->'event'
    },
  
    // 生命周期：可选初始化（支持通过页面参数预设筛选，例如 '?range=30d&group=event'）
    onLoad(query = {}) {
      // 1) 解析外部传参（若无则使用默认值）
      const rangeFromQuery = this.normalizeRange(query.range);
      const groupFromQuery = this.normalizeGroup(query.group);
  
      // 2) 把“查询参数”映射到索引（用于选择器 UI）
      const rangeIndex = this.rangeToIndex(rangeFromQuery);
      const groupIndex = this.groupToIndex(groupFromQuery);
  
      // 3) 一次性写入（避免触发多次渲染）
      this.setData({
        rangeIndex,
        groupIndex,
        range: rangeFromQuery,
        group: groupFromQuery
      });
    },
  
    // —— 选择器事件：用户切换“范围” —— //
    onPickRange(e) {
      // e.detail.value 是新索引（字符串或数字）
      const idx = Number(e.detail.value || 0);
      // 把索引转成组件需要的枚举值（'7d' | '30d' | '90d'）
      const range = this.indexToRange(idx);
  
      // setData 一次性更新“索引 + 真实值”
      // 分包组件 charts-panel 绑定了 range="{{range}}"，值变化会触发它刷新统计
      this.setData({
        rangeIndex: idx,
        range
      });
    },
  
    // —— 选择器事件：用户切换“维度” —— //
    onPickGroup(e) {
      const idx = Number(e.detail.value || 0);
      const group = this.indexToGroup(idx);
  
      this.setData({
        groupIndex: idx,
        group
      });
    },
  
    // —— 工具：把索引映射为真实枚举 —— //
    indexToRange(idx) {
      // 0 -> '7d', 1 -> '30d', 2 -> '90d'（越界则回退到 '7d'）
      if (idx === 1) return '30d';
      if (idx === 2) return '90d';
      return '7d';
    },
    indexToGroup(idx) {
      // 0 -> 'tag', 1 -> 'event'（越界则回退到 'tag'）
      return idx === 1 ? 'event' : 'tag';
    },
  
    // —— 工具：把真实枚举映射回索引（用于 onLoad 时根据 URL 初始化）—— //
    rangeToIndex(range) {
      return range === '90d' ? 2 : range === '30d' ? 1 : 0;
    },
    groupToIndex(group) {
      return group === 'event' ? 1 : 0;
    },
  
    // —— 工具：规范化外部入参（防止大小写/空值）—— //
    normalizeRange(raw) {
      const v = String(raw || '').trim().toLowerCase();
      if (v === '30d' || v === '90d') return v;
      return '7d';
    },
    normalizeGroup(raw) {
      const v = String(raw || '').trim().toLowerCase();
      if (v === 'event') return 'event';
      return 'tag';
    }
  
    // 注：
    // 1) 不再包含任何“手动加载分包”的代码（例如 wx.loadSubpackage / navigateTo 引导页）。
    // 2) 分包加载由框架在首次渲染 <charts-panel> 时自动完成；若在 app.json 配置了 preloadRule，
    //    进入本页时会自动预下载对应分包，加快首次渲染速度（配置项写在 app.json，而不是代码里）。
  });
  