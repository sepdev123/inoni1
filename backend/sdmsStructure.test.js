const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSdmsClasses, normalizeSdmsConfiguration } = require('./sdmsStructure');

function configuration() {
  const categoryIds = ['nursery', 'lower_primary', 'upper_primary', 'olevel', 'alevel', 'tvet', 'ttc'];
  return {
    schoolType: 'hybrid',
    enabledCategories: Object.fromEntries(categoryIds.map((id) => [id, false])),
    categories: Object.fromEntries(categoryIds.map((id) => [id, []])),
  };
}

test('normalizes a complete empty school structure', () => {
  const result = normalizeSdmsConfiguration(configuration(), 'hybrid');
  assert.equal(result.error, undefined);
  assert.equal(result.configuration.schoolType, 'hybrid');
});

test('rejects unselected categories and unknown pathways', () => {
  const incomplete = configuration();
  delete incomplete.enabledCategories.ttc;
  assert.match(normalizeSdmsConfiguration(incomplete, 'hybrid').error, /TTC/);

  const invalid = configuration();
  invalid.enabledCategories.alevel = true;
  invalid.categories.alevel = ['INVALID'];
  assert.match(normalizeSdmsConfiguration(invalid, 'hybrid').error, /A Level/);
});

test('generates all A Level and TVET progression classes from selected programs', () => {
  const config = configuration();
  config.enabledCategories.alevel = true;
  config.categories.alevel = ['MEG'];
  config.enabledCategories.tvet = true;
  config.categories.tvet = ['ICT:SOD'];
  const { configuration: normalized } = normalizeSdmsConfiguration(config, 'hybrid');
  assert.deepEqual(buildSdmsClasses(normalized).map(({ className }) => className), [
    'S4MEG', 'S5MEG', 'S6MEG', 'L3SOD', 'L4SOD', 'L5SOD',
  ]);
});
