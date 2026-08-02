const { request } = require("../../utils/api");

Page({
  data: {
    patientName: "",
    gender: "",
    age: "",
    requestReason: "",
    allDepartments: ["眼底病", "青光眼", "角膜病", "白内障", "眼整形", "眼眶病"],
    selectedDepartments: ["眼底病", "青光眼", "眼整形"],
    consultations: [],
    notice: ""
  },

  onShow() {
    this.loadConsultations();
  },

  onInput(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ [key]: e.detail.value });
  },

  onDepartmentChange(e) {
    this.setData({ selectedDepartments: e.detail.value || [] });
  },

  async loadConsultations() {
    try {
      const consultations = await request("/api/consultations");
      this.setData({ consultations });
    } catch (error) {
      this.setData({ notice: error.message || "加载失败" });
    }
  },

  async submit() {
    if (!this.data.gender || !this.data.age || !this.data.requestReason) {
      this.setData({ notice: "请补全性别、年龄、会诊原因" });
      return;
    }
    if (!this.data.selectedDepartments.length) {
      this.setData({ notice: "请至少选择一个科室" });
      return;
    }

    const requiredDepartments = this.data.selectedDepartments.map((department) => ({ department, count: 1 }));
    try {
      await request("/api/consultations", "POST", {
        patientName: this.data.patientName,
        gender: this.data.gender,
        age: Number(this.data.age),
        requestReason: this.data.requestReason,
        requiredDepartments,
        requiredExpertNames: []
      });
      this.setData({
        patientName: "",
        gender: "",
        age: "",
        requestReason: "",
        notice: "提交成功，邀请已发出"
      });
      this.loadConsultations();
    } catch (error) {
      this.setData({ notice: error.message || "提交失败" });
    }
  }
});
