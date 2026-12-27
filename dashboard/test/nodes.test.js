// @ts-check

// The runtime side of the two widgets, with a stand-in for the Dashboard 2 group node (ui-group): what they
// register, that they keep the latest message, and that they never pass an incoming message on.

const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const helper = require('node-red-node-test-helper');

// The repository root's Node-RED: CI switches it to each supported version (ci.yml, node-red matrix).
helper.init(path.join(__dirname, '..', '..', 'node_modules', 'node-red', 'lib', 'red.js'));

const azimuth = require('../nodes/ui-nortif-azimuth.js');
const elevation = require('../nodes/ui-nortif-elevation.js');

/** What the stand-in group saw, per node id. */
/** @type {Map<string, { config: any, evts: any }>} */
const registered = new Map();
/** @type {any[]} */
const saved = [];

/** A stand-in for Dashboard 2's ui-group node: register() and getBase() as the widgets use them. @param {any} RED */
function fakeGroup(RED) {
  /** @this {any} @param {any} config */
  function UiGroup(config) {
    RED.nodes.createNode(this, config);
    this.register = (/** @type {any} */ node, /** @type {any} */ cfg, /** @type {any} */ evts) =>
      registered.set(node.id, { config: cfg, evts });
    this.getBase = () => ({ stores: { data: { save: (/** @type {any[]} */ ...a) => saved.push(a) } } });
  }
  RED.nodes.registerType('ui-group', UiGroup);
}

const flow = (/** @type {string} */ type, extra = {}) => [
  { id: 'g', type: 'ui-group', name: 'Rotator' },
  { id: 'w', type, group: 'g', name: '', label: 'Antenna', width: 0, height: 0, order: 0, wires: [['out']], ...extra },
  { id: 'out', type: 'helper' },
];

describe('dashboard widgets', () => {
  before(() => new Promise((r) => helper.startServer(r)));
  after(() => new Promise((r) => helper.stopServer(r)));
  afterEach(async () => {
    registered.clear();
    saved.length = 0;
    await helper.unload();
  });

  for (const [type, nodes, extra] of /** @type {const} */ ([
    ['ui-nortif-azimuth', azimuth, { view: 'globe' }],
    ['ui-nortif-elevation', elevation, { range: '90' }],
  ])) {
    it(`${type} registers with its group and sends user actions only`, async () => {
      await helper.load([fakeGroup, nodes], flow(type, extra));
      const reg = registered.get('w');
      assert.ok(reg, 'registered with the group');
      assert.equal(reg.evts.onAction, true);
      assert.equal(reg.config.label, 'Antenna');

      /** @type {any[]} */
      const out = [];
      helper.getNode('out').on('input', (/** @type {any} */ m) => out.push(m));
      const msg = { payload: { ch: 1, position_deg: 120, target_deg: null, state: 'idle', online: true } };
      let doneCalled = false;
      reg.evts.onInput(
        msg,
        () => out.push('sent'),
        () => {
          doneCalled = true;
        },
      );
      assert.equal(doneCalled, true);
      assert.equal(saved.length, 1, 'latest message kept for pages opened later');
      assert.equal(saved[0][2], msg);
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(out, [], 'an incoming message is not passed on');
    });

    it(`${type} keeps the station position through later state messages`, async () => {
      await helper.load([fakeGroup, nodes], flow(type, extra));
      const reg = /** @type {any} */ (registered.get('w'));
      const station = { payload: { id: 's', name: 'Home', latitude: 40.4, longitude: -3.7, locator: 'IN80do' } };
      const state = { payload: { ch: 1, position_deg: 200, target_deg: 210, online: true } };
      reg.evts.onInput(station, () => {});
      reg.evts.onInput(state, () => {});
      const last = saved.at(-1)[2];
      assert.deepEqual(last.nortif, {
        station: { latitude: 40.4, longitude: -3.7 },
        rotator: { position: 200, target: 210, online: true },
      });
    });

    it(`${type} without a group reports it`, async () => {
      await helper.load([fakeGroup, nodes], [{ id: 'w', type, group: '', wires: [] }]);
      const node = helper.getNode('w');
      assert.equal(registered.size, 0);
      assert.ok(node);
    });
  }
});
