// Run with node --test tests/project.test.cjs with Playwright and Chromium installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

test('project import validates before replacing the current edit', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname;
    if (url.origin !== 'http://localhost') {
      errors.push('Unexpected request to ' + url.origin);
      return route.abort();
    }
    if (name === '/info') return route.fulfill({ json: {} });
    if (name === '/face') return route.fulfill({ status: 400, body: '<b>No face</b>' });
    if (name === '/skin') return route.fulfill({ status: 400, body: 'No skin' });
    if (name === '/gray') return route.fulfill({ body: png, contentType: 'image/png' });
    return route.fulfill({ path: path.join(__dirname, '..', name === '/' ? 'static/index.html' : name) });
  });
  await page.goto('http://localhost/');
  await page.waitForFunction(() => typeof starting !== 'undefined' && !starting, null, { timeout: 5000 });
  const png = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    return canvas.toDataURL().split(',')[1];
  }), 'base64');
  const results = await page.evaluate(async bytes => {
    const photo = new Uint8Array(bytes);
    function project(meta, body) {
      const header = new TextEncoder().encode(JSON.stringify(meta));
      const size = new DataView(new ArrayBuffer(4));
      size.setUint32(0, header.length, true);
      return new File(['HMPROJ1\n', size.buffer, header, body], 'test.hairmask');
    }
    const legacy = { app:'HairMask', v:1, name:'old.png', type:'image/png', w:32, h:32,
      precise:1, hair:{ hue:330, amt:0.5, lift:0.2 }, skin:{ lum:22 },
      face:{ values:{ eyeSizeL:10 }, points:null, iris:null },
      parts:[['image',photo.length],['mask',photo.length]] };
    await openProject(project(legacy, new Blob([photo,photo])));
    const migrated = [fv.eyeSizeL, roots.amt, sk.lum];
    let saved;
    window.showSaveFilePicker = async () => ({createWritable:async()=>({
      write:async blob=>{ saved=blob; }, close:async()=>{}
    })});
    await saveProject();
    if (!saved) throw Error($('err').textContent || 'Failed to save');
    const end = 12 + new DataView(await saved.slice(8,12).arrayBuffer()).getUint32(0,true);
    const meta = JSON.parse(await saved.slice(12,end).text());
    await openProject(saved);
    const reopened = [$('err').textContent, document.querySelector('[data-sk="lum"]').value, fv.eyeSizeL];
    meta.hair.sat = 100.00000000000036;
    await openProject(project(meta, saved.slice(end)));
    reopened.push($('err').textContent, roots.sat);
    const before = editState();
    sk.lum = 42;
    recordEdit(before);
    const original = {file,img,layers,undo,edited};
    const rejected = [];
    for (const change of [
      m => m.skin.lum = '"><b>foreign markup</b>',
      m => m.face.values.eyeSizeL = '12',
      m => m.face.values.protect = 'false',
      m => m.mouth.hue = 360,
      m => m.hair.tips.amt2 = [],
      m => m.face.points = [[1,2]],
      m => m.skin.constructor = 1,
      m => m.parts[1][0] = 'image',
      m => m.w++
    ]) {
      const modified = structuredClone(meta);
      change(modified);
      await openProject(project(modified, saved.slice(end)));
      rejected.push(!!$('err').textContent && file===original.file && img===original.img &&
        layers===original.layers && undo===original.undo && edited===original.edited && sk.lum===42);
    }
    const blocked = await fetch('https://example.invalid/').then(()=>false,()=>true);
    return { migrated, reopened, rejected, blocked };
  }, [...png]);
  assert.deepEqual(errors, []);
  assert.deepEqual(results.migrated, [32,50,22]);
  assert.deepEqual(results.reopened, ['', '22', 32, '', 100]);
  assert.deepEqual(results.rejected, Array(9).fill(true));
  assert.equal(results.blocked, true);
  assert.equal(await page.locator('#fpanel .ferr').textContent(), '<b>No face</b>');
});
