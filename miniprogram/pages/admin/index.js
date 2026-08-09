const { request } = require("../../utils/api");

Page({
  data: {
    workId: "admin",
    password: "123456",
    loggedIn: false,
    todayTotal: 0,
    departments: [],
    rows: [],
    selectedDepartment: "",
    expandedId: "",
    notice: "",
    labels: { prev: "＜", title: "会诊门诊信息管理端", login: "登录管理端", workId: "工号", password: "密码", loginButton: "登录", total: "今日归档申请单总数", departmentTitle: "按科室查看归档病例", empty: "暂无已归档会诊数据", back: "返回科室列表", request: "会诊申请", gender: "性别：", age: "年龄：", code: "患者编号：", reason: "会诊原因：", departments: "科室要求：", time: "会诊时间：", location: "会诊地点：", participants: "最终参与人员：", unfilled: "未填写", cases: "份归档病例" }
  },

  onPrev() { wx.redirectTo({ url: "/pages/role/index" }); },
  onInput(e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },

  async login() {
    try {
      const result = await request("/api/auth/login", "POST", { workId: this.data.workId, password: this.data.password });
      if (result.user?.workId !== "admin") { this.setData({ notice: "只有管理账号可以进入管理端" }); return; }
      this.setData({ loggedIn: true, notice: "登录成功" });
      this.loadOverview();
    } catch (error) { this.setData({ notice: error.message || "登录失败" }); }
  },

  async loadOverview() {
    try {
      const overview = await request("/api/management/overview");
      this.setData({ todayTotal: overview.todayTotal || 0, departments: overview.departments || [], rows: overview.rows || [] });
    } catch (error) { this.setData({ notice: error.message || "管理数据加载失败" }); }
  },

  selectDepartment(e) {
    const department = e.currentTarget.dataset.department;
    const group = this.data.departments.find((item) => item.department === department);
    this.setData({ selectedDepartment: department, rows: group?.rows || [], expandedId: "" });
  },

  backDepartments() { this.setData({ selectedDepartment: "", rows: [], expandedId: "" }); },
  toggleDetail(e) { const id = e.currentTarget.dataset.id; this.setData({ expandedId: this.data.expandedId === id ? "" : id }); }
});
