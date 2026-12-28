const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

test('startup delay, animated logo, queued photo and reduced motion', async t => {
  const { page, png, errors } = await editor(t);
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 60000));

  async function launch() {
    let response;
    const pending = new Promise(resolve => {
      response = resolve;
    });
    await page.route('**/info', route => response(route), { times: 1 });
    await page.reload();
    const route = await pending;
    return async () => {
      await route.fulfill({ json: {} });
      await page.waitForFunction(() => !state.starting);
    };
  }

  const fast = await launch();
  const splash = await page.locator('#splash').elementHandle();
  await page.clock.runFor(299);
  await fast();
  await page.clock.runFor(301);
  assert.equal(await splash.evaluate(el => el.classList.contains('play')), false);

  const ready = await launch();
  await page.clock.runFor(299);
  assert.equal(await page.locator('#splash').evaluate(el => getComputedStyle(el).opacity), '0');
  await page.clock.runFor(1);
  const logo = page.locator('#splash.visible.play svg');
  assert.equal(await logo.evaluate(el => getComputedStyle(el).animationDuration), '2.8s');
  assert.equal(
    await logo
      .locator('.shine')
      .first()
      .evaluate(el => getComputedStyle(el).animationIterationCount),
    'infinite',
  );
  await page.evaluate(
    bytes => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], 'drop.png', { type: 'image/png' }));
      document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
    },
    [...png],
  );
  assert.equal(await page.evaluate(() => pendingFile?.name), 'drop.png');
  await ready();
  assert.equal(await page.locator('#splash').evaluate(el => el.className), 'play');
  await page.clock.runFor(200);
  assert.equal(await page.locator('#splash').count(), 0);
  await page.waitForFunction(() => state.file?.name === 'drop.png' && state.layers.hair && !state.busy);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await launch();
  await page.clock.runFor(300);
  assert.deepEqual(
    await logo.evaluate(el => [
      el.getAnimations({ subtree: true }).length,
      getComputedStyle(el).transform,
      getComputedStyle(el.querySelector('.shine')).opacity,
      parseFloat(getComputedStyle(el.querySelector('.draw')).strokeDashoffset),
    ]),
    [0, 'none', '0', 0],
  );
  await reduced();
  assert.deepEqual(errors, []);
});

test('startup reports missing files and masks HTML server errors', async t => {
  const { page, png } = await editor(t);
  await page.route('**/info', route => route.fulfill({ json: { missing: ['hair_segmenter.tflite'] } }));
  await page.reload();
  await page.waitForFunction(() => !state.starting);
  assert.match(await page.locator('#err').textContent(), /hair_segmenter.tflite/);
  await page.route('**/mask?*', route => route.fulfill({ status: 500, body: '<html>Internal error</html>' }));
  await page.evaluate(bytes => openFile(new File([new Uint8Array(bytes)], 'photo.png')), [...png]);
  await page.waitForFunction(() => !state.busy);
  assert.match(await page.locator('#err').textContent(), /^Processing failed/);
});
