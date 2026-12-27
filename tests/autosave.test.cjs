const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { load } = require('./browser.cjs');

async function context(t) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  t.after(() => browser.close());
  return browser.newContext();
}
async function openPhoto(page, png, name = 'one.png') {
  await page.evaluate(([bytes, name]) => openFile(new File([new Uint8Array(bytes)], name, {type:'image/png'})), [[...png], name]);
  await page.waitForFunction(() => !busy && layers.hair);
}
const edit = (page, lum) => page.evaluate(lum => { const b = editState(); sk.lum = lum; recordEdit(b); }, lum);
const drafts = page => page.evaluate(async () => {
  const list = await draftTx(await openDrafts(), 'readonly', d => d.getAll());
  const photos = await draftTx(await openDrafts(), 'readonly', (_, p) => p.getAllKeys());
  return { names: list.map(d => d.name).sort(), photos: photos.length };
});
const stored = page => page.waitForFunction(() => draftRevision === revision && draftPhoto === img, null, { timeout: 8000 });
const ready = page => page.waitForFunction(() => !starting && !busy);

test('a browser crash restores photo, masks and adjustments', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hairmask-test-'));
  let ctx;
  const launch = async () => {
    ctx = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME_PATH });
    return load(ctx.pages()[0]);
  };
  t.after(async () => {
    await ctx.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const first = await launch();
  await openPhoto(first.page, first.png, 'portrait.png');
  await first.page.evaluate(() => {
    // Retouch both masks and warp the photo.
    const layer = layers.hair, d = layer.ctx.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) { d.data[4*i] = d.data[4*i+1] = d.data[4*i+2] = 255; d.data[4*i+3] = layer.A[i] = i % 256; }
    layer.ctx.putImageData(d, 0, 0); layer.modified = true; touch(true);
    layers.skin.ctx.fillStyle = '#fff'; layers.skin.ctx.fillRect(10, 10, 20, 20); layers.skin.modified = true;
    restoreField({x0:2, y0:3, x1:4, y1:5, data:new Float32Array(8).fill(1.5)});
    sk.lum = 37; roots.amt = 61; touch();
  });
  await stored(first.page);
  const closed = new Promise(resolve => ctx.once('close', resolve));
  const cdp = await ctx.newCDPSession(first.page);
  cdp.send('Browser.crash').catch(() => {});
  await closed;

  const {page, png, errors} = await launch();
  assert.equal(await page.locator('#recoverName').textContent(), 'portrait.png');
  assert.match(await page.locator('#recoverTime').textContent(), /\d/);
  await page.click('#recoverYes');
  await ready(page);
  const result = await page.evaluate(async () => ({
    settings: [file.name, baseName, sk.lum, roots.amt, edited, $('err').textContent],
    mask: layers.hair.A.every((v, i) => v === i % 256),
    skin: [[15,15],[60,60]].map(([x, y]) => layers.skin.ctx.getImageData(x, y, 1, 1).data[3]),
    field: [fieldBox, field[2*(3*fw+2)]],
    photo: [...new Uint8Array(await file.arrayBuffer())]
  }));
  assert.deepEqual(result.settings, ['portrait.png', 'portrait', 37, 61, true, '']);
  assert.equal(result.mask, true);
  assert.deepEqual(result.skin, [255, 0]);
  assert.deepEqual(result.field, [{x0:2, y0:3, x1:4, y1:5}, 1.5]);
  assert.deepEqual(Buffer.from(result.photo), png);
  // The copy stays until the project is saved. The photo must stay readable afterwards.
  assert.deepEqual(await drafts(page), {names:['portrait.png'], photos:1});
  const size = await page.evaluate(async () => {
    let saved;
    window.showSaveFilePicker = async () => ({createWritable: async () => ({write: async b => { saved = b; }, close: async () => {}})});
    await saveProject();
    return [edited, dirty, saved.size > file.size];
  });
  assert.deepEqual(size, [false, false, true]);
  assert.deepEqual(await drafts(page), {names:[], photos:0});
  await edit(page, 5);
  await stored(page);
  assert.deepEqual(await drafts(page), {names:['portrait.png'], photos:1});
  assert.deepEqual(errors, []);
});

test('edits during an autosave stay unsaved and get copied next', async t => {
  const {page, png, errors} = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  const result = await page.evaluate(async () => {
    sk.lum = 10; touch();
    const pending = writeDraft();
    sk.lum = 20; touch();
    await pending;
    const read = async () => {
      const [d] = await draftTx(await openDrafts(), 'readonly', s => s.getAll());
      const n = new DataView(await d.head.slice(8, 12).arrayBuffer()).getUint32(0, true);
      return JSON.parse(await d.head.slice(12, 12 + n).text()).skin.lum;
    };
    const first = [await read(), edited, draftRevision === revision];
    while (draftRevision !== revision) await new Promise(r => setTimeout(r, 50));
    return [...first, await read(), edited];
  });
  assert.deepEqual(result, [10, true, false, 20, true]);
  // An edit made during a project save keeps its copy.
  const during = await page.evaluate(async () => {
    let release;
    window.showSaveFilePicker = () => new Promise(resolve => release = resolve);
    const pending = saveProject();
    sk.lum = 30; touch();
    release({createWritable: async () => ({write: async () => {}, close: async () => {}})});
    await pending;
    return edited;
  });
  assert.equal(during, true);
  await stored(page);
  assert.equal((await drafts(page)).names.length, 1);
  assert.deepEqual(errors, []);
});

test('brush strokes and undo refresh the masks reused by the next copy', async t => {
  const {page, png, errors} = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 1);
  await stored(page);
  const matches = () => page.evaluate(async () => {
    const [d] = await draftTx(await openDrafts(), 'readonly', s => s.getAll());
    const n = new DataView(await d.head.slice(8, 12).arrayBuffer()).getUint32(0, true);
    const {parts} = JSON.parse(await d.head.slice(12, 12 + n).text());
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.drawImage(await createImageBitmap(d.tail.slice(0, parts[1][1])), 0, 0);
    const p = g.getImageData(0, 0, W, H).data;
    return [layers.hair.A.every((v, i) => p[4*i] === v), layers.hair.A.reduce((n, v) => n + (v > 0), 0)];
  });
  const [same, before] = await matches();
  assert.equal(same, true);
  await page.evaluate(() => setSize(30));
  const box = await page.locator('#cv').boundingBox();
  await page.mouse.move(box.x + box.width/2 - 60, box.y + box.height/2);
  await page.mouse.down({button: 'right'});   // the simulated mask is empty or full: use both directions
  await page.mouse.move(box.x + box.width/2 + 60, box.y + box.height/2, {steps: 5});
  await page.mouse.up({button: 'right'});
  await page.mouse.move(box.x + box.width/2 - 60, box.y + box.height/2 + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width/2 + 60, box.y + box.height/2 + 90, {steps: 5});
  await page.mouse.up();
  await stored(page);
  const [painted, after] = await matches();
  assert.equal(painted, true);
  assert.notEqual(after, before);
  await page.evaluate(() => { doUndo(); doUndo(); });
  await stored(page);
  assert.deepEqual(await matches(), [true, before]);
  assert.deepEqual(errors, []);
});

test('replacing the photo removes its copy, a failed opening does not', async t => {
  const {page, png, errors} = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 10);
  await stored(page);
  await page.evaluate(() => openFile(new File(['no'], 'bad.png')));
  assert.deepEqual(await drafts(page), {names:['one.png'], photos:1});
  // Replace it while a copy is being written.
  await page.evaluate(bytes => {
    sk.lum = 11; touch(); writeDraft();
    return openFile(new File([new Uint8Array(bytes)], 'two.png'));
  }, [...png]);
  await page.waitForFunction(() => !busy && layers.hair && !draftWriting);
  assert.deepEqual(await drafts(page), {names:[], photos:0});
  await edit(page, 12);
  await stored(page);
  assert.deepEqual(await drafts(page), {names:['two.png'], photos:1});
  assert.deepEqual(errors, []);
});

test('open tabs keep separate copies and only closed ones are offered', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png, 'one.png'); await edit(one.page, 1); await stored(one.page);
  const two = await load(await ctx.newPage());
  assert.equal(await two.page.evaluate(() => recoverDialog.open), false);
  await openPhoto(two.page, two.png, 'two.png'); await edit(two.page, 2); await stored(two.page);
  assert.deepEqual(await drafts(two.page), {names:['one.png','two.png'], photos:2});
  await one.page.close(); await two.page.close();

  // Latest first. Esc keeps the copy and moves on to the other one.
  const three = await load(await ctx.newPage());
  assert.equal(await three.page.locator('#recoverName').textContent(), 'two.png');
  // Another tab opening meanwhile must not offer the same work.
  const four = await load(await ctx.newPage());
  assert.equal(await four.page.locator('#recoverName').textContent(), 'one.png');
  await three.page.keyboard.press('Escape');
  await ready(three.page);
  await four.page.click('#recoverNo');
  await ready(four.page);
  assert.deepEqual(await drafts(three.page), {names:['two.png'], photos:1});
  for (const tab of [one, two, three, four]) assert.deepEqual(tab.errors, []);
});

test('a file dropped while work is offered waits for the choice', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png); await edit(one.page, 9); await stored(one.page);
  await one.page.close();
  const {page, png} = await load(await ctx.newPage());
  await page.evaluate(bytes => openAny(new File([new Uint8Array(bytes)], 'new.png')), [...png]);
  assert.equal(await page.evaluate(() => img), null);
  page.once('dialog', d => d.dismiss());   // keep the restored work
  await page.click('#recoverYes');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [file.name, sk.lum]), ['one.png', 9]);
});

test('full storage keeps the previous copy and warns', async t => {
  const {page, png, errors} = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 10);
  await stored(page);
  await page.evaluate(() => {
    window.realPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function() { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await edit(page, 20);
  await page.waitForFunction(() => draftFailed, null, { timeout: 8000 });
  assert.match(await page.locator('#err').textContent(), /storage is full/);
  assert.deepEqual(await page.evaluate(() => [edited, busy]), [true, false]);
  assert.deepEqual(await drafts(page), {names:['one.png'], photos:1});
  await page.evaluate(() => { IDBObjectStore.prototype.put = realPut; });
  await edit(page, 30);
  await stored(page);
  assert.equal(await page.locator('#err').textContent(), '');
  assert.deepEqual(errors, []);
});

// Opens a tab whose list of copies arrives only after answer().
async function slowTab(ctx) {
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    const done = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete');
    IDBObjectStore.prototype.getAll = function() {
      IDBObjectStore.prototype.getAll = getAll;
      Object.defineProperty(this.transaction, 'oncomplete', {set(run) {
        done.set.call(this, () => { window.answer = run; });
      }});
      return getAll.call(this);
    };
  });
  const tab = await load(page);
  assert.equal(await page.evaluate(() => recoverDialog.open), false);
  return {...tab, answer: async () => {
    await page.waitForFunction(() => window.answer);
    await page.evaluate(() => { answer(); });
    await page.waitForTimeout(300);
  }};
}

test('a slow database offers the work late, before any photo is opened', async t => {
  const ctx = await context(t);
  const empty = await slowTab(ctx);
  await empty.answer();
  assert.deepEqual(await empty.page.evaluate(() => [recoverDialog.open, starting, $('err').textContent]), [false, false, '']);
  await openPhoto(empty.page, empty.png, 'one.png'); await edit(empty.page, 37); await stored(empty.page);
  await empty.page.close();

  const {page, png, errors, answer} = await slowTab(ctx);
  await answer();
  assert.equal(await page.locator('#recoverName').textContent(), 'one.png');
  // A file dropped during the choice waits.
  await page.evaluate(bytes => openAny(new File([new Uint8Array(bytes)], 'new.png')), [...png]);
  assert.equal(await page.evaluate(() => img), null);
  page.once('dialog', d => d.dismiss());
  await page.click('#recoverYes');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [file.name, sk.lum, edited]), ['one.png', 37, true]);
  assert.deepEqual(errors, []);
});

test('a slow database does not interrupt a photo opened meanwhile', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png, 'one.png'); await edit(one.page, 37); await stored(one.page);
  await one.page.close();

  const {page, png, errors, answer} = await slowTab(ctx);
  await openPhoto(page, png, 'two.png'); await edit(page, 5); await stored(page);
  await answer();
  assert.deepEqual(await page.evaluate(() => [recoverDialog.open, starting, file.name, sk.lum, $('err').textContent]),
    [false, false, 'two.png', 5, 'Unsaved work found. Reload the page to recover it.']);
  assert.deepEqual(await drafts(page), {names:['one.png','two.png'], photos:2});
  await page.close();
  const next = await load(await ctx.newPage());
  assert.equal(await next.page.locator('#recoverName').textContent(), 'two.png');
  await next.page.keyboard.press('Escape');
  await next.page.waitForFunction(() => $('recoverName').textContent === 'one.png' && recoverDialog.open);
  assert.deepEqual(errors, []);
});
