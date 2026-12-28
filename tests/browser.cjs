const fs = require('node:fs');
const path = require('node:path');
const version = fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim();
const { after } = require('node:test');
const { chromium } = require('playwright');

// The editor has no global variables. The test page also loads this module, before its load event:
// the tests see what the editor modules export as if it were global.
const modules = fs.readdirSync(path.join(__dirname, '../static')).filter(f => f.endsWith('.js'));
const globals =
  modules.map((f, i) => `import * as m${i} from '/static/${f}';\n`).join('') +
  `
for (const module of [${modules.map((f, i) => 'm' + i)}]) for (const name of Object.keys(module)) {
  Object.defineProperty(window, name, {configurable: true, get: () => module[name],
    set: value => Object.defineProperty(window, name, {value, writable: true, configurable: true})});
}`;
const html = fs
  .readFileSync(path.join(__dirname, '../static/index.html'), 'utf8')
  .replace('</body>', '<script type="module" src="/globals.js"></script></body>');

// Opens the editor with simulated models. Resolves when it is ready or offers unsaved work.
exports.load = async function load(page) {
  let png;
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname;
    if (url.origin !== 'http://localhost') {
      errors.push('Unexpected request to ' + url.origin);
      return route.abort();
    }
    if (name === '/info') return route.fulfill({ json: { version } });
    if (name === '/face') return route.fulfill({ status: 400, body: '<b>No face</b>' });
    if (['/skin', '/mask'].includes(name)) return route.fulfill({ body: png, contentType: 'image/png' });
    if (name === '/') return route.fulfill({ body: html, contentType: 'text/html' });
    if (name === '/globals.js') return route.fulfill({ body: globals, contentType: 'text/javascript' });
    return route.fulfill({ path: path.join(__dirname, '..', name) });
  });
  await page.goto('http://localhost/');
  await page.waitForFunction(() => typeof state !== 'undefined' && (!state.starting || recoverDialog.open), null, {
    timeout: 20000,
  });
  require('node:assert/strict').equal(await page.locator('#appVersion').textContent(), 'HairMask v' + version);
  png = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 160;
      return canvas.toDataURL().split(',')[1];
    }),
    'base64',
  );
  return { page, png, errors };
};
// One browser per test file: compiling the shaders again for every test takes most of the time.
let shared;
// tests/run.cjs goes further and shares one browser among all the files.
const browser = () =>
  (shared ??= process.env.BROWSER_WS
    ? chromium.connect(process.env.BROWSER_WS)
    : chromium.launch({ executablePath: process.env.CHROME_PATH }));
after(async () => {
  if (shared) await (await shared).close();
});
// Each test gets its own context, with separate storage.
exports.context = async t => {
  const context = await (await browser()).newContext();
  t.after(() => context.close());
  return context;
};
exports.editor = async t => exports.load(await (await exports.context(t)).newPage());
