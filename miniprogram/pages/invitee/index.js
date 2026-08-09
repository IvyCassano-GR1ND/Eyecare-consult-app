const { request } = require("../../utils/api");

Page({
  data: { pending: [], handled: [], selectedId: "", detail: null, notice: "", userName: "", labels: { prev: "＜", nav: "申请接收端", pendingTitle: "待处理邀请", current: "当前专家：", emptyPending: "暂无待处理邀请", request: "会诊申请", round2: "时间地点确认", pendingStatus: "待处理", reason: "会诊原因：", agree: "同意", reject: "拒绝", handledTitle: "已处理记录", emptyHandled: "暂无记录", result: "处理结果：", code: "患者编号：", gender: "性别：", age: "年龄：", source: "发出会诊科室：", close: "收起详情", detailTitle: "会诊申请单详情" } },
  timer: null,
  seenInviteIds: new Set(),

  onShow() {
    const app = getApp();
    this.setData({ userName: app.globalData.user?.name || "", "labels.manual": "需人工" });
    this.refresh(true);
    this.timer = setInterval(() => this.refresh(false), 15000);
  },

  onPrev() { wx.redirectTo({ url: "/pages/role/index" }); },
  onNext() {},

  onHide() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  },

  onUnload() { this.onHide(); },

  async refresh(initial) {
    const workId = getApp().globalData.user?.workId;
    if (!workId) return;
    try {
      const [pendingResult, historyResult] = await Promise.all([
        request(`/api/invitee/alerts?workId=${encodeURIComponent(workId)}`),
        request(`/api/invitee/history?workId=${encodeURIComponent(workId)}`)
      ]);
      const pending = pendingResult.alerts || [];
      const handled = historyResult.alerts || [];
      this.setData({ pending, handled });
      if (!initial) {
        const newest = pending.find((item) => !this.seenInviteIds.has(item.inviteId));
        if (newest) wx.showModal({ title: "收到新的会诊邀请", content: "请及时处理新的会诊申请", showCancel: false });
      }
      this.seenInviteIds = new Set(pending.map((item) => item.inviteId));
    } catch (error) {
      this.setData({ notice: error.message || "邀请加载失败" });
    }
  },

  selectEntry(e) { this.setData({ selectedId: e.currentTarget.dataset.id }); },

  async openDetail(e) {
    const id = e.currentTarget.dataset.consultationId;
    try { this.setData({ detail: await request(`/api/consultations/${id}`) }); }
    catch (error) { this.setData({ notice: error.message || "详情加载失败" }); }
  },

  closeDetail() { this.setData({ detail: null }); },

  async respond(e) {
    const { consultationId, expertId, stage, status } = e.currentTarget.dataset;
    try {
      await request(`/api/consultations/${consultationId}/respond`, "POST", { expertId, stage, status });
      this.setData({ notice: status === "P" ? "已同意" : "已拒绝", selectedId: "" });
      this.refresh(false);
    } catch (error) {
      this.setData({ notice: error.message || "提交失败" });
    }
  }
});
