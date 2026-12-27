// @ts-check

// Every widget's editor catalog and help page in the seven languages of decision-139, with the keys and placeholders
// of English.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LANGUAGES = ['en-US', 'es-ES', 'de', 'fr', 'it', 'pt-PT', 'ja'];
const WIDGETS = ['ui-nortif-azimuth', 'ui-nortif-elevation'];
const dir = path.join(__dirname, '..', 'nodes', 'locales');

/** @param {any} o @param {string} [prefix] @returns {string[]} */
function keys(o, prefix = '') {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
}

/** @param {string} text */
const placeholders = (text) => (text.match(/__\w+__/g) ?? []).sort();

describe('widget translations', () => {
  it('ships exactly the seven languages', () => {
    assert.deepEqual(fs.readdirSync(dir).sort(), [...LANGUAGES].sort());
  });

  for (const widget of WIDGETS) {
    const en = JSON.parse(fs.readFileSync(path.join(dir, 'en-US', `${widget}.json`), 'utf8'));
    const enKeys = keys(en).sort();
    for (const lang of LANGUAGES) {
      it(`${widget} ${lang}: same keys and placeholders as English, and a help page`, () => {
        const catalog = JSON.parse(fs.readFileSync(path.join(dir, lang, `${widget}.json`), 'utf8'));
        assert.deepEqual(keys(catalog).sort(), enKeys);
        for (const key of enKeys) {
          const get = (/** @type {any} */ o) => key.split('.').reduce((a, k) => a[k], o);
          const value = get(catalog);
          assert.ok(typeof value === 'string' && value.trim() !== '', `${lang} ${key} is empty`);
          assert.deepEqual(placeholders(value), placeholders(get(en)), `${lang} ${key} placeholders`);
        }
        const help = fs.readFileSync(path.join(dir, lang, `${widget}.html`), 'utf8');
        assert.ok(help.includes(`data-help-name="${widget}"`), `${lang} help for ${widget}`);
      });
    }
  }
});
