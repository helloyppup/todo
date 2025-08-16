Page({
    onLoad() {
      const ec = this.getOpenerEventChannel && this.getOpenerEventChannel();
      ec && ec.emit && ec.emit('loaded'); // 通知主包：分包已就绪
    },
    onReady() {
      setTimeout(() => wx.navigateBack(), 0);   // 立刻返回，减少停留
    }
  });