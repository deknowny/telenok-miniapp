import assert from 'node:assert/strict';
import test from 'node:test';
import { invitation } from './src/feed-miniapp/invitation.js';

test('ordinary launches do not report', () => {
  invitation({ initData: 'user=1' }, assert.fail)();
});
test('click before authentication, duplicate click and bearer', async () => {
  const requests = [];
  const data = 'start_param=ci_42_1_A_tag&hash=abc';
  const click = invitation({ initData: data }, async (url, opts) => {
    requests.push([url, opts]);
    return { ok: true, json: () => ({ token: 'test' }) };
  });
  await Promise.all([click(), click()]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0][0], '/v1/auth/telegram');
  assert.deepEqual(JSON.parse(requests[0][1].body), { init_data: data });
  assert.equal(requests[1][1].headers.Authorization, 'Bearer test');
  assert.deepEqual(JSON.parse(requests[1][1].body), { start: 'ci_42_1_A_tag' });
});
test('refused initData never credits a download', async () => {
  let n = 0;
  await invitation({ initData: 'start_param=ci_fake' }, async () => {
    n++;
    return { ok: false };
  })();
  assert.equal(n, 1);
});
