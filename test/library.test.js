// @ts-check

// The Node-RED Flow Library reads the node definitions straight from nodes/nortif.html, without running it,
// and builds the palette catalogue from what it finds (node-red/flow-library, lib/modules.js). A property it
// cannot read from the source text (a constant, an expression) is reported as an error and the catalogue then
// lists an extra type "__errors__". This test reads the file the same way, with the same parser.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const walk = require('acorn-walk');

const NODES = ['nortif-account', 'nortif-state', 'nortif-rotate', 'nortif-get'];
const html = fs.readFileSync(path.join(__dirname, '..', 'nodes', 'nortif.html'), 'utf8');

/** The JavaScript of the file: the script blocks that are neither templates nor help. */
function scripts() {
  return [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(([, attrs]) => /type="text\/javascript"/.test(attrs))
    .map(([, , code]) => code);
}

/** Node types and the properties the Flow Library could not read, as it reports them. */
function examine() {
  /** @type {Record<string, Record<string, unknown>>} */
  const defs = {};
  /** @type {string[]} */
  const errors = [];
  for (const code of scripts()) {
    walk.simple(acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' }), {
      CallExpression(node) {
        const callee = /** @type {any} */ (node.callee);
        if (callee.property?.name !== 'registerType') return;
        const [type, def] = /** @type {any[]} */ (node.arguments);
        if (type.type !== 'Literal') return void errors.push('non-literal type');
        if (def.type !== 'ObjectExpression') return void errors.push(`${type.value}: non-objectexpression`);
        defs[type.value] = {};
        for (const prop of def.properties) {
          const key = prop.key?.name;
          if (key === 'defaults' || key === 'credentials') {
            if (!prop.value.properties) errors.push(`${type.value}: ${key}-not-inline`);
          } else if (['icon', 'color', 'inputs', 'outputs'].includes(key)) {
            if (prop.value.type === 'Literal') defs[type.value][key] = prop.value.value;
            else errors.push(`${type.value}: ${key}-not-inline`);
          }
        }
      },
    });
  }
  return { defs, errors };
}

describe('Flow Library', () => {
  const { defs, errors } = examine();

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
