const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { load, context } = require('./browser.cjs');
const { offered, openPhoto, edit, drafts, stored, ready } = require('./drafts.cjs');

test('a browser crash restores photo, masks and adjustments', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hairmask-test-'));
  let ctx;
  const launch = async () => {
    ctx = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME_PATH });
    return load(ctx.pages()[0]);
  };
  t.after(async () => {
    await ctx.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 25, retryDelay: 200 });
  });
  const first = await launch();
  await openPhoto(first.page, first.png, 'portrait.png');
  await first.page.evaluate(() => {
    // Retouch both masks and warp the photo.
    const layer = state.layers.hair,
      d = layer.ctx.getImageData(0, 0, state.W, state.H);
    for (let i = 0; i < state.W * state.H; i++) {
      d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = 255;
      d.data[4 * i + 3] = layer.A[i] = i % 256;
    }
    layer.ctx.putImageData(d, 0, 0);
    layer.modified = true;
    touch(true);
    state.layers.skin.ctx.fillStyle = '#fff';
    state.layers.skin.ctx.fillRect(10, 10, 20, 20);
    state.layers.skin.modified = true;
    restoreField({ x0: 2, y0: 3, x1: 4, y1: 5, data: new Float32Array(8).fill(1.5) });
    state.sk.lum = 37;
    state.roots.amt = 61;
    touch();
  });
  await stored(first.page);
  const closed = new Promise(resolve => ctx.once('close', resolve));
  const cdp = await ctx.newCDPSession(first.page);
  cdp.send('Browser.crash').catch(() => {});
  await closed;

  const { page, png, errors } = await launch();
  await offered(page);
  assert.equal(await page.locator('#recoverName').textContent(), 'portrait.png');
  assert.match(await page.locator('#recoverTime').textContent(), /\d/);
  await page.click('#recoverYes');
  await ready(page);
  const result = await page.evaluate(async () => ({
    settings: [state.file.name, state.baseName, state.sk.lum, state.roots.amt, state.edited, $('err').textContent],
    mask: state.layers.hair.A.every((v, i) => v === i % 256),
    skin: [
      [15, 15],
      [60, 60],
    ].map(([x, y]) => state.layers.skin.ctx.getImageData(x, y, 1, 1).data[3]),
    field: [state.fieldBox, field[2 * (3 * fw + 2)]],
    photo: [...new Uint8Array(await state.file.arrayBuffer())],
  }));
  assert.deepEqual(result.settings, ['portrait.png', 'portrait', 37, 61, true, '']);
  assert.equal(result.mask, true);
  assert.deepEqual(result.skin, [255, 0]);
  assert.deepEqual(result.field, [{ x0: 2, y0: 3, x1: 4, y1: 5 }, 1.5]);
  assert.deepEqual(Buffer.from(result.photo), png);
  // The copy stays until the project is saved. The photo must stay readable afterwards.
  assert.deepEqual(await drafts(page), { names: ['portrait.png'], photos: 1 });
  const size = await page.evaluate(async () => {
    let saved;
    window.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write: async b => {
          saved = b;
        },
        close: async () => {},
      }),
    });
    await saveProject();
    return [state.edited, state.dirty, saved.size > state.file.size];
  });
  assert.deepEqual(size, [false, false, true]);
  assert.deepEqual(await drafts(page), { names: [], photos: 0 });
  await edit(page, 5);
  await stored(page);
  assert.deepEqual(await drafts(page), { names: ['portrait.png'], photos: 1 });
  assert.deepEqual(errors, []);
});

test('edits during an autosave stay unsaved and get copied next', async t => {
  const { page, png, errors } = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  const result = await page.evaluate(async () => {
    state.sk.lum = 10;
    touch();
    const pending = writeDraft();
    state.sk.lum = 20;
    touch();
    await pending;
    const read = async () => {
      const [d] = await draftTx(await openDrafts(), 'readonly', s => s.getAll());
      const n = new DataView(await d.head.slice(8, 12).arrayBuffer()).getUint32(0, true);
      return JSON.parse(await d.head.slice(12, 12 + n).text()).skin.lum;
    };
    const first = [await read(), state.edited, draftRevision === state.revision];
    while (draftRevision !== state.revision) await new Promise(r => setTimeout(r, 50));
    return [...first, await read(), state.edited];
  });
  assert.deepEqual(result, [10, true, false, 20, true]);
  // An edit made during a project save keeps its copy.
  const during = await page.evaluate(async () => {
    let release;
    window.showSaveFilePicker = () => new Promise(resolve => (release = resolve));
    const pending = saveProject();
    state.sk.lum = 30;
    touch();
    release({ createWritable: async () => ({ write: async () => {}, close: async () => {} }) });
    await pending;
    return state.edited;
  });
  assert.equal(during, true);
  await stored(page);
  assert.equal((await drafts(page)).names.length, 1);
  assert.deepEqual(errors, []);
});

test('brush strokes and undo refresh the masks reused by the next copy', async t => {
  const { page, png, errors } = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 1);
  await stored(page);
  const matches = () =>
    page.evaluate(async () => {
      const [d] = await draftTx(await openDrafts(), 'readonly', s => s.getAll());
      const n = new DataView(await d.head.slice(8, 12).arrayBuffer()).getUint32(0, true);
      const { parts } = JSON.parse(await d.head.slice(12, 12 + n).text());
      const c = document.createElement('canvas');
      c.width = state.W;
      c.height = state.H;
      const g = c.getContext('2d');
      g.drawImage(await createImageBitmap(d.tail.slice(0, parts[1][1])), 0, 0);
      const p = g.getImageData(0, 0, state.W, state.H).data;
      return [
        state.layers.hair.A.every((v, i) => p[4 * i] === v),
        state.layers.hair.A.reduce((n, v) => n + (v > 0), 0),
      ];
    });
  const [same, before] = await matches();
  assert.equal(same, true);
  await page.evaluate(() => setSize(30));
  const box = await page.locator('#cv').boundingBox();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2);
  await page.mouse.down({ button: 'right' }); // the simulated mask is empty or full: use both directions
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 90, { steps: 5 });
  await page.mouse.up();
  await stored(page);
  const [painted, after] = await matches();
  assert.equal(painted, true);
  assert.notEqual(after, before);
  await page.evaluate(() => {
    doUndo();
    doUndo();
  });
  await stored(page);
  assert.deepEqual(await matches(), [true, before]);
  assert.deepEqual(errors, []);
});

test('replacing the photo removes its copy, a failed opening does not', async t => {
  const { page, png, errors } = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 10);
  await stored(page);
  await page.evaluate(() => openFile(new File(['no'], 'bad.png')));
  assert.deepEqual(await drafts(page), { names: ['one.png'], photos: 1 });
  // Replace it while a copy is being written.
  await page.evaluate(
    bytes => {
      state.sk.lum = 11;
      touch();
      writeDraft();
      return openFile(new File([new Uint8Array(bytes)], 'two.png'));
    },
    [...png],
  );
  await page.waitForFunction(() => !state.busy && state.layers.hair && !draftWriting);
  assert.deepEqual(await drafts(page), { names: [], photos: 0 });
  await edit(page, 12);
  await stored(page);
  assert.deepEqual(await drafts(page), { names: ['two.png'], photos: 1 });
  assert.deepEqual(errors, []);
});
