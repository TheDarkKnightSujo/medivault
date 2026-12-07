const assert = require('node:assert/strict');

async function main() {
  const origin = new URL(process.env.MEDIVAULT_RELEASE_ORIGIN || '');
  assert.ok(origin.protocol === 'https:' && !origin.username && !origin.password && origin.origin === origin.href.slice(0, -1),
    'Set MEDIVAULT_RELEASE_ORIGIN to the bare HTTPS API origin.');
  const request = (route, headers) => fetch(new URL(route, origin), {
    headers, redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  const health = await request('/api/health');
  assert.equal(health.status, 200, 'API health failed.');
  const status = await health.json();
  assert.equal(status.success, true, 'API is unhealthy.');
  assert.equal(status.isDbAvailable, true, 'API has no database.');
  for (const [path, content] of [['/privacy', /MediVault privacy policy/i], ['/delete-account', /action="\/delete-account\/confirm"/i]]) {
    const response = await request(path);
    assert.equal(response.status, 200, path + ' is unavailable.');
    assert.match(response.headers.get('content-type') || '', /text\/html/i, path + ' must serve HTML.');
    assert.match(await response.text(), content, path + ' is missing expected content.');
  }
  const unauthed = await request('/ops/metrics');
  assert.equal(unauthed.status, 404, 'Metrics must be private.');
  if (process.env.MEDIVAULT_METRICS_TOKEN) {
    const response = await request('/ops/metrics', { Authorization: 'Bearer ' + process.env.MEDIVAULT_METRICS_TOKEN });
    assert.equal(response.status, 200, 'Could not authenticate to metrics.');
    assert.ok((await response.text()).includes('medivault_pending_report_indexes'), 'Index metrics are missing.');
  }
  console.log('Hosted readiness, public pages and metrics protection passed.');
}

main().catch(error => {
  console.error(error.code === 'ERR_ASSERTION' ? error.message : 'Could not verify the hosted release origin.');
  process.exitCode = 1;
});
