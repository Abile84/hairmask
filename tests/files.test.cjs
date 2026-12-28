const test = require('node:test');
const assert = require('node:assert/strict');
const { editor, load } = require('./browser.cjs');

// Real handles from the origin private file system: same File and createWritable behaviour as on disk.
const helpers = () => {
  window.wait = async () => {
    while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
  };
  window.handleOf = async (name, blob) => {
    const h = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
    if (blob) {
      const w = await h.createWritable();
      await w.write(blob);
      await w.close();
    }
    return h;
  };
  window.lumOf = async h => {
    const f = await h.getFile(),
      n = new DataView(await f.slice(8, 12).arrayBuffer()).getUint32(0, true);
    return JSON.parse(await f.slice(12, 12 + n).text()).skin.lum;
  };
  window.makeProject = async (name, lum) => {
    state.sk.lum = lum;
    return handleOf(name, await projectBlob());
  };
};
async function start(t) {
  const e = await editor(t);
  await e.page.evaluate(helpers);
  await e.page.evaluate(
    async bytes => {
      await openFile(new File([new Uint8Array(bytes)], 'photo.png', { type: 'image/png' }));
      await wait();
    },
    [...e.png],
  );
  return e;
}

test('saving updates the opened project, repeatedly and without asking', async t => {
  const { page, png, errors } = await start(t);
  const r = await page.evaluate(async () => {
    const h = await makeProject('work.hairmask', 5);
    let pickers = 0;
    window.showSaveFilePicker = async () => {
      pickers++;
      return handleOf('other.hairmask');
    };
    window.showOpenFilePicker = async () => [h];
    await pickFile();
    while (state.projHandle !== h) await new Promise(r => setTimeout(r, 10));
    await wait();
    const out = [state.sk.lum];
    for (const lum of [11, 12, 13]) {
      state.sk.lum = lum;
      touch();
      await saveProject();
      out.push(await lumOf(h), state.edited, $('err').textContent);
    }
    // The photo must stay readable after its own file was overwritten.
    out.push((await state.file.arrayBuffer()).byteLength, pickers);
    return out;
  });
  assert.deepEqual(r, [5, 11, false, '', 12, false, '', 13, false, '', png.length, 0]);
  assert.deepEqual(errors, []);
});

test('dropped projects keep their handle, photos and failures do not take it', async t => {
  const { page, png, errors } = await start(t);
  const r = await page.evaluate(
    async bytes => {
      const h = await makeProject('dropped.hairmask', 7);
      const drop = async (f, handle) => {
        const e = new Event('drop');
        e.dataTransfer = { files: [f], items: [{ kind: 'file', getAsFileSystemHandle: async () => handle }] };
        dispatchEvent(e);
        await new Promise(r => setTimeout(r, 300));
        await wait();
      };
      const out = [];
      await drop(await h.getFile(), h);
      out.push(state.projHandle === h);
      const bad = await handleOf('bad.hairmask', new Blob(['broken']));
      await drop(await bad.getFile(), bad);
      out.push(state.projHandle === h, !!$('err').textContent);
      await drop(new File([new Uint8Array(bytes)], 'next.png', { type: 'image/png' }), bad);
      out.push(state.projHandle, state.baseName);
      return out;
    },
    [...png],
  );
  assert.deepEqual(r, [true, true, true, null, 'next']);
  assert.deepEqual(errors, []);
});

test('save as switches file, denied or missing files are reported', async t => {
  const { page, errors } = await start(t);
  const r = await page.evaluate(async () => {
    const h = await makeProject('first.hairmask', 1),
      copy = await handleOf('copy.hairmask');
    const f = await h.getFile();
    fileHandles.set(f, h);
    await openProject(f);
    await wait();
    let suggested;
    window.showSaveFilePicker = async o => {
      suggested = o.suggestedName;
      return copy;
    };
    state.sk.lum = 2;
    touch();
    $('saveAs').click();
    await wait();
    const out = [suggested, state.projHandle === copy, await lumOf(h), await lumOf(copy), state.edited];
    state.sk.lum = 3;
    touch();
    await saveProject();
    out.push(await lumOf(h), await lumOf(copy));
    // Cancelling keeps the current file and the unsaved state.
    window.showSaveFilePicker = async () => {
      throw new DOMException('', 'AbortError');
    };
    state.sk.lum = 4;
    touch();
    await saveProject(true);
    out.push(state.projHandle === copy, state.edited, $('err').textContent);
    copy.requestPermission = async () => 'denied';
    await saveProject();
    out.push(/denied/.test($('err').textContent), await lumOf(copy), state.edited, state.busy);
    copy.requestPermission = async () => 'granted';
    copy.createWritable = async () => {
      throw new DOMException('gone', 'NotFoundError');
    };
    await saveProject();
    out.push(/moved or deleted/.test($('err').textContent), state.edited);
    // A failed write must leave the old project intact.
    delete copy.createWritable;
    const real = copy.createWritable.bind(copy);
    copy.createWritable = async () => {
      const w = await real();
      return {
        write: async () => {
          await w.write('x');
          throw Error('disk');
        },
        abort: () => w.abort(),
        close: () => w.close(),
      };
    };
    await saveProject();
    out.push($('err').textContent, await lumOf(copy), state.edited);
    return out;
  });
  assert.deepEqual(r, [
    'first.hairmask',
    true,
    1,
    2,
    false,
    1,
    3,
    true,
    true,
    '',
    true,
    3,
    true,
    false,
    true,
    true,
    'disk',
    3,
    true,
  ]);
  assert.deepEqual(errors, []);
});

test('recovered work keeps its project file', async t => {
  const one = await start(t);
  await one.page.evaluate(async () => {
    const h = await makeProject('crash.hairmask', 1),
      f = await h.getFile();
    fileHandles.set(f, h);
    await openProject(f);
    await wait();
    state.sk.lum = 6;
    touch();
    while (draftRevision !== state.revision) await new Promise(r => setTimeout(r, 50));
  });
  await one.page.goto('about:blank');
  await load(one.page);
  await one.page.click('#recoverYes');
  await one.page.waitForFunction(() => !state.starting && !state.busy);
  await one.page.evaluate(helpers);
  const r = await one.page.evaluate(async () => {
    window.showSaveFilePicker = () => {
      throw Error('asked');
    };
    const h = state.projHandle;
    await saveProject();
    return [h.name, await lumOf(h), $('err').textContent];
  });
  assert.deepEqual(r, ['crash.hairmask', 6, '']);
});

test('the real open picker accepts the file types', async t => {
  const { page } = await editor(t);
  const error = await page.evaluate(() =>
    Promise.race([
      showOpenFilePicker({ types: PICK_TYPES }).then(
        () => '',
        e => e.name,
      ),
      new Promise(r => setTimeout(r, 1000, 'open')),
    ]),
  );
  assert.notEqual(error, 'TypeError');
});
