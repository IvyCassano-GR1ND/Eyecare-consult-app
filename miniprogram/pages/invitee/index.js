const { request } = require("../../utils/api");

Page({
  data: {
    alerts: [],
    notice: "",
    userName: ""
  },

  timer: null,
  seenInviteIds: new Set(),

  onShow() {
    const app = getApp();
    this.setData({ userName: app.globalData.user?.name || "" });
    this.refreshAlerts(true);
    this.startPolling();
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
  },

  startPolling() {
    this.stopPolling();
    this.timer = setInterval(() => this.refreshAlerts(false), 15000);
  },

  stopPolling() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  async refreshAlerts(initial) {
    const app = getApp();
    const workId = app.globalData.user?.workId;
    if (!workId) return;

    try {
      const result = await request(`/api/invitee/alerts?workId=${encodeURIComponent(workId)}`);
      const alerts = result.alerts || [];
      this.setData({ alerts });

      const currentIds = new Set(alerts.map((item) => item.inviteId));
      if (!initial) {
        const newest = alerts.find((item) => !this.seenInviteIds.has(item.inviteId));
        if (newest) {
          wx.showModal({
            title: "收到新会诊邀请",
            content: `${newest.patientName} · ${newest.department}`,
            showCancel: false
          });
        }
      }
      this.seenInviteIds = currentIds;
    } catch (error) {
      this.setData({ notice: error.message || "加载邀请失败" });
    }
  },

  async respond(e) {
    const { consultId, expertId, stage, status } = e.currentTarget.dataset;
    try {
      await request(`/api/consultations/${consultId}/respond`, "POST", {
        expertId,
        stage,
        status
      });
      this.setData({ notice: status === "P" ? "已同意" : "已拒绝" });
      this.refreshAlerts(false);
    } catch (error) {
      this.setData({ notice: error.message || "提交失败" });
    }
  }
});
