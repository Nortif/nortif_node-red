// @ts-check

// The widgets' drawing and pointer logic (ui/geometry.mjs): the same formulas as Nortif Control.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** @type {any} */
let g;
before(async () => {
  g = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'geometry.mjs')).href);
});

const close = (/** @type {number} */ a, /** @type {number} */ b, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

describe('geometry', () => {
  it('turns pointer positions into azimuths, clockwise from north', () => {
    assert.equal(g.azimuthAt(100, 0, 100, 100), 0);
    assert.equal(g.azimuthAt(200, 100, 100, 100), 90);
    assert.equal(g.azimuthAt(100, 200, 100, 100), 180);
    assert.equal(g.azimuthAt(0, 100, 100, 100), 270);
    assert.equal(g.azimuthAt(105, 100, 100, 100), null, 'too close to the centre');
    assert.equal(g.azimuthAt(150, 50, 100, 100), 45);
  });

  it('gives azimuths and elevations with at most one decimal and no float noise', () => {
    for (let a = 0; a < 360; a += 0.7) {
      const [x, y] = g.polarPoint(a, 150, 300, 300);
      assert.match(String(g.azimuthAt(x, y, 300, 300)), /^\d{1,3}(\.\d)?$/);
      const [ex, ey] = g.elevationPoint(a / 4, 120, 16, 184, 90);
      assert.match(String(g.elevationAt(ex, ey, 16, 184, 90)), /^\d{1,2}(\.\d)?$/);
    }
  });

  it('draws azimuths back to the same point', () => {
    for (const az of [0, 33.3, 90, 181, 359.9]) {
      const [x, y] = g.polarPoint(az, 80, 100, 100);
      assert.equal(g.azimuthAt(x, y, 100, 100), Math.round(az * 10) / 10);
    }
  });

  it('turns pointer positions into elevations above the horizon', () => {
    assert.equal(g.elevationAt(100, 0, 0, 100, 90), 45);
    assert.equal(g.elevationAt(0, 0, 0, 100, 90), 90);
    assert.equal(g.elevationAt(-50, 0, 0, 100, 90), 90, 'clamped to the quarter');
    assert.equal(g.elevationAt(-100, 100, 0, 100, 180), 180);
    assert.equal(g.elevationAt(100, 150, 0, 100, 90), 0, 'below the horizon');
    assert.equal(g.elevationAt(3, 98, 0, 100, 90), null, 'too close to the hub');
    const [x, y] = g.elevationPoint(30, 50, 0, 100, 90);
    assert.equal(g.elevationAt(x, y, 0, 100, 90), 30);
  });

  it('finds the Sun', () => {
    // 2026-06-21 12:00 UTC: near the June solstice, the Sun over about 23.4° N and close to the Greenwich meridian.
    const s = g.subsolarPoint(new Date('2026-06-21T12:00:00Z'));
    close(s.latitude, 23.44, 0.1);
    close(s.longitude, 0, 1);
    // 2026-03-20 18:00 UTC: near the March equinox, over the equator, about 90° W.
    const e = g.subsolarPoint(new Date('2026-03-20T18:00:00Z'));
    close(e.latitude, 0, 0.5);
    close(e.longitude, -90, 2);
  });

  it('projects the station at the centre and the antipode at the edge', () => {
    const p = g.polarProjection({ latitude: 40, longitude: -3.7 }, 600, 44);
    const [cx, cy] = p([-3.7, 40]);
    close(cx, 300);
    close(cy, 300);
    // Due north of the station lies straight up.
    const [nx, ny] = p([-3.7, 60]);
    close(nx, 300, 1e-6);
    assert.ok(ny < 300);
    // Almost the antipode: about the radius away.
    const [ax, ay] = p([176.3, -39.9]);
    close(Math.hypot(ax - 300, ay - 300), 256, 1);
  });

  it('gives the night side as a hemisphere', () => {
    const night = g.nightPolygon(new Date('2026-06-21T12:00:00Z'));
    assert.equal(night.type, 'Polygon');
    assert.ok(night.coordinates[0].length > 100);
  });

  it('tells a dark dashboard from a light one', () => {
    assert.equal(g.isDark('#ffffff'), false);
    assert.equal(g.isDark('#042143'), true);
    assert.equal(g.isDark('rgb(18, 18, 18)'), true);
    assert.equal(g.isDark('255,255,255'), false);
    assert.equal(g.isDark('nonsense'), false);
    assert.notEqual(g.palette(true).antenna, g.palette(false).antenna);
  });
});
