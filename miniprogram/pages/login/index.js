const { request } = require("../../utils/api");

Page({
  data: {
    workId: "",
    password: "",
    notice: ""
  },

  onWorkIdInput(e) {
    this.setData({ workId: e.detail.value });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value });
  },

  async onBind() {
    const { workId, password } = this.data;
    if (!workId || !password) {
      this.setData({ notice: "请填写工号和密码" });
      return;
    }

    try {
      const loginRes = await new Promise((resolve, reject) => {
        wx.login({
          success: resolve,
          fail: reject
        });
      });

      const bindRes = await request("/api/wx/bind", "POST", {
        code: loginRes.code,
        workId,
        password
      });

      const app = getApp();
      app.globalData.openid = bindRes.binding.openid;
      app.globalData.user = bindRes.user;

      if (bindRes.user.roleHint === "sponsor") {
        wx.redirectTo({ url: "/pages/sponsor/index" });
      } else {
        wx.redirectTo({ url: "/pages/invitee/index" });
      }
    } catch (error) {
      this.setData({ notice: error.message || "绑定失败" });
    }
  }
});
