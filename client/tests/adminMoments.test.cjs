const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function service(get) {
  const code = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../src/services/adminService.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => {
    if (name === './api') return { __esModule: true, default: { get } };
    throw new Error(name);
  }, module, module.exports);
  return module.exports;
}

test('moderation loads every server page without needing a local Snap cache', async () => {
  const calls = [];
  const posts = Array.from({ length: 51 }, (_, i) => ({ id: String(i) }));
  const api = service(async (url, { params }) => {
    calls.push([url, params]);
    return { data: { moments: posts.slice(params.offset, params.offset + params.limit) } };
  });
  assert.deepEqual(await api.fetchModerationMoments(), posts);
  assert.deepEqual(calls.map(([, params]) => params.offset), [0, 50]);
});

test('confirmed empty server response returns an empty list', async () => {
  assert.deepEqual(await service(async () => ({ data: { moments: [] } })).fetchModerationMoments(), []);
});

test('network failure and malformed response do not become an empty success', async () => {
  await assert.rejects(service(async () => { throw new Error('unavailable'); }).fetchModerationMoments(), /unavailable/);
  await assert.rejects(service(async () => ({ data: '<html>blocked</html>' })).fetchModerationMoments(), /không hợp lệ/);
});

test('a server repeating a full page is rejected instead of looping forever', async () => {
  const batch = Array.from({ length: 50 }, (_, i) => ({ id: String(i) }));
  let calls = 0;
  const api = service(async () => { calls++; return { data: { moments: batch } }; });
  await assert.rejects(api.fetchModerationMoments(), /tải tiếp/);
  assert.equal(calls, 2);
});
