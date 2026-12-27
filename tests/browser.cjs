const path = require('node:path');
const version = require('node:fs').readFileSync(path.join(__dirname, '../VERSION'),'utf8').trim();
const { chromium } = require('playwright');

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
    if (name === '/info') return route.fulfill({ json: {version} });
    if (name === '/face') return route.fulfill({ status: 400, body: '<b>No face</b>' });
    if (['/skin','/mask'].includes(name)) return route.fulfill({ body: png, contentType: 'image/png' });
    return route.fulfill({ path: path.join(__dirname, '..', name === '/' ? 'static/index.html' : name) });
  });
  await page.goto('http://localhost/');
  await page.waitForFunction(() => typeof starting !== 'undefined' && (!starting || recoverDialog.open), null, { timeout: 20000 });
  require('node:assert/strict').equal(await page.locator('#appVersion').textContent(), 'HairMask v'+version);
  png = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    return canvas.toDataURL().split(',')[1];
  }), 'base64');
  return {page,png,errors};
};
exports.editor = async function editor(t) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  return exports.load(await browser.newPage());
};
