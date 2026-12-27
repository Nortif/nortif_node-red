// @ts-check

// The widget nodes as the Flow Library reads them (test/flow-library.js of the repository).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { examine } = require('../../test/flow-library');

describe('Flow Library', () => {
  for (const type of ['ui-nortif-azimuth', 'ui-nortif-elevation']) {
    it(`reads ${type} without errors`, () => {
      const { defs, errors } = examine(path.join(__dirname, '..', 'nodes', `${type}.html`));
      assert.deepEqual(Object.keys(defs), [type]);
      assert.deepEqual(errors, []);
      for (const key of ['color', 'icon', 'inputs', 'outputs']) assert.notEqual(defs[type][key], undefined, key);
    });
  }
});
