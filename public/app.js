const state = {
  token: null,
  experts: [],
  consultations: [],
  invitePopupInitialized: false,
  lastSeenInviteIds: new Set(),
  popupTimer: null,
  selectedRole: null,
  uiStep: 'login',
  expandedConsultationId: null,
  currentUser: null,
  loginExamples: [],
  inviteeSelectedEntryId: null,
  inviteeSelectedExpertId: null,
  activeInviteeRecordConsultationId: null,
  activeExpertId: null,
  secondRoundEditorConsultationId: null,
  reapplyConsultationId: null,
  reapplyPatientName: '',
  reportImages: {
    octReport: null,
    ultrasoundReport: null
  }
};

function byId(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDateKey(timestamp) {
  if (!timestamp) return '未知日期';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '未知日期';
  return date.toLocaleDateString('zh-CN');
}

function getInviteStatusLabel(status) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'p') return '同意';
  if (normalized === 'm') return '拒绝';
  if (normalized === 'u') return '未回复';
  if (normalized === 'pending') return '待回复';
  if (normalized === 'cancelled') return '已取消';
  return '待回复';
}

function getStatusMeta(status) {
  const normalized = String(status || '').toLowerCase();
  const map = {
    round1_inviting: { label: '第一轮邀请中', className: 'status-inviting' },
    round1_pending_manual: { label: '第一轮完成，待人工', className: 'status-completed' },
    round1_fallback: { label: '第一轮待人工', className: 'status-fallback' },
    round2_inviting: { label: '时间地点确认中', className: 'status-pending' },
    round2_rejected: { label: '确认存在拒绝，待下轮', className: 'status-rejected' },
    archived: { label: '已归档', className: 'status-completed' },
    completed: { label: '已完成', className: 'status-completed' },
    fallback: { label: '待人工', className: 'status-fallback' },
    inviting: { label: '邀请中', className: 'status-inviting' }
  };
  return map[normalized] || { label: status || '未知', className: 'status-unknown' };
}

function renderStatusBadge(status) {
  const meta = getStatusMeta(status);
  return `<span class="status-badge ${meta.className}">${meta.label}</span>`;
}

function openConfirmModal(message) {
  const modal = byId('confirmModal');
  if (!modal) return Promise.resolve(false);
  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="confirm-card">
      <div class="section-title">操作确认</div>
      <div class="consult-meta">${escapeHtml(message)}</div>
      <div class="confirm-actions">
        <button type="button" class="ghost-btn" data-confirm-cancel="true">取消</button>
        <button type="button" data-confirm-ok="true">确定</button>
      </div>
    </div>
  `;
  return new Promise((resolve) => {
    const onClick = (event) => {
      const ok = event.target.closest('[data-confirm-ok]');
      const cancel = event.target.closest('[data-confirm-cancel]');
      if (!ok && !cancel) return;
      modal.classList.add('hidden');
      modal.innerHTML = '';
      modal.removeEventListener('click', onClick);
      resolve(Boolean(ok));
    };
    modal.addEventListener('click', onClick);
  });
}

function openInfoModal(message) {
  const modal = byId('confirmModal');
  if (!modal) return Promise.resolve();
  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="confirm-card">
      <div class="section-title">提示</div>
      <div class="consult-meta">${escapeHtml(message)}</div>
      <div class="confirm-actions">
        <button type="button" data-info-ok="true">确定</button>
      </div>
    </div>
  `;
  return new Promise((resolve) => {
    const onClick = (event) => {
      const ok = event.target.closest('[data-info-ok]');
      if (!ok) return;
      modal.classList.add('hidden');
      modal.innerHTML = '';
      modal.removeEventListener('click', onClick);
      resolve();
    };
    modal.addEventListener('click', onClick);
  });
}

function openImageModal(src, title) {
  const modal = byId('confirmModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="confirm-card image-modal-card">
      <div class="section-title">${escapeHtml(title || '检查报告原图')}</div>
      <img src="${escapeHtml(src)}" alt="检查报告原图" class="report-original-image" />
      <div class="confirm-actions">
        <button type="button" data-info-ok="true">关闭</button>
      </div>
    </div>
  `;
}

async function lookupLoginName() {
  const workIdInput = byId('workId');
  const nameInput = byId('loginName');
  if (!workIdInput || !nameInput) return;
  const workId = workIdInput.value.trim();
  if (!workId) {
    nameInput.value = '';
    return;
  }
  const response = await fetch(`/api/auth/lookup?workId=${encodeURIComponent(workId)}`);
  if (!response.ok) {
    nameInput.value = '';
    return;
  }
  const data = await response.json();
  nameInput.value = data.user?.name || '';
}

function renderLoginExamples() {
  const container = byId('loginExamples');
  if (!container) return;
  container.innerHTML = (state.loginExamples || []).map((user) => `
    <button type="button" class="example-chip" data-login-example="${escapeHtml(user.workId)}" data-login-password="${escapeHtml(user.password)}" data-login-name="${escapeHtml(user.name)}">${escapeHtml(user.workId)} / ${escapeHtml(user.name)} / ${escapeHtml(user.password)}</button>
  `).join('');
}

async function loadLoginExamples() {
  const response = await fetch('/api/auth/examples');
  const data = await response.json();
  state.loginExamples = data;
  renderLoginExamples();
}

function showNotice(message, isError = false) {
  const notice = byId('loginNotice');
  if (!notice) return;
  notice.textContent = message;
  notice.style.color = isError ? '#b42318' : '#1f4f8b';
}

function updateNav() {
  const navTitle = byId('navTitle');
  const navPrev = byId('navPrev');
  const navNext = byId('navNext');
  if (!navTitle || !navPrev || !navNext) return;
  if (state.uiStep === 'login') {
    navTitle.textContent = '登录页';
    navPrev.disabled = true;
    navNext.disabled = !state.token;
    return;
  }
  if (state.uiStep === 'role') {
    navTitle.textContent = '申请/接收选择页';
    navPrev.disabled = false;
    navNext.disabled = false;
    return;
  }
  navTitle.textContent = state.selectedRole === 'sponsor' ? '申请发出端功能页' : '申请接收端功能页';
  navPrev.disabled = false;
  navNext.disabled = true;
}

function applyRoleLayout() {
  const sponsorWorkbench = byId('sponsorWorkbench');
  const sponsorView = byId('sponsorView');
  const inviteeView = byId('inviteeView');
  if (!sponsorWorkbench || !sponsorView || !inviteeView) return;
  const isSponsor = state.selectedRole === 'sponsor';
  sponsorWorkbench.classList.toggle('hidden', !isSponsor);
  sponsorView.classList.toggle('hidden', !isSponsor);
  inviteeView.classList.toggle('hidden', isSponsor);
}

function setStep(step) {
  state.uiStep = step;
  const loginCard = byId('loginCard');
  const roleSelectCard = byId('roleSelectCard');
  const mainApp = byId('mainApp');
  if (!loginCard || !roleSelectCard || !mainApp) return;
  loginCard.classList.toggle('hidden', step !== 'login');
  roleSelectCard.classList.toggle('hidden', step !== 'role');
  mainApp.classList.toggle('hidden', step !== 'workspace');
  applyRoleLayout();
  updateNav();
}

function navigateStep(direction) {
  if (direction === 'prev') {
    if (state.uiStep === 'workspace') {
      setStep('role');
      return;
    }
    if (state.uiStep === 'role') {
      state.token = null;
      setStep('login');
      showNotice('请重新登录后继续');
    }
    return;
  }
  if (state.uiStep === 'login') {
    if (state.token) setStep('role');
    return;
  }
  if (state.uiStep === 'role') {
    enterRole(state.selectedRole || 'sponsor');
  }
}

async function login() {
  const workId = byId('workId').value;
  const password = byId('password').value;
  if (!/^\d{6}$/.test(password)) {
    showNotice('密码需为六位数字', true);
    return;
  }
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workId, password })
  });
  const data = await response.json();
  if (!data.ok) {
    showNotice(data.message || '登录失败', true);
    return;
  }
  state.token = data.user.workId;
  state.currentUser = data.user;
  setStep('role');
  showNotice('登录成功，请选择进入申请发出端或接收端');
}

function enterRole(role) {
  state.selectedRole = role;
  state.expandedConsultationId = null;
  state.activeExpertId = null;
  state.activeInviteeRecordConsultationId = null;
  setStep('workspace');
  loadExperts();
  loadConsultations();
}

function buildExpertOptions(experts) {
  const datalist = byId('expertOptions');
  if (!datalist) return;
  datalist.innerHTML = experts.map((expert) => `<option value="${escapeHtml(expert.name)} (${escapeHtml(expert.department)})"></option>`).join('');
}

function renderExpertPool(experts) {
  const container = byId('expertList');
  if (!container) return;
  const eligible = experts.filter((expert) => /副主任医师|主任医师/.test(expert.level || ''));
  const grouped = eligible.reduce((acc, expert) => {
    if (!acc[expert.department]) acc[expert.department] = [];
    acc[expert.department].push(expert);
    return acc;
  }, {});
  container.innerHTML = Object.entries(grouped).map(([department, items]) => `
    <div class="expert-group team-group">
      <h3 class="team-title">${escapeHtml(department)}</h3>
      ${items.map((expert) => `
        <div class="expert-doctor-row">
          <button type="button" class="expert-name-btn" data-toggle-expert="${expert.id}">${escapeHtml(expert.name)}</button>
          <div class="expert-popover ${state.activeExpertId === expert.id ? 'show' : ''}">
            <div class="consult-meta">擅长：${escapeHtml(expert.specialty || '')}</div>
            <div class="consult-meta">职称：${escapeHtml(expert.title || '')} · ${escapeHtml(expert.level || '')}</div>
            <div class="consult-meta">出诊：${escapeHtml(expert.schedule || '')}</div>
          </div>
        </div>
      `).join('')}
    </div>
  `).join('');
}

async function loadExperts() {
  const response = await fetch('/api/experts');
  const experts = await response.json();
  state.experts = experts;
  renderExpertPool(experts);
  buildExpertOptions(experts);
  renderDepartmentRows();
}

function renderDepartmentRows() {
  const rowsContainer = byId('departmentRows');
  if (!rowsContainer) return;
  if (!rowsContainer.querySelector('.department-row')) {
    rowsContainer.innerHTML = [1, 2, 3].map(() => `
      <div class="department-row">
        <select name="departmentName[]">
          <option value="眼底病">眼底病</option>
          <option value="青光眼">青光眼</option>
          <option value="角膜病">角膜病</option>
          <option value="白内障">白内障</option>
          <option value="眼整形">眼整形</option>
          <option value="眼眶病">眼眶病</option>
        </select>
        <select name="departmentCount[]">
          <option value="1" selected>1</option>
          <option value="2">2</option>
          <option value="3">3</option>
          <option value="4">4</option>
          <option value="5">5</option>
        </select>
        <button type="button" class="remove-row">移除</button>
      </div>
    `).join('');
  }
}

function addDepartmentRow() {
  const rowsContainer = byId('departmentRows');
  if (!rowsContainer) return;
  const row = document.createElement('div');
  row.className = 'department-row';
  row.innerHTML = `
    <select name="departmentName[]">
      <option value="眼底病">眼底病</option>
      <option value="青光眼">青光眼</option>
      <option value="角膜病">角膜病</option>
      <option value="白内障">白内障</option>
      <option value="眼整形">眼整形</option>
      <option value="眼眶病">眼眶病</option>
    </select>
    <select name="departmentCount[]">
      <option value="1" selected>1</option>
      <option value="2">2</option>
      <option value="3">3</option>
      <option value="4">4</option>
      <option value="5">5</option>
    </select>
    <button type="button" class="remove-row">移除</button>
  `;
  rowsContainer.appendChild(row);
}

function normalizeEyeDisplay(eyeData) {
  const L = escapeHtml((eyeData && eyeData.L) || '');
  const R = escapeHtml((eyeData && eyeData.R) || '');
  return `L: ${L || '未填'} ｜ R: ${R || '未填'}`;
}

function renderReportDisplay(report, key) {
  if (!report || !report.previewDataUrl) {
    return `<span>${key === 'oct' ? 'OCT' : '超声'}：未上传</span>`;
  }
  const title = key === 'oct' ? 'OCT检查报告原图' : '超声检查报告原图';
  return `<span>${key === 'oct' ? 'OCT' : '超声'}：<img src="${escapeHtml(report.previewDataUrl)}" class="inline-report-preview" data-open-original-image="${escapeHtml(report.originalDataUrl)}" data-image-title="${escapeHtml(title)}" alt="报告预览" /></span>`;
}

function getPatientInfoDisplay(consultation) {
  const info = consultation.patientInfo || {};
  const lines = [
    `视力 ${normalizeEyeDisplay(info.visualAcuity)}`,
    `眼压 ${normalizeEyeDisplay(info.intraocularPressure)}`,
    `视野 ${normalizeEyeDisplay(info.visualField)}`,
    `眼轴 ${normalizeEyeDisplay(info.axialLength)}`,
    `裂隙灯 ${normalizeEyeDisplay(info.slitLamp)}`,
    `前置镜/眼底 ${normalizeEyeDisplay(info.fundusExam)}`,
    renderReportDisplay(info.octReport, 'oct'),
    renderReportDisplay(info.ultrasoundReport, 'ultrasound'),
    `补充说明：${escapeHtml(info.additionalNote || '无')}`
  ];
  return lines.join('<br/>');
}

function getRoundOneTarget(consultation) {
  const deptSum = (consultation.requiredDepartments || []).reduce((sum, item) => sum + Number(item.count || 0), 0);
  return Math.max(1, Number(deptSum || consultation.requestedDoctorCount || 3));
}

function getApplicationRoundNumber(consultation) {
  const cycle = Number(consultation?.roundOneCycle || 1);
  return Math.max(1, cycle * 2 - 1);
}

function getConfirmationRoundNumber(consultation) {
  const cycle = Number(consultation?.roundOneCycle || 1);
  return Math.max(2, cycle * 2);
}

function getStageTitle(consultation, stage, withSuffix = true) {
  if (stage === 'round2') {
    const num = getConfirmationRoundNumber(consultation);
    return withSuffix ? `第${num}轮时间地点确认单` : `第${num}轮时间地点确认`;
  }
  const num = getApplicationRoundNumber(consultation);
  return withSuffix ? `第${num}轮会诊申请单` : `第${num}轮会诊申请`;
}

function renderFirstProgress(consultation) {
  const target = getRoundOneTarget(consultation);
  const agreed = Number(consultation.agreedCount || 0);
  const percent = Math.min(100, Math.round((agreed / target) * 100));
  return `
    <div class="progress-card">
      <div class="progress-head"><strong>第一轮进度：${agreed}/${target}</strong><span>${percent}%</span></div>
      <div class="progress-bar"><div class="progress-fill" style="width:${percent}%"></div></div>
      <div class="consult-meta">拒绝：${consultation.rejectedCount || 0}｜未回：${consultation.timeoutCount || 0}</div>
    </div>
  `;
}

function renderSecondProgress(consultation) {
  const second = consultation.secondRound || {};
  const target = Number(second.targetCount || 0);
  const agreed = Number(second.agreedCount || 0);
  const rejected = Number(second.rejectedCount || 0);
  const percent = target ? Math.min(100, Math.round((agreed / target) * 100)) : 0;
  const flagged = rejected > 0;
  const label = `第${getConfirmationRoundNumber(consultation)}轮确认`;
  return `
    <div class="progress-card ${flagged ? 'progress-danger' : ''}">
      <div class="progress-head"><strong>${label}：同意 ${agreed} / 拒绝 ${rejected}</strong><span>${target ? `${percent}%` : '未发起'}</span></div>
      <div class="progress-bar"><div class="progress-fill ${flagged ? 'fill-danger' : ''}" style="width:${percent}%"></div></div>
      <div class="consult-meta">${escapeHtml(second.message || `待发起第${getConfirmationRoundNumber(consultation)}轮时间地点确认`)}</div>
    </div>
  `;
}

function renderInviteStatusLines(consultation) {
  const firstLines = (consultation.invites || []).map((invite) => `${invite.expertName}：${getInviteStatusLabel(invite.status)}`).join('；');
  const secondLines = ((consultation.secondRound && consultation.secondRound.invites) || []).map((invite) => `${invite.expertName}：${getInviteStatusLabel(invite.status)}`).join('；');
  return `
    <div class="consult-meta">第${getApplicationRoundNumber(consultation)}轮：${firstLines || '暂无'}</div>
    <div class="consult-meta">第${getConfirmationRoundNumber(consultation)}轮：${secondLines || '暂无'}</div>
  `;
}

function renderSecondRoundEditor(consultation) {
  if (state.secondRoundEditorConsultationId !== consultation.id) return '';
  const rows = (consultation.invites || []).filter((invite) => invite.status === 'P').map((invite) => ({
    department: invite.department,
    name: invite.expertName
  }));
  const confirmationRound = getConfirmationRoundNumber(consultation);
  const needsAlert = confirmationRound >= 4;
  return `
    <form class="second-round-form" data-second-round-form="${consultation.id}">
      <div class="section-title">第${confirmationRound}轮会诊时间地点确认单</div>
      ${needsAlert ? '<div class="round-change-alert">该患者会诊时间地点已有改动，请各位专家特别注意。</div>' : ''}
      <div class="field-grid">
        <label>患者姓名<input name="patientName" value="${escapeHtml(consultation.patientName || '')}" /></label>
        <label>性别<input name="gender" value="${escapeHtml(consultation.gender || '')}" /></label>
        <label>年龄<input name="age" value="${escapeHtml(consultation.age || '')}" /></label>
        <label>会诊原因<textarea name="requestReason" rows="2">${escapeHtml(consultation.requestReason || '')}</textarea></label>
      </div>
      <div class="field-grid">
        <label>会诊时间<input name="consultationTime" placeholder="如 2026-08-01 14:00" /></label>
        <label>会诊地点<input name="consultationLocation" placeholder="如 门诊会诊室" /></label>
      </div>
      <div class="card">
        <div class="row-head"><strong>参与会诊人员（系统自动抓取同意回执）</strong></div>
        <div class="second-round-rows" data-second-round-rows="${consultation.id}">
          ${rows.length ? rows.map((row) => `
            <div class="department-row readonly-row">
              <input value="${escapeHtml(row.department || '')}" readonly />
              <input value="${escapeHtml(row.name || '')}" readonly />
              <span class="small-note">已同意</span>
            </div>
          `).join('') : '<div class="task-empty">尚无同意回执，无法发起本轮确认。</div>'}
        </div>
      </div>
      <button type="submit" class="submit-btn" ${rows.length ? '' : 'disabled'}>提交第${confirmationRound}轮确认单</button>
    </form>
  `;
}

function renderInlineDetail(consultation, expanded) {
  const second = consultation.secondRound || {};
  const secondForm = second.form || {};
  return `
    <div class="inline-detail-wrap ${expanded ? 'expanded' : 'collapsed'}">
      <div class="inline-detail-card">
        <div class="section-title">第一轮会诊申请详情</div>
        <div class="inline-detail-grid">
          <div class="detail-item"><strong>患者姓名</strong><span>${escapeHtml(consultation.patientName || '—')}</span></div>
          <div class="detail-item"><strong>年龄/性别</strong><span>${escapeHtml(String(consultation.age || '—'))} / ${escapeHtml(consultation.gender || '—')}</span></div>
          <div class="detail-item"><strong>科室</strong><span>${escapeHtml(consultation.department || '—')}</span></div>
          <div class="detail-item"><strong>拟诊/现病史</strong><span>${escapeHtml(consultation.diagnosis || '—')}</span></div>
          <div class="detail-item"><strong>既往史</strong><span>${escapeHtml(consultation.history || '—')}</span></div>
          <div class="detail-item"><strong>家族史</strong><span>${escapeHtml(consultation.familyHistory || '—')}</span></div>
          <div class="detail-item"><strong>会诊原因</strong><span>${escapeHtml(consultation.requestReason || '—')}</span></div>
          <div class="detail-item"><strong>科室要求</strong><span>${(consultation.requiredDepartments || []).map((item) => `${escapeHtml(item.department)} ${Number(item.count || 0)}名`).join('；') || '—'}</span></div>
          <div class="detail-item"><strong>指定专家</strong><span>${(consultation.requiredExpertRefs || []).map((expert) => `${escapeHtml(expert.name)}(${escapeHtml(expert.id)})`).join('；') || '无'}</span></div>
          <div class="detail-item detail-item-wide"><strong>患者检查信息</strong><span>${getPatientInfoDisplay(consultation)}</span></div>
        </div>
        <div class="section-title">第${getConfirmationRoundNumber(consultation)}轮确认单</div>
        <div class="consult-meta">会诊时间：${escapeHtml(secondForm.consultationTime || '未填写')} ｜ 地点：${escapeHtml(secondForm.consultationLocation || '未填写')}</div>
        <div class="consult-meta">邀请专家：${(secondForm.inviteExperts || []).map((row) => `${escapeHtml(row.department || '')}-${escapeHtml(row.name || '')}`).join('；') || '未填写'}</div>
      </div>
    </div>
  `;
}

function renderSponsorConsultations(consultations) {
  const container = byId('consultationList');
  if (!container) return;
  container.innerHTML = consultations.map((consultation) => `
    <div class="consult-card">
      <div class="consult-head">
        <div>
          <div class="consult-patient">${escapeHtml(consultation.patientName || '')}</div>
          <div class="consult-meta">${escapeHtml(consultation.diagnosis || '待补充')} · ${escapeHtml(consultation.requestReason || '会诊申请')}</div>
          <div class="consult-meta">第${getApplicationRoundNumber(consultation)}轮申请</div>
        </div>
        ${renderStatusBadge(consultation.status)}
      </div>
      ${renderFirstProgress(consultation)}
      ${renderSecondProgress(consultation)}
      ${renderInviteStatusLines(consultation)}
      <div class="consult-meta">${escapeHtml(consultation.message || '')}</div>
      <div class="detail-link-row"><a href="#" class="consult-link" data-open-detail="${consultation.id}">查看 ${escapeHtml(consultation.patientName || '')} 详情</a></div>
      ${renderInlineDetail(consultation, state.expandedConsultationId === consultation.id)}
      ${renderSecondRoundEditor(consultation)}
      <div class="consult-actions">
        ${consultation.status === 'round1_pending_manual' ? `<button type="button" data-open-second-round="${consultation.id}">填写第${getConfirmationRoundNumber(consultation)}轮确认单</button>` : ''}
        ${consultation.status === 'round2_rejected' ? `<button type="button" class="secondary-btn" data-open-reapply="${consultation.id}">第三轮申请（基于第一轮修改）</button>` : ''}
        <button type="button" class="secondary-btn" data-print-consultation="${consultation.id}">打印</button>
        <button type="button" class="secondary-btn" data-archive-consultation="${consultation.id}">${consultation.archived ? '取消归档' : '归档'}</button>
        <button type="button" class="secondary-btn" data-record-consultation="${consultation.id}">新增记录</button>
      </div>
    </div>
  `).join('');
}

function buildInviteeEntries(consultations) {
  return consultations.flatMap((consultation) => {
    const roundOne = (consultation.invites || []).map((invite) => ({
      ...invite,
      stage: 'round1',
      consultation
    }));
    const roundTwo = ((consultation.secondRound && consultation.secondRound.invites) || []).map((invite) => ({
      ...invite,
      stage: 'round2',
      consultation
    }));
    return [...roundOne, ...roundTwo];
  });
}

function getRoundStatusForExpert(consultation, expertId, stage) {
  const invites = stage === 'round2'
    ? ((consultation.secondRound && consultation.secondRound.invites) || [])
    : (consultation.invites || []);
  const expertInvites = invites.filter((invite) => invite.expertId === expertId);
  if (!expertInvites.length) return '未参与';
  const latest = expertInvites.sort((a, b) => Number(b.sentAt || 0) - Number(a.sentAt || 0))[0];
  return getInviteStatusLabel(latest.status);
}

function pruneHistoryEntries(entries) {
  const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
  return entries.filter((entry) => entry.respondedAt && entry.respondedAt >= cutoff);
}

function isToday(timestamp) {
  if (!timestamp) return false;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

function renderInviteeView(consultations) {
  const select = byId('inviteeSelect');
  const list = byId('inviteeList');
  const summary = byId('inviteeSummary');
  const reminderList = byId('inviteeReminderList');
  const quickStats = byId('inviteeQuickStats');
  const handledList = byId('inviteeHandledList');
  const processedRecords = byId('inviteeProcessedRecords');
  const popup = byId('invitePopup');
  const currentUserBadge = byId('inviteeCurrentUser');
  if (!select || !list || !summary || !reminderList || !quickStats || !handledList || !processedRecords || !popup || !currentUserBadge) return;

  currentUserBadge.textContent = `当前专家：${state.currentUser?.name || '未登录'}`;
  const allEntries = buildInviteeEntries(consultations);
  const userEntries = state.currentUser?.name ? allEntries.filter((item) => item.expertName === state.currentUser.name) : allEntries;

  if (!userEntries.length) {
    select.innerHTML = '<option value="">暂无会诊记录</option>';
    list.innerHTML = '<div class="card">当前没有待处理会诊邀请。</div>';
    summary.innerHTML = '<div class="summary-card">暂无待处理邀请。</div>';
    reminderList.innerHTML = '';
    quickStats.innerHTML = '<div class="quick-pill">今日无待回复</div>';
    handledList.innerHTML = '<div class="task-empty">暂无已处理事项。</div>';
    processedRecords.innerHTML = '<div class="task-empty">暂无今日处理记录。</div>';
    return;
  }

  const expertMap = new Map();
  userEntries.forEach((item) => {
    if (!expertMap.has(item.expertId)) expertMap.set(item.expertId, item.expertName);
  });
  const experts = [...expertMap.entries()].map(([id, name]) => ({ id, name }));
  const selectedExpertId = state.inviteeSelectedExpertId || select.value || experts[0].id;
  const resolvedExpertId = experts.some((item) => item.id === selectedExpertId) ? selectedExpertId : experts[0].id;
  const currentExpertEntries = userEntries.filter((item) => item.expertId === resolvedExpertId);
  const pendingEntries = currentExpertEntries.filter((item) => item.status === 'pending' || item.note === '即将超时' || item.note === '超时未回');
  const fallbackEntry = pendingEntries[0] || currentExpertEntries[0];
  const selectedValue = state.inviteeSelectedEntryId || fallbackEntry.id;
  const current = pendingEntries.find((item) => item.id === selectedValue) || currentExpertEntries.find((item) => item.id === selectedValue) || fallbackEntry;

  select.innerHTML = experts.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('');
  select.value = resolvedExpertId;
  state.inviteeSelectedExpertId = resolvedExpertId;
  state.inviteeSelectedEntryId = current.id;

  const stats = {
    total: currentExpertEntries.length,
    accepted: currentExpertEntries.filter((item) => item.status === 'P').length,
    declined: currentExpertEntries.filter((item) => item.status === 'M').length,
    pending: currentExpertEntries.filter((item) => item.status === 'pending').length
  };
  summary.innerHTML = `
    <div class="summary-card">
      <strong>${escapeHtml(current.expertName)}</strong>
      <div class="consult-meta">总邀请：${stats.total}｜已同意：${stats.accepted}｜已拒绝：${stats.declined}｜待回复：${stats.pending}｜统计日期：${formatDateKey(Date.now())}</div>
    </div>
  `;
  quickStats.innerHTML = `
    <div class="quick-pill">待回复 ${stats.pending}</div>
    <div class="quick-pill">已同意 ${stats.accepted}</div>
    <div class="quick-pill">已拒绝 ${stats.declined}</div>
  `;

  const reminderEntries = pendingEntries.slice(0, 6).map((item) => `
    <div class="reminder-item">
      <strong>${escapeHtml(item.consultation.patientName || '')}</strong>
      <div class="consult-meta">${getStageTitle(item.consultation, item.stage, false)} · ${escapeHtml(item.note || '待回复')}</div>
    </div>
  `).join('');
  reminderList.innerHTML = reminderEntries || '<div class="reminder-item">暂无提醒事项。</div>';

  const expertConsultations = consultations.filter((consultation) => currentExpertEntries.some((entry) => entry.consultation.id === consultation.id));
  handledList.innerHTML = expertConsultations.length ? expertConsultations.map((consultation) => {
    const round1 = getRoundStatusForExpert(consultation, resolvedExpertId, 'round1');
    const round2 = getRoundStatusForExpert(consultation, resolvedExpertId, 'round2');
    return `
      <div class="task-item">
        <strong>${escapeHtml(consultation.patientName || '')}</strong>
        <div class="consult-meta">第${getApplicationRoundNumber(consultation)}轮申请：${round1}</div>
        <div class="consult-meta">第${getConfirmationRoundNumber(consultation)}轮确认：${round2}</div>
      </div>
    `;
  }).join('') : '<div class="task-empty">暂无已处理事项。</div>';

  const processedEntries = pruneHistoryEntries(currentExpertEntries.filter((item) => item.status === 'P' || item.status === 'M'));
  const todayEntries = processedEntries.filter((item) => isToday(item.respondedAt));
  processedRecords.innerHTML = todayEntries.length ? todayEntries.map((item) => {
    const consultation = item.consultation;
    const round1 = getRoundStatusForExpert(consultation, resolvedExpertId, 'round1');
    const round2 = getRoundStatusForExpert(consultation, resolvedExpertId, 'round2');
    return `
      <div class="task-item invitee-record-item">
        <strong>${escapeHtml(consultation.patientName || '')}</strong>
        <div class="consult-meta">第${getApplicationRoundNumber(consultation)}轮申请：${round1}</div>
        <div class="consult-meta">第${getConfirmationRoundNumber(consultation)}轮确认：${round2}</div>
        <div class="consult-meta">回复日期：${escapeHtml(formatDateKey(item.respondedAt))}</div>
      </div>
    `;
  }).join('') : '<div class="task-empty">暂无今日处理记录。</div>';

  list.innerHTML = pendingEntries.length ? pendingEntries.map((entry) => `
    <button type="button" class="pending-entry-card ${entry.id === current.id ? 'active' : ''}" data-select-invitee-entry="${entry.id}">
      <strong>${escapeHtml(entry.consultation.patientName || '')}</strong>
      <div class="consult-meta">${getStageTitle(entry.consultation, entry.stage, true)}</div>
      <div class="consult-meta">${escapeHtml(entry.note || '待回复')}</div>
    </button>
  `).join('') : '<div class="task-empty">暂无待处理患者。</div>';

  const detailCard = document.createElement('div');
  detailCard.className = 'consult-card';
  detailCard.innerHTML = `
    <div class="consult-head">
      <div>
        <div class="invitee-patient">${escapeHtml(current.consultation.patientName || '')} ${escapeHtml(String(current.consultation.age || ''))}岁</div>
        <div class="consult-meta">${getStageTitle(current.consultation, current.stage, true)}</div>
      </div>
      ${renderStatusBadge(current.consultation.status)}
    </div>
    <div class="consult-meta">会诊原因：${escapeHtml(current.consultation.requestReason || '待补充')}</div>
    ${current.stage === 'round2'
      ? `<div class="consult-meta">会诊时间：${escapeHtml(current.consultation.secondRound?.form?.consultationTime || '未填写')} ｜ 地点：${escapeHtml(current.consultation.secondRound?.form?.consultationLocation || '未填写')}</div>`
      : `<div class="consult-meta">患者检查信息：${getPatientInfoDisplay(current.consultation)}</div>`}
    <div class="detail-link-row"><a href="#" class="consult-link" data-open-detail="${current.consultation.id}">查看 ${escapeHtml(current.consultation.patientName || '')} 详情</a></div>
    ${renderInlineDetail(current.consultation, state.expandedConsultationId === current.consultation.id)}
    <div class="consult-actions">
      ${current.status === 'pending' ? `
      <button data-id="${current.consultation.id}" data-expert="${current.expertId}" data-status="P" data-stage="${current.stage}">同意</button>
      <button data-id="${current.consultation.id}" data-expert="${current.expertId}" data-status="M" data-stage="${current.stage}">拒绝</button>
      ` : '<span class="task-empty">该单已处理，可在“今日处理记录”回看。</span>'}
    </div>
  `;
  list.appendChild(detailCard);

  const pendingIds = new Set(currentExpertEntries.filter((item) => item.status === 'pending').map((item) => item.id));
  const newIds = [...pendingIds].filter((id) => !state.lastSeenInviteIds.has(id));
  if (state.invitePopupInitialized && newIds.length) {
    const entry = pendingEntries.find((item) => item.id === newIds[0]);
    if (entry) {
      popup.innerHTML = `
        <div class="popup-card">
          <div class="popup-title">院内会诊通知</div>
          <strong>${escapeHtml(entry.consultation.patientName || '')}</strong>
          <div>${getStageTitle(entry.consultation, entry.stage, true)}，请及时回复</div>
        </div>
      `;
      popup.classList.add('show');
      clearTimeout(state.popupTimer);
      state.popupTimer = setTimeout(() => popup.classList.remove('show'), 3200);
    }
  }

  state.lastSeenInviteIds = pendingIds;
  state.invitePopupInitialized = true;
}

function toggleConsultationDetail(consultationId) {
  state.expandedConsultationId = state.expandedConsultationId === consultationId ? null : consultationId;
  renderViews();
}

function renderViews() {
  renderSponsorConsultations(state.consultations || []);
  renderInviteeView(state.consultations || []);
}

async function loadConsultations() {
  const response = await fetch('/api/consultations');
  const consultations = await response.json();
  state.consultations = consultations;
  renderViews();
}

function clearReportInputs(form) {
  ['octReport', 'ultrasoundReport'].forEach((key) => {
    const preview = form.querySelector(`[data-report-preview="${key}"]`);
    const trigger = form.querySelector(`[data-report-trigger="${key}"]`);
    const fileInput = form.querySelector(`[data-report-file="${key}"]`);
    const nameInput = form.querySelector(`input[name="${key}Name"]`);
    const originalInput = form.querySelector(`input[name="${key}Original"]`);
    const previewInput = form.querySelector(`input[name="${key}Preview"]`);
    if (preview) {
      preview.classList.add('hidden');
      preview.src = '';
    }
    if (trigger) {
      trigger.textContent = key === 'octReport' ? '上传检查报告（OCT）' : '上传检查报告（超声）';
    }
    if (fileInput) {
      fileInput.value = '';
    }
    if (nameInput) nameInput.value = '';
    if (originalInput) originalInput.value = '';
    if (previewInput) previewInput.value = '';
    state.reportImages[key] = null;
  });
}

function fillReportInputs(form, key, report) {
  const nameInput = form.querySelector(`input[name="${key}Name"]`);
  const originalInput = form.querySelector(`input[name="${key}Original"]`);
  const previewInput = form.querySelector(`input[name="${key}Preview"]`);
  const previewImg = form.querySelector(`[data-report-preview="${key}"]`);
  const trigger = form.querySelector(`[data-report-trigger="${key}"]`);
  if (nameInput) nameInput.value = report?.name || '';
  if (originalInput) originalInput.value = report?.originalDataUrl || '';
  if (previewInput) previewInput.value = report?.previewDataUrl || '';
  if (previewImg) {
    if (report?.previewDataUrl) {
      previewImg.src = report.previewDataUrl;
      previewImg.classList.remove('hidden');
    } else {
      previewImg.src = '';
      previewImg.classList.add('hidden');
    }
  }
  if (trigger) {
    trigger.textContent = report?.name || (key === 'octReport' ? '上传检查报告（OCT）' : '上传检查报告（超声）');
  }
  state.reportImages[key] = report || null;
}

function fillReapplyForm(consultation) {
  const form = byId('consultationForm');
  if (!form) return;
  const info = consultation.patientInfo || {};
  form.patientName.value = consultation.patientName || '';
  form.age.value = consultation.age || '';
  form.gender.value = consultation.gender || '';
  form.department.value = consultation.department || '';
  form.diagnosis.value = consultation.diagnosis || '';
  form.history.value = consultation.history || '';
  form.familyHistory.value = consultation.familyHistory || '';
  form.requestReason.value = consultation.requestReason || '';
  form.visualAcuityL.value = info.visualAcuity?.L || '';
  form.visualAcuityR.value = info.visualAcuity?.R || '';
  form.intraocularPressureL.value = info.intraocularPressure?.L || '';
  form.intraocularPressureR.value = info.intraocularPressure?.R || '';
  form.visualFieldL.value = info.visualField?.L || '';
  form.visualFieldR.value = info.visualField?.R || '';
  form.axialLengthL.value = info.axialLength?.L || '';
  form.axialLengthR.value = info.axialLength?.R || '';
  form.slitLampL.value = info.slitLamp?.L || '';
  form.slitLampR.value = info.slitLamp?.R || '';
  form.fundusExamL.value = info.fundusExam?.L || '';
  form.fundusExamR.value = info.fundusExam?.R || '';
  form.additionalNote.value = info.additionalNote || '';

  const rowsContainer = byId('departmentRows');
  if (rowsContainer) {
    rowsContainer.innerHTML = (consultation.requiredDepartments || []).map((item) => `
      <div class="department-row">
        <select name="departmentName[]">
          <option value="眼底病" ${item.department === '眼底病' ? 'selected' : ''}>眼底病</option>
          <option value="青光眼" ${item.department === '青光眼' ? 'selected' : ''}>青光眼</option>
          <option value="角膜病" ${item.department === '角膜病' ? 'selected' : ''}>角膜病</option>
          <option value="白内障" ${item.department === '白内障' ? 'selected' : ''}>白内障</option>
          <option value="眼整形" ${item.department === '眼整形' ? 'selected' : ''}>眼整形</option>
          <option value="眼眶病" ${item.department === '眼眶病' ? 'selected' : ''}>眼眶病</option>
        </select>
        <select name="departmentCount[]">
          <option value="1" ${Number(item.count || 0) === 1 ? 'selected' : ''}>1</option>
          <option value="2" ${Number(item.count || 0) === 2 ? 'selected' : ''}>2</option>
          <option value="3" ${Number(item.count || 0) === 3 ? 'selected' : ''}>3</option>
          <option value="4" ${Number(item.count || 0) === 4 ? 'selected' : ''}>4</option>
          <option value="5" ${Number(item.count || 0) === 5 ? 'selected' : ''}>5</option>
        </select>
        <button type="button" class="remove-row">移除</button>
      </div>
    `).join('') || '';
  }

  const expertInput = byId('requiredExpertInput');
  if (expertInput) {
    expertInput.value = (consultation.requiredExpertNames || []).join('；');
  }

  fillReportInputs(form, 'octReport', info.octReport || null);
  fillReportInputs(form, 'ultrasoundReport', info.ultrasoundReport || null);
  state.reapplyConsultationId = consultation.id;
  state.reapplyPatientName = consultation.patientName || '';
  const submitBtn = form.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.textContent = `提交第${Number(consultation.roundOneCycle || 1) + 1}轮申请`;
}

function collectRoundOnePayload(form) {
  const body = Object.fromEntries(new FormData(form));
  const departmentNames = Array.from(form.querySelectorAll('select[name="departmentName[]"]')).map((select) => select.value);
  const departmentCounts = Array.from(form.querySelectorAll('select[name="departmentCount[]"]')).map((select) => Number(select.value));
  const requiredDepartments = departmentNames.map((name, index) => ({ department: name, count: departmentCounts[index] || 1 })).filter((item) => item.department);
  const requiredExpertNames = body.requiredExpertInput ? body.requiredExpertInput.split(/[、,;；|]/).map((item) => item.trim()).filter(Boolean) : [];

  body.requiredDepartments = requiredDepartments;
  body.requiredExpertNames = requiredExpertNames;
  body.requiredExperts = [];
  delete body.requiredExpertInput;
  return body;
}

async function createConsultation(event) {
  event.preventDefault();
  const form = event.target;
  const submitForReapply = Boolean(state.reapplyConsultationId);
  const confirmText = submitForReapply
    ? `是否确认发起${escapeHtml(state.reapplyPatientName || '该患者')}的第三轮申请？`
    : '申请信息是否确认无误并提交？';
  if (!await openConfirmModal(confirmText)) return;

  const body = collectRoundOnePayload(form);
  const endpoint = submitForReapply
    ? `/api/consultations/${state.reapplyConsultationId}/reapply-round1`
    : '/api/consultations';
  const method = submitForReapply ? 'POST' : 'POST';
  const response = await fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok || !result.id) {
    await openInfoModal(result.message || '提交失败，请稍后重试');
    return;
  }

  form.reset();
  renderDepartmentRows();
  clearReportInputs(form);
  state.reapplyConsultationId = null;
  state.reapplyPatientName = '';
  const submitBtn = form.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.textContent = '提交会诊申请';
  await loadConsultations();
  await openInfoModal('提交成功');
}

async function submitSecondRoundForm(form) {
  const consultationId = form.dataset.secondRoundForm;
  if (!consultationId) return;
  if (!await openConfirmModal('是否确认提交时间地点确认单？')) return;
  const consultation = (state.consultations || []).find((item) => item.id === consultationId);
  if (!consultation) {
    await openInfoModal('未找到对应会诊单，请刷新后重试');
    return;
  }
  const autoRows = (consultation.invites || []).filter((invite) => invite.status === 'P').map((invite) => ({
    department: invite.department,
    name: invite.expertName
  }));
  if (!autoRows.length) {
    await openInfoModal('当前没有同意回执，无法提交本轮时间地点确认单');
    return;
  }
  const fd = new FormData(form);
  const body = {
    patientName: fd.get('patientName') || '',
    gender: fd.get('gender') || '',
    age: Number(fd.get('age') || 0),
    requestReason: fd.get('requestReason') || '',
    consultationTime: fd.get('consultationTime') || '',
    consultationLocation: fd.get('consultationLocation') || '',
    inviteExperts: autoRows
  };
  const response = await fetch(`/api/consultations/${consultationId}/second-round`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) {
    await openInfoModal(result.message || '第二轮提交失败');
    return;
  }
  state.secondRoundEditorConsultationId = null;
  await loadConsultations();
  await openInfoModal('提交成功');
}

async function respondToInvite(event) {
  const button = event.target;
  const consultationId = button.dataset.id;
  const expertId = button.dataset.expert;
  const status = button.dataset.status;
  const stage = button.dataset.stage || 'round1';
  const actionText = status === 'P' ? '同意' : '拒绝';
  if (!await openConfirmModal(`确认要${actionText}该${stage === 'round2' ? '第二轮确认单' : '会诊申请单'}吗？`)) return;
  const response = await fetch(`/api/consultations/${consultationId}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expertId, status, stage })
  });
  if (response.ok) {
    await loadConsultations();
  }
}

async function toggleArchiveState(consultationId) {
  const consultation = (state.consultations || []).find((item) => item.id === consultationId);
  if (!consultation) return;
  const response = await fetch(`/api/consultations/${consultationId}/archive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ archived: !Boolean(consultation.archived) })
  });
  if (response.ok) {
    loadConsultations();
  }
}

async function addConsultationRecord(consultationId, text) {
  const response = await fetch(`/api/consultations/${consultationId}/record`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
  if (response.ok) {
    loadConsultations();
  }
}

function renderReportSelection(form, key, file, originalDataUrl, previewDataUrl) {
  fillReportInputs(form, key, {
    name: file.name,
    originalDataUrl,
    previewDataUrl
  });
}

function createImagePreview(originalDataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxWidth = 320;
      const ratio = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * ratio);
      canvas.height = Math.round(img.height * ratio);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => resolve(originalDataUrl);
    img.src = originalDataUrl;
  });
}

function bindReportUploaders() {
  const form = byId('consultationForm');
  if (!form) return;
  ['octReport', 'ultrasoundReport'].forEach((key) => {
    const trigger = form.querySelector(`[data-report-trigger="${key}"]`);
    const fileInput = form.querySelector(`[data-report-file="${key}"]`);
    const previewImg = form.querySelector(`[data-report-preview="${key}"]`);
    if (!trigger || !fileInput || !previewImg) return;
    trigger.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const originalDataUrl = String(reader.result || '');
        const previewDataUrl = await createImagePreview(originalDataUrl);
        renderReportSelection(form, key, file, originalDataUrl, previewDataUrl);
      };
      reader.readAsDataURL(file);
    });
  });
}

function initializeForm() {
  const form = byId('consultationForm');
  if (!form) return;
  form.addEventListener('submit', createConsultation);
  bindReportUploaders();
}

document.addEventListener('click', (event) => {
  const infoClose = event.target.closest('[data-info-ok]');
  if (infoClose) {
    const modal = byId('confirmModal');
    if (modal) {
      modal.classList.add('hidden');
      modal.innerHTML = '';
    }
    return;
  }

  if (event.target.classList.contains('remove-row')) {
    event.target.parentElement.remove();
    return;
  }

  if (event.target.closest('[data-open-original-image]')) {
    const target = event.target.closest('[data-open-original-image]');
    const src = target.dataset.openOriginalImage;
    if (src) {
      openImageModal(src, target.dataset.imageTitle || '检查报告原图');
    }
    return;
  }

  if (event.target.closest('[data-select-invitee-entry]')) {
    const target = event.target.closest('[data-select-invitee-entry]');
    state.inviteeSelectedEntryId = target.dataset.selectInviteeEntry;
    renderInviteeView(state.consultations || []);
    return;
  }

  if (event.target.closest('[data-open-detail]')) {
    event.preventDefault();
    const target = event.target.closest('[data-open-detail]');
    toggleConsultationDetail(target.dataset.openDetail);
    return;
  }

  if (event.target.closest('[data-open-second-round]')) {
    const target = event.target.closest('[data-open-second-round]');
    const consultId = target.dataset.openSecondRound;
    const consultation = (state.consultations || []).find((item) => item.id === consultId);
    if (!consultation) return;
    state.secondRoundEditorConsultationId = consultId;
    renderViews();
    return;
  }

  if (event.target.closest('[data-open-reapply]')) {
    const target = event.target.closest('[data-open-reapply]');
    const consultation = (state.consultations || []).find((item) => item.id === target.dataset.openReapply);
    if (consultation) {
      fillReapplyForm(consultation);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    return;
  }

  if (event.target.closest('[data-login-example]')) {
    const target = event.target.closest('[data-login-example]');
    byId('workId').value = target.dataset.loginExample;
    byId('loginName').value = target.dataset.loginName;
    byId('password').value = target.dataset.loginPassword;
    return;
  }

  if (event.target.closest('[data-toggle-expert]')) {
    const target = event.target.closest('[data-toggle-expert]');
    const expertId = target.dataset.toggleExpert;
    state.activeExpertId = state.activeExpertId === expertId ? null : expertId;
    renderExpertPool(state.experts || []);
    return;
  }

  if (event.target.closest('[data-print-consultation]')) {
    const target = event.target.closest('[data-print-consultation]');
    const consultation = (state.consultations || []).find((item) => item.id === target.dataset.printConsultation);
    if (consultation) {
      const printWindow = window.open('', '_blank');
      printWindow.document.write(`<pre>${JSON.stringify(consultation, null, 2)}</pre>`);
      printWindow.document.close();
      printWindow.print();
    }
    return;
  }

  if (event.target.closest('[data-archive-consultation]')) {
    const target = event.target.closest('[data-archive-consultation]');
    toggleArchiveState(target.dataset.archiveConsultation);
    return;
  }

  if (event.target.closest('[data-record-consultation]')) {
    const target = event.target.closest('[data-record-consultation]');
    const text = prompt('请输入记录内容', '已记录');
    if (text) {
      addConsultationRecord(target.dataset.recordConsultation, text);
    }
    return;
  }

  if (event.target.tagName === 'BUTTON' && event.target.dataset.id && event.target.dataset.expert) {
    respondToInvite(event);
  }
});

document.addEventListener('submit', (event) => {
  const secondRoundForm = event.target.closest('form[data-second-round-form]');
  if (!secondRoundForm) return;
  event.preventDefault();
  submitSecondRoundForm(secondRoundForm);
});

byId('loginBtn').addEventListener('click', login);
byId('workId').addEventListener('input', lookupLoginName);
byId('addDepartmentRow').addEventListener('click', addDepartmentRow);
byId('navPrev').addEventListener('click', () => navigateStep('prev'));
byId('navNext').addEventListener('click', () => navigateStep('next'));
document.querySelectorAll('.role-btn').forEach((button) => {
  button.addEventListener('click', () => {
    enterRole(button.dataset.role);
  });
});
byId('inviteeSelect').addEventListener('change', (event) => {
  state.inviteeSelectedExpertId = event.target.value;
  state.inviteeSelectedEntryId = null;
  renderInviteeView(state.consultations || []);
});

initializeForm();
renderDepartmentRows();
loadLoginExamples();
lookupLoginName();
setStep('login');