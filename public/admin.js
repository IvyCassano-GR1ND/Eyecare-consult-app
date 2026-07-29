const adminState = {
  token: null,
  currentUser: null,
  expandedId: null,
  rows: []
};

function byId(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateTime(timestamp) {
  if (!timestamp) return '未知时间';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '未知时间';
  return date.toLocaleString('zh-CN');
}

function getPatientDisplayName(item) {
  const name = String(item.patientName || '').trim();
  if (name) return name;
  const id = String(item.id || '');
  return id ? `患者${id.slice(-4)}` : '未命名患者';
}

function renderManagementList() {
  const list = byId('managementList');
  if (!list) return;
  if (!adminState.rows.length) {
    list.innerHTML = '<div class="card">暂无已归档会诊数据。</div>';
    return;
  }

  list.innerHTML = adminState.rows.map((item) => {
    const expanded = adminState.expandedId === item.id;
    const participants = (item.finalParticipants || []).map((row) => `${escapeHtml(row.department || '')}-${escapeHtml(row.name || '')}`).join('；') || '无';
    return `
      <div class="consult-card sponsor-patient-card">
        <button type="button" class="patient-list-row" data-toggle-item="${item.id}">
          <div class="patient-list-main">
            <div class="consult-patient">${escapeHtml(getPatientDisplayName(item))}</div>
            <div class="consult-meta">性别 ${escapeHtml(item.gender || '—')} · 年龄 ${escapeHtml(String(item.age || '—'))}</div>
            <div class="consult-meta">归档时间：${escapeHtml(formatDateTime(item.archivedAt))}</div>
          </div>
          <div class="patient-list-side">
            <span class="status-badge status-completed">已归档</span>
            <span class="consult-link">${expanded ? '收起' : '查看详情'}</span>
          </div>
        </button>
        <div class="inline-detail-wrap ${expanded ? 'expanded' : 'collapsed'}">
          <div class="inline-detail-card">
            <div class="section-title">会诊申请单</div>
            <div class="consult-meta">会诊原因：${escapeHtml(item.requestReason || '—')}</div>
            <div class="consult-meta">科室要求：${(item.requiredDepartments || []).map((row) => `${escapeHtml(row.department || '')} ${Number(row.count || 0)}名`).join('；') || '—'}</div>
            <div class="consult-meta">指定专家：${(item.requiredExpertRefs || []).map((row) => `${escapeHtml(row.name || '')}(${escapeHtml(row.id || '')})`).join('；') || '无'}</div>
            <div class="section-title">会诊时间地点确认单</div>
            <div class="consult-meta">会诊时间：${escapeHtml(item.finalConsultationTime || '未填写')} ｜ 地点：${escapeHtml(item.finalConsultationLocation || '未填写')}</div>
            <div class="consult-meta">最终参与会诊人员：${participants}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function loadManagementRows() {
  const response = await fetch('/api/management/consultations');
  const rows = await response.json();
  adminState.rows = Array.isArray(rows) ? rows : [];
  renderManagementList();
}

function setNotice(message, isError = false) {
  const notice = byId('adminNotice');
  if (!notice) return;
  notice.textContent = message;
  notice.style.color = isError ? '#b42318' : '#1f4f8b';
}

async function lookupAdminName() {
  const workId = byId('adminWorkId')?.value?.trim() || '';
  const nameInput = byId('adminName');
  if (!nameInput) return;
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

async function loginAdmin() {
  const workId = byId('adminWorkId')?.value?.trim() || '';
  const password = byId('adminPassword')?.value?.trim() || '';
  if (!/^\d{6}$/.test(password) && workId !== 'admin') {
    setNotice('密码需为六位数字', true);
    return;
  }
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workId, password })
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    setNotice(data.message || '登录失败', true);
    return;
  }

  adminState.token = data.user.workId;
  adminState.currentUser = data.user;
  byId('adminLoginCard')?.classList.add('hidden');
  byId('adminApp')?.classList.remove('hidden');
  byId('adminUserBadge').textContent = `当前登录：${data.user.name}（${data.user.workId}）`;
  await loadManagementRows();
}

document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-toggle-item]');
  if (toggle) {
    const id = toggle.dataset.toggleItem;
    adminState.expandedId = adminState.expandedId === id ? null : id;
    renderManagementList();
  }
});

byId('adminLoginBtn')?.addEventListener('click', loginAdmin);
byId('adminWorkId')?.addEventListener('input', lookupAdminName);
lookupAdminName();
