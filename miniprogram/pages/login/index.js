const { request } = require("../../utils/api");

Page({
  data: {
    workId: "",
    password: "",
    subscribeAgreed: false,
    notice: "",
    loginExamples: [],
    labels: { prev: "＜", nav: "登录绑定", login: "工号/手机号登录", workId: "工号或手机号", password: "六位数字密码", agreement: "同意接收会诊消息订阅提醒", button: "登录并绑定微信", admin: "进入会诊门诊信息管理端", examples: "测试账号（点击可自动填充）", account: "账号：", passwordLabel: "密码：", name: "姓名：" }
  },

  onShow() { this.loadLoginExamples(); },
  onWorkIdInput(e) { this.setData({ workId: e.detail.value }); },
  onPasswordInput(e) { this.setData({ password: e.detail.value }); },
  onSubscribeChange(e) { this.setData({ subscribeAgreed: e.detail.value.includes("agree") }); },
  onPrev() {},
  openAdmin() { wx.redirectTo({ url: "/pages/admin/index" }); },

  async loadLoginExamples() {
    try { this.setData({ loginExamples: await request("/api/auth/examples") }); } catch (_error) {}
  },

  useExample(e) {
    this.setData({ workId: e.currentTarget.dataset.workId, password: e.currentTarget.dataset.password });
  },

  async requestSubscription() {
    const templateId = getApp().globalData.subscribeTemplateId;
    if (!templateId || !wx.requestSubscribeMessage) return;
    try { await new Promise((resolve, reject) => wx.requestSubscribeMessage({ tmplIds: [templateId], success: resolve, fail: reject })); }
    catch (error) { console.warn("订阅消息授权未完成", error); }
  },

  async onBind() {
    const { workId, password, subscribeAgreed } = this.data;
    if (!workId || !password) { this.setData({ notice: "请填写工号和密码" }); return; }
    if (!subscribeAgreed) { this.setData({ notice: "请先勾选同意消息订阅提醒" }); return; }
    try {
      const loginRes = await new Promise((resolve, reject) => wx.login({ success: resolve, fail: reject }));
      const bindRes = await request("/api/wx/bind", "POST", { code: loginRes.code, workId, password, subscriptionAgreed: true });
      const app = getApp();
      app.globalData.openid = bindRes.binding.openid;
      app.globalData.user = bindRes.user;
      app.globalData.bindMessage = bindRes.message || "绑定成功";
      await this.requestSubscription();
      await new Promise((resolve) => wx.showModal({ title: "绑定成功", content: bindRes.message || "微信绑定成功，请选择使用端。", showCancel: false, success: resolve }));
      wx.redirectTo({ url: "/pages/role/index" });
    } catch (error) { this.setData({ notice: error.message || "绑定失败" }); }
  }
});
