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
          resolve({ statusCode: res.statusCode, body: JSON.parse(raw) });
        } catch (error) {
          resolve({ statusCode: res.statusCode, body: raw });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function loadServerWithEnv(env) {
  Object.assign(process.env, env);
  delete require.cache[require.resolve('../server')];
  return require('../server');
}

test('wx bind falls back to local openid when code2session fails in test mode', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyecare-wx-bind-'));
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: false,
    json: async () => ({ errcode: 40029, errmsg: 'invalid code' }),
    statusText: 'Bad Request'
  });

  const { createServer } = loadServerWithEnv({
    EYECONSULT_DATA_DIR: tempDir,
    WECHAT_MINI_APP_ID: 'wx-test',
    WECHAT_MINI_APP_SECRET: 'bad-secret',
    WECHAT_BIND_STRICT: ''
  });
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const result = await requestJson(server, '/api/wx/bind', {
      method: 'POST',
      body: { workId: 'admin', password: '123456', code: 'bad-code' }
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.mode, 'wechat-fallback');
    assert.equal(result.body.binding.openid, 'local-openid-admin');
  } finally {
    global.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
    delete process.env.WECHAT_MINI_APP_ID;
    delete process.env.WECHAT_MINI_APP_SECRET;
    delete process.env.WECHAT_BIND_STRICT;
  }
});

test('wx bind keeps rejecting invalid credentials', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyecare-wx-bind-auth-'));
  const { createServer } = loadServerWithEnv({
    EYECONSULT_DATA_DIR: tempDir,
    WECHAT_MINI_APP_ID: '',
    WECHAT_MINI_APP_SECRET: '',
    WECHAT_BIND_STRICT: ''
  });
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const result = await requestJson(server, '/api/wx/bind', {
      method: 'POST',
      body: { workId: 'admin', password: 'wrong', code: 'unused-code' }
    });

    assert.equal(result.statusCode, 401);
    assert.equal(result.body.ok, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
