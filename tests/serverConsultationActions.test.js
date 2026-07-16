const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function requestJson(server, pathname, options = {}) {
  const { port } = server.address();
  const body = options.body ? JSON.stringify(options.body) : undefined;
  return new Promise((resolve, reject) => {
    const req = require('node:http').request({
      host: '127.0.0.1',
      port,
      path: pathname,
      method: options.method || 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (error) {
          resolve(raw);
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('archive and record routes persist consultation changes', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyecare-'));
  process.env.EYECONSULT_DATA_DIR = tempDir;
  const { createServer } = require('../server');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  fs.writeFileSync(path.join(tempDir, 'consultations.json'), JSON.stringify([{ id: 'consult-test', patientName: '范先生', archived: false, records: [], invites: [], agreedCount: 0, rejectedCount: 0, timeoutCount: 0, requiredDepartments: [] }]));
  fs.writeFileSync(path.join(tempDir, 'experts.json'), JSON.stringify([]));

  try {
    const archiveResult = await requestJson(server, '/api/consultations/consult-test/archive', { method: 'POST' });
    assert.equal(archiveResult.archived, true);

    const recordResult = await requestJson(server, '/api/consultations/consult-test/record', { method: 'POST', body: { text: '已记录' } });
    assert.equal(recordResult.records.length, 1);
    assert.match(recordResult.records[0].text, /已记录/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('auth lookup and login return seeded user identity', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyecare-auth-'));
  process.env.EYECONSULT_DATA_DIR = tempDir;
  const { createServer } = require('../server');
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const lookupResult = await requestJson(server, '/api/auth/lookup?workId=002831');
    assert.equal(lookupResult.ok, true);
    assert.equal(lookupResult.user.name, '李树宁');

    const loginResult = await requestJson(server, '/api/auth/login', {
      method: 'POST',
      body: { workId: '15129651327', password: '222555' }
    });
    assert.equal(loginResult.ok, true);
    assert.equal(loginResult.user.name, '乔拉拉');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
