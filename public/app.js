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
  inviteeSelectedEntryId: null,
  inviteeSelectedExpertId: null,
  activeInviteeRecordConsultationId: null,
  activeExpertId: null
};

function showNotice(message, isError = false) {
  const notice = document.getElementById('loginNotice');
  if (!notice) return;
  notice.textContent = message;
  notice.style.color = isError ? '#b42318' : '#1f4f8b';
}

function updateNav() {
  const navTitle = document.getElementById('navTitle');
  const navPrev = document.getElementById('navPrev');
  const navNext = document.getElementById('navNext');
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
  const sponsorWorkbench = document.getElementById('sponsorWorkbench');
  const sponsorView = document.getElementById('sponsorView');
  const inviteeView = document.getElementById('inviteeView');
  if (!sponsorWorkbench || !sponsorView || !inviteeView) return;

  const isSponsor = state.selectedRole === 'sponsor';
  sponsorWorkbench.classList.toggle('hidden', !isSponsor);
  sponsorView.classList.toggle('hidden', !isSponsor);
  inviteeView.classList.toggle('hidden', isSponsor);
}

function setStep(step) {
  state.uiStep = step;
  const loginCard = document.getElementById('loginCard');
  const roleSelectCard = document.getElementById('roleSelectCard');
  const mainApp = document.getElementById('mainApp');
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
  const workId = document.getElementById('workId').value;
  const password = document.getElementById('password').value;
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workId, password })
  });
  const data = await response.json();
  if (data.ok) {
    state.token = data.user.workId;
    setStep('role');
    showNotice('登录成功，请选择进入申请发出端或接收端');
  } else {
    showNotice(data.message, true);
  }
}

function enterRole(role) {
  state.selectedRole = role;
  state.expandedConsultationId = null;
  state.activeExpertId = null;
  setStep('workspace');
  loadExperts();
  loadConsultations();
}

function getStatusMeta(status) {
  const normalized = String(status || '').toLowerCase();
  const map = {
    inviting: { label: '邀约中', className: 'status-inviting' },
    pending: { label: '待回复', className: 'status-pending' },
    p: { label: '已同意', className: 'status-agreed' },
    m: { label: '已拒绝', className: 'status-rejected' },
    u: { label: '超时未回', className: 'status-timeout' },
    completed: { label: '已完成', className: 'status-completed' },
    fallback: { label: '待人工', className: 'status-fallback' },
    cancelled: { label: '已撤销', className: 'status-cancelled' }
  };
  return map[normalized] || { label: status || '未知', className: 'status-unknown' };
}

function renderStatusBadge(status) {
  const meta = getStatusMeta(status);
  return `<span class="status-badge ${meta.className}">${meta.label}</span>`;
}

function getPatientInfoDisplay(consultation) {
  const infoItems = [
    ['视力', consultation.visualAcuity],
    ['眼压', consultation.intraocularPressure],
    ['视野', consultation.visualField],
    ['眼轴', consultation.axialLength],
    ['裂隙灯', consultation.slitLamp],
    ['前置镜/眼底', consultation.fundusExam],
    ['OCT', consultation.oct],
    ['超声', consultation.ultrasound],
    ['补充说明', consultation.additionalNote]
  ].filter(([, value]) => value);
  return infoItems.length ? infoItems.map(([label, value]) => `${label}:${value}`).join('｜') : '未录入';
}

function getProgressMeta(consultation) {
  const targetCount = Math.max(1, Number((consultation.requiredDepartments || []).reduce((sum, item) => sum + Number(item.count || 0), 0) || consultation.requestedDoctorCount || 3));
  const agreedCount = Number(consultation.agreedCount || 0);
  const percent = Math.min(100, Math.round((agreedCount / targetCount) * 100));
  const stageIndex = consultation.status === 'completed' || agreedCount >= targetCount ? 3 : (consultation.invites?.length ? 1 : 0);
  const labels = ['申请已提交', '邀约已发出', '已收到回复', '已完成/待人工'];
  return { percent, stageIndex, labels, currentLabel: labels[Math.min(stageIndex, labels.length - 1)] };
}

function renderProgressTrack(consultation) {
  const { percent, stageIndex, labels, currentLabel } = getProgressMeta(consultation);
  return `
    <div class="progress-card">
      <div class="progress-head">
        <strong>${currentLabel}</strong>
        <span>${percent}%</span>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${percent}%"></div></div>
      <div class="timeline">
        ${labels.map((label, index) => `<div class="timeline-step ${index <= stageIndex ? 'active' : ''}"><span class="timeline-dot"></span><span>${label}</span></div>`).join('')}
      </div>
    </div>
  `;
}

function renderInlineDetail(consultation, expanded) {
  return `
    <div class="inline-detail-wrap ${expanded ? 'expanded' : 'collapsed'}">
      <div class="inline-detail-card">
        <div class="section-title">会诊申请单详情</div>
        <div class="inline-detail-grid">
          <div class="detail-item"><strong>患者姓名</strong><span>${consultation.patientName || '—'}</span></div>
          <div class="detail-item"><strong>年龄/性别</strong><span>${consultation.age || '—'} / ${consultation.gender || '—'}</span></div>
          <div class="detail-item"><strong>科室</strong><span>${consultation.department || '—'}</span></div>
          <div class="detail-item"><strong>会诊时间</strong><span>${consultation.consultationTime || '—'}</span></div>
          <div class="detail-item"><strong>会诊地点</strong><span>${consultation.consultationLocation || '—'}</span></div>
          <div class="detail-item"><strong>拟诊/现病史</strong><span>${consultation.diagnosis || '—'}</span></div>
          <div class="detail-item"><strong>既往史</strong><span>${consultation.history || '—'}</span></div>
          <div class="detail-item"><strong>家族史</strong><span>${consultation.familyHistory || '—'}</span></div>
          <div class="detail-item"><strong>会诊原因</strong><span>${consultation.requestReason || '—'}</span></div>
          <div class="detail-item"><strong>患者基本信息</strong><span>${getPatientInfoDisplay(consultation)}</span></div>
          <div class="detail-item"><strong>科室要求</strong><span>${(consultation.requiredDepartments || []).map((item) => `${item.department} ${item.count}名`).join('；') || '—'}</span></div>
          <div class="detail-item"><strong>指定专家</strong><span>${(consultation.requiredExpertRefs || []).map((expert) => `${expert.name}(${expert.id})`).join('；') || '无'}</span></div>
        </div>
        <div class="detail-item"><strong>会诊记录</strong><div class="record-log">${(consultation.records || []).length ? consultation.records.map((record) => `<div>${record.time}：${record.text}</div>`).join('') : '<div>暂无记录</div>'}</div></div>
        ${state.selectedRole === 'sponsor' ? `
        <div class="consult-actions">
          <button type="button" class="secondary-btn" data-print-consultation="${consultation.id}">打印</button>
          <button type="button" class="secondary-btn" data-archive-consultation="${consultation.id}">${consultation.archived ? '取消归档' : '归档'}</button>
          <button type="button" class="secondary-btn" data-record-consultation="${consultation.id}">新增记录</button>
        </div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderInviteeRecordDetail(consultation, expanded) {
  return `
    <div class="invitee-record-popover ${expanded ? 'show' : ''}">
      <div class="consult-meta">发出申请科室：${consultation.department || '未填'}</div>
      <div class="consult-meta">会诊原因：${consultation.requestReason || '未填'}</div>
      <div class="consult-meta">会诊时间：${consultation.consultationTime || '待定'}</div>
      <div class="consult-meta">会诊地点：${consultation.consultationLocation || '待定'}</div>
      <div class="consult-meta">患者基本信息：${getPatientInfoDisplay(consultation)}</div>
    </div>
  `;
}

function isToday(timestamp) {
  if (!timestamp) return false;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

function toggleConsultationDetail(consultationId) {
  state.expandedConsultationId = state.expandedConsultationId === consultationId ? null : consultationId;
  renderViews();
}

function renderDepartmentRows() {
  const rowsContainer = document.getElementById('departmentRows');
  if (!rowsContainer) return;
  if (!rowsContainer.dataset.initialized) {
    rowsContainer.dataset.initialized = 'true';
  }
  const rows = rowsContainer.querySelectorAll('.department-row');
  if (!rows.length) {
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
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3" selected>3</option>
          <option value="4">4</option>
          <option value="5">5</option>
        </select>
        <button type="button" class="remove-row">移除</button>
      </div>
    `).join('');
  }
}

function addDepartmentRow() {
  const rowsContainer = document.getElementById('departmentRows');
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
      <option value="1">1</option>
      <option value="2">2</option>
      <option value="3" selected>3</option>
      <option value="4">4</option>
      <option value="5">5</option>
    </select>
    <button type="button" class="remove-row">移除</button>
  `;
  rowsContainer.appendChild(row);
}

function buildExpertOptions(experts) {
  const datalist = document.getElementById('expertOptions');
  if (!datalist) return;
  datalist.innerHTML = experts.map((expert) => `<option value="${expert.name} (${expert.department})"></option>`).join('');
}

function renderExpertPool(experts) {
  const container = document.getElementById('expertList');
  if (!container) return;
  const eligible = experts.filter((expert) => /副主任医师|主任医师/.test(expert.level || ''));
  const grouped = eligible.reduce((acc, expert) => {
    if (!acc[expert.department]) acc[expert.department] = [];
    acc[expert.department].push(expert);
    return acc;
  }, {});
  container.innerHTML = Object.entries(grouped).map(([department, items]) => `
    <div class="expert-group team-group">
      <h3 class="team-title">${department}</h3>
      ${items.map((expert) => `
        <div class="expert-doctor-row">
          <button type="button" class="expert-name-btn" data-toggle-expert="${expert.id}">${expert.name}</button>
          <div class="expert-popover ${state.activeExpertId === expert.id ? 'show' : ''}">
            <div class="consult-meta">擅长：${expert.specialty}</div>
            <div class="consult-meta">职称：${expert.title} · ${expert.level}</div>
            <div class="consult-meta">出诊：${expert.schedule}</div>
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

function renderSponsorConsultations(consultations) {
  const container = document.getElementById('consultationList');
  if (!container) return;
  container.innerHTML = consultations.map((consultation) => `
    <div class="consult-card">
      <div class="consult-head">
        <div>
          <div class="consult-patient">${consultation.patientName}</div>
          <div class="consult-meta">${consultation.diagnosis || '待补充'} · ${consultation.requestReason || '会诊申请'}</div>
        </div>
        ${renderStatusBadge(consultation.status)}
      </div>
      <div class="consult-grid">
        <div>同意：${consultation.agreedCount}</div>
        <div>拒绝：${consultation.rejectedCount}</div>
        <div>未回：${consultation.timeoutCount}</div>
        <div>会诊时间：${consultation.consultationTime || '待定'}</div>
      </div>
      <div class="consult-meta">科室要求：${(consultation.requiredDepartments || []).map((item) => `${item.department} ${item.count}名`).join('；') || '未设置'}</div>
      <div class="consult-meta">指定专家：${(consultation.requiredExpertRefs || []).map((expert) => `${expert.name}(${expert.id})`).join('；') || '无'}</div>
      <div class="consult-meta">患者基本信息：${getPatientInfoDisplay(consultation)}</div>
      ${renderProgressTrack(consultation)}
      <div class="consult-meta">邀请：${consultation.invites.map((invite) => `${invite.expertName}:${invite.status}`).join(' | ')}</div>
      <div class="detail-link-row"><a href="#" class="consult-link" data-open-detail="${consultation.id}">查看 ${consultation.patientName} 详情</a></div>
      ${renderInlineDetail(consultation, state.expandedConsultationId === consultation.id)}
      <div class="consult-actions">
        <button type="button" class="secondary-btn" data-print-consultation="${consultation.id}">打印</button>
        <button type="button" class="secondary-btn" data-archive-consultation="${consultation.id}">${consultation.archived ? '取消归档' : '归档'}</button>
        <button type="button" class="secondary-btn" data-record-consultation="${consultation.id}">新增记录</button>
      </div>
    </div>
  `).join('');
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

function getInviteeEntries(consultations) {
  return consultations.flatMap((consultation) => (consultation.invites || []).map((invite) => ({ ...invite, consultation })));
}

function renderInviteeView(consultations) {
  const select = document.getElementById('inviteeSelect');
  const list = document.getElementById('inviteeList');
  const summary = document.getElementById('inviteeSummary');
  const reminderList = document.getElementById('inviteeReminderList');
  const quickStats = document.getElementById('inviteeQuickStats');
  const todoList = document.getElementById('inviteeTodoList');
  const handledList = document.getElementById('inviteeHandledList');
  const processedRecords = document.getElementById('inviteeProcessedRecords');
  const popup = document.getElementById('invitePopup');
  if (!select || !list || !summary || !reminderList || !quickStats || !todoList || !handledList || !processedRecords || !popup) return;

  const allInviteeEntries = getInviteeEntries(consultations);
  if (!allInviteeEntries.length) {
    select.innerHTML = '<option value="">暂无会诊记录</option>';
    list.innerHTML = '<div class="card">当前没有待处理会诊邀请。</div>';
    summary.innerHTML = '<div class="summary-card">暂无待处理邀请。</div>';
    reminderList.innerHTML = '';
    quickStats.innerHTML = '<div class="quick-pill">今日无待回复</div>';
    todoList.innerHTML = '<div class="task-empty">暂无待办事项。</div>';
    handledList.innerHTML = '<div class="task-empty">暂无已处理事项。</div>';
    processedRecords.innerHTML = '<div class="task-empty">暂无今日处理记录。</div>';
    return;
  }

  const expertMap = new Map();
  allInviteeEntries.forEach((item) => {
    if (!expertMap.has(item.expertId)) expertMap.set(item.expertId, item.expertName);
  });
  const experts = [...expertMap.entries()].map(([id, name]) => ({ id, name }));
  const selectedExpertId = state.inviteeSelectedExpertId || select.value || experts[0].id;
  const resolvedExpertId = experts.some((item) => item.id === selectedExpertId) ? selectedExpertId : experts[0].id;
  const currentExpertEntries = allInviteeEntries.filter((item) => item.expertId === resolvedExpertId);
  const pendingEntries = currentExpertEntries.filter((item) => item.status === 'pending' || item.note === '即将超时' || item.note === '超时未回');
  const fallbackEntry = pendingEntries[0] || currentExpertEntries[0];
  const selectedValue = state.inviteeSelectedEntryId || fallbackEntry.id;
  const current = pendingEntries.find((item) => item.id === selectedValue) || currentExpertEntries.find((item) => item.id === selectedValue) || fallbackEntry;

  const stats = {
    totalInvites: currentExpertEntries.length,
    accepted: currentExpertEntries.filter((item) => item.status === 'P').length,
    declined: currentExpertEntries.filter((item) => item.status === 'M' || item.note === '已拒绝').length,
    pending: currentExpertEntries.filter((item) => item.status === 'pending').length,
    reminder: currentExpertEntries.filter((item) => item.note === '即将超时' || item.note === '超时未回').length
  };

  select.innerHTML = experts.map((item) => `<option value="${item.id}">${item.name}</option>`).join('');
  select.value = resolvedExpertId;
  state.inviteeSelectedExpertId = resolvedExpertId;
  state.inviteeSelectedEntryId = current.id;

  summary.innerHTML = `
    <div class="summary-card">
      <strong>${current.expertName}</strong>
      <div class="consult-meta">总邀请：${stats.totalInvites}｜已同意：${stats.accepted}｜总拒绝：${stats.declined}｜待回复：${stats.pending}｜提醒：${stats.reminder}</div>
    </div>
  `;
  quickStats.innerHTML = `
    <div class="quick-pill">今日待回复 ${stats.pending}</div>
    <div class="quick-pill">超时提醒 ${stats.reminder}</div>
    <div class="quick-pill">总拒绝 ${stats.declined}</div>
  `;

  const reminderEntries = currentExpertEntries.filter((item) => item.note === '即将超时' || item.note === '超时未回').map((item) => `
    <div class="reminder-item">
      <strong>${item.consultation.patientName}</strong>
      <div class="consult-meta">${item.note} · ${item.consultation.requestReason || '会诊申请'}</div>
    </div>
  `).join('');
  reminderList.innerHTML = reminderEntries || '<div class="reminder-item">暂无提醒事项。</div>';
  const pendingTodoEntries = currentExpertEntries.filter((item) => item.status === 'pending' || item.note === '即将超时' || item.note === '超时未回').slice(0, 6);
  const handledEntries = currentExpertEntries.filter((item) => item.status === 'P' || item.status === 'M' || item.note === '已同意' || item.note === '已拒绝' || item.note === '已撤销').slice(0, 6);
  todoList.innerHTML = pendingTodoEntries.length ? pendingTodoEntries.map((item) => `
    <div class="task-item">
      <strong>${item.consultation.patientName}</strong>
      <div class="consult-meta">${item.note || '待回复'} · ${item.consultation.requestReason || '会诊申请'}</div>
    </div>
  `).join('') : '<div class="task-empty">暂无待办事项。</div>';
  handledList.innerHTML = handledEntries.length ? handledEntries.map((item) => `
    <div class="task-item">
      <strong>${item.consultation.patientName}</strong>
      <div class="consult-meta">${item.note || '已处理'} · ${item.consultation.requestReason || '会诊申请'}</div>
    </div>
  `).join('') : '<div class="task-empty">暂无已处理事项。</div>';

  const processedTodayEntries = currentExpertEntries.filter((item) => (item.status === 'P' || item.status === 'M') && isToday(item.respondedAt));
  processedRecords.innerHTML = processedTodayEntries.length ? processedTodayEntries.map((item) => `
    <div class="task-item invitee-record-item">
      <strong>${item.consultation.patientName}</strong>
      <div class="consult-meta">发出申请科室：${item.consultation.department || '未填'}</div>
      <div class="consult-meta">会诊原因：${item.consultation.requestReason || '未填'}</div>
      <div class="consult-meta">会诊时间/地点：${item.consultation.consultationTime || '待定'} · ${item.consultation.consultationLocation || '待定'}</div>
      <div class="detail-link-row"><a href="#" class="consult-link" data-open-invitee-record-detail="${item.consultation.id}">查看 ${item.consultation.patientName} 详情</a></div>
      ${renderInviteeRecordDetail(item.consultation, state.activeInviteeRecordConsultationId === item.consultation.id)}
    </div>
  `).join('') : '<div class="task-empty">暂无今日处理记录。</div>';

  list.innerHTML = `
    <div class="consult-card">
      <div class="consult-head">
        <div>
          <div class="invitee-patient">${current.consultation.patientName} ${current.consultation.age || ''}岁</div>
          <div class="consult-meta">会诊原因：${current.consultation.requestReason || '待补充'}</div>
        </div>
        ${renderStatusBadge(current.status)}
      </div>
      <div class="consult-meta">患者基本信息：${getPatientInfoDisplay(current.consultation)}</div>
      ${renderProgressTrack(current.consultation)}
      <div class="consult-meta">会诊时间：${current.consultation.consultationTime || '待定'}｜地点：${current.consultation.consultationLocation || '待定'}</div>
      <div class="consult-meta">备注：${current.note || '待回复'}</div>
      <div class="detail-link-row"><a href="#" class="consult-link" data-open-detail="${current.consultation.id}">查看 ${current.consultation.patientName} 详情</a></div>
      ${renderInlineDetail(current.consultation, state.expandedConsultationId === current.consultation.id)}
      <div class="consult-actions">
        ${current.status === 'pending' ? `
        <button data-id="${current.consultation.id}" data-expert="${current.expertId}" data-status="P">同意</button>
        <button data-id="${current.consultation.id}" data-expert="${current.expertId}" data-status="M">拒绝</button>
        ` : '<span class="task-empty">该会诊已处理，可在“今日处理记录”回看。</span>'}
      </div>
    </div>
  `;

  const pendingIds = new Set(currentExpertEntries.filter((item) => item.status === 'pending').map((item) => item.id));
  const newIds = [...pendingIds].filter((id) => !state.lastSeenInviteIds.has(id));
  if (state.invitePopupInitialized && newIds.length) {
    const entry = pendingEntries.find((item) => item.id === newIds[0]);
    if (entry) {
      popup.innerHTML = `
        <div class="popup-card">
          <div class="popup-title">院内会诊通知</div>
          <strong>${entry.consultation.patientName} ${entry.consultation.age || ''}岁</strong>
          <div>${entry.consultation.requestReason || '请尽快回复'}</div>
          <div>请及时处理，避免超时。</div>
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

async function createConsultation(event) {
  event.preventDefault();
  if (!window.confirm('申请信息是否确认无误并提交？')) return;
  const form = event.target;
  const body = Object.fromEntries(new FormData(form));
  const departmentNames = Array.from(form.querySelectorAll('select[name="departmentName[]"]')).map((select) => select.value);
  const departmentCounts = Array.from(form.querySelectorAll('select[name="departmentCount[]"]')).map((select) => Number(select.value));
  const requiredDepartments = departmentNames.map((name, index) => ({ department: name, count: departmentCounts[index] || 1 })).filter((item) => item.department);
  const requiredExpertNames = body.requiredExpertInput ? body.requiredExpertInput.split(/[、,;；|]/).map((item) => item.trim()).filter(Boolean) : [];
  body.requiredDepartments = requiredDepartments;
  body.requiredExpertNames = requiredExpertNames;
  body.requiredExperts = [];
  const response = await fetch('/api/consultations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const consultation = await response.json();
  if (consultation.id) {
    loadConsultations();
  }
}

async function respondToInvite(event) {
  const button = event.target;
  const consultationId = button.dataset.id;
  const expertId = button.dataset.expert;
  const status = button.dataset.status;
  const actionText = status === 'P' ? '同意' : '拒绝';
  if (!window.confirm(`确认要${actionText}该会诊申请吗？`)) return;
  const response = await fetch(`/api/consultations/${consultationId}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expertId, status })
  });
  if (response.ok) {
    loadConsultations();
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

document.getElementById('loginBtn').addEventListener('click', login);
document.getElementById('consultationForm').addEventListener('submit', createConsultation);
document.getElementById('addDepartmentRow').addEventListener('click', addDepartmentRow);
document.getElementById('navPrev').addEventListener('click', () => navigateStep('prev'));
document.getElementById('navNext').addEventListener('click', () => navigateStep('next'));
document.querySelectorAll('.role-btn').forEach((button) => {
  button.addEventListener('click', () => {
    enterRole(button.dataset.role);
  });
});
document.addEventListener('click', (event) => {
  if (event.target.classList.contains('remove-row')) {
    event.target.parentElement.remove();
    return;
  }
  if (event.target.closest('[data-open-detail]')) {
    event.preventDefault();
    const target = event.target.closest('[data-open-detail]');
    toggleConsultationDetail(target.dataset.openDetail);
    return;
  }
  if (event.target.closest('[data-open-invitee-record-detail]')) {
    event.preventDefault();
    const target = event.target.closest('[data-open-invitee-record-detail]');
    const consultationId = target.dataset.openInviteeRecordDetail;
    state.activeInviteeRecordConsultationId = state.activeInviteeRecordConsultationId === consultationId ? null : consultationId;
    renderInviteeView(state.consultations || []);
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
    const consultation = (state.consultations || []).find((item) => item.id === target.dataset.archiveConsultation);
    if (consultation) {
      toggleArchiveState(consultation.id);
    }
    return;
  }
  if (event.target.closest('[data-record-consultation]')) {
    const target = event.target.closest('[data-record-consultation]');
    const consultation = (state.consultations || []).find((item) => item.id === target.dataset.recordConsultation);
    if (consultation) {
      const text = prompt('请输入记录内容', '已记录');
      if (text) {
        addConsultationRecord(consultation.id, text);
      }
    }
    return;
  }
  if (event.target.tagName === 'BUTTON' && event.target.dataset.id && event.target.dataset.expert) {
    respondToInvite(event);
  }
});
document.getElementById('inviteeSelect').addEventListener('change', (event) => {
  state.inviteeSelectedExpertId = event.target.value;
  state.inviteeSelectedEntryId = null;
  renderInviteeView(state.consultations || []);
});
renderDepartmentRows();
setStep('login');
