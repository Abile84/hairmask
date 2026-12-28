// Helpers shared by the autosave and recovery tests.
async function openPhoto(page, png, name = 'one.png') {
  await page.evaluate(
    ([bytes, name]) => openFile(new File([new Uint8Array(bytes)], name, { type: 'image/png' })),
    [[...png], name],
  );
  await page.waitForFunction(() => !state.busy && state.layers.hair);
}
// page.close() may return before the browser frees the locks of the page.
async function closeTabs(ctx, ...tabs) {
  for (const tab of tabs) await tab.page.close();
  const probe = await ctx.newPage();
  await probe.route('**/*', route => route.fulfill({ body: '', contentType: 'text/html' }));
  await probe.goto('http://localhost/');
  await probe.evaluate(async () => {
    while ((await navigator.locks.query()).held.length) await new Promise(r => setTimeout(r, 20));
  });
  await probe.close();
}
const edit = (page, lum) =>
  page.evaluate(lum => {
    const b = editState();
    state.sk.lum = lum;
    recordEdit(b);
  }, lum);
const drafts = page =>
  page.evaluate(async () => {
    const list = await draftTx(await openDrafts(), 'readonly', d => d.getAll());
    const photos = await draftTx(await openDrafts(), 'readonly', (_, p) => p.getAllKeys());
    return { names: list.map(d => d.name).sort(), photos: photos.length };
  });
const stored = page =>
  page.waitForFunction(() => draftRevision === state.revision && draftPhoto === state.img, null, { timeout: 20000 });
const ready = page => page.waitForFunction(() => !state.starting && !state.busy);
// On a slow disk the dialog comes after the editor has started.
const offered = page => page.waitForFunction(() => recoverDialog.open);

module.exports = { offered, openPhoto, closeTabs, edit, drafts, stored, ready };
