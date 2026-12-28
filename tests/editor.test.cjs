const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { editor } = require('./browser.cjs');

for (const name of ['brush', 'makeup', 'hair']) {
  test(name, async t => {
    const { page, png, errors } = await editor(t);
    if (name !== 'hair') {
      await page.evaluate(
        bytes => openFile(new File([new Uint8Array(bytes)], 'fixture.png', { type: 'image/png' })),
        [...png],
      );
      await page.waitForFunction(() => !state.busy && state.layers.hair && state.layers.skin);
    }
    await page.route('**/fixture.js', route => route.fulfill({ path: path.join(__dirname, name + '.js') }));
    await page.addScriptTag({ url: '/fixture.js' });
    await page.evaluate(key => window[key](), 'test' + name[0].toUpperCase() + name.slice(1));
    assert.deepEqual(errors, []);
  });
}

test('double click restores slider defaults', async t => {
  const { page, errors } = await editor(t);
  assert.deepEqual(
    await page.evaluate(() => {
      state.fTab = 'iris';
      buildFacePanel();
      return ['makeupTotal', 'transition', 'feather', 'sat', 'hue', 'hue2', 'amt2', 'ihue'].map(id => {
        const el = $(id);
        el.value = 12;
        el.oninput();
        el.ondblclick();
        return +el.value;
      });
    }),
    [100, 50, 40, 75, 330, 35, 60, 200],
  );
  assert.deepEqual(errors, []);
});

test('native Space, modal focus and menu shortcuts', async t => {
  const { page, errors } = await editor(t);
  await page.focus('#helpB');
  await page.keyboard.press('Space');
  assert.equal(await page.getByRole('dialog').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'closeHelp');
  await page.keyboard.press('m');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'helpB');
  await page.keyboard.press('F1');
  await page.keyboard.press('Space');
  assert.equal(await page.getByRole('dialog').isVisible(), false);
  assert.equal(
    await page.evaluate(() => {
      $('makeupZone').dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }));
      return state.view;
    }),
    'over',
  );
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.down('Space');
  assert.equal(await page.evaluate(() => state.spaceDown), true);
  await page.keyboard.up('Space');
  assert.deepEqual(errors, []);
});
