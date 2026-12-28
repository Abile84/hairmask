// Run with node --test tests/project.test.cjs with Playwright and Chromium installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

test('project import validates before replacing the current edit', async t => {
  const { page, png, errors } = await editor(t);
  const results = await page.evaluate(
    async bytes => {
      const photo = new Uint8Array(bytes);
      function project(meta, body) {
        const header = new TextEncoder().encode(JSON.stringify(meta));
        const size = new DataView(new ArrayBuffer(4));
        size.setUint32(0, header.length, true);
        return new File(['HMPROJ1\n', size.buffer, header, body], 'test.hairmask');
      }
      const legacy = {
        app: 'HairMask',
        v: 1,
        name: 'old.png',
        type: 'image/png',
        w: 160,
        h: 160,
        precise: 1,
        hair: { hue: 330, amt: 0.5, lift: 0.2 },
        skin: { lum: 22 },
        face: { values: { eyeSizeL: 10 }, points: null, iris: null },
        parts: [
          ['image', photo.length],
          ['mask', photo.length],
        ],
      };
      await openProject(project(legacy, new Blob([photo, photo])));
      const migrated = [state.fv.eyeSizeL, state.roots.amt, state.sk.lum];
      let saved;
      window.showSaveFilePicker = async () => ({
        createWritable: async () => ({
          write: async blob => {
            saved = blob;
          },
          close: async () => {},
        }),
      });
      state.layers.hair.A.forEach((_, i, a) => (a[i] = i % 256));
      await saveProject();
      if (!saved) throw Error($('err').textContent || 'Failed to save');
      const end = 12 + new DataView(await saved.slice(8, 12).arrayBuffer()).getUint32(0, true);
      const meta = JSON.parse(await saved.slice(12, end).text());
      await openProject(saved);
      if (!state.layers.hair.A.every((v, i) => v === i % 256)) throw Error('Mask values changed');
      const reopened = [$('err').textContent, document.querySelector('[data-sk="lum"]').value, state.fv.eyeSizeL];
      meta.hair.sat = 100.00000000000036;
      await openProject(project(meta, saved.slice(end)));
      reopened.push($('err').textContent, state.roots.sat);
      const before = editState();
      state.sk.lum = 42;
      recordEdit(before);
      const original = {
        file: state.file,
        img: state.img,
        layers: state.layers,
        undo: state.undo,
        edited: state.edited,
      };
      const rejected = [];
      for (const change of [
        m => (m.skin.lum = '"><b>foreign markup</b>'),
        m => (m.face.values.eyeSizeL = '12'),
        m => (m.face.values.protect = 'false'),
        m => (m.mouth.hue = 360),
        m => (m.hair.tips.amt2 = []),
        m => (m.face.points = [[1, 2]]),
        m => (m.skin.constructor = 1),
        m => (m.parts[1][0] = 'image'),
        m => m.w++,
      ]) {
        const modified = structuredClone(meta);
        change(modified);
        await openProject(project(modified, saved.slice(end)));
        rejected.push(
          !!$('err').textContent &&
            state.file === original.file &&
            state.img === original.img &&
            state.layers === original.layers &&
            state.undo === original.undo &&
            state.edited === original.edited &&
            state.sk.lum === 42,
        );
      }
      const blocked = await fetch('https://example.invalid/').then(
        () => false,
        () => true,
      );
      return { migrated, reopened, rejected, blocked };
    },
    [...png],
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(results.migrated, [32, 50, 22]);
  assert.deepEqual(results.reopened, ['', '22', 32, '', 100]);
  assert.deepEqual(results.rejected, Array(9).fill(true));
  assert.equal(results.blocked, true);
  // Face detection finishes independently of project import.
  await page.waitForFunction(() => state.faceErr !== '');
  assert.equal(await page.locator('#fpanel .ferr').textContent(), '<b>No face</b>');
});

test('edits during the picker stay unsaved and outside the project', async t => {
  const { page, png } = await editor(t);
  await page.evaluate(bytes => openFile(new File([new Uint8Array(bytes)], 'first.png')), [...png]);
  await page.waitForFunction(() => !state.busy && state.layers.hair);
  assert.deepEqual(
    await page.evaluate(async () => {
      let release, saved;
      window.showSaveFilePicker = () => new Promise(resolve => (release = resolve));
      const pending = saveProject();
      state.sk.moles.push({ x: 1, y: 2 });
      touch();
      release({ createWritable: async () => ({ write: b => (saved = b), close: () => {} }) });
      await pending;
      const size = new DataView(await saved.slice(8, 12).arrayBuffer()).getUint32(0, true);
      return [state.edited, JSON.parse(await saved.slice(12, 12 + size).text()).skin.moles];
    }),
    [true, []],
  );
});

test('a new photo starts with fresh adjustments', async t => {
  const { page, png, errors } = await editor(t);
  const open = name =>
    page.evaluate(([bytes, name]) => openFile(new File([new Uint8Array(bytes)], name)), [[...png], name]);
  await open('one.png');
  await page.waitForFunction(() => !state.busy && state.layers.hair);
  await page.evaluate(() => {
    state.roots.amt = 80;
    state.tips.enabled = true;
    state.sk.lum = 30;
    state.mouth.amount = 20;
    state.fv.eyeSizeL = 50;
    state.makeup.cheeks.amount = 60;
    touch();
  });
  await open('two.png');
  await page.waitForFunction(() => !state.busy && state.layers.hair);
  assert.deepEqual(
    await page.evaluate(() => [
      state.roots.amt,
      state.tips.enabled,
      state.sk.lum,
      state.mouth.amount,
      state.fv.eyeSizeL,
      state.makeup.cheeks.amount,
      state.edited,
      state.dirty,
      $('amt').value,
    ]),
    [0, false, 0, 0, 0, 0, false, false, '0'],
  );
  assert.deepEqual(errors, []);
});

test('the latest file opened wins over slower decodes', async t => {
  const { page, png, errors } = await editor(t);
  const result = await page.evaluate(
    async bytes => {
      const photo = name => new File([new Uint8Array(bytes)], name, { type: 'image/png' });
      const real = createImageBitmap,
        slow = new Set();
      window.createImageBitmap = async (f, o) => {
        if (slow.has(f.name)) await new Promise(r => setTimeout(r, 150));
        if (f.name === 'bad.png') throw Error('decode');
        return real(f, o);
      };
      const shown = [];
      slow.add('slow.png').add('bad.png');
      await Promise.all([openFile(photo('slow.png')), openFile(photo('fast.png'))]);
      shown.push(state.baseName);
      await Promise.all([openFile(photo('bad.png')), openFile(photo('good.png'))]);
      shown.push(state.baseName, $('err').textContent);
      while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
      const project = new File([await projectBlob()], 'p.hairmask');
      await Promise.all([openProject(project), openFile(photo('newer.png'))]);
      shown.push(state.baseName);
      slow.add('older.png');
      await Promise.all([openFile(photo('older.png')), openProject(project)]);
      shown.push(state.baseName);
      return shown;
    },
    [...png],
  );
  assert.deepEqual(result, ['fast', 'good', '', 'newer', 'good']);
  assert.deepEqual(errors, []);
});

test('export keeps transparency, also under a warp', async t => {
  const { page, errors } = await editor(t);
  const result = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#c84';
    g.fillRect(0, 0, 60, 160);
    g.fillStyle = 'rgba(200,136,68,.5)';
    g.fillRect(60, 0, 40, 160);
    await openFile(new File([await new Promise(r => c.toBlob(r))], 'cut.png', { type: 'image/png' }));
    while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
    let blob;
    const url = URL.createObjectURL;
    URL.createObjectURL = b => {
      blob = b;
      return url(b);
    };
    const read = async () => {
      await saveColor();
      const d = document.createElement('canvas');
      d.width = d.height = 160;
      const h = d.getContext('2d');
      h.drawImage(await createImageBitmap(blob), 0, 0);
      return x => [...h.getImageData(x, 80, 1, 1).data];
    };
    const plain = await read();
    // Move everything 10.5 px to the right to sample between pixels at the edges.
    const data = new Float32Array(2 * fw * fh);
    for (let i = 0; i < data.length; i += 2) data[i] = 10.5;
    restoreField({ x0: 0, y0: 0, x1: fw, y1: fh, data });
    state.colorDirty = true;
    const warped = await read();
    const edge = [];
    for (let x = 104; x < 118; x++) edge.push(warped(x));
    return { plain: [plain(10), plain(80), plain(150)], edge };
  });
  const [solid, half, clear] = result.plain;
  assert.deepEqual(solid, [204, 136, 68, 255]);
  assert.ok(Math.abs(half[3] - 128) <= 1 && Math.abs(half[0] - 200) <= 3, String(half));
  assert.deepEqual(clear, [0, 0, 0, 0]);
  assert.equal(result.edge[0][3], half[3]);
  assert.equal(result.edge.at(-1)[3], 0);
  for (const [r, , , a] of result.edge) if (a > 20) assert.ok(r > 185, 'Dark fringe ' + r + ' at alpha ' + a);
  assert.deepEqual(errors, []);
});

test('a warp keeps fine detail without halos and leaves other pixels alone', async t => {
  const { page, errors } = await editor(t);
  const result = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d'),
      im = g.createImageData(160, 160);
    // Top: waves four pixels long. Bottom: a hard edge.
    for (let y = 0; y < 160; y++)
      for (let x = 0; x < 160; x++) {
        const v = y < 80 ? Math.round(128 + 80 * Math.cos((x * Math.PI) / 2)) : x < 80 ? 60 : 200;
        im.data.set([v, v, v, 255], 4 * (y * 160 + x));
      }
    g.putImageData(im, 0, 0);
    await openFile(new File([await new Promise(r => c.toBlob(r))], 'detail.png', { type: 'image/png' }));
    while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
    const read = () => {
      state.colorDirty = true;
      renderColor();
      const d = new Uint8Array(4 * 160 * 160);
      gl.readPixels(0, 0, 160, 160, gl.RGBA, gl.UNSIGNED_BYTE, d);
      return (x, y) => d[4 * ((159 - y) * 160 + x)];
    };
    state.warpOn = true;
    const plain = read();
    // Half a pixel to the right, except in the last columns.
    const data = new Float32Array(2 * fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < 60; x++) data[2 * (y * fw + x)] = 0.5;
    restoreField({ x0: 0, y0: 0, x1: fw, y1: fh, data });
    const moved = read();
    let waves = 0,
      still = 0;
    const edge = [];
    for (let x = 20; x < 60; x++) waves = Math.max(waves, Math.abs(moved(x, 40) - 128));
    for (let x = 70; x < 90; x++) edge.push(moved(x, 120));
    for (let y = 0; y < 160; y++)
      for (let x = 124; x < 160; x++) still = Math.max(still, Math.abs(moved(x, y) - plain(x, y)));
    return { waves, edge, still };
  });
  // The true amplitude is 57. Bilinear sampling leaves 40.
  assert.ok(result.waves > 46, 'Lost detail: ' + result.waves);
  assert.ok(Math.min(...result.edge) >= 60 && Math.max(...result.edge) <= 200, 'Halo: ' + result.edge);
  assert.equal(result.still, 0);
  assert.deepEqual(errors, []);
});
