// @ts-check

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const helper = require('node-red-node-test-helper');
const nortifNodes = require('../nodes/nortif.js');
const { DEFAULT_BASE_URL } = require('../lib/api');
const { startFake, TOKEN, STATION, DRIVE } = require('./fake-control');
const { sleep, waitFor } = require('./util');

// The top-level path (not the pnpm store path) lets the helper find the @node-red/* packages installed next to
// node-red; Node-RED 5 no longer has @node-red/registry beside it in the store.
helper.init(path.join(__dirname, '..', 'node_modules', 'node-red', 'lib', 'red.js'));

/** @type {any} */
let fake;

/**
 * A flow with one account node and the given nodes.
 * @param {any[]} nodes
 * @param {string} [token]
 */
async function load(nodes, token = TOKEN) {
  const flow = [{ id: 'acc', type: 'nortif-account', name: 'Home' }, ...nodes];
  await helper.load(nortifNodes, flow, { acc: { token } });
  return flow;
}

/** Collects the messages that reach a helper node. */
function collect(id) {
  /** @type {any[]} */
  const msgs = [];
  helper.getNode(id).on('input', (/** @type {any} */ msg) => msgs.push(msg));
  return msgs;
}

const stateNode = (/** @type {Record<string, unknown>} */ extra = {}) => ({
  id: 'st',
  type: 'nortif-state',
  account: 'acc',
  station: STATION,
  device: DRIVE,
  channel: '1',
  deadband: 1,
  send: 'changes',
  wires: [['out']],
  ...extra,
});

const rotateNode = (/** @type {Record<string, unknown>} */ extra = {}) => ({
  id: 'rot',
  type: 'nortif-rotate',
  account: 'acc',
  station: STATION,
  device: DRIVE,
  azimuthChannel: '1',
  elevationChannel: '',
  interval: 1,
  deadband: 1,
  deadline: 10,
  wires: [['sent'], ['progress']],
  ...extra,
});

describe('Nortif nodes in Node-RED', () => {
  before(() => new Promise((r) => helper.startServer(r)));
  after(() => new Promise((r) => helper.stopServer(r)));
  beforeEach(async () => {
    fake = await startFake();
    // The only way to point the nodes at another Control (see apiBaseUrl).
    process.env.NORTIF_API_URL = fake.url;
  });
  afterEach(async () => {
    await helper.unload();
    await fake.close();
    delete process.env.NORTIF_API_URL;
  });

  it('keeps the token in the credentials, not in the flow, and never shows it', async () => {
    const flow = await load([stateNode(), { id: 'out', type: 'helper' }]);
    const account = helper.getNode('acc');
    assert.equal(account.credentials.token, TOKEN);
    assert.ok(!JSON.stringify(flow).includes(TOKEN));
    const st = helper.getNode('st');
    /** @type {any[]} */
    const statuses = [];
    st.on('call:status', (/** @type {any} */ call) => statuses.push(call.args[0]));
    await sleep(300);
    assert.ok(!JSON.stringify(statuses).includes(TOKEN));
  });

  it('shares one live stream between all nodes of a station', async () => {
    await load([
      stateNode(),
      stateNode({ id: 'st2', channel: '2', wires: [['out']] }),
      stateNode({ id: 'st3', channel: 'all', wires: [['out']] }),
      rotateNode(),
      { id: 'out', type: 'helper' },
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    await waitFor(() => fake.state.liveRequests >= 1);
    await sleep(300);
    assert.equal(fake.state.liveRequests, 1);
    assert.equal(fake.state.maxLiveOpen, 1);
  });

  it('shares one live stream between two account nodes with the same token', async () => {
    const flow = [
      { id: 'acc', type: 'nortif-account' },
      { id: 'acc2', type: 'nortif-account' },
      stateNode(),
      stateNode({ id: 'st2', account: 'acc2' }),
      { id: 'out', type: 'helper' },
    ];
    await helper.load(nortifNodes, flow, { acc: { token: TOKEN }, acc2: { token: TOKEN } });
    await waitFor(() => fake.state.liveRequests >= 1);
    await sleep(300);
    assert.equal(fake.state.maxLiveOpen, 1);
  });

  it('nortif-state sends the current state, then only changes beyond the deadband', async () => {
    await load([stateNode(), { id: 'out', type: 'helper' }]);
    const msgs = collect('out');
    await waitFor(() => msgs.length >= 1);
    assert.equal(msgs[0].topic, `nortif/${DRIVE}/1`);
    assert.deepEqual(msgs[0].payload, {
      device_id: DRIVE,
      ch: 1,
      online: true,
      state: 'idle',
      moving: false,
      fault: false,
      position_deg: 100,
      target_deg: null,
    });
    fake.push('state', { type: 'state', device_id: DRIVE, state: fake.telemetry(100.4) });
    await sleep(150);
    assert.equal(msgs.length, 1, 'a move within the deadband sends nothing');
    fake.push('state', { type: 'state', device_id: DRIVE, state: fake.telemetry(101.5, 'moving_cw', 180) });
    await waitFor(() => msgs.length === 2);
    assert.equal(msgs[1].payload.state, 'moving_cw');
    assert.equal(msgs[1].payload.moving, true);
    assert.equal(msgs[1].payload.target_deg, 180);
    fake.push('status', { type: 'status', device_id: DRIVE, online: false });
    await waitFor(() => msgs.length === 3);
    assert.equal(msgs[2].payload.online, false);
  });

  it('nortif-rotate sends a move at once, then only the latest one after the interval', async () => {
    await load([rotateNode(), { id: 'sent', type: 'helper' }, { id: 'progress', type: 'helper' }]);
    const sent = collect('sent');
    const progress = collect('progress');
    const rot = helper.getNode('rot');
    await waitFor(() => fake.state.liveRequests === 1);
    rot.receive({ payload: 10 });
    await waitFor(() => fake.state.commands.length === 1);
    for (const az of [20, 30, 40, -10]) rot.receive({ payload: az });
    await waitFor(() => fake.state.commands.length === 2, 3000);
    assert.deepEqual(fake.state.commands[0].body, { name: 'rotate', args: { ch: 1, deg: 10 }, expires_in_s: 10 });
    assert.equal(fake.state.commands[1].body.args.deg, 350);
    assert.ok(fake.state.commands[1].at - fake.state.commands[0].at >= 950);
    await sleep(300);
    assert.equal(fake.state.commands.length, 2);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].payload.status, 'sent');
    await waitFor(() => progress.filter((m) => m.payload.status === 'done').length === 2);
  });

  it('nortif-rotate reports a superseded move on output 2 without an error status', async () => {
    fake.state.finish = { status: 'failed', code: 'superseded' };
    await load([rotateNode(), { id: 'sent', type: 'helper' }, { id: 'progress', type: 'helper' }]);
    const progress = collect('progress');
    const rot = helper.getNode('rot');
    /** @type {any[]} */
    const statuses = [];
    rot.on('call:status', (/** @type {any} */ call) => statuses.push(call.args[0]));
    await waitFor(() => fake.state.liveRequests === 1);
    rot.receive({ payload: 10 });
    await waitFor(() => progress.some((m) => m.payload.status === 'failed'));
    const last = progress[progress.length - 1].payload;
    assert.equal(last.code, 'superseded');
    await sleep(100);
    assert.ok(!statuses.some((s) => s.fill === 'red'), JSON.stringify(statuses));
    fake.state.finish = { status: 'done', code: null };
  });

  it('nortif-rotate moves azimuth and elevation as one command', async () => {
    await load([
      rotateNode({ elevationChannel: '2' }),
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    helper.getNode('rot').receive({ payload: { azimuth: 120, elevation: 30 } });
    await waitFor(() => fake.state.commands.length === 1);
    assert.deepEqual(fake.state.commands[0].body.args, {
      targets: [
        { ch: 1, deg: 120 },
        { ch: 2, deg: 30 },
      ],
    });
  });

  it('nortif-rotate moves the elevation alone', async () => {
    await load([
      rotateNode({ elevationChannel: '2' }),
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    helper.getNode('rot').receive({ payload: { elevation: 30 } });
    await waitFor(() => fake.state.commands.length === 1);
    assert.deepEqual(fake.state.commands[0].body.args, { ch: 2, deg: 30 });
  });

  it('nortif-rotate sends one rotate per rotator to a Drive that refuses both in one command (409)', async () => {
    await load([
      rotateNode({ elevationChannel: '2' }),
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    fake.state.targetsSupported = false;
    const rot = helper.getNode('rot');
    /** @type {any[]} */
    const statuses = [];
    rot.on('call:status', (/** @type {any} */ call) => statuses.push(call.args[0]));
    rot.receive({ payload: { azimuth: 200, elevation: 45 } });
    await waitFor(() => fake.state.commands.length === 2);
    rot.receive({ payload: { azimuth: 210, elevation: 40 } });
    await waitFor(() => fake.state.commands.length === 4, 4000);
    assert.deepEqual(
      fake.state.commands.map((c) => c.body.args),
      [
        { ch: 1, deg: 200 },
        { ch: 2, deg: 45 },
        { ch: 1, deg: 210 },
        { ch: 2, deg: 40 },
      ],
    );
    assert.ok(!statuses.some((s) => s.fill === 'red'), JSON.stringify(statuses));
  });

  it('nortif-rotate keeps one command for both rotators after a device_offline 409', async () => {
    await load([
      rotateNode({ elevationChannel: '2' }),
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    fake.state.commandFail = { status: 409, code: 'device_offline' };
    const rot = helper.getNode('rot');
    /** @type {any[]} */
    const statuses = [];
    rot.on('call:status', (/** @type {any} */ call) => statuses.push(call.args[0]));
    rot.receive({ payload: { azimuth: 200, elevation: 45 } });
    await waitFor(() => statuses.some((s) => s.fill === 'red'));
    fake.state.commandFail = null;
    rot.receive({ payload: { azimuth: 210, elevation: 40 } });
    await waitFor(() => fake.state.commands.length === 1, 4000);
    assert.deepEqual(fake.state.commands[0].body.args, {
      targets: [
        { ch: 1, deg: 210 },
        { ch: 2, deg: 40 },
      ],
    });
  });

  it('nortif-rotate joins an azimuth and an elevation picked within the interval into one move', async () => {
    await load([
      rotateNode({ elevationChannel: '2', interval: 2 }),
      { id: 'sent', type: 'helper' },
      { id: 'progress', type: 'helper' },
    ]);
    const rot = helper.getNode('rot');
    rot.receive({ payload: 10 });
    await waitFor(() => fake.state.commands.length === 1);
    rot.receive({ payload: 120 });
    rot.receive({ payload: { el: 30 } });
    await sleep(300);
    assert.equal(fake.state.commands.length, 1, 'the interval holds the second move');
    await waitFor(() => fake.state.commands.length === 2, 4000);
    assert.deepEqual(fake.state.commands[1].body.args, {
      targets: [
        { ch: 1, deg: 120 },
        { ch: 2, deg: 30 },
      ],
    });
  });

  it('nortif-rotate sends stop first and drops the waiting move', async () => {
    await load([rotateNode({ interval: 5 }), { id: 'sent', type: 'helper' }, { id: 'progress', type: 'helper' }]);
    const rot = helper.getNode('rot');
    rot.receive({ payload: 10 });
    await waitFor(() => fake.state.commands.length === 1);
    rot.receive({ payload: 90 });
    rot.receive({ payload: 'stop' });
    await waitFor(() => fake.state.commands.length === 2);
    assert.deepEqual(fake.state.commands[1].body, { name: 'stop', args: { ch: 1 } });
    await sleep(500);
    assert.equal(fake.state.commands.length, 2);
  });

  it('nortif-rotate waits for Retry-After after a 429 and sends the move again', async () => {
    await load([rotateNode(), { id: 'sent', type: 'helper' }, { id: 'progress', type: 'helper' }]);
    fake.state.next429 = 1;
    const started = Date.now();
    helper.getNode('rot').receive({ payload: 45 });
    await waitFor(() => fake.state.commands.length === 1, 3000);
    assert.equal(fake.state.commands[0].body.args.deg, 45);
    assert.ok(Date.now() - started >= 950);
  });

  it('nortif-rotate rejects a bad payload and an elevation it has no rotator for', async () => {
    await load([rotateNode(), { id: 'sent', type: 'helper' }, { id: 'progress', type: 'helper' }]);
    const rot = helper.getNode('rot');
    /** @type {any[]} */
    const errors = [];
    rot.on('call:error', (/** @type {any} */ call) => errors.push(call.args[0]));
    rot.receive({ payload: 'north' });
    rot.receive({ payload: { azimuth: 10, elevation: 20 } });
    rot.receive({ payload: { elevation: 20 } });
    await waitFor(() => errors.length === 3);
    assert.equal(fake.state.commands.length, 0);
  });

  it('reports a refused token and does not retry it', async () => {
    await load([stateNode(), { id: 'out', type: 'helper' }], 'nt_wrong');
    const st = helper.getNode('st');
    /** @type {any[]} */
    const errors = [];
    st.on('call:error', (/** @type {any} */ call) => errors.push(call.args[0]));
    await waitFor(() => errors.length === 1);
    await sleep(1500);
    assert.equal(fake.state.liveRequests, 1);
  });

  it('nortif-get reads a Drive state, or what msg.what asks', async () => {
    await load([
      {
        id: 'get',
        type: 'nortif-get',
        account: 'acc',
        what: 'state',
        station: STATION,
        device: DRIVE,
        wires: [['out']],
      },
      { id: 'out', type: 'helper' },
    ]);
    const msgs = collect('out');
    helper.getNode('get').receive({ payload: 1 });
    await waitFor(() => msgs.length === 1);
    assert.equal(msgs[0].payload.device_id, DRIVE);
    helper.getNode('get').receive({ what: 'me' });
    await waitFor(() => msgs.length === 2);
    assert.deepEqual(msgs[1].payload, { name: 'Alex Smith', callsign: 'N0CALL' });
  });

  it('the editor route lists Drives with names and never returns the token', async () => {
    await load([]);
    const res = await helper
      .request()
      .post('/nortif-account/query')
      .send({ id: 'acc', what: 'devices', stationId: STATION })
      .expect(200);
    assert.deepEqual(res.body.result, [{ id: DRIVE, uid: 'drv-a0b1c2d3e4f5', online: true, name: 'Tower' }]);
    assert.ok(!JSON.stringify(res.body).includes(TOKEN));
    const me = await helper.request().post('/nortif-account/query').send({ token: 'nt_wrong', what: 'me' }).expect(200);
    assert.equal(me.body.error.status, 401);
  });

  it('never takes the API address from a flow or from the editor', async () => {
    const other = await startFake();
    try {
      const flow = [{ id: 'acc', type: 'nortif-account', url: other.url }, stateNode(), { id: 'out', type: 'helper' }];
      await helper.load(nortifNodes, flow, { acc: { token: TOKEN } });
      assert.equal(helper.getNode('acc').url, fake.url);
      await waitFor(() => fake.state.liveRequests >= 1);
      const res = await helper
        .request()
        .post('/nortif-account/query')
        .send({ id: 'acc', url: other.url, what: 'me' })
        .expect(200);
      assert.deepEqual(res.body.result, { name: 'Alex Smith', callsign: 'N0CALL' });
      await sleep(200);
      assert.equal(other.state.requests, 0);
    } finally {
      await other.close();
    }
  });

  it('uses the default address without NORTIF_API_URL, and refuses an insecure one', async () => {
    delete process.env.NORTIF_API_URL;
    await helper.load(nortifNodes, [{ id: 'acc', type: 'nortif-account' }], { acc: { token: TOKEN } });
    const account = helper.getNode('acc');
    assert.equal(account.url, DEFAULT_BASE_URL);
    assert.equal(account.configError, null);
    await helper.unload();
    process.env.NORTIF_API_URL = 'http://example.com';
    await helper.load(nortifNodes, [{ id: 'acc', type: 'nortif-account' }], { acc: { token: TOKEN } });
    assert.ok(helper.getNode('acc').configError);
  });
});
