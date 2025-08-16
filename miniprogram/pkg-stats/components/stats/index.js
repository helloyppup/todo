// pages/stats/index.js
// ===== 顶部：强力日志，确认这个文件确实被加载 =====
console.log('[stats] 文件已加载：pages/stats/index.js');

import * as echarts from 'echarts/core';

// 2) 引入你实际需要的图表类型
import { BarChart, PieChart } from 'echarts/charts';

// 3) 引入用到的组件（坐标网格、提示框、图例、标题等）
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent
} from 'echarts/components';

// 4) 只用 Canvas 渲染器（小程序里通常不用 SVG 渲染器）
import { CanvasRenderer } from 'echarts/renderers';

// 5) 注册用到的东西（少注册 = 体积更小）
echarts.use([
  BarChart,
  PieChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  CanvasRenderer
]);


// 2) 云数据库（用于读 tags 颜色）
const db = wx.cloud.database();

// 3) 兜底颜色（当标签没配置颜色时使用，且稳定）
const FALLBACK_COLORS = ['#3B82F6','#10B981','#8B5CF6','#F59E0B','#EF4444','#06B6D4','#F43F5E','#84CC16','#A855F7','#FFA500'];

/** 名称 → 稳定兜底色（用简单哈希避免来回抖色） */
function pickStableColor(name, idx) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const base = h % FALLBACK_COLORS.length;
  return FALLBACK_COLORS[(base + (idx % FALLBACK_COLORS.length)) % FALLBACK_COLORS.length];
}

Page({
  data: {
      echarts,
    // 选择器
    rangeOptions: ['近7天', '近30天', '近90天'],
    groupOptions: ['按标签', '按事件'],
    rangeIndex: 0,                  // 默认近7天
    groupIndex: 0,                  // 默认按标签

    // 统计数据
    totalMin: 0,
    byGroup: [],
    series: [],
    groupText: '按标签',

    // 标签名 -> 颜色 映射
    tagColorMap: {},
    tagColorCount: 0,               // 仅用于调试显示

    // 用 onInit 初始化图表，避免“node 为空”
    barEc: {
      onInit: function (canvas, width, height, dpr) {
        const chart = echarts.init(canvas, null, { width, height, devicePixelRatio: dpr });
        canvas.setChart(chart);
        chart.setOption({
          grid: { left: 40, right: 20, top: 30, bottom: 60 },
          xAxis: { type: 'category', data: [] },
          yAxis: { type: 'value', name: '分钟' },
          series: [{ type: 'bar', data: [] }]
        });
        const pages = getCurrentPages(); const page = pages[pages.length - 1];
        page.barChart = chart;
        return chart;
      }
    },
    pieEc: {
      onInit: function (canvas, width, height, dpr) {
        const chart = echarts.init(canvas, null, { width, height, devicePixelRatio: dpr });
        canvas.setChart(chart);
        chart.setOption({
          series: [{ type: 'pie', radius: ['30%','70%'], data: [] }]
        });
        const pages = getCurrentPages(); const page = pages[pages.length - 1];
        page.pieChart = chart;
        return chart;
      }
    }
  },
  onLoad(options) {
    // 可选：用传参初始化筛选
    const rangeIndex = options?.range === '90d' ? 2 : options?.range === '30d' ? 1 : 0;
    const groupIndex = options?.group === 'event' ? 1 : 0;
    this.setData({ rangeIndex, groupIndex });
  },
  /** 页面显示：先读颜色映射，再拉统计（一定 await） */
  async onShow() {
    console.log('[stats] onShow');
    await this.loadTagColors();     // 第一次读取颜色
    await this.loadStats();         // 然后拉统计并画图
  },

  /** 把选择索引转为接口参数 */
  getParams() {
    const range = this.data.rangeIndex === 2 ? '90d'
                 : this.data.rangeIndex === 1 ? '30d' : '7d';
    const group = this.data.groupIndex === 1 ? 'event' : 'tag';
    return { range, group };
  },

  /** 读取当前账号的 tag 颜色映射（规则下必须带 _openid） */
  async loadTagColors() {
    try {
      console.log('[stats] loadTagColors 开始');
      const res = await db.collection('tags')
        .where({ _openid: '{openid}' })       // ★ 必带，避免被安全规则拒绝
        .get();

      const map = {};
      (res.data || []).forEach(t => {
        const name = (t.name || '').trim();   // 名称规范化：去前后空格
        if (!name) return;
        map[name] = (t.color || '').trim();   // 可能为空串，后面有兜底
      });

      const count = Object.keys(map).length;
      console.log('[stats] tagColorMap =', map, '（数量', count, '）');
      this.setData({ tagColorMap: map, tagColorCount: count });

      if (count === 0) {
        wx.showToast({ title: '未读到标签颜色（可能还没创建标签）', icon: 'none' });
      }
    } catch (e) {
      console.error('[stats] 读取 tag 颜色失败：', e);
      this.setData({ tagColorMap: {}, tagColorCount: 0 });
      wx.showToast({ title: '读取标签颜色失败', icon: 'none' });
    }
  },

  /** 选择范围/维度后刷新 */
  onPickRange(e) { this.setData({ rangeIndex: Number(e.detail.value) }, () => this.loadStats()); },
  onPickGroup(e) { this.setData({ groupIndex: Number(e.detail.value) }, () => this.loadStats()); },

  /** 拉统计并渲染图表（若颜色映射为空，这里再补读一次） */
  async loadStats() {
    const { range, group } = this.getParams();
    console.log('[stats] loadStats 开始，range =', range, ', group =', group);

    // 双保险：若没颜色映射，再读一次
    if (!this.data.tagColorMap || Object.keys(this.data.tagColorMap).length === 0) {
      console.log('[stats] tagColorMap 为空，二次尝试读取...');
      await this.loadTagColors();
    }

    try {
      wx.showNavigationBarLoading();
      const res = await wx.cloud.callFunction({
        name: 'getUsageStats',
        data: { range, group }
      });
      wx.hideNavigationBarLoading();

      const r = res.result || {};
      console.log('[stats] getUsageStats 返回：', r);

      if (!r.ok) {
        wx.showToast({ title: '统计失败', icon: 'none' });
        return;
      }

      // 更新页面数据
      this.setData({
        totalMin: r.totalMin || 0,
        byGroup: r.byGroup || [],
        series: r.series || [],
        groupText: group === 'event' ? '按事件' : '按标签'
      });

      // ===== 柱状图（按天） =====
      if (this.barChart) {
        const xData = (r.series || []).map(it => it.day);
        const yData = (r.series || []).map(it => it.min);
        this.barChart.setOption({
          tooltip: { trigger: 'axis' },
          grid: { left: 40, right: 20, top: 30, bottom: 60 },
          xAxis: { type: 'category', data: xData, axisLabel: { rotate: 40 } },
          yAxis: { type: 'value', name: '分钟' },
          series: [{ type: 'bar', barMaxWidth: 24, data: yData }]
        }, true);
      }

      // ===== 饼图（按标签/事件） =====
      if (this.pieChart) {
        const isTagMode = (group === 'tag');
        const byGroup = r.byGroup || [];
        const colorMap = this.data.tagColorMap || {};
        const norm = s => (s || '').trim() || (isTagMode ? '(未分组标签)' : '(未命名事件)');

        // 为每个扇区指定颜色（按标签时用 tag 色，否则默认）
        const pieData = byGroup.map((it, idx) => {
          const name = norm(it.name);
          let color = null;
          if (isTagMode) {
            color = colorMap[name] || null;
            if (!color) color = pickStableColor(name, idx); // 兜底稳定色
          }
          const item = { name, value: it.min };
          if (isTagMode) item.itemStyle = { color };
          return item;
        });

        // 全局 palette（双保险，确保顺序色与 item 一致）
        const palette = isTagMode
          ? pieData.map(d => d.itemStyle?.color || pickStableColor(d.name, 0))
          : undefined;

        console.log('[stats] pieData =', pieData, 'palette =', palette, 'tagColorMap =', colorMap);

        this.pieChart.setOption({
          ...(palette ? { color: palette } : {}),
          tooltip: {
            trigger: 'item',
            formatter: p => `${p.name}<br/>${p.value} 分钟（${(p.percent || 0).toFixed(1)}%）`
          },
          series: [{
            type: 'pie',
            radius: ['30%', '70%'],
            itemStyle: { borderRadius: 6, borderColor: '#fff', borderWidth: 2 },
            label: { show: false },
            labelLine: { show: false },
            data: pieData.length ? pieData : [{ name: '暂无', value: 1, itemStyle: { color: '#E5E7EB' } }]
          }]
        }, true);
      }

    } catch (e) {
      wx.hideNavigationBarLoading();
      console.error('[stats] getUsageStats 调用失败：', e);
      wx.showToast({ title: '统计失败', icon: 'none' });
    }
  }
});
