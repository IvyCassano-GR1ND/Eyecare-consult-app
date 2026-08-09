const { request } = require("../../utils/api");

const departments = ["眼底病", "青光眼", "角膜病", "白内障", "眼整形", "眼眶病"];

function decorateConsultation(item) {
  const target = Math.max(1, Number(item.requestedDoctorCount || (item.requiredDepartments || []).reduce((sum, row) => sum + Number(row.count || 0), 0) || 1));
  const agreed = Number(item.agreedCount || 0);
  const second = item.secondRound || {};
  const sendPlanText = (item.sendPlan || []).map((slot) => {
    const date = new Date(Number(slot.slotAt || 0));
    const time = Number.isNaN(date.getTime()) ? "计划时段" : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    return `${time}${slot.sentAt ? "已发送" : "待发送"}`;
  }).join(" ｜ ") || "07:00 / 12:00 / 19:00";
  return {
    ...item,
    displayCode: item.patientCode || item.patientName || "会诊申请",
    targetCount: target,
    progressPercent: Math.min(100, Math.round((agreed / target) * 100)),
    statusLabel: item.status === "round1_pending_manual" ? "第一轮待人工处理" : item.status === "round2_inviting" ? "第二轮确认中" : item.status === "round2_rejected" ? "第二轮存在拒绝" : item.status === "completed" ? "已完成" : item.archived ? "已归档" : "第一轮邀请中",
    inviteStatusLine: (item.invites || []).map((invite) => `${invite.expertName}：${invite.status === "P" ? "同意" : invite.status === "M" ? "拒绝" : invite.status === "U" ? "已过期" : "未回复"}`).join("；") || "暂无邀请",
    secondInviteStatusLine: (second.invites || []).map((invite) => `${invite.expertName}：${invite.status === "P" ? "同意" : invite.status === "M" ? "拒绝" : invite.status === "U" ? "已过期" : "未回复"}`).join("；") || "暂无",
    secondTarget: Number(second.targetCount || 0),
    secondAgreed: Number(second.agreedCount || 0),
    secondRejected: Number(second.rejectedCount || 0),
    secondPercent: second.targetCount ? Math.min(100, Math.round((Number(second.agreedCount || 0) / Number(second.targetCount)) * 100)) : 0,
    secondMessage: second.message || "待发起第二轮时间地点确认",
    sendPlanText,
    expertNamesText: (item.requiredExpertNames || []).join("、") || "未填写",
    secondTimeText: second.form?.consultationTime || "未填写",
    secondLocationText: second.form?.consultationLocation || "未填写"
  };
}

Page({
  data: {
    gender: "",
    age: "",
    requestReason: "",
    expertInput: "",
    expertMatch: "",
    expertRows: [{ value: "", match: "" }],
    requiredDepartments: [{ department: "眼底病", count: 1 }, { department: "青光眼", count: 1 }, { department: "眼整形", count: 1 }],
    departments,
    counts: [1, 2, 3, 4, 5],
    experts: [],
    consultations: [],
    expandedId: "",
    secondRoundId: "",
    secondExperts: [],
    reapplyId: "",
    consultationTime: "",
    consultationLocation: "",
    notice: "",
    labels: { prev: "＜", nav: "申请发出端", formTitle: "院内会诊申请单", gender: "性别 *", age: "年龄 *", reason: "会诊原因 *", departmentsTitle: "需要的医生数量和科室 *", addDepartment: "新增科室", remove: "移除", expertTitle: "指定专家（可选）", expertPlaceholder: "请输入专家姓名，系统自动匹配科室", matched: "已匹配：", addExpert: "新增专家", submit: "提交会诊申请", submitNext: "提交下一轮申请", listTitle: "会诊单列表", empty: "暂无数据", request: "会诊申请", detail: "详情", second: "填写二轮确认", reapply: "下一轮申请", archive: "归档", unarchive: "取消归档", record: "新增记录", timeTitle: "时间地点确认", time: "会诊时间", location: "会诊地点", submitConfirm: "提交确认单", cancel: "取消", genderLabel: "性别：", ageLabel: "年龄：", agreed: "第一轮同意：", rejected: "拒绝：", recordLabel: "记录：", person: "人", colon: "：", status: "状态：", firstProgress: "第一轮进度", unreplied: "未回复", secondProgress: "第二轮确认", secondStatus: "第二轮状态", application: "第一轮会诊申请单", departmentRequirement: "科室要求", expertLabel: "指定专家", sendPlan: "发送计划", invitationStatus: "第一轮邀请状态", secondInvitationStatus: "第二轮邀请状态", timeLocationDetail: "会诊时间地点", unfilled: "未填写" }
  },

  onShow() {
    this.loadExperts();
    this.loadConsultations();
  },

  onPrev() { wx.redirectTo({ url: "/pages/role/index" }); },
  onNext() {},

  onInput(e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },

  onDepartmentChange(e) {
    const rows = this.data.requiredDepartments.slice();
    rows[Number(e.currentTarget.dataset.index)].department = this.data.departments[Number(e.detail.value)] || this.data.departments[0];
    this.setData({ requiredDepartments: rows });
  },

  onCountChange(e) {
    const rows = this.data.requiredDepartments.slice();
    rows[Number(e.currentTarget.dataset.index)].count = Number(e.detail.value) + 1;
    this.setData({ requiredDepartments: rows });
  },

  addDepartment() { this.setData({ requiredDepartments: this.data.requiredDepartments.concat({ department: departments[0], count: 1 }) }); },

  removeDepartment(e) {
    const rows = this.data.requiredDepartments.filter((_item, index) => index !== Number(e.currentTarget.dataset.index));
    this.setData({ requiredDepartments: rows.length ? rows : [{ department: departments[0], count: 1 }] });
  },

  onExpertInput(e) {
    const expertInput = String(e.detail.value || "").trim();
    const match = this.data.experts.find((expert) => expert.name === expertInput || expert.name.startsWith(expertInput));
    this.setData({ expertInput, expertMatch: match ? `${match.name}（${match.department}）` : "" });
    if (match) this.setData({ requiredDepartments: [{ department: match.department, count: 1 }] });
  },

  onExpertRowInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const rows = this.data.expertRows.slice();
    const value = String(e.detail.value || "").trim();
    const match = this.data.experts.find((expert) => expert.name === value || expert.name.startsWith(value));
    rows[index] = { value, match: match ? `${match.name}（${match.department}）` : "" };
    this.setData({ expertRows: rows });
  },

  addExpertRow() { this.setData({ expertRows: this.data.expertRows.concat({ value: "", match: "" }) }); },

  removeExpertRow(e) {
    const rows = this.data.expertRows.filter((_item, index) => index !== Number(e.currentTarget.dataset.index));
    this.setData({ expertRows: rows.length ? rows : [{ value: "", match: "" }] });
  },

  async loadExperts() {
    try { this.setData({ experts: await request("/api/experts") }); }
    catch (error) { this.setData({ notice: error.message || "专家列表加载失败" }); }
  },

  async loadConsultations() {
    try {
      const workId = getApp().globalData.user?.workId || "";
      const consultations = await request(`/api/consultations?sponsorWorkId=${encodeURIComponent(workId)}`);
      this.setData({ consultations: consultations.map(decorateConsultation) });
    } catch (error) { this.setData({ notice: error.message || "会诊列表加载失败" }); }
  },

  async submit() {
    if (!this.data.gender || !this.data.age || !this.data.requestReason || !this.data.requiredDepartments.length || this.data.requiredDepartments.some((row) => !row.department || !Number(row.count))) {
      this.setData({ notice: "请填写性别、年龄、会诊原因并选择科室" });
      return;
    }
    const confirmed = await new Promise((resolve) => wx.showModal({ title: "提交确认", content: "是否确定提交会诊申请？", success: (result) => resolve(result.confirm) }));
    if (!confirmed) return;
    const app = getApp();
    const body = {
      gender: this.data.gender,
      age: Number(this.data.age),
      requestReason: this.data.requestReason,
      requiredDepartments: this.data.requiredDepartments,
      requiredExpertNames: this.data.expertRows.map((row) => row.value).filter(Boolean),
      sponsorWorkId: app.globalData.user?.workId || "",
      sponsorName: app.globalData.user?.name || ""
    };
    try {
      const path = this.data.reapplyId ? `/api/consultations/${this.data.reapplyId}/reapply-round1` : "/api/consultations";
      await request(path, "POST", body);
      this.setData({ gender: "", age: "", requestReason: "", expertInput: "", expertMatch: "", expertRows: [{ value: "", match: "" }], reapplyId: "", notice: "提交成功，邀请已发出" });
      this.loadConsultations();
      wx.showModal({ title: "提交成功", content: "会诊申请已提交，邀请已发出。", showCancel: false });
    } catch (error) { this.setData({ notice: error.message || "提交失败" }); }
  },

  toggleDetail(e) { const id = e.currentTarget.dataset.id; this.setData({ expandedId: this.data.expandedId === id ? "" : id }); },
  openSecondRound(e) {
    const id = e.currentTarget.dataset.id;
    const consultation = this.data.consultations.find((item) => item.id === id);
    const cycle = Number(consultation?.roundOneCycle || 1);
    const current = (consultation?.invites || []).filter((item) => item.status === "P" && Number(item.cycle || 1) === cycle);
    const previous = cycle > 1 ? (consultation?.secondRound?.invites || []).filter((item) => item.status === "P") : [];
    const experts = [...current, ...previous].filter((item, index, rows) => rows.findIndex((row) => row.expertId === item.expertId) === index);
    this.setData({ secondRoundId: id, secondExperts: experts });
  },
  closeSecondRound() { this.setData({ secondRoundId: "" }); },

  async submitSecondRound(e) {
    const id = e.currentTarget.dataset.id;
    const consultation = this.data.consultations.find((item) => item.id === id);
    const accepted = this.data.secondExperts.map((item) => ({ department: item.department, name: item.expertName }));
    if (!accepted.length || !this.data.consultationTime || !this.data.consultationLocation) { this.setData({ notice: "请填写会诊时间、地点，并确认有同意回执" }); return; }
    try {
      await request(`/api/consultations/${id}/second-round`, "POST", { gender: consultation.gender, age: consultation.age, requestReason: consultation.requestReason, consultationTime: this.data.consultationTime, consultationLocation: this.data.consultationLocation, inviteExperts: accepted });
      this.setData({ secondRoundId: "", consultationTime: "", consultationLocation: "", notice: "时间地点确认单已发出" });
      this.loadConsultations();
    } catch (error) { this.setData({ notice: error.message || "二轮提交失败" }); }
  },

  startReapply(e) {
    const item = this.data.consultations.find((consultation) => consultation.id === e.currentTarget.dataset.id);
    if (!item) return;
    const expertRows = (item.requiredExpertNames || []).map((name) => {
      const expert = this.data.experts.find((candidate) => candidate.name === name || candidate.name.startsWith(name));
      return { value: name, match: expert ? `${expert.name}（${expert.department}）` : "" };
    });
    this.setData({ reapplyId: item.id, gender: item.gender || "", age: item.age || "", requestReason: item.requestReason || "", requiredDepartments: item.requiredDepartments || this.data.requiredDepartments, expertRows: expertRows.length ? expertRows : [{ value: "", match: "" }], notice: "已载入下一轮申请，请修改后提交" });
  },

  async toggleArchive(e) {
    const item = this.data.consultations.find((consultation) => consultation.id === e.currentTarget.dataset.id);
    if (!item) return;
    try { await request(`/api/consultations/${item.id}/archive`, "POST", { archived: !item.archived }); this.setData({ notice: item.archived ? "已取消归档" : "已归档" }); this.loadConsultations(); }
    catch (error) { this.setData({ notice: error.message || "归档失败" }); }
  },

  addRecord(e) {
    wx.showModal({ title: "新增记录", editable: true, placeholderText: "请输入记录内容", success: async (result) => {
      if (!result.confirm || !result.content) return;
      try { await request(`/api/consultations/${e.currentTarget.dataset.id}/record`, "POST", { text: result.content }); this.setData({ notice: "记录已保存" }); this.loadConsultations(); }
      catch (error) { this.setData({ notice: error.message || "记录保存失败" }); }
    } });
  }
});
