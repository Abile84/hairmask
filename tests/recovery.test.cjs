const test = require('node:test');
const assert = require('node:assert/strict');
const { load, context } = require('./browser.cjs');
const { offered, openPhoto, closeTabs, edit, drafts, stored, ready } = require('./drafts.cjs');

test('open tabs keep separate copies and only closed ones are offered', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png, 'one.png');
  await edit(one.page, 1);
  await stored(one.page);
  const two = await load(await ctx.newPage());
  assert.equal(await two.page.evaluate(() => recoverDialog.open), false);
  await openPhoto(two.page, two.png, 'two.png');
  await edit(two.page, 2);
  await stored(two.page);
  assert.deepEqual(await drafts(two.page), { names: ['one.png', 'two.png'], photos: 2 });
  await closeTabs(ctx, one, two);

  // Latest first. Esc keeps the copy and moves on to the other one.
  const three = await load(await ctx.newPage());
  await offered(three.page);
  assert.equal(await three.page.locator('#recoverName').textContent(), 'two.png');
  // Another tab opening meanwhile must not offer the same work.
  const four = await load(await ctx.newPage());
  await offered(four.page);
  assert.equal(await four.page.locator('#recoverName').textContent(), 'one.png');
  await three.page.keyboard.press('Escape');
  await ready(three.page);
  await four.page.click('#recoverNo');
  await ready(four.page);
  assert.deepEqual(await drafts(three.page), { names: ['two.png'], photos: 1 });
  for (const tab of [one, two, three, four]) assert.deepEqual(tab.errors, []);
});

test('a file dropped while work is offered waits for the choice', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png);
  await edit(one.page, 9);
  await stored(one.page);
  await closeTabs(ctx, one);
  const { page, png } = await load(await ctx.newPage());
  await offered(page);
  await page.evaluate(bytes => openAny(new File([new Uint8Array(bytes)], 'new.png')), [...png]);
  assert.equal(await page.evaluate(() => state.img), null);
  page.once('dialog', d => d.dismiss()); // keep the restored work
  await page.click('#recoverYes');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [state.file.name, state.sk.lum]), ['one.png', 9]);
});

test('full storage keeps the previous copy and warns', async t => {
  const { page, png, errors } = await load(await (await context(t)).newPage());
  await openPhoto(page, png);
  await edit(page, 10);
  await stored(page);
  await page.evaluate(() => {
    window.realPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await edit(page, 20);
  await page.waitForFunction(() => draftFailed, null, { timeout: 8000 });
  assert.match(await page.locator('#err').textContent(), /storage is full/);
  assert.deepEqual(await page.evaluate(() => [state.edited, state.busy]), [true, false]);
  assert.deepEqual(await drafts(page), { names: ['one.png'], photos: 1 });
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = realPut;
  });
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
    IDBObjectStore.prototype.getAll = function () {
      IDBObjectStore.prototype.getAll = getAll;
      Object.defineProperty(this.transaction, 'oncomplete', {
        set(run) {
          done.set.call(this, () => {
            window.answer = run;
          });
        },
      });
      return getAll.call(this);
    };
  });
  const tab = await load(page);
  assert.equal(await page.evaluate(() => recoverDialog.open), false);
  return {
    ...tab,
    answer: async () => {
      await page.waitForFunction(() => window.answer);
      await page.evaluate(() => {
        answer();
      });
      await page.waitForTimeout(300);
    },
  };
}

test('a slow database offers the work late, before any photo is opened', async t => {
  const ctx = await context(t);
  const empty = await slowTab(ctx);
  await empty.answer();
  assert.deepEqual(await empty.page.evaluate(() => [recoverDialog.open, state.starting, $('err').textContent]), [
    false,
    false,
    '',
  ]);
  await openPhoto(empty.page, empty.png, 'one.png');
  await edit(empty.page, 37);
  await stored(empty.page);
  await empty.page.close();

  const { page, png, errors, answer } = await slowTab(ctx);
  await answer();
  assert.equal(await page.locator('#recoverName').textContent(), 'one.png');
  // A file dropped during the choice waits.
  await page.evaluate(bytes => openAny(new File([new Uint8Array(bytes)], 'new.png')), [...png]);
  assert.equal(await page.evaluate(() => state.img), null);
  page.once('dialog', d => d.dismiss());
  await page.click('#recoverYes');
  await ready(page);
  assert.deepEqual(await page.evaluate(() => [state.file.name, state.sk.lum, state.edited]), ['one.png', 37, true]);
  assert.deepEqual(errors, []);
});

test('a slow database does not interrupt a photo opened meanwhile', async t => {
  const ctx = await context(t);
  const one = await load(await ctx.newPage());
  await openPhoto(one.page, one.png, 'one.png');
  await edit(one.page, 37);
  await stored(one.page);
  await closeTabs(ctx, one);

  const { page, png, errors, answer } = await slowTab(ctx);
  await openPhoto(page, png, 'two.png');
  await edit(page, 5);
  await stored(page);
  await answer();
  assert.deepEqual(
    await page.evaluate(() => [
      recoverDialog.open,
      state.starting,
      state.file.name,
      state.sk.lum,
      $('err').textContent,
    ]),
    [false, false, 'two.png', 5, 'Unsaved work found. Reload the page to recover it.'],
  );
  assert.deepEqual(await drafts(page), { names: ['one.png', 'two.png'], photos: 2 });
  await page.close();
  const next = await load(await ctx.newPage());
  assert.equal(await next.page.locator('#recoverName').textContent(), 'two.png');
  await next.page.keyboard.press('Escape');
  await next.page.waitForFunction(() => $('recoverName').textContent === 'one.png' && recoverDialog.open);
  assert.deepEqual(errors, []);
});
