const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { getTargetInviteCount } = require('./lib/consultationWorkflow');
const { normalizeConsultation } = require('./lib/consultationViewModel');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.EYECONSULT_DATA_DIR ? path.resolve(process.env.EYECONSULT_DATA_DIR) : path.join(__dirname, 'data');
const CONSULTATIONS_FILE = path.join(DATA_DIR, 'consultations.json');
const EXPERTS_FILE = path.join(DATA_DIR, 'experts.json');
const RESET_STATE_FILE = path.join(DATA_DIR, '.reset-state.json');
const WECHAT_BINDINGS_FILE = path.join(DATA_DIR, 'wechat-bindings.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const WECHAT_MINI_APP_ID = String(process.env.WECHAT_MINI_APP_ID || '').trim();
const WECHAT_MINI_APP_SECRET = String(process.env.WECHAT_MINI_APP_SECRET || '').trim();
const WECHAT_BIND_STRICT = String(process.env.WECHAT_BIND_STRICT || '').trim() === 'true';
const WECHAT_SUBSCRIBE_TEMPLATE_ID = String(process.env.WECHAT_SUBSCRIBE_TEMPLATE_ID || '').trim();
const WECHAT_MINI_PAGE_PATH = String(process.env.WECHAT_MINI_PAGE_PATH || 'pages/invitee/index').trim();

const wxAccessTokenCache = {
  token: '',
  expiresAt: 0
};

const LOGIN_USERS = [
  { workId: 'admin', password: '123456', name: '会诊发起人', roleHint: 'sponsor' },
  { workId: '002831', password: '123456', name: '李树宁', roleHint: 'invitee' },
  { workId: '002832', password: '123456', name: '李晓梅', roleHint: 'invitee' },
  { workId: '009102', password: '654321', name: '周建军', roleHint: 'invitee' },
  { workId: '009103', password: '654322', name: '陈志强', roleHint: 'invitee' },
  { workId: '009104', password: '654323', name: '许沛然', roleHint: 'invitee' },
  { workId: '13800138001', password: '135790', name: '王海燕', roleHint: 'invitee' },
  { workId: 'doctor008', password: '888666', name: '冯雅琪', roleHint: 'invitee' }
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

const BEIJING_TZ = 'Asia/Shanghai';

function getBeijingParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BEIJING_TZ,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts = formatter.formatToParts(date).reduce((acc, item) => {
    acc[item.type] = item.value;
    return acc;
  }, {});
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second)
  };
}

function beijingTimeToUtcMs(year, month, day, hour, minute = 0, second = 0) {
  return Date.UTC(year, month - 1, day, hour - 8, minute, second);
}

function shiftBeijingDate(year, month, day, daysToShift) {
  const shiftedUtc = Date.UTC(year, month - 1, day + daysToShift, 0, 0, 0);
  const shifted = new Date(shiftedUtc);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate()
  };
}

function getSlotStartUtcMs(nowMs = Date.now()) {
  const current = getBeijingParts(new Date(nowMs));
  if (current.hour >= 7 && current.hour < 12) {
    return beijingTimeToUtcMs(current.year, current.month, current.day, 7);
  }
  if (current.hour >= 12 && current.hour < 19) {
    return beijingTimeToUtcMs(current.year, current.month, current.day, 12);
  }
  if (current.hour >= 19) {
    return beijingTimeToUtcMs(current.year, current.month, current.day, 19);
  }
  const previousDay = shiftBeijingDate(current.year, current.month, current.day, -1);
  return beijingTimeToUtcMs(previousDay.year, previousDay.month, previousDay.day, 19);
}

function getNextSlotUtcMs(slotStartMs) {
  const slot = getBeijingParts(new Date(slotStartMs));
  if (slot.hour === 7) {
    return beijingTimeToUtcMs(slot.year, slot.month, slot.day, 12);
  }
  if (slot.hour === 12) {
    return beijingTimeToUtcMs(slot.year, slot.month, slot.day, 19);
  }
  const nextDay = shiftBeijingDate(slot.year, slot.month, slot.day, 1);
  return beijingTimeToUtcMs(nextDay.year, nextDay.month, nextDay.day, 7);
}

function getSlotLabel(slotAtMs) {
  const slot = getBeijingParts(new Date(slotAtMs || Date.now()));
  const hour = String(Number(slot.hour || 0)).padStart(2, '0');
  return `${hour}:00`;
}

function buildSendPlan(nowMs = Date.now()) {
  const firstSlot = getSlotStartUtcMs(nowMs);
  const secondSlot = getNextSlotUtcMs(firstSlot);
  const thirdSlot = getNextSlotUtcMs(secondSlot);
  return [
    { slotAt: firstSlot, sentAt: nowMs },
    { slotAt: secondSlot, sentAt: null },
    { slotAt: thirdSlot, sentAt: null }
  ];
}

function getSentCount(sendPlan) {
  return (sendPlan || []).filter((item) => item && item.sentAt).length;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_error) {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function applyConsultationResetIfNeeded() {
  ensureDataDir();
  const resetToken = String(process.env.EYECONSULT_RESET_TOKEN || '').trim();
  if (!resetToken) {
    return false;
  }

  const resetState = readJson(RESET_STATE_FILE, {});
  if (resetState.consultationsResetToken === resetToken) {
    return false;
  }

  writeJson(CONSULTATIONS_FILE, []);
  writeJson(RESET_STATE_FILE, {
    ...resetState,
    consultationsResetToken: resetToken,
    consultationsResetAt: new Date().toISOString()
  });
  return true;
}

function seedExperts() {
  return [
    { id: 'exp-001', name: '周建军', department: '眼底病', title: '主任医师', level: '副主任医师', specialty: '糖尿病视网膜病变', schedule: '周一/周三 09:00-12:00', available: true },
    { id: 'exp-002', name: '李晓梅', department: '角膜病', title: '教授', level: '主任医师', specialty: '角膜移植与干眼综合治疗', schedule: '周二/周四 14:00-17:00', available: true },
    { id: 'exp-003', name: '陈志强', department: '青光眼', title: '主任医师', level: '副主任医师', specialty: '青光眼手术与视野评估', schedule: '周一/周五 10:00-13:00', available: true },
    { id: 'exp-004', name: '王海燕', department: '眼整形', title: '副主任医师', level: '副主任医师', specialty: '眼整形与眼眶疾病', schedule: '周三/周六 09:00-11:00', available: true },
    { id: 'exp-005', name: '冯雅琪', department: '眼底病', title: '主任医师', level: '主任医师', specialty: '玻璃体手术与视网膜前沿治疗', schedule: '周二/周四 08:00-12:00', available: true },
    { id: 'exp-006', name: '许沛然', department: '白内障', title: '教授', level: '主任医师', specialty: '超声乳化白内障', schedule: '周五 13:00-16:00', available: true },
    { id: 'exp-007', name: '李树宁', department: '青光眼', title: '主任医师', level: '主任医师', specialty: '擅长各类眼科疾病的诊断和治疗，尤其在成人和儿童青光眼疾病的诊治领域，具有深厚的临床经验和专业造诣。', schedule: '亦庄院区眼科专家出诊，具体以门诊公布为准', available: true }
  ];
}

function mergeExperts(existingExperts, seededExperts) {
  const merged = new Map();
  seededExperts.forEach((expert) => merged.set(expert.id, expert));
  existingExperts.forEach((expert) => {
    merged.set(expert.id, { ...merged.get(expert.id), ...expert });
  });
  return [...merged.values()];
}

function findLoginUser(workId) {
  const normalized = String(workId || '').trim();
  return LOGIN_USERS.find((user) => user.workId === normalized);
}

function findLoginUserByName(name) {
  const normalized = String(name || '').trim();
  if (!normalized) return null;
  return LOGIN_USERS.find((user) => user.name === normalized);
}

function getLoginHints() {
  return LOGIN_USERS.map((user) => ({ workId: user.workId, name: user.name, password: user.password, roleHint: user.roleHint }));
}

function getWechatBindings() {
  ensureDataDir();
  const list = readJson(WECHAT_BINDINGS_FILE, []);
  if (!Array.isArray(list)) return [];
  return list;
}

function saveWechatBindings(bindings) {
  ensureDataDir();
  writeJson(WECHAT_BINDINGS_FILE, bindings);
}

function getBindingByOpenId(openid) {
  const normalized = String(openid || '').trim();
  if (!normalized) return null;
  return getWechatBindings().find((item) => item.openid === normalized) || null;
}

function upsertWechatBinding({ openid, workId, name, roleHint, templateId, subscriptionAgreed }) {
  const normalizedOpenid = String(openid || '').trim();
  const normalizedWorkId = String(workId || '').trim();
  if (!normalizedOpenid || !normalizedWorkId) return null;

  const bindings = getWechatBindings();
  const existingIndex = bindings.findIndex((item) => item.openid === normalizedOpenid || item.workId === normalizedWorkId);
  const next = {
    openid: normalizedOpenid,
    workId: normalizedWorkId,
    name: String(name || '').trim(),
    roleHint: String(roleHint || '').trim(),
    templateId: String(templateId || '').trim(),
    subscriptionAgreed: Boolean(subscriptionAgreed),
    updatedAt: new Date().toISOString()
  };

  if (existingIndex >= 0) {
    bindings[existingIndex] = { ...bindings[existingIndex], ...next };
  } else {
    bindings.push(next);
  }
  saveWechatBindings(bindings);
  return next;
}

function hasWechatConfig() {
  return Boolean(WECHAT_MINI_APP_ID && WECHAT_MINI_APP_SECRET);
}

function getLocalWechatOpenId(user) {
  if (!user || WECHAT_BIND_STRICT) return '';
  return `local-openid-${user.workId}`;
}

async function getWxCode2Session(code) {
  if (!hasWechatConfig()) {
    throw new Error('未配置微信小程序 AppID/Secret');
  }
  const normalizedCode = String(code || '').trim();
  if (!normalizedCode) {
    throw new Error('缺少微信登录 code');
  }

  const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(WECHAT_MINI_APP_ID)}&secret=${encodeURIComponent(WECHAT_MINI_APP_SECRET)}&js_code=${encodeURIComponent(normalizedCode)}&grant_type=authorization_code`;
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok || data.errcode) {
    throw new Error(`微信登录失败: ${data.errmsg || response.statusText}`);
  }
  return data;
}

async function getWxAccessToken() {
  if (!hasWechatConfig()) {
    throw new Error('未配置微信小程序 AppID/Secret');
  }
  const now = Date.now();
  if (wxAccessTokenCache.token && wxAccessTokenCache.expiresAt - now > 60 * 1000) {
    return wxAccessTokenCache.token;
  }

  const tokenUrl = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(WECHAT_MINI_APP_ID)}&secret=${encodeURIComponent(WECHAT_MINI_APP_SECRET)}`;
  const response = await fetch(tokenUrl);
  const data = await response.json();
  if (!response.ok || data.errcode || !data.access_token) {
    throw new Error(`获取微信 access_token 失败: ${data.errmsg || response.statusText}`);
  }

  wxAccessTokenCache.token = data.access_token;
  wxAccessTokenCache.expiresAt = Date.now() + (Number(data.expires_in || 7200) * 1000);
  return wxAccessTokenCache.token;
}

function getInviteAlertPayload(consultation, invite) {
  const patientName = String(consultation.patientName || '').trim() || `患者${String(consultation.id || '').slice(-4)}`;
  const stageText = invite.stage === 'round2' ? '时间地点确认' : '会诊申请';
  const reason = String(consultation.requestReason || '').trim() || '会诊申请';
  return {
    thing1: { value: `${patientName}-${stageText}`.slice(0, 20) },
    thing2: { value: reason.slice(0, 20) },
    thing3: { value: String(invite.department || '').slice(0, 20) },
    time4: { value: new Date().toLocaleString('zh-CN', { hour12: false }) }
  };
}

async function sendWechatSubscribeMessage({ openid, templateId, page, data }) {
  const resolvedTemplateId = String(templateId || '').trim() || WECHAT_SUBSCRIBE_TEMPLATE_ID;
  if (!resolvedTemplateId) {
    return { ok: false, skipped: true, reason: 'missing-template-id' };
  }
  const accessToken = await getWxAccessToken();
  const url = `https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(accessToken)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      touser: openid,
      template_id: resolvedTemplateId,
      page: page || WECHAT_MINI_PAGE_PATH,
      data
    })
  });
  const result = await response.json();
  if (!response.ok || result.errcode) {
    return { ok: false, skipped: false, reason: result.errmsg || response.statusText, code: result.errcode };
  }
  return { ok: true };
}

async function notifyInviteesForInvites(consultation, invites) {
  const targetInvites = (invites || []).filter((invite) => invite && invite.status === 'pending');
  if (!targetInvites.length) return;

  const bindings = getWechatBindings();
  const sendTasks = targetInvites.map(async (invite) => {
    const loginUser = findLoginUserByName(invite.expertName);
    if (!loginUser) return;
    const binding = bindings.find((item) => item.workId === loginUser.workId && item.openid);
    if (!binding) return;
    const payload = getInviteAlertPayload(consultation, invite);
    try {
      await sendWechatSubscribeMessage({
        openid: binding.openid,
        templateId: binding.templateId,
        page: WECHAT_MINI_PAGE_PATH,
        data: payload
      });
    } catch (error) {
      console.error('wechat notify failed', error.message || error);
    }
  });
  await Promise.allSettled(sendTasks);
}

function buildInviteeAlertList(consultations, workId) {
  const loginUser = findLoginUser(workId);
  if (!loginUser) return [];
  const name = loginUser.name;
  return (consultations || []).flatMap((consultation) => {
    const round1 = (consultation.invites || []).filter((invite) => invite.expertName === name && invite.status === 'pending');
    const round2 = ((consultation.secondRound && consultation.secondRound.invites) || []).filter((invite) => invite.expertName === name && invite.status === 'pending');
    return [...round1, ...round2].map((invite) => ({
      consultationId: consultation.id,
      expertId: invite.expertId,
      patientCode: consultation.patientCode || '',
      gender: consultation.gender || '',
      age: consultation.age || '',
      patientName: consultation.patientName || `患者${String(consultation.id || '').slice(-4)}`,
      stage: invite.stage || 'round1',
      department: invite.department || '',
      sourceDepartments: getSourceDepartments(consultation),
      requestReason: consultation.requestReason || '',
      manualRequired: Boolean(consultation.manualRequired),
      manualRequiredDepartments: consultation.manualRequiredDepartments || [],
      inviteId: invite.id,
      sentAt: invite.sentAt || 0
    }));
  }).sort((a, b) => Number(b.sentAt || 0) - Number(a.sentAt || 0));
}

function buildInviteeHistoryList(consultations, workId) {
  const loginUser = findLoginUser(workId);
  if (!loginUser) return [];
  return (consultations || []).flatMap((consultation) => {
    const buildHistory = (invite, stage) => ({ consultationId: consultation.id, expertId: invite.expertId, patientCode: consultation.patientCode || '', gender: consultation.gender || '', age: consultation.age || '', patientName: consultation.patientName || '', stage, department: invite.department || '', sourceDepartments: getSourceDepartments(consultation), requestReason: consultation.requestReason || '', inviteId: invite.id, status: invite.status, statusLabel: getInviteDecisionLabel(invite.status) });
    const round1 = (consultation.invites || []).filter((invite) => invite.expertName === loginUser.name && invite.status !== 'pending').map((invite) => buildHistory(invite, invite.stage || 'round1'));
    const round2 = (consultation.secondRound?.invites || []).filter((invite) => invite.expertName === loginUser.name && invite.status !== 'pending').map((invite) => buildHistory(invite, 'round2'));
    return round1.concat(round2);
  });
}

function getExperts() {
  ensureDataDir();
  const existingExperts = readJson(EXPERTS_FILE, []);
  const seededExperts = seedExperts();
  const experts = mergeExperts(existingExperts, seededExperts);
  if (JSON.stringify(existingExperts) !== JSON.stringify(experts)) {
    writeJson(EXPERTS_FILE, experts);
  }
  return experts;
}

function getConsultations() {
  ensureDataDir();
  let consultations = readJson(CONSULTATIONS_FILE, []);
  if (!consultations.length) {
    consultations = [];
    writeJson(CONSULTATIONS_FILE, consultations);
  }
  return consultations;
}

function saveConsultations(consultations) {
  ensureDataDir();
  writeJson(CONSULTATIONS_FILE, consultations);
}

const DEPARTMENT_CODES = {
  '眼底病': 'YD',
  '青光眼': 'QG',
  '角膜病': 'JM',
  '白内障': 'BN',
  '眼整形': 'YZ',
  '眼眶病': 'YK'
};

function getDepartmentCode(department) {
  const normalized = String(department || '').trim();
  if (DEPARTMENT_CODES[normalized]) return DEPARTMENT_CODES[normalized];
  return normalized.replace(/[^\u4e00-\u9fff]/g, '').slice(0, 2).toUpperCase() || 'PT';
}

function getConsultationCreatedAt(consultation) {
  if (consultation.createdAt) return Number(consultation.createdAt) || 0;
  const match = String(consultation.id || '').match(/(\d{10,})/);
  return match ? Number(match[1]) : 0;
}

function getPrimaryDepartment(consultation) {
  return String(consultation.department || consultation.requiredDepartments?.[0]?.department || '').trim();
}

function ensurePatientCodes(consultations) {
  const counters = {};
  consultations.forEach((consultation) => {
    const code = String(consultation.patientCode || '').trim();
    const match = code.match(/^[A-Z]+(\d{4})$/);
    if (match) {
      const prefix = code.slice(0, -4);
      counters[prefix] = Math.max(counters[prefix] || 0, Number(match[1]));
    }
  });
  const ordered = [...consultations].sort((a, b) => getConsultationCreatedAt(a) - getConsultationCreatedAt(b));
  let changed = false;
  ordered.forEach((consultation) => {
    if (consultation.patientCode) return;
    const prefix = getDepartmentCode(getPrimaryDepartment(consultation));
    counters[prefix] = (counters[prefix] || 0) + 1;
    consultation.patientCode = `${prefix}${String(counters[prefix]).padStart(4, '0')}`;
    changed = true;
  });
  return changed;
}

function getSourceDepartments(consultation) {
  return (consultation.requiredDepartments || []).map((row) => String(row.department || '').trim()).filter(Boolean);
}

function getInviteDecisionLabel(status) {
  if (status === 'P') return '同意';
  if (status === 'M') return '拒绝';
  if (status === 'U') return '已过期';
  return '待处理';
}

function isTodayBeijing(timestamp) {
  if (!timestamp) return false;
  const format = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: BEIJING_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
  return format(timestamp) === format(Date.now());
}

function buildEyeData(body, key) {
  return {
    L: String(body[`${key}L`] || '').trim(),
    R: String(body[`${key}R`] || '').trim()
  };
}

function eyeToText(eye) {
  if (!eye) return '';
  const left = String(eye.L || '').trim();
  const right = String(eye.R || '').trim();
  if (!left && !right) return '';
  return `L:${left || '未填'} / R:${right || '未填'}`;
}

function normalizePatientInfo(body) {
  const info = body.patientInfo || {};
  const visualAcuity = info.visualAcuity && typeof info.visualAcuity === 'object' ? info.visualAcuity : buildEyeData(body, 'visualAcuity');
  const intraocularPressure = info.intraocularPressure && typeof info.intraocularPressure === 'object' ? info.intraocularPressure : buildEyeData(body, 'intraocularPressure');
  const visualField = info.visualField && typeof info.visualField === 'object' ? info.visualField : buildEyeData(body, 'visualField');
  const axialLength = info.axialLength && typeof info.axialLength === 'object' ? info.axialLength : buildEyeData(body, 'axialLength');
  const slitLamp = info.slitLamp && typeof info.slitLamp === 'object' ? info.slitLamp : buildEyeData(body, 'slitLamp');
  const fundusExam = info.fundusExam && typeof info.fundusExam === 'object' ? info.fundusExam : buildEyeData(body, 'fundusExam');
  const octReport = info.octReport || {
    name: body.octReportName || '',
    originalDataUrl: body.octReportOriginal || '',
    previewDataUrl: body.octReportPreview || ''
  };
  const ultrasoundReport = info.ultrasoundReport || {
    name: body.ultrasoundReportName || '',
    originalDataUrl: body.ultrasoundReportOriginal || '',
    previewDataUrl: body.ultrasoundReportPreview || ''
  };
  return {
    visualAcuity,
    intraocularPressure,
    visualField,
    axialLength,
    slitLamp,
    fundusExam,
    octReport,
    ultrasoundReport,
    additionalNote: String(body.additionalNote || info.additionalNote || '').trim()
  };
}

function resolveRequiredExpertsFromNames(names, experts) {
  const resolved = [];
  (names || []).forEach((rawInput) => {
    const normalized = String(rawInput || '').trim();
    if (!normalized) return;
    const baseName = normalized.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const departmentHint = normalized.match(/\(([^)]+)\)/);
    const departmentFilter = departmentHint ? departmentHint[1].trim() : '';
    const match = experts.find((expert) => {
      const nameMatch = expert.name.toLowerCase() === baseName.toLowerCase() || expert.name.toLowerCase().startsWith(baseName.toLowerCase());
      const departmentMatch = !departmentFilter || expert.department.toLowerCase() === departmentFilter.toLowerCase();
      return nameMatch && departmentMatch;
    });
    if (match && !resolved.some((item) => item.id === match.id)) {
      resolved.push(match);
    }
  });
  return resolved;
}

function hasPendingInvites(invites) {
  return (invites || []).some((invite) => invite.status === 'pending');
}

function detectConflict(consultation, expert, consultations) {
  if (!consultation.consultationTime) return false;
  return consultations.some((item) => item.id !== consultation.id && item.consultationTime === consultation.consultationTime && (item.invites || []).some((invite) => invite.expertId === expert.id));
}

function getRequiredDirectExperts(consultation, experts, alreadyInvited = new Set()) {
  const requiredExpertsByName = resolveRequiredExpertsFromNames(consultation.requiredExpertNames || [], experts);
  const requiredExpertIds = consultation.requiredExperts || [];
  return [
    ...requiredExpertsByName,
    ...requiredExpertIds.map((id) => experts.find((expert) => expert.id === id)).filter(Boolean)
  ].filter((value, index, arr) => arr.findIndex((item) => item.id === value.id) === index)
    .filter((expert) => expert.available && !alreadyInvited.has(expert.id));
}

function buildRoundOneCandidates(consultation, experts) {
  const rejectedHistory = new Set(consultation.rejectedExpertIds || []);
  const currentCycle = Number(consultation.roundOneCycle || 1);
  const alreadyInvited = new Set((consultation.invites || []).filter((invite) => Number(invite.cycle || 1) === currentCycle).map((invite) => invite.expertId));
  const requiredDirect = getRequiredDirectExperts(consultation, experts, alreadyInvited);

  const pool = experts.filter((expert) => expert.available && !alreadyInvited.has(expert.id) && !rejectedHistory.has(expert.id));
  const chosenIds = new Set(requiredDirect.map((expert) => expert.id));
  const selected = [...requiredDirect];
  (consultation.requiredDepartments || []).forEach((row) => {
    const department = String(row.department || '').trim();
    const needCount = Math.max(0, Number(row.count || 0));
    if (!department || !needCount) return;
    const alreadyCovered = selected.filter((expert) => expert.department === department).length;
    const shortage = needCount - alreadyCovered;
    if (shortage <= 0) return;
    const deptPool = pool.filter((expert) => expert.department === department && !chosenIds.has(expert.id));
    deptPool.slice(0, shortage).forEach((expert) => {
      selected.push(expert);
      chosenIds.add(expert.id);
    });
  });

  return selected;
}

function createRoundOneInvites(consultation, experts, now, consultations) {
  const candidates = buildRoundOneCandidates(consultation, experts);
  const explicitCount = getRequiredDirectExperts(consultation, experts).length;
  const targetCount = Math.max(getTargetInviteCount(consultation), explicitCount);
  const selected = candidates.slice(0, targetCount);
  const roundOneCycle = Number(consultation.roundOneCycle || 1);
  const firstSlotLabel = getSlotLabel(consultation.sendPlan?.[0]?.slotAt);
  return selected.map((expert, index) => ({
    id: `${consultation.id}-r1-${roundOneCycle}-${now}-${index}`,
    stage: 'round1',
    cycle: roundOneCycle,
    expertId: expert.id,
    expertName: expert.name,
    department: expert.department,
    round: consultation.currentRound || 1,
    status: 'pending',
    sentAt: now,
    reminderAt: null,
    expiresAt: null,
    reminderSent: false,
    sendAttempts: 1,
    note: `第1次发送（${firstSlotLabel}），待回复`,
    conflict: detectConflict(consultation, expert, consultations)
  }));
}

function getRoundOneDepartmentNeed(consultation, department) {
  const row = (consultation.requiredDepartments || []).find((item) => String(item.department || '').trim() === department);
  return Math.max(0, Number(row?.count || 0));
}

function createRotatedRoundOneInvites(consultation, experts, now, consultations) {
  const currentCycle = Number(consultation.roundOneCycle || 1);
  const occupied = new Set((consultation.invites || [])
    .filter((invite) => invite.stage === 'round1' && Number(invite.cycle || 1) === currentCycle)
    .map((invite) => invite.expertId));
  const rejected = new Set(consultation.rejectedExpertIds || []);
  const additions = [];

  (consultation.requiredDepartments || []).forEach((row) => {
    const department = String(row.department || '').trim();
    const need = getRoundOneDepartmentNeed(consultation, department);
    if (!department || !need) return;
    const agreed = (consultation.invites || []).filter((invite) => (
      invite.stage === 'round1'
      && Number(invite.cycle || 1) === currentCycle
      && invite.department === department
      && invite.status === 'P'
    )).length;
    const pending = (consultation.invites || []).filter((invite) => (
      invite.stage === 'round1'
      && Number(invite.cycle || 1) === currentCycle
      && invite.department === department
      && invite.status === 'pending'
    )).length;
    const shortage = Math.max(0, need - agreed - pending);
    if (!shortage) return;

    const candidates = experts.filter((expert) => (
      expert.available
      && expert.department === department
      && !occupied.has(expert.id)
      && !rejected.has(expert.id)
    ));
    candidates.slice(0, shortage).forEach((expert, index) => {
      occupied.add(expert.id);
      additions.push({
        id: `${consultation.id}-rotate-${currentCycle}-${now}-${department}-${index}`,
        stage: 'round1',
        cycle: currentCycle,
        expertId: expert.id,
        expertName: expert.name,
        department: expert.department,
        round: consultation.currentRound || 1,
        status: 'pending',
        sentAt: now,
        reminderAt: null,
        expiresAt: null,
        reminderSent: false,
        sendAttempts: 1,
        note: '下一相邻时段递补发送，待回复',
        conflict: detectConflict(consultation, expert, consultations)
      });
    });
  });
  return additions;
}

function createCoverageGapRoundOneInvites(consultation, experts, now, consultations) {
  const currentCycle = Number(consultation.roundOneCycle || 1);
  const currentRoundInvites = (consultation.invites || []).filter((invite) => invite.stage === 'round1' && Number(invite.cycle || 1) === currentCycle);
  const occupied = new Set(currentRoundInvites.map((invite) => invite.expertId));
  const rejectedHistory = new Set(consultation.rejectedExpertIds || []);
  const additions = [];

  (consultation.requiredDepartments || []).forEach((row) => {
    const department = String(row.department || '').trim();
    const requiredCount = Math.max(0, Number(row.count || 0));
    if (!department || !requiredCount) return;

    const invitedCount = currentRoundInvites.filter((invite) => invite.department === department).length;
    const shortage = requiredCount - invitedCount;
    if (shortage <= 0) return;

    const candidates = experts.filter((expert) => (
      expert.available
      && expert.department === department
      && !occupied.has(expert.id)
      && !rejectedHistory.has(expert.id)
    ));

    candidates.slice(0, shortage).forEach((expert, index) => {
      occupied.add(expert.id);
      additions.push({
        id: `${consultation.id}-gap-${currentCycle}-${now}-${department}-${index}`,
        stage: 'round1',
        cycle: currentCycle,
        expertId: expert.id,
        expertName: expert.name,
        department: expert.department,
        round: consultation.currentRound || 1,
        status: 'pending',
        sentAt: now,
        reminderAt: null,
        expiresAt: null,
        reminderSent: false,
        note: '补齐科室要求，待回复',
        conflict: detectConflict(consultation, expert, consultations)
      });
    });
  });

  return additions;
}

function recountRoundOne(consultation) {
  const invites = consultation.invites || [];
  consultation.agreedCount = invites.filter((invite) => invite.status === 'P').length;
  consultation.rejectedCount = invites.filter((invite) => invite.status === 'M').length;
  consultation.timeoutCount = invites.filter((invite) => invite.status === 'U').length;
  consultation.rejectedExpertIds = Array.isArray(consultation.rejectedExpertIds) ? consultation.rejectedExpertIds : [];
}

function getApplicationRoundNumber(cycle) {
  return Math.max(1, Number(cycle || 1) * 2 - 1);
}

function getConfirmationRoundNumber(cycle) {
  return Math.max(2, Number(cycle || 1) * 2);
}

function createSecondRoundInvites(consultation, experts, rows, now) {
  const normalizedRows = (rows || []).map((row) => ({
    department: String(row.department || '').trim(),
    name: String(row.name || '').trim()
  })).filter((row) => row.name);
  const cycle = Number(consultation.roundOneCycle || 1);
  const currentRoundParticipants = (consultation.invites || []).filter((invite) => (
    invite.stage === 'round1' && Number(invite.cycle || 1) === cycle && invite.status === 'P'
  ));
  const previousConfirmationParticipants = cycle > 1
    ? (consultation.secondRound?.invites || []).filter((invite) => invite.status === 'P')
    : [];
  let recipients = [...currentRoundParticipants, ...previousConfirmationParticipants].map((invite) => ({
    id: invite.expertId,
    name: invite.expertName,
    department: invite.department
  }));

  if (!recipients.length && normalizedRows.length) {
    recipients = normalizedRows.map((row) => {
      const match = experts.find((expert) => expert.name === row.name && (!row.department || expert.department === row.department));
      return match || null;
    }).filter(Boolean);
  }

  recipients = recipients.filter((value, index, arr) => arr.findIndex((item) => item.id === value.id) === index);

  return recipients.map((expert, index) => ({
    id: `${consultation.id}-r2-${cycle}-${now}-${index}`,
    stage: 'round2',
    cycle,
    expertId: expert.id,
    expertName: expert.name,
    department: expert.department,
    status: 'pending',
    sentAt: now,
    note: '时间地点确认待回复'
  }));
}

function createSupplementalRoundOneInvites(consultation, experts, now, consultations) {
  const requiredDepartments = consultation.requiredDepartments || [];
  if (!requiredDepartments.length) {
    return [];
  }

  const rejectedHistory = new Set(consultation.rejectedExpertIds || []);
  const occupied = new Set((consultation.invites || []).map((invite) => invite.expertId));
  const additions = [];

  requiredDepartments.forEach((row) => {
    const department = String(row.department || '').trim();
    const requiredCount = Math.max(0, Number(row.count || 0));
    if (!department || !requiredCount) return;

    const agreedInDept = (consultation.invites || []).filter((invite) => invite.department === department && invite.status === 'P').length;
    const pendingInDept = (consultation.invites || []).filter((invite) => invite.department === department && invite.status === 'pending').length;
    const shortage = requiredCount - agreedInDept - pendingInDept;
    if (shortage <= 0) return;

    const candidates = experts.filter((expert) => (
      expert.available
      && expert.department === department
      && !occupied.has(expert.id)
      && !rejectedHistory.has(expert.id)
    ));

    candidates.slice(0, shortage).forEach((expert, index) => {
      occupied.add(expert.id);
      additions.push({
        id: `${consultation.id}-supp-${now}-${department}-${index}`,
        stage: 'round1',
        cycle: Number(consultation.roundOneCycle || 1),
        expertId: expert.id,
        expertName: expert.name,
        department: expert.department,
        round: consultation.currentRound || 1,
        status: 'pending',
        sentAt: now,
        reminderAt: null,
        expiresAt: null,
        reminderSent: false,
        note: '有医生拒绝，自动递补待回复',
        conflict: detectConflict(consultation, expert, consultations)
      });
    });
  });

  return additions;
}

function ensureSecondRound(consultation) {
  const next = consultation;
  if (!next.secondRound || typeof next.secondRound !== 'object') {
    next.secondRound = {
      cycle: 0,
      status: 'idle',
      form: null,
      invites: [],
      agreedCount: 0,
      rejectedCount: 0,
      targetCount: 0,
      message: ''
    };
  }
  if (!Array.isArray(next.secondRound.invites)) {
    next.secondRound.invites = [];
  }
  if (!next.secondRound.cycle) {
    next.secondRound.cycle = 0;
  }
  return next;
}

function evaluateRoundOneState(consultation) {
  recountRoundOne(consultation);
  const targetCount = getTargetInviteCount(consultation);
  const cycle = Number(consultation.roundOneCycle || 1);
  const appRound = getApplicationRoundNumber(cycle);
  const confirmationRound = getConfirmationRoundNumber(cycle);

  if (consultation.agreedCount >= targetCount) {
    consultation.status = 'round1_pending_manual';
    consultation.message = `第${appRound}轮已满足人数，待发起第${confirmationRound}轮时间地点确认`;
    consultation.invites = (consultation.invites || []).map((invite) => (
      invite.status === 'pending' ? { ...invite, status: 'cancelled', note: `第${appRound}轮已完成，取消待回执` } : invite
    ));
    recountRoundOne(consultation);
    return;
  }

  if (!hasPendingInvites(consultation.invites || [])) {
    consultation.status = consultation.sendCount >= 3 ? 'round1_fallback' : 'round1_fallback';
    consultation.message = `第${appRound}轮未达到目标人数，待人工处理或重新发起`;
  }
}

function evaluateSecondRoundState(consultation) {
  ensureSecondRound(consultation);
  const second = consultation.secondRound;
  const cycle = Number(consultation.roundOneCycle || 1);
  const confirmationRound = getConfirmationRoundNumber(cycle);
  const nextApplicationRound = confirmationRound + 1;

  if (Number(second.cycle || 0) !== cycle || !Array.isArray(second.invites) || second.invites.length === 0) {
    second.agreedCount = 0;
    second.rejectedCount = 0;
    second.targetCount = 0;
    if (consultation.status === 'round1_pending_manual') {
      second.status = 'idle';
      second.message = `待发起第${confirmationRound}轮时间地点确认`;
    }
    return;
  }

  second.agreedCount = second.invites.filter((invite) => invite.status === 'P').length;
  second.rejectedCount = second.invites.filter((invite) => invite.status === 'M').length;
  second.targetCount = second.invites.length;

  if (second.rejectedCount > 0) {
    second.status = 'rejected';
    second.message = `第${confirmationRound}轮存在拒绝，需发起第${nextApplicationRound}轮申请`;
    consultation.status = 'round2_rejected';
    consultation.message = `第${confirmationRound}轮有拒绝，待第${nextApplicationRound}轮申请`;
    consultation.archivedAt = null;
    return;
  }

  if (second.targetCount > 0 && second.agreedCount >= second.targetCount) {
    second.status = 'completed';
    second.message = `第${confirmationRound}轮全部同意，已归档`;
    consultation.status = 'archived';
    consultation.archived = true;
    consultation.archivedAt = consultation.archivedAt || Date.now();
    consultation.message = `第${confirmationRound}轮全部同意，患者已归档`;
    return;
  }

  if (second.targetCount > 0) {
    second.status = 'inviting';
    second.message = `第${confirmationRound}轮时间地点确认进行中`;
    consultation.status = 'round2_inviting';
    consultation.archivedAt = null;
    consultation.message = `第${confirmationRound}轮时间地点确认进行中`;
  }
}

function ensureSendPlan(consultation, nowMs = Date.now()) {
  const copied = consultation;
  if (!Array.isArray(copied.sendPlan) || copied.sendPlan.length !== 3) {
    copied.sendPlan = buildSendPlan(nowMs);
  }
  copied.sendCount = getSentCount(copied.sendPlan);
  copied.maxSendCount = 3;
  return copied;
}

function evaluateConsultation(consultation, experts, now = Date.now(), consultations = []) {
  const updated = ensureSecondRound(ensureSendPlan(JSON.parse(JSON.stringify(consultation)), now));
  const coverageAdditions = createCoverageGapRoundOneInvites(updated, experts || [], now, consultations || []);
  if (coverageAdditions.length) {
    updated.invites = [...(updated.invites || []), ...coverageAdditions];
    updated.status = 'round1_inviting';
    updated.message = '已补齐遗漏的科室邀请，等待回执';
  }
  evaluateRoundOneState(updated);

  const targetCount = getTargetInviteCount(updated);
  if (
    updated.status === 'round1_fallback'
    && updated.rejectedCount > 0
    && updated.agreedCount < targetCount
    && !hasPendingInvites(updated.invites || [])
  ) {
    const additions = createSupplementalRoundOneInvites(updated, experts || [], now, consultations || []);
    if (additions.length) {
      updated.invites = [...(updated.invites || []), ...additions];
      updated.status = 'round1_inviting';
      updated.message = '有医生拒绝，已按科室自动递补邀请';
      updated.sendPlan = buildSendPlan(now);
      updated.sendCount = 1;
      evaluateRoundOneState(updated);
    }
  }

  evaluateSecondRoundState(updated);
  return updated;
}

function processScheduledSendsV2(consultations, nowMs = Date.now()) {
  let changed = false;
  const experts = getExperts();
  const next = consultations.map((consultation) => {
    const current = ensureSecondRound(ensureSendPlan(consultation, nowMs));
    if (current.status !== 'round1_inviting') return current;

    for (const slot of current.sendPlan) {
      if (slot.sentAt || nowMs < slot.slotAt || current.sendCount >= 3) continue;
      slot.sentAt = nowMs;
      current.sendCount += 1;
      const slotLabel = getSlotLabel(slot.slotAt);
      const pending = (current.invites || []).filter((invite) => invite.status === 'pending');
      const canRetry = pending.some((invite) => Number(invite.sendAttempts || 1) < 2);

      if (canRetry) {
        current.invites = current.invites.map((invite) => invite.status === 'pending'
          ? { ...invite, sendAttempts: Number(invite.sendAttempts || 1) + 1, note: `第${current.sendCount}次发送（${slotLabel}），待回复` }
          : invite);
        current.message = `第一轮在${slotLabel}时段补发，等待专家回复`;
      } else {
        current.invites = current.invites.map((invite) => invite.status === 'pending'
          ? { ...invite, status: 'U', note: '同一专家已发送两次，未回复，转发其他专家' }
          : invite);
        const additions = createRotatedRoundOneInvites(current, experts, nowMs, consultations);
        if (additions.length) {
          current.invites = [...current.invites, ...additions];
          current.sendPlan = buildSendPlan(nowMs);
          current.sendCount = 1;
          current.message = `已在${slotLabel}时段转发同科室其他专家，等待回复`;
          notifyInviteesForInvites(current, additions).catch((error) => {
            console.error('wechat notify on rotated invite failed', error.message || error);
          });
        } else {
          current.message = `第一轮${slotLabel}时段后暂无可递补专家`;
        }
      }
      changed = true;
    }

    const exhaustedDepartments = (current.requiredDepartments || []).filter((row) => {
      const department = String(row.department || '').trim();
      const need = getRoundOneDepartmentNeed(current, department);
      const agreed = (current.invites || []).filter((invite) => invite.department === department && invite.status === 'P').length;
      const pending = (current.invites || []).filter((invite) => invite.department === department && invite.status === 'pending').length;
      const uniqueSent = new Set((current.invites || []).filter((invite) => invite.department === department).map((invite) => invite.expertId)).size;
      return need > agreed && pending === 0 && uniqueSent >= need * 2;
    });
    if (exhaustedDepartments.length) {
      current.status = 'round1_fallback';
      current.manualRequired = true;
      current.manualRequiredDepartments = exhaustedDepartments.map((row) => row.department);
      current.message = '第一轮已发送该科室2n位专家仍未达到人数，需人工处理';
      recountRoundOne(current);
      changed = true;
    }
    evaluateRoundOneState(current);
    return current;
  });
  return { consultations: next, changed };
}

function processScheduledSends(consultations, nowMs = Date.now()) {
  let changed = false;
  const next = consultations.map((consultation) => {
    const current = ensureSecondRound(ensureSendPlan(consultation, nowMs));
    if (current.status !== 'round1_inviting') {
      return current;
    }

    const pendingExists = hasPendingInvites(current.invites || []);
    if (!pendingExists) {
      evaluateRoundOneState(current);
      return current;
    }

    for (const slot of current.sendPlan) {
      if (!slot.sentAt && nowMs >= slot.slotAt && current.sendCount < 3) {
        slot.sentAt = nowMs;
        current.sendCount += 1;
        const slotLabel = getSlotLabel(slot.slotAt);
        current.invites = current.invites.map((invite) => (
          invite.status === 'pending' ? { ...invite, note: `第${current.sendCount}次发送（${slotLabel}），待回复` } : invite
        ));
        current.message = `第一轮已完成第${current.sendCount}次发送（${slotLabel}），等待回执`;
        changed = true;
      }
    }

    if (current.sendCount >= 3 && hasPendingInvites(current.invites || [])) {
      current.status = 'round1_fallback';
      current.message = '第一轮已发送三次仍有未回复，待人工处理';
      current.invites = current.invites.map((invite) => (
        invite.status === 'pending' ? { ...invite, status: 'U', note: '已发送三次，未回复' } : invite
      ));
      recountRoundOne(current);
      changed = true;
    }

    evaluateRoundOneState(current);
    return current;
  });
  return { consultations: next, changed };
}

function applyRoundOneResponse(consultation, expertId, status, now = Date.now()) {
  const updated = ensureSecondRound(ensureSendPlan(JSON.parse(JSON.stringify(consultation)), now));
  const invite = (updated.invites || []).find((item) => item.expertId === expertId && item.status === 'pending');
  if (!invite) return updated;

  invite.status = status === 'P' ? 'P' : 'M';
  invite.note = status === 'P' ? '已同意' : '已拒绝';
  invite.respondedAt = now;
  if (invite.status === 'M') {
    const rejected = new Set(updated.rejectedExpertIds || []);
    rejected.add(invite.expertId);
    updated.rejectedExpertIds = [...rejected];
  }
  evaluateRoundOneState(updated);
  return updated;
}

function applySecondRoundResponse(consultation, expertId, status, now = Date.now()) {
  const updated = ensureSecondRound(JSON.parse(JSON.stringify(consultation)));
  const second = updated.secondRound;
  const invite = (second.invites || []).find((item) => item.expertId === expertId && item.status === 'pending');
  if (!invite) return updated;

  invite.status = status === 'P' ? 'P' : 'M';
  invite.note = status === 'P' ? '第二轮已同意' : '第二轮已拒绝';
  invite.respondedAt = now;
  evaluateSecondRoundState(updated);
  return updated;
}

function buildRoundOnePayload(body) {
  const requiredDepartments = Array.isArray(body.requiredDepartments) && body.requiredDepartments.length
    ? body.requiredDepartments
    : [
      { department: '眼底病', count: 1 },
      { department: '青光眼', count: 1 },
      { department: '角膜病', count: 1 }
    ];

  const age = Number(body.age || 58);
  const gender = String(body.gender || '').trim();
  const requestReason = String(body.requestReason || '请协助制定手术方案').trim();
  const requestedDoctorCount = requiredDepartments.reduce((sum, row) => sum + Number(row.count || 0), 0) || Number(body.requestedDoctorCount || 3);
  return {
    patientName: String(body.patientName || '').trim(),
    sponsorWorkId: String(body.sponsorWorkId || '').trim(),
    sponsorName: String(body.sponsorName || '').trim(),
    age,
    gender,
    diagnosis: '',
    history: '',
    familyHistory: '',
    requestReason,
    requestedDoctorCount,
    patientInfo: {},
    requiredDepartments,
    department: requiredDepartments[0]?.department || '眼底病',
    requiredExperts: body.requiredExperts || [],
    requiredExpertNames: body.requiredExpertNames || [],
    visualAcuity: '',
    intraocularPressure: '',
    visualField: '',
    axialLength: '',
    slitLamp: '',
    fundusExam: '',
    oct: '',
    ultrasound: '',
    additionalNote: ''
  };
}

function getCompletedManagementRows(consultations) {
  return (consultations || [])
    .filter((consultation) => consultation.archived && consultation.secondRound && consultation.secondRound.status === 'completed')
    .map((consultation) => {
      const secondForm = consultation.secondRound?.form || {};
      const participants = (consultation.secondRound?.invites || [])
        .filter((invite) => invite.status === 'P')
        .map((invite) => ({ name: invite.expertName, department: invite.department }));
      return {
        ...normalizeConsultation(consultation),
        finalConsultationTime: secondForm.consultationTime || '',
        finalConsultationLocation: secondForm.consultationLocation || '',
        finalParticipants: participants,
        archivedAt: consultation.archivedAt || 0
      };
    })
    .sort((a, b) => Number(a.archivedAt || 0) - Number(b.archivedAt || 0));
}

function getManagementOverview(consultations) {
  const rows = getCompletedManagementRows(consultations);
  const groups = new Map();
  rows.forEach((row) => {
    const department = getPrimaryDepartment(row);
    if (!groups.has(department)) groups.set(department, []);
    groups.get(department).push(row);
  });
  const departments = [...groups.entries()].sort(([a], [b]) => getDepartmentCode(a).localeCompare(getDepartmentCode(b))).map(([department, items]) => ({
    department,
    code: getDepartmentCode(department),
    count: items.length,
    rows: items.sort((a, b) => String(a.patientCode || '').localeCompare(String(b.patientCode || '')))
  }));
  return {
    todayTotal: rows.filter((row) => isTodayBeijing(row.archivedAt)).length,
    departments,
    rows
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (_error) {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendJsonWithHeaders(res, statusCode, payload, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers
  });
  res.end(JSON.stringify(payload));
}

function serveStatic(res, filePath) {
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

function createServer() {
  return http.createServer(handleRequest);
}

function handleRequest(req, res) {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  if (req.method === 'POST' && pathname === '/api/wx/login') {
    readBody(req).then(async (body) => {
      const code = String(body.code || '').trim();
      const wxSession = await getWxCode2Session(code);
      const binding = getBindingByOpenId(wxSession.openid);
      const user = binding ? findLoginUser(binding.workId) : null;
      sendJson(res, 200, {
        ok: true,
        openid: wxSession.openid,
        sessionKey: wxSession.session_key,
        binding: binding || null,
        user: user ? { workId: user.workId, name: user.name, roleHint: user.roleHint } : null
      });
    }).catch((error) => sendJson(res, 500, { ok: false, message: error.message || 'wx login failed' }));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/wx/bind') {
    readBody(req).then(async (body) => {
      const workId = String(body.workId || '').trim();
      const password = String(body.password || '').trim();
      const user = findLoginUser(workId);
      if (!user || user.password !== password) {
        sendJson(res, 401, { ok: false, message: '工号或密码错误' });
        return;
      }

      let openid = String(body.openid || '').trim();
      let bindMode = 'wechat';
      const wxConfigured = hasWechatConfig();
      if (!openid && body.code && wxConfigured) {
        try {
          const wxSession = await getWxCode2Session(body.code);
          openid = wxSession.openid;
        } catch (error) {
          openid = getLocalWechatOpenId(user);
          bindMode = openid ? 'wechat-fallback' : 'wechat';
          if (!openid) {
            throw error;
          }
        }
      }
      if (!openid && !wxConfigured) {
        // Local/dev fallback so workflow testing can continue without real WeChat credentials.
        openid = getLocalWechatOpenId(user);
        bindMode = openid ? 'local-fallback' : 'wechat';
      }
      if (!openid) {
        sendJson(res, 400, { ok: false, message: '缺少 openid 或 code；若需真实微信绑定，请先配置 WECHAT_MINI_APP_ID/WECHAT_MINI_APP_SECRET' });
        return;
      }

      const binding = upsertWechatBinding({
        openid,
        workId: user.workId,
        name: user.name,
        roleHint: user.roleHint,
        templateId: String(body.templateId || '').trim(),
        subscriptionAgreed: body.subscriptionAgreed === true
      });

      sendJson(res, 200, {
        ok: true,
        binding,
        user: { workId: user.workId, name: user.name, roleHint: user.roleHint },
        mode: bindMode,
        message: bindMode === 'wechat' ? '绑定成功' : '绑定成功（本地测试模式）'
      });
    }).catch((error) => sendJson(res, 500, { ok: false, message: error.message || 'wx bind failed' }));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/wx/template') {
    readBody(req).then((body) => {
      const openid = String(body.openid || '').trim();
      const templateId = String(body.templateId || '').trim();
      if (!openid || !templateId) {
        sendJson(res, 400, { ok: false, message: 'openid 和 templateId 必填' });
        return;
      }
      const existing = getBindingByOpenId(openid);
      if (!existing) {
        sendJson(res, 404, { ok: false, message: '未找到绑定信息' });
        return;
      }
      const updated = upsertWechatBinding({ ...existing, templateId });
      sendJson(res, 200, { ok: true, binding: updated });
    }).catch((error) => sendJson(res, 500, { ok: false, message: error.message || 'template update failed' }));
    return;
  }

  if (req.method === 'GET' && pathname === '/api/invitee/alerts') {
    const workId = parsedUrl.searchParams.get('workId');
    const consultations = getConsultations();
    if (ensurePatientCodes(consultations)) saveConsultations(consultations);
    const alerts = buildInviteeAlertList(consultations, workId);
    sendJson(res, 200, { ok: true, count: alerts.length, alerts });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/invitee/history') {
    const workId = parsedUrl.searchParams.get('workId');
    const consultations = getConsultations();
    if (ensurePatientCodes(consultations)) saveConsultations(consultations);
    sendJson(res, 200, { ok: true, alerts: buildInviteeHistoryList(consultations, workId) });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    readBody(req).then((body) => {
      const { workId, password } = body;
      const user = findLoginUser(workId);
      if (user && String(password || '') === user.password) {
        sendJson(res, 200, { ok: true, user: { workId: user.workId, name: user.name, roleHint: user.roleHint } });
      } else {
        sendJson(res, 401, { ok: false, message: '工号或密码错误' });
      }
    }).catch(() => sendJson(res, 500, { ok: false, message: 'login failed' }));
    return;
  }

  if (req.method === 'GET' && pathname === '/api/auth/lookup') {
    const workId = parsedUrl.searchParams.get('workId');
    const user = findLoginUser(workId);
    if (!user) {
      sendJson(res, 404, { ok: false, message: '未找到对应人员' });
      return;
    }
    sendJson(res, 200, { ok: true, user: { workId: user.workId, name: user.name, roleHint: user.roleHint } });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/auth/examples') {
    sendJson(res, 200, getLoginHints());
    return;
  }

  if (req.method === 'GET' && pathname === '/api/experts') {
    sendJson(res, 200, getExperts());
    return;
  }

  if (req.method === 'GET' && pathname === '/api/consultations') {
    const experts = getExperts();
    const now = Date.now();
    const allConsultations = getConsultations();
    if (ensurePatientCodes(allConsultations)) saveConsultations(allConsultations);
    const evaluated = allConsultations.map((consultation) => evaluateConsultation(consultation, experts, now, allConsultations));
    const scheduled = processScheduledSendsV2(evaluated, now).consultations;
    saveConsultations(scheduled);
    const sponsorWorkId = String(parsedUrl.searchParams.get('sponsorWorkId') || '').trim();
    const sponsorName = String(parsedUrl.searchParams.get('sponsorName') || '').trim();
    const filtered = sponsorWorkId
      ? scheduled.filter((consultation) => String(consultation.sponsorWorkId || '').trim() === sponsorWorkId)
      : (sponsorName
          ? scheduled.filter((consultation) => String(consultation.sponsorName || '').trim() === sponsorName)
          : scheduled);
    const legacyUnownedCount = sponsorWorkId
      ? scheduled.filter((consultation) => !String(consultation.sponsorWorkId || '').trim()).length
      : 0;
    sendJsonWithHeaders(
      res,
      200,
      filtered.map((consultation) => normalizeConsultation(consultation)),
      sponsorWorkId ? { 'X-Legacy-Unowned-Count': String(legacyUnownedCount) } : {}
    );
    return;
  }

  if (req.method === 'GET' && pathname === '/api/management/consultations') {
    const experts = getExperts();
    const now = Date.now();
    const allConsultations = getConsultations();
    if (ensurePatientCodes(allConsultations)) saveConsultations(allConsultations);
    const evaluated = allConsultations.map((consultation) => evaluateConsultation(consultation, experts, now, allConsultations));
    const scheduled = processScheduledSendsV2(evaluated, now).consultations;
    saveConsultations(scheduled);
    sendJson(res, 200, getCompletedManagementRows(scheduled));
    return;
  }

  if (req.method === 'GET' && pathname === '/api/management/overview') {
    const allConsultations = getConsultations();
    if (ensurePatientCodes(allConsultations)) saveConsultations(allConsultations);
    sendJson(res, 200, getManagementOverview(allConsultations));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/consultations') {
    readBody(req).then((body) => {
      const experts = getExperts();
      const consultations = getConsultations();
      const now = Date.now();
      const roundOnePayload = buildRoundOnePayload(body);
      const newConsultation = {
        id: `consult-${now}`,
        createdAt: now,
        ...roundOnePayload,
        consultationTime: '',
        consultationLocation: '',
        requiredExpertRefs: [],
        status: 'round1_inviting',
        currentRound: 1,
        maxRounds: Number(body.maxRounds || 2),
        roundOneCycle: 1,
        sendCount: 1,
        maxSendCount: 3,
        sendPlan: buildSendPlan(now),
        rejectedExpertIds: [],
        invites: [],
        secondRound: {
          cycle: 0,
          status: 'idle',
          form: null,
          invites: [],
          agreedCount: 0,
          rejectedCount: 0,
          targetCount: 0,
          message: ''
        },
        agreedCount: 0,
        rejectedCount: 0,
        timeoutCount: 0,
        message: '已生成第一轮会诊申请，正在发出邀请',
        archived: false,
        records: []
      };
      ensurePatientCodes([...consultations, newConsultation]);
      newConsultation.requiredExpertRefs = resolveRequiredExpertsFromNames(newConsultation.requiredExpertNames, experts);
      newConsultation.invites = createRoundOneInvites(newConsultation, experts, now, consultations);
      consultations.push(newConsultation);
      saveConsultations(consultations);
      notifyInviteesForInvites(newConsultation, newConsultation.invites).catch((error) => {
        console.error('wechat notify on create failed', error.message || error);
      });
      sendJson(res, 201, normalizeConsultation(newConsultation));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'create consultation failed' }));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/reapply-round1')) {
    readBody(req).then((body) => {
      const consultationId = pathname.split('/')[3];
      const experts = getExperts();
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      if (consultation.status !== 'round2_rejected') {
        sendJson(res, 400, { ok: false, message: '仅可在时间地点确认轮拒绝后发起下一轮申请' });
        return;
      }
      const now = Date.now();
      const payload = buildRoundOnePayload(body);
      const updated = {
        ...consultation,
        ...payload,
        roundOneCycle: Number(consultation.roundOneCycle || 1) + 1,
        status: 'round1_inviting',
        currentRound: Number(consultation.currentRound || 1) + 1,
        archived: false,
        sendPlan: buildSendPlan(now),
        sendCount: 1,
        maxSendCount: 3,
        rejectedExpertIds: [],
        secondRound: {
          cycle: 0,
          status: 'idle',
          form: null,
          invites: [],
          agreedCount: 0,
          rejectedCount: 0,
          targetCount: 0,
          message: ''
        },
        message: `已发起第${Number(consultation.roundOneCycle || 1) + 1}轮第一阶段申请`
      };
      updated.requiredExpertRefs = resolveRequiredExpertsFromNames(updated.requiredExpertNames, experts);
      updated.invites = createRoundOneInvites(updated, experts, now, consultations);
      recountRoundOne(updated);

      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      notifyInviteesForInvites(updated, updated.invites).catch((error) => {
        console.error('wechat notify on reapply failed', error.message || error);
      });
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'reapply round1 failed' }));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/second-round')) {
    readBody(req).then((body) => {
      const consultationId = pathname.split('/')[3];
      const experts = getExperts();
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      if (consultation.status !== 'round1_pending_manual') {
        sendJson(res, 400, { ok: false, message: '当前申请轮尚未达到发起时间地点确认条件' });
        return;
      }
      const now = Date.now();
      const rows = (consultation.invites || []).filter((invite) => invite.status === 'P').map((invite) => ({
        department: invite.department,
        name: invite.expertName
      }));
      const invites = createSecondRoundInvites(consultation, experts, rows, now);
      if (!invites.length) {
        sendJson(res, 400, { ok: false, message: '第二轮邀请专家不能为空' });
        return;
      }
      const confirmationRound = getConfirmationRoundNumber(consultation.roundOneCycle || 1);
      const updated = ensureSecondRound(JSON.parse(JSON.stringify(consultation)));
      updated.secondRound.form = {
        gender: body.gender || updated.gender,
        age: Number(body.age || updated.age || 0),
        requestReason: body.requestReason || updated.requestReason,
        consultationTime: String(body.consultationTime || '').trim(),
        consultationLocation: String(body.consultationLocation || '').trim(),
        inviteExperts: rows
      };
      updated.secondRound.cycle = Number(updated.roundOneCycle || 1);
      updated.secondRound.invites = invites;
      updated.secondRound.targetCount = invites.length;
      updated.secondRound.agreedCount = 0;
      updated.secondRound.rejectedCount = 0;
      updated.secondRound.status = 'inviting';
      updated.secondRound.message = `第${confirmationRound}轮时间地点确认进行中`;
      updated.status = 'round2_inviting';
      updated.message = `第${confirmationRound}轮时间地点确认单已发出`;

      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      notifyInviteesForInvites(updated, updated.secondRound.invites).catch((error) => {
        console.error('wechat notify on second round failed', error.message || error);
      });
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'create second round failed' }));
    return;
  }

  if (req.method === 'GET' && pathname.startsWith('/api/consultations/')) {
    const consultationId = pathname.split('/').pop();
    const experts = getExperts();
    const consultations = getConsultations();
    const consultation = consultations.find((item) => item.id === consultationId);
    if (!consultation) {
      sendJson(res, 404, { message: '会诊单不存在' });
      return;
    }
    const updated = evaluateConsultation(consultation, experts, Date.now(), consultations);
    const index = consultations.findIndex((item) => item.id === consultationId);
    consultations[index] = updated;
    saveConsultations(consultations);
    sendJson(res, 200, normalizeConsultation(updated));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/respond')) {
    readBody(req).then((body) => {
      const consultationId = pathname.split('/')[3];
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      const stage = body.stage === 'round2' ? 'round2' : 'round1';
      const status = body.status === 'P' ? 'P' : 'M';
      const updated = stage === 'round2'
        ? applySecondRoundResponse(consultation, body.expertId, status)
        : applyRoundOneResponse(consultation, body.expertId, status);
      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'respond failed' }));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/next-round')) {
    readBody(req).then(() => {
      const consultationId = pathname.split('/')[3];
      const experts = getExperts();
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      const updated = evaluateConsultation(consultation, experts, Date.now(), consultations);
      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'next-round failed' }));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/archive')) {
    readBody(req).then((body) => {
      const consultationId = pathname.split('/')[3];
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      const updated = { ...consultation, archived: body.archived !== undefined ? body.archived : !Boolean(consultation.archived) };
      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'archive failed' }));
    return;
  }

  if (req.method === 'POST' && pathname.startsWith('/api/consultations/') && pathname.endsWith('/record')) {
    readBody(req).then((body) => {
      const consultationId = pathname.split('/')[3];
      const consultations = getConsultations();
      const consultation = consultations.find((item) => item.id === consultationId);
      if (!consultation) {
        sendJson(res, 404, { message: '会诊单不存在' });
        return;
      }
      const records = Array.isArray(consultation.records) ? consultation.records : [];
      const updated = {
        ...consultation,
        records: [
          ...records,
          { id: `record-${Date.now()}`, text: body.text || '已记录', time: new Date().toLocaleString('zh-CN') }
        ]
      };
      const index = consultations.findIndex((item) => item.id === consultationId);
      consultations[index] = updated;
      saveConsultations(consultations);
      sendJson(res, 200, normalizeConsultation(updated));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'record failed' }));
    return;
  }

  if (pathname === '/') {
    serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }

  if (pathname === '/admin') {
    serveStatic(res, path.join(PUBLIC_DIR, 'admin.html'));
    return;
  }

  const filePath = path.join(PUBLIC_DIR, pathname);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    serveStatic(res, filePath);
    return;
  }

  serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
}

function startServer() {
  const resetApplied = applyConsultationResetIfNeeded();
  const server = createServer();
  setInterval(() => {
    try {
      const experts = getExperts();
      const now = Date.now();
      const allConsultations = getConsultations();
      const evaluated = allConsultations.map((consultation) => evaluateConsultation(consultation, experts, now, allConsultations));
      const scheduledResult = processScheduledSendsV2(evaluated, now);
      if (scheduledResult.changed) {
        saveConsultations(scheduledResult.consultations);
      }
    } catch (error) {
      console.error('scheduler failed', error);
    }
  }, 60 * 1000);
  server.listen(PORT, () => {
    console.log(`Eye consultation prototype running on http://localhost:${PORT}`);
    if (resetApplied) {
      console.log('Consultation data reset applied from EYECONSULT_RESET_TOKEN');
    }
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createServer,
  startServer
};
