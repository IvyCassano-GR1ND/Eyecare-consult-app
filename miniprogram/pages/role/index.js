Page({
  data: { notice: "", labels: { prev: "＜", next: "＞", nav: "选择功能端", title: "眼科内部会诊邀请系统", subtitle: "蓝白主色，支持优先级邀约、自动补邀、超时提醒与会诊状态锁定。", choose: "请选择使用端", hint: "登录成功后，请选择进入申请发出端或申请接收端。", sponsor: "申请发出端", invitee: "申请接收端", admin: "会诊门诊信息管理端" } },
  onShow() { const app = getApp(); this.setData({ notice: app.globalData.bindMessage || "请选择进入的功能端" }); app.globalData.bindMessage = ""; },
  onPrev() { wx.redirectTo({ url: "/pages/login/index" }); },
  onNext() {},
  enterSponsor() { wx.redirectTo({ url: "/pages/sponsor/index" }); },
  enterInvitee() { wx.redirectTo({ url: "/pages/invitee/index" }); },
  openAdmin() { wx.redirectTo({ url: "/pages/admin/index" }); }
});
