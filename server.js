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
const PUBLIC_DIR = path.join(__dirname, 'public');

const LOGIN_USERS = [
  { workId: 'admin', password: '123456', name: '会诊发起人', roleHint: 'sponsor' },
  { workId: '002831', password: '123456', name: '李树宁', roleHint: 'invitee' },
  { workId: '15129651327', password: '222555', name: '乔拉拉', roleHint: 'invitee' },
  { workId: '009102', password: '654321', name: '周建军', roleHint: 'invitee' },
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
  } catch (error) {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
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

function getLoginHints() {
  return LOGIN_USERS.map((user) => ({ workId: user.workId, name: user.name, password: user.password, roleHint: user.roleHint }));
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

function shouldCloseConsultation(agreedCount, targetCount) {
  return agreedCount >= targetCount;
}

function getNextRoundInviteCount(consultation) {
  return Math.max(1, (consultation.rejectedCount || 0) + (consultation.timeoutCount || 0));
}

function resolveRequiredExperts(consultation, experts) {
  const requiredExperts = [];
  const names = (consultation.requiredExpertNames || []).filter(Boolean);
  names.forEach((input) => {
    const normalized = input.trim();
    const baseName = normalized.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const departmentHint = normalized.match(/\(([^)]+)\)/);
    const departmentFilter = departmentHint ? departmentHint[1].trim() : '';
    const match = experts.find((expert) => {
      const nameMatch = expert.name.toLowerCase() === baseName.toLowerCase() || expert.name.toLowerCase().startsWith(baseName.toLowerCase());
      const departmentMatch = !departmentFilter || expert.department.toLowerCase() === departmentFilter.toLowerCase();
      return nameMatch && departmentMatch;
    });
    if (match) requiredExperts.push(match);
  });
  return requiredExperts;
}

function buildInvitationCandidates(consultation, experts) {
  const responded = new Set((consultation.invites || []).filter((invite) => ['P', 'M', 'U'].includes(invite.status)).map((invite) => invite.expertId));
  const previousU = new Set((consultation.invites || []).filter((invite) => invite.status === 'U').map((invite) => invite.expertId));
  const requiredIds = consultation.requiredExperts || [];
  const requiredByName = resolveRequiredExperts(consultation, experts);
  const pool = experts.filter((expert) => expert.available && !responded.has(expert.id));
  const required = [
    ...requiredByName,
    ...requiredIds.map((id) => pool.find((expert) => expert.id === id)).filter(Boolean)
  ];
  const general = pool.filter((expert) => !requiredIds.includes(expert.id) && !previousU.has(expert.id) && !requiredByName.some((item) => item.id === expert.id));
  return [...required, ...general];
}

function detectConflict(consultation, expert, consultations) {
  return consultations.some((item) => item.id !== consultation.id && item.consultationTime === consultation.consultationTime && (item.invites || []).some((invite) => invite.expertId === expert.id));
}

function createInvites(consultation, experts, now, consultations) {
  const candidates = buildInvitationCandidates(consultation, experts);
  const targetCount = getTargetInviteCount(consultation);
  const selected = candidates.slice(0, targetCount);
  return selected.map((expert, index) => ({
    id: `${consultation.id}-invite-${Date.now()}-${index}`,
    expertId: expert.id,
    expertName: expert.name,
    department: expert.department,
    round: consultation.currentRound || 1,
    status: 'pending',
    sentAt: now,
    reminderAt: now + 1000 * 60 * 60 * 5.5,
    expiresAt: now + 1000 * 60 * 60 * 6,
    reminderSent: false,
    note: '待回复',
    conflict: detectConflict(consultation, expert, consultations)
  }));
}

function evaluateConsultation(consultation, experts, now = Date.now(), consultations = []) {
  const updated = JSON.parse(JSON.stringify(consultation));
  const invites = updated.invites || [];
  let agreedCount = 0;
  let rejectedCount = 0;
  let timeoutCount = 0;

  invites.forEach((invite) => {
    if (invite.status === 'P') agreedCount += 1;
    if (invite.status === 'M') rejectedCount += 1;
    if (invite.status === 'U') timeoutCount += 1;
    if (invite.status === 'pending' && now >= invite.expiresAt) {
      invite.status = 'U';
      invite.note = '超时未回';
      timeoutCount += 1;
    } else if (invite.status === 'pending' && !invite.reminderSent && now >= invite.reminderAt) {
      invite.reminderSent = true;
      invite.note = '即将超时';
    }
  });

  updated.agreedCount = agreedCount;
  updated.rejectedCount = rejectedCount;
  updated.timeoutCount = timeoutCount;
  updated.invites = invites;

  if (shouldCloseConsultation(updated.agreedCount, getTargetInviteCount(updated))) {
    updated.status = 'completed';
    updated.message = '会诊目标已完成，无需再邀请';
    updated.invites = updated.invites.map((invite) => (invite.status === 'pending' ? { ...invite, status: 'cancelled', note: '已撤销' } : invite));
    return updated;
  }

  const pendingCount = updated.invites.filter((invite) => invite.status === 'pending').length;
  const nextRoundCount = getNextRoundInviteCount(updated);
  if (pendingCount === 0 && updated.currentRound < updated.maxRounds && (updated.rejectedCount + updated.timeoutCount) > 0) {
    const candidates = buildInvitationCandidates(updated, experts);
    const selected = candidates.filter((expert) => !updated.invites.some((invite) => invite.expertId === expert.id)).slice(0, nextRoundCount);
    if (selected.length) {
      const newInvites = selected.map((expert, index) => ({
        id: `${updated.id}-invite-${Date.now()}-${index}`,
        expertId: expert.id,
        expertName: expert.name,
        department: expert.department,
        round: updated.currentRound + 1,
        status: 'pending',
        sentAt: now,
        reminderAt: now + 1000 * 60 * 60 * 5.5,
        expiresAt: now + 1000 * 60 * 60 * 6,
        reminderSent: false,
        note: '待回复',
        conflict: detectConflict(updated, expert, consultations)
      }));
      updated.invites.push(...newInvites);
      updated.currentRound += 1;
      updated.status = 'inviting';
      updated.message = '已触发补邀下一轮';
    } else {
      updated.status = 'fallback';
      updated.message = '新邀请池不足，触发人工干预';
    }
  } else if (pendingCount === 0 && updated.currentRound >= updated.maxRounds && (updated.rejectedCount + updated.timeoutCount) > 0) {
    updated.status = 'fallback';
    updated.message = '已达到最大轮次，触发人工干预';
  }

  return updated;
}

function applyInviteResponse(consultation, expertId, status, now = Date.now()) {
  const updated = JSON.parse(JSON.stringify(consultation));
  const invite = updated.invites.find((item) => item.expertId === expertId && item.status === 'pending');
  if (!invite) return updated;

  invite.status = status === 'P' ? 'P' : 'M';
  invite.note = status === 'P' ? '已同意' : '已拒绝';
  invite.respondedAt = now;
  if (invite.status === 'P') {
    updated.agreedCount += 1;
  } else {
    updated.rejectedCount += 1;
  }
  if (shouldCloseConsultation(updated.agreedCount, getTargetInviteCount(updated))) {
    updated.status = 'completed';
    updated.message = '会诊目标已完成，无需再邀请';
    updated.invites = updated.invites.map((item) => (item.status === 'pending' ? { ...item, status: 'cancelled', note: '已撤销' } : item));
  }
  return updated;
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
      } catch (error) {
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
    const consultations = getConsultations().map((consultation) => evaluateConsultation(consultation, experts, Date.now(), getConsultations()));
    saveConsultations(consultations);
    sendJson(res, 200, consultations.map((consultation) => normalizeConsultation(consultation)));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/consultations') {
    readBody(req).then((body) => {
      const experts = getExperts();
      const consultations = getConsultations();
      const newConsultation = {
        id: `consult-${Date.now()}`,
        patientName: body.patientName || '张先生',
        age: body.age || 58,
        diagnosis: body.diagnosis || '复杂性视网膜病变',
        history: body.history || '既往白内障手术',
        familyHistory: body.familyHistory || '无',
        requestReason: body.requestReason || '请协助制定手术方案',
        requestedDoctorCount: Number(body.requestedDoctorCount || 3),
        patientInfo: {
          visualAcuity: body.visualAcuity || '',
          intraocularPressure: body.intraocularPressure || '',
          visualField: body.visualField || '',
          axialLength: body.axialLength || '',
          slitLamp: body.slitLamp || '',
          fundusExam: body.fundusExam || '',
          oct: body.oct || '',
          ultrasound: body.ultrasound || '',
          additionalNote: body.additionalNote || ''
        },
        requiredDepartments: body.requiredDepartments || [
          { department: '眼底病', count: 1 },
          { department: '青光眼', count: 1 },
          { department: '角膜病', count: 1 }
        ],
        consultationTime: body.consultationTime || '2026-07-20 10:00',
        consultationLocation: body.consultationLocation || '门诊会诊室',
        department: body.department || '眼底病',
        requiredExperts: body.requiredExperts || [],
        requiredExpertNames: body.requiredExpertNames || [],
        requiredExpertRefs: [],
        status: 'inviting',
        currentRound: 1,
        maxRounds: Number(body.maxRounds || 2),
        agreedCount: 0,
        rejectedCount: 0,
        timeoutCount: 0,
        invites: [],
        message: '已生成会诊单，正在发出初轮邀请'
      };
      newConsultation.requiredExpertRefs = resolveRequiredExperts(newConsultation, experts);
      newConsultation.invites = createInvites(newConsultation, experts, Date.now(), consultations);
      consultations.push(newConsultation);
      saveConsultations(consultations);
      sendJson(res, 201, normalizeConsultation(newConsultation));
    }).catch(() => sendJson(res, 500, { ok: false, message: 'create consultation failed' }));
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
      const updated = applyInviteResponse(consultation, body.expertId, body.status);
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

  const filePath = path.join(PUBLIC_DIR, pathname);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    serveStatic(res, filePath);
    return;
  }

  serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
}

function startServer() {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`Eye consultation prototype running on http://localhost:${PORT}`);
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
