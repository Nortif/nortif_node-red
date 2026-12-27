// @ts-check

// The core nodes as the Flow Library reads them (test/flow-library.js).

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { examine } = require('./flow-library');

const NODES = ['nortif-account', 'nortif-state', 'nortif-rotate', 'nortif-get'];

describe('Flow Library', () => {
  const { defs, errors } = examine(path.join(__dirname, '..', 'nodes', 'nortif.html'));

  it('finds the four node types', () => {
    assert.deepEqual(Object.keys(defs).sort(), [...NODES].sort());
  });

  it('reads every node definition without errors', () => {
    assert.deepEqual(errors, []);
  });

  it('reads the colour, icon, inputs and outputs of the palette nodes', () => {
    for (const type of NODES.filter((t) => t !== 'nortif-account')) {
      for (const key of ['color', 'icon', 'inputs', 'outputs']) {
        assert.notEqual(defs[type][key], undefined, `${type} ${key}`);
      }
    }
  });
});
