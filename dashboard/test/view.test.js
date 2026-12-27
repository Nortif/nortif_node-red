// @ts-check

// Reading nortif state and nortif get messages into what a widget draws (nodes/view.js).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { rotatorOf, stationOf, absorb, viewOf, empty } = require('../nodes/view.js');

describe('view', () => {
  it('reads a nortif state payload', () => {
    assert.deepEqual(rotatorOf({ ch: 1, position_deg: 101.5, target_deg: 180, online: true, state: 'moving_cw' }), {
      position: 101.5,
      target: 180,
      online: true,
    });
    assert.deepEqual(rotatorOf({ ch: 1, online: false }), { position: null, target: null, online: false });
  });

  it('reads a station position and refuses others', () => {
    assert.deepEqual(stationOf({ latitude: 51.5, longitude: -0.12, name: 'x' }), { latitude: 51.5, longitude: -0.12 });
    assert.equal(stationOf({ latitude: null, longitude: null }), null);
    assert.equal(stationOf({ latitude: 95, longitude: 0 }), null);
    assert.equal(stationOf(42), null);
    assert.equal(rotatorOf({ latitude: 1, longitude: 2, online: true }), null, 'a station is not a rotator');
    assert.equal(rotatorOf([1, 2]), null);
  });

  it('keeps one of each across messages', () => {
    let v = absorb(null, { latitude: 1, longitude: 2 });
    v = absorb(v, { position_deg: 10, online: true });
    v = absorb(v, 'unrelated');
    assert.deepEqual(v, {
      station: { latitude: 1, longitude: 2 },
      rotator: { position: 10, target: null, online: true },
    });
  });

  it('a browser takes the node snapshot first', () => {
    const snap = { rotator: { position: 5, target: null, online: true }, station: null };
    assert.deepEqual(viewOf(empty(), { payload: { position_deg: 99 }, nortif: snap }), snap);
    assert.deepEqual(viewOf(empty(), { payload: { position_deg: 99 } }).rotator, {
      position: 99,
      target: null,
      online: null,
    });
  });
});
