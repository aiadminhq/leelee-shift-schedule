const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
const syncCode = html.slice(html.indexOf('/* ---------- Google 試算表同步 ----------'), html.indexOf('/* ---------- stats ----------'));

function setup(response) {
  const calls = [];
  const context = vm.createContext({
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: async (url, options) => { calls.push({ url, options, body: JSON.parse(options.body) }); return response(calls.at(-1)); },
    pad: n => String(n).padStart(2, '0'),
    smap: () => ({}),
    sget: k => context.S.sales[k] || { amount: 0, vipCount: 0, note: '' },
    migrate: () => {}, saveLocal: () => {}, applyTheme: () => {}, renderView: () => {},
    navigator: { onLine: true }, setTimeout, clearTimeout,
  });
  context.S = { schedule: { '2026-12-01': 'a' }, sales: { '2026-12-01': { amount: 1200, vipCount: 2, note: 'ok' } }, dayAt: { '2026-12-01': 10 }, cfgAt: 0, shifts: [], nickname: '李李', vipBonusUnit: 700 };
  vm.runInContext(syncCode + '\nthis.api={gsPushPull,gsMerge,gsMode,gsProbe,G};', context);
  Object.assign(context.api.G, { apiUrl: ' https://script.google.com/macros/s/mock-only/exec ', token: ' secret ', pend: { days: { '2026-12-01': 1 }, cfg: false } });
  return { context, api: context.api, calls };
}

function json(data) { return { ok: true, text: async () => JSON.stringify(data) }; }
function accepted(call) { return json({ ok: true, rows: call.body.days, cfg: { data: {}, at: 0 } }); }

test('POST trims token, sends days, and acknowledges the returned row', async () => {
  const { api, calls } = setup(accepted);
  await api.gsPushPull();
  assert.equal(calls[0].url, 'https://script.google.com/macros/s/mock-only/exec');
  assert.equal(calls[0].body.token, 'secret');
  assert.equal(calls[0].body.days[0].shift, 'a');
  assert.equal(calls[0].options.headers['Content-Type'], 'text/plain;charset=utf-8');
  assert.equal(calls[0].options.redirect, 'follow');
  assert.equal(Object.keys(api.G.pend.days).length, 0);
});

test('rejected zero timestamp preserves local data and pending changes', async () => {
  const { context, api } = setup(() => json({ ok: true, rows: [{ date: '2026-12-01', shift: 'A', amount: 0, vipCount: 0, note: '', at: 0 }], cfg: { data: {}, at: -1 } }));
  context.S.dayAt['2026-12-01'] = 0;
  await assert.rejects(api.gsPushPull(), /未獲試算表確認/);
  assert.equal(context.S.schedule['2026-12-01'], 'a');
  assert.equal(context.S.sales['2026-12-01'].amount, 1200);
  assert.equal(api.G.pend.days['2026-12-01'], 1);
});

test('new local changes while a request is in flight remain pending', async () => {
  let state;
  const setupResult = setup(call => { state.S.dayAt['2026-12-01'] = 11; state.S.sales['2026-12-01'].amount = 1300; return accepted(call); });
  state = setupResult.context;
  await setupResult.api.gsPushPull();
  assert.equal(setupResult.api.G.pend.days['2026-12-01'], 1);
  assert.equal(state.S.sales['2026-12-01'].amount, 1300);
});

test('unauthorized and malformed responses preserve pending data without exposing token', async () => {
  for (const response of [() => json({ ok: false, error: 'unauthorized' }), () => ({ ok: true, text: async () => '<html>secret error</html>' })]) {
    const { api } = setup(response);
    await assert.rejects(api.gsPushPull(), err => !err.message.includes('secret') && /unauthorized|非 JSON/.test(err.message));
    assert.equal(api.G.pend.days['2026-12-01'], 1);
  }
});

test('empty token is rejected before network access', async () => {
  const { api, calls } = setup(accepted);
  api.G.token = '  ';
  await assert.rejects(api.gsPushPull(), /empty_token/);
  assert.equal(calls.length, 0);
});

test('older server rows cannot replace newer local records', () => {
  const { context, api } = setup(accepted);
  api.G.pend.days = {};
  api.gsMerge([{ date: '2026-12-01', shift: 'A', amount: 0, vipCount: 0, note: '', at: 0 }], null);
  assert.equal(context.S.schedule['2026-12-01'], 'a');
  assert.equal(context.S.sales['2026-12-01'].amount, 1200);
});

test('pull merges a server row missing locally and preserves distinct shift ids', async () => {
  const { context, api } = setup(call => json({ ok: true, rows: [...call.body.days, { date: '2026-12-02', shift: 'A', amount: 500, vipCount: 1, note: '', at: 20 }], cfg: { data: {}, at: 0 } }));
  await api.gsPushPull();
  assert.equal(context.S.schedule['2026-12-01'], 'a');
  assert.equal(context.S.schedule['2026-12-02'], 'A');
  assert.equal(context.S.sales['2026-12-02'].amount, 500);
});

test('configuration remains pending if the server does not acknowledge it', async () => {
  const { api } = setup(call => json({ ok: true, rows: call.body.days, cfg: { data: { nickname: 'other' }, at: 0 } }));
  api.G.pend.cfg = true;
  await assert.rejects(api.gsPushPull(), /未獲試算表確認/);
  assert.equal(api.G.pend.cfg, true);
  assert.equal(Object.keys(api.G.pend.days).length, 0);
});

test('network failure preserves pending changes', async () => {
  const { api } = setup(() => { throw new Error('Failed to fetch'); });
  await assert.rejects(api.gsPushPull(), /Failed to fetch/);
  assert.equal(api.G.pend.days['2026-12-01'], 1);
});

test('read-only check sends only token, compares rows and never merges or acknowledges', async () => {
  const { context, api, calls } = setup(() => json({ ok: true, rows: [
    { date: '2026-12-01', shift: 'A', amount: 0, vipCount: 0, note: '', at: 99 }
  ], cfg: { data: {}, at: -1 } }));
  api.G.pend.cfg = true;
  const before = JSON.stringify([context.S, api.G]);
  const result = {};
  context.$ = id => id === '#gsProbeResult' ? result : { value: id === '#gs-api' ? api.G.apiUrl : api.G.token };
  await api.gsProbe({});
  assert.deepEqual(calls[0].body, { token: 'secret' });
  assert.match(result.textContent, /已讀取 1 筆，與本機同日內容不同 1 筆/);
  assert.equal(JSON.stringify([context.S, api.G]), before);
});

test('cleared local day is not restored from an older server row', () => {
  const { context, api } = setup(accepted);
  context.S.dayAt['2026-12-02'] = 20;
  api.gsMerge([{ date: '2026-12-02', shift: 'A', at: 0 }], null);
  assert.equal(context.S.schedule['2026-12-02'], undefined);
});

test('invalid stored URL never receives credentials', async () => {
  const { api, calls } = setup(accepted);
  api.G.apiUrl += '?other';
  await assert.rejects(api.gsPushPull(), /exec/);
  assert.equal(calls.length, 0);
});

test('both rosters match the daily cells and preserve edits, deletions and sales', () => {
  const code = html.slice(html.indexOf('const LEELEE_ROSTER='), html.indexOf('function defaults()'));
  const state = { nickname: '李李', dayAt: {}, schedule: {}, shifts: ['A','a','B','M','OFF','O'].map(id => ({id})), sales: {} };
  const fill = vm.runInNewContext(code + '\nfillRoster', { pad: n => String(n).padStart(2,'0') });
  fill(state);
  const labels = { OFF: '休', O: '全', M: '中' };
  const cells = month => Object.entries(state.schedule).filter(([k])=>k.startsWith(month)).map(([,v])=>labels[v]||v).join('');
  assert.equal(cells('2026-12'), 'BA休休中BAB休休a休B全休BBB休休中BB全休B全休BBa');
  assert.equal(cells('2027-01'), '休BB休休BAA全休BaA休全全Ba休BaAB休休BBA休休B');
  state.schedule['2026-12-01'] = 'A';
  delete state.schedule['2027-01-01'];
  state.dayAt['2027-01-01'] = 30;
  state.sales['2026-12-01'] = { amount: 800, vipCount: 1, note: '保留' };
  const before = JSON.stringify(state);
  fill(state);
  assert.equal(JSON.stringify(state), before);
});
