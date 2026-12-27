// @ts-check

// The Node-RED Flow Library reads the node definitions straight from a package's node .html files, without running
// them, and builds the palette catalogue from what it finds (node-red/flow-library, lib/modules.js). A property it
// cannot read from the source text (a constant, an expression) is reported as an error and the catalogue then lists
// an extra type "__errors__". examine() reads a file the same way, with the same parser and versions.

const fs = require('node:fs');
const acorn = require('acorn');
const walk = require('acorn-walk');

/** The JavaScript of a node file: the script blocks that are neither templates nor help. @param {string} html */
function scripts(html) {
  return [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(([, attrs]) => /type="text\/javascript"/.test(attrs))
    .map(([, , code]) => code);
}

/**
 * Node types and the properties the Flow Library could not read, as it reports them.
 * @param {string} file path of a node's .html file
 */
function examine(file) {
  const html = fs.readFileSync(file, 'utf8');
  /** @type {Record<string, Record<string, unknown>>} */
  const defs = {};
  /** @type {string[]} */
  const errors = [];
  for (const code of scripts(html)) {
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

module.exports = { examine };
