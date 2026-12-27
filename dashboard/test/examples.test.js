// @ts-check

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'examples');
const WIDGETS = ['ui-nortif-azimuth', 'ui-nortif-elevation'];

describe('widget example flows', () => {
  for (const file of fs.readdirSync(dir)) {
    it(`${file}: every reference resolves and no token or ID is filled in`, () => {
      const flow = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const ids = new Set(flow.map((/** @type {any} */ n) => n.id));
      for (const n of flow) {
        for (const key of ['account', 'group', 'page', 'ui', 'theme', 'z']) {
          if (n[key]) assert.ok(ids.has(n[key]), `${n.id}.${key} points to a missing node ${n[key]}`);
        }
        for (const target of (n.wires ?? []).flat()) assert.ok(ids.has(target), `${n.id} is wired to a missing node`);
        if (/^nortif-(state|rotate|get)$/.test(n.type)) {
          assert.equal(n.station, '', `${n.id}: the user chooses the station`);
          assert.equal(n.device, '', `${n.id}: the user chooses the Drive`);
        }
        assert.equal(n.credentials, undefined, `${n.id} must not carry credentials`);
      }
      assert.equal(flow.filter((/** @type {any} */ n) => n.type === 'nortif-account').length, 1);
      for (const type of WIDGETS) {
        const w = flow.find((/** @type {any} */ n) => n.type === type);
        assert.ok(w, `${file} shows ${type}`);
        assert.ok(
          w.wires.flat().some((/** @type {string} */ t) => ids.has(t)),
          `${type} is wired to nortif rotate`,
        );
      }
      assert.equal(flow.filter((/** @type {any} */ n) => n.type === 'ui-base').length, 1, 'one dashboard');
    });
  }
});
