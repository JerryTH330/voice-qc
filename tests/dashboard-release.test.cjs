const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sceneVersion = '20261214-scene-return-v1';
const appVersion = '20261214-sales-date-v1';
const allTimeVersion = '20261124-all-time-data-v1';
const chartVersion = '20261124-chart-palette-v1';
const factSources = [
  'leads/organization-data.js',
  'shared/organization-directory.js',
  'device-management/organization-data.js',
  'shared/recording-data-model.js', 'session/real-recording-data.js',
  'leads/real-lead-data.js',
  'shared/linked-demo-data.js',
  'shared/badge-history-data.js'
];

for (const area of ['session', 'leads', 'store-dashboard', 'sales-dashboard', 'factory-dashboard']) {
  test(`${area}: released entry loads complete dashboard dependencies in order`, () => {
    const urls = [];
    const window = {};
    const document = {
      createElement: () => ({}),
      body: { appendChild(script) { urls.push(script.src); script.onload(); } }
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, area, 'page.js'), 'utf8'), {window, document});
    const files = urls.map(url => {
      assert.equal((url.match(/\?/g) || []).length, 1, `invalid cache URL: ${url}`);
      const parsed = new URL(url, 'https://prototype.example/' + area + '/');
      assert(parsed.searchParams.get('v'), `missing cache version: ${url}`);
      const file = path.resolve(root, area, url.split('?')[0]);
      assert(fs.existsSync(file), `missing released dependency: ${path.relative(root, file)}`);
      return path.relative(root, file);
    });
    assert.equal(new Set(files).size, files.length, 'a dependency must load only once');
    const index = file => {
      const value = files.indexOf(file);
      assert(value >= 0, `entry does not load ${file}`);
      return value;
    };
    if (area === 'sales-dashboard') assert(!files.includes('sales-dashboard/business-scene-filter.js'));
    const demo = 'shared/cloud-recording-demo.js';
    if (area === 'leads') assert(!files.includes(demo));
    else {
      assert(index('shared/linked-demo-data.js') < index(demo));
      assert(index(demo) < index('shared/unified-data.js'));
    }
    for (const source of factSources) {
      assert(index(source) < index('shared/unified-data.js'), `${source} must load before shared facts`);
    }
    assert(index('leads/organization-data.js') < index('shared/organization-directory.js'));
    assert(index('shared/organization-directory.js') < index('device-management/organization-data.js'));
    assert(index('shared/unified-data.js') < index('shared/unified-dashboard.js'));
    assert(index('date-filter-component-utils.js') < index('shared/unified-dashboard.js'));
    assert(index('shared/unified-dashboard.js') < index('app-runtime.js'));
    const sharedVersions = {
      'shared/unified-data.js': sceneVersion,
      'shared/chart-palette.js': chartVersion,
      'shared/unified-dashboard.js': appVersion,
      'shared/linked-demo-data.js': sceneVersion,
      'date-filter-component-utils.js': allTimeVersion,
      'app-runtime.js': appVersion
    };
    for (const [file, expectedVersion] of Object.entries(sharedVersions)) {
      assert.equal(new URL(urls[index(file)], 'https://prototype.example/').searchParams.get('v'), expectedVersion, file);
    }
    const html = fs.readFileSync(path.join(root, area, 'index.html'), 'utf8');
    const entry = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map(match => match[1]).find(url => url.split('?')[0] === './page.js');
    assert(entry, 'index must reference its own page bootstrap');
    assert.equal(new URL(entry, 'https://prototype.example/').searchParams.get('v'), appVersion);
    assert(index('shared/chart-palette.js') < index('shared/unified-dashboard.js'));
    if (area === 'leads') {
      assert.equal(new URL(urls[index('leads/leads-modern-runtime.js')], 'https://prototype.example/').searchParams.get('v'), sceneVersion);
    }
    if (area === 'factory-dashboard') {
      assert.equal(new URL(urls[index('device-management/visit-organization-filter.js')], 'https://prototype.example/').searchParams.get('v'), '20261110-organization-brand-options-v1');
    }
    if (area === 'session') {
      assert.equal(new URL(urls[index('session/session-real-runtime.js')], 'https://prototype.example/').searchParams.get('v'), sceneVersion);
    }
  });
}

test('released shared modules are present and parse as scripts', () => {
  for (const file of ['shared/unified-data.js', 'shared/unified-dashboard.js']) {
    assert(fs.statSync(path.join(root, file)).isFile(), `release omits ${file}`);
    new vm.Script(fs.readFileSync(path.join(root, file), 'utf8'), {filename: file});
  }
});
