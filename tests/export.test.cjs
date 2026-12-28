const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

async function openWide(t) {
  const e = await editor(t);
  await e.page.evaluate(async () => {
    window.picture = async (w, h, name, colour = '#c84') => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = colour;
      g.fillRect(0, 0, w / 2, h); // right half transparent
      return new File([await new Promise(r => c.toBlob(r))], name, { type: 'image/png' });
    };
    const real = fetch;
    window.maskOf = async (body, make = real) => {
      const bm = await createImageBitmap(body),
        c = document.createElement('canvas');
      c.width = bm.width;
      c.height = bm.height;
      return new Response(await new Promise(r => c.toBlob(r)));
    };
    window.fetch = (url, o) => (/^\/(mask|skin)/.test(url) ? maskOf(o.body) : real(url, o));
    window.settle = async () => {
      while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
    };
    window.catchDownload = () => {
      window.got = null;
      HTMLAnchorElement.prototype.click = function () {
        const name = this.download;
        got = real(this.href).then(async r => ({ name, blob: await r.blob() }));
      };
    };
    URL.createObjectURL = (make => b => {
      window.lastBlob = b;
      return make(b);
    })(URL.createObjectURL.bind(URL));
    HTMLAnchorElement.prototype.click = function () {
      window.lastName = this.download;
    };
  });
  return e;
}

test('format, size, extension and before/after follow the options', async t => {
  const { page, errors } = await openWide(t);
  const r = await page.evaluate(async () => {
    await openFile(await picture(300, 200, 'wide.png'));
    await settle();
    state.sk.lum = 0;
    state.roots.amt = 0;
    const run = async change => {
      setExport({ ...defaultExport, ...change });
      await saveColor();
      const bm = await createImageBitmap(lastBlob),
        c = document.createElement('canvas');
      c.width = bm.width;
      c.height = bm.height;
      const g = c.getContext('2d');
      g.drawImage(bm, 0, 0);
      const px = (x, y) => [...g.getImageData(x, y, 1, 1).data];
      return {
        name: lastName,
        type: lastBlob.type,
        size: [bm.width, bm.height],
        left: px(5, 5),
        right: px(bm.width - 5, 5),
        bytes: lastBlob.size,
      };
    };
    const out = {
      png: await run({}),
      jpeg: await run({ format: 'jpeg', quality: 80 }),
      webp: await run({ format: 'webp' }),
      small: await run({ max: 150 }),
      large: await run({ max: 5000 }),
      both: await run({ compare: true, max: 300, format: 'jpeg' }),
    };
    const stored = localStorage.getItem('hairmask.export');
    out.stored = readExport(stored);
    out.broken = [readExport('{'), readExport('{"format":"exe","quality":900,"max":-4}')];
    setExport(defaultExport);
    // Losing the graphics context blocks every format.
    const extension = gl.getExtension('WEBGL_lose_context');
    lastBlob = null;
    extension.loseContext();
    await new Promise(r => setTimeout(r, 100));
    setExport({ format: 'jpeg' });
    await saveColor();
    out.lost = [lastBlob, $('err').textContent, state.busy];
    return out;
  });
  assert.deepEqual([r.png.name, r.png.type, r.png.size, r.png.right[3]], ['wide_edit.png', 'image/png', [300, 200], 0]);
  assert.deepEqual([r.jpeg.name, r.jpeg.type, r.jpeg.size], ['wide_edit.jpg', 'image/jpeg', [300, 200]]);
  assert.ok(
    r.jpeg.right.every(v => v > 250),
    String(r.jpeg.right),
  );
  assert.deepEqual([r.webp.name, r.webp.type, r.webp.right[3]], ['wide_edit.webp', 'image/webp', 0]);
  assert.deepEqual(
    [r.small.size, r.large.size],
    [
      [150, 100],
      [300, 200],
    ],
  );
  assert.deepEqual([r.both.name, r.both.size], ['wide_before-after.jpg', [300, 100]]);
  assert.deepEqual(r.stored, { format: 'jpeg', quality: 90, max: 300, compare: true });
  for (const o of r.broken) assert.deepEqual(o, { format: 'png', quality: 90, max: 0, compare: false });
  assert.deepEqual(r.lost, [null, 'Graphics context lost. Save your project or wait for graphics to recover.', false]);
  assert.deepEqual(errors, []);
});

test('opening another photo drops the requests of the previous one', async t => {
  const { page, errors } = await openWide(t);
  const r = await page.evaluate(async () => {
    const signals = [];
    window.fetch = (url, o) => {
      const n = signals.push(o.signal);
      return n <= 3
        ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)))
        : /mask|skin/.test(url)
          ? maskOf(o.body)
          : Promise.resolve(new Response('No face detected.', { status: 404 }));
    };
    await openFile(await picture(40, 40, 'one.png'));
    const first = photoReady;
    await openFile(await picture(60, 60, 'two.png'));
    await first;
    await photoReady;
    await settle();
    return [signals.map(s => s.aborted), state.W, $('err').textContent, state.busy];
  });
  assert.deepEqual(r, [[true, true, true, false, false, false], 60, '', false]);
  assert.deepEqual(errors, []);
});

test('HEIC photos are converted once and the project keeps the copy', async t => {
  const { page, errors } = await openWide(t);
  const r = await page.evaluate(async () => {
    const png = await picture(50, 30, 'x.png'),
      plain = fetch;
    let converted = 0;
    window.fetch = (url, o) => {
      if (url !== '/convert') return plain(url, o);
      converted++;
      return Promise.resolve(o.body.size > 3 ? new Response(png) : new Response('Invalid image', { status: 400 }));
    };
    await openAny(new File(['heic data'], 'IMG_1.HEIC'));
    await settle();
    const out = [state.baseName, state.W, state.H, state.file.type, converted];
    const project = await projectBlob();
    await openAny(new File(['bad'], 'bad.heif'));
    out.push($('err').textContent, state.baseName, $('spin').classList.contains('on'));
    await openProject(new File([project], 'p.hairmask'));
    await settle();
    out.push(state.baseName, converted, $('err').textContent);
    return out;
  });
  assert.deepEqual(r, ['IMG_1', 50, 30, 'image/png', 1, 'Invalid image', 'IMG_1', false, 'IMG_1', 2, '']);
  assert.deepEqual(errors, []);
});

test('a folder is processed without touching the open photo or the originals', async t => {
  const { page, errors } = await openWide(t);
  // Unlike the other tests, the hidden page needs the masks from the simulated server.
  await page.route(/\/(mask|skin)(\?|$)/, async route => {
    const body = route.request().postDataBuffer();
    const [w, h] = [body.readUInt32BE(16), body.readUInt32BE(20)];
    await route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        await page.evaluate(
          async ([w, h]) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const g = c.getContext('2d');
            g.fillStyle = '#fff';
            g.fillRect(0, 0, w, h);
            return c.toDataURL().split(',')[1];
          },
          [w, h],
        ),
        'base64',
      ),
    });
  });
  const r = await page.evaluate(async () => {
    await openFile(await picture(80, 80, 'mine.png'));
    await settle();
    const b = editState();
    pickHair(state.roots, '', '#2040c0');
    state.roots.amt = 100;
    state.mouth.amount = 30;
    state.sk.moles = [[1, 2, 3]];
    recordEdit(b);
    const mine = [state.img, state.undo.length, JSON.stringify(editState())];
    const root = await navigator.storage.getDirectory(),
      dir = await root.getDirectoryHandle('photos', { create: true });
    const put = async (name, blob) => {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(blob);
      await w.close();
    };
    await put('a.png', await picture(120, 60, 'a'));
    await put('b.png', await picture(50, 90, 'b'));
    await put('B.webp', await picture(30, 30, 'c'));
    await put('broken.jpg', new Blob(['nope']));
    await put('notes.txt', new Blob(['text']));
    await dir.getDirectoryHandle('HairMask', { create: true });
    window.showDirectoryPicker = async () => dir;
    setExport(defaultExport);
    await startBatch();
    const out = {
      rows: [...$('batchList').rows].map(r => [...r.cells].map(c => c.textContent)),
      count: $('batchCount').textContent,
      folder: $('batchFolder').textContent,
    };
    out.closed = [$('batchClose').disabled, !!$('batchPage'), batchRunning];
    $('batchClose').click();
    out.open = batchDialog.open;
    const files = async d => {
      const n = [];
      for await (const h of d.values()) n.push(h.name);
      return n.sort();
    };
    const made = await dir.getDirectoryHandle('HairMask 2');
    out.files = await files(made);
    out.originals = await files(dir);
    const size = async name => {
      const bm = await createImageBitmap(await (await made.getFileHandle(name)).getFile());
      const c = document.createElement('canvas');
      c.width = bm.width;
      c.height = bm.height;
      const g = c.getContext('2d');
      g.drawImage(bm, 0, 0);
      return [bm.width, bm.height, [...g.getImageData(5, 5, 1, 1).data]];
    };
    out.edit = await size('a_edit.png');
    out.mask = await size('a_mask.png');
    out.mine = [
      state.img === mine[0],
      state.undo.length === mine[1],
      JSON.stringify(editState()) === mine[2],
      $('err').textContent,
    ];
    // Stop during a photo.
    const pending = startBatch();
    while ($('batchList').rows.length < 1 || !$('batchPage')) await new Promise(r => setTimeout(r, 10));
    $('batchStop').click();
    await pending;
    out.stopped = [$('batchList').rows.length < 4, batchRunning];
    return out;
  });
  // Stopping can leave a mask request in flight: its handler must not fail when the page closes.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  assert.deepEqual(
    r.rows.map(x => x[0]),
    ['a.png', 'b.png', 'B.webp', 'broken.jpg'],
  );
  assert.match(r.rows[0][1], /No face/); // the mouth colour needs a face: exported, with a note
  assert.match(r.rows[3][1], /Unsupported image format/);
  assert.deepEqual(
    [r.count, r.folder, r.closed, r.open],
    ['4 / 4', 'photos / HairMask 2', [false, false, false], false],
  );
  assert.deepEqual(r.files, [
    'B.webp_edit.png',
    'B.webp_mask.png',
    'a_edit.png',
    'a_mask.png',
    'b.png_edit.png',
    'b.png_mask.png',
  ]);
  assert.deepEqual(r.originals, ['B.webp', 'HairMask', 'HairMask 2', 'a.png', 'b.png', 'broken.jpg', 'notes.txt']);
  assert.deepEqual(r.edit.slice(0, 2), [120, 60]);
  assert.ok(r.edit[2][2] > r.edit[2][0] + 40, 'not dyed blue: ' + r.edit[2]);
  assert.deepEqual(r.mask, [120, 60, [255, 255, 255, 255]]);
  assert.deepEqual(r.mine, [true, true, true, '']);
  assert.deepEqual(r.stopped, [true, false]);
  assert.deepEqual(errors, []);
});
