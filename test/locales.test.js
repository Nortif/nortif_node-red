// @ts-check

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/** The seven languages of decision-139, as Node-RED locale folders. */
const LANGUAGES = ['en-US', 'es-ES', 'de', 'fr', 'it', 'pt-PT', 'ja'];
const NODES = ['nortif-account', 'nortif-state', 'nortif-rotate', 'nortif-get'];
const dir = path.join(__dirname, '..', 'nodes', 'locales');

/** @param {any} o @param {string} [prefix] @returns {string[]} */
function keys(o, prefix = '') {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

/** @param {string} text */
function placeholders(text) {
  return (text.match(/__\w+__/g) ?? []).sort();
}

describe('translations', () => {
  const en = JSON.parse(fs.readFileSync(path.join(dir, 'en-US', 'nortif.json'), 'utf8'));
  const enKeys = keys(en).sort();

  it('ships exactly the seven languages', () => {
    assert.deepEqual(fs.readdirSync(dir).sort(), [...LANGUAGES].sort());
  });

  for (const lang of LANGUAGES) {
    it(`${lang}: same keys and placeholders as English, a help page for every node`, () => {
      const catalog = JSON.parse(fs.readFileSync(path.join(dir, lang, 'nortif.json'), 'utf8'));
      assert.deepEqual(keys(catalog).sort(), enKeys);
      for (const key of enKeys) {
        const get = (/** @type {any} */ o) => key.split('.').reduce((a, k) => a[k], o);
        const value = get(catalog);
        assert.ok(typeof value === 'string' && value.trim() !== '', `${lang} ${key} is empty`);
        assert.deepEqual(placeholders(value), placeholders(get(en)), `${lang} ${key} placeholders`);
      }
      const help = fs.readFileSync(path.join(dir, lang, 'nortif.html'), 'utf8');
      for (const node of NODES) assert.ok(help.includes(`data-help-name="${node}"`), `${lang} help for ${node}`);
    });
  }
});
