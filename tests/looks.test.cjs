const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

// Four strips of hair, from dark to light, over the top half of the photo.
async function openHair(t) {
  const e = await editor(t);
  await e.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 120;
    const g = c.getContext('2d', { willReadFrequently: true });
    ['#241c18', '#5a4030', '#a07c58', '#d8c098'].forEach((v, i) => {
      g.fillStyle = v;
      g.fillRect(40 * i, 0, 40, 120);
    });
    for (let x = 0; x < 160; x += 5) {
      g.fillStyle = 'rgba(255,255,255,.12)';
      g.fillRect(x, 0, 2, 120);
    }
    const photo = await new Promise(r => c.toBlob(r));
    g.fillStyle = '#000';
    g.fillRect(0, 0, 160, 120);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 160, 60);
    const mask = await new Promise(r => c.toBlob(r)),
      real = fetch;
    window.fetch = (url, o) => (url.startsWith('/mask') ? Promise.resolve(new Response(mask)) : real(url, o));
    window.settle = async () => {
      while (state.busy || !state.layers.hair) await new Promise(r => setTimeout(r, 10));
    };
    window.photo = new File([photo], 'hair.png', { type: 'image/png' });
    await openFile(photo_());
    await settle();
    function photo_() {
      return window.photo;
    }
    cv.setPointerCapture = () => {};
    window.render = () => {
      state.colorDirty = true;
      if (!renderColor()) throw Error(state.colorErr);
      const d = new Uint8Array(4 * state.W * state.H);
      gl.readPixels(0, 0, state.W, state.H, gl.RGBA, gl.UNSIGNED_BYTE, d);
      return (x, y) => [
        ...d.subarray(4 * ((state.H - 1 - y) * state.W + x), 4 * ((state.H - 1 - y) * state.W + x) + 3),
      ];
    };
    window.stroke_ = (x0, y0, x1, y1, button = 0) => {
      const ev = (type, x, y) =>
        cv.dispatchEvent(
          new PointerEvent(type, {
            clientX: state.ox + state.s * x,
            clientY: state.oy + state.s * y,
            pointerId: 1,
            button,
          }),
        );
      ev('pointerdown', x0, y0);
      ev('pointermove', x1, y1);
      ev('pointerup', x1, y1);
    };
    window.edit = run => {
      const b = editState();
      run();
      recordEdit(b);
    };
    window.far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  });
  return e;
}

test('painted highlights colour only the hair under the strokes', async t => {
  const { page, errors } = await openHair(t);
  const r = await page.evaluate(async () => {
    const out = {},
      spots = [20, 60, 100, 140];
    setView('color');
    setCTab('hair');
    setSize(10);
    setHard(100);
    const saved0 = JSON.parse(
      await (async () => {
        const b = await projectBlob(),
          n = new DataView(await b.slice(8, 12).arrayBuffer()).getUint32(0, true);
        return b.slice(12, 12 + n).text();
      })(),
    );
    out.legacy = ['lights' in saved0.hair, saved0.parts.map(p => p[0]).join()];
    edit(() => {
      state.roots.adaptive = true;
      pickHair(state.roots, '', '#5a2814');
      syncHair();
    });
    const dyed = render();
    $('lightsB').click();
    out.layer = activeLayer() === state.layers.lights;
    const empty = render();
    out.empty = spots.every(x => far(dyed(x, 30), empty(x, 30)) === 0);
    const hairMask = state.layers.hair.A.slice();
    stroke_(0, 30, 160, 30);
    stroke_(0, 90, 160, 90); // outside the hair
    const painted = render();
    out.lighter = spots.map(x => painted(x, 30)[1] - dyed(x, 30)[1] > 15);
    out.elsewhere = spots.every(x => far(dyed(x, 10), painted(x, 10)) === 0 && far(dyed(x, 90), painted(x, 90)) === 0);
    out.maskKept = state.layers.hair.A.every((v, i) => v === hairMask[i]);
    out.modes = [];
    for (const [adaptive, professional] of [
      [false, false],
      [true, true],
    ])
      for (const base of [false, true]) {
        state.lights.adaptive = adaptive;
        state.lights.professional = professional;
        state.roots.adaptive = base;
        const f = render();
        out.modes.push(spots.every(x => far(f(x, 30), f(x, 10)) > 15));
      }
    Object.assign(state.lights, { adaptive: true, professional: false });
    state.roots.adaptive = true;
    doUndo();
    doUndo();
    const undone = render();
    out.undo = spots.every(x => far(undone(x, 30), dyed(x, 30)) === 0);
    doRedo();
    doRedo();
    const redone = render();
    out.redo = spots.every(x => far(redone(x, 30), painted(x, 30)) === 0);
    const project = await projectBlob();
    await openFile(photo);
    await settle();
    out.fresh = [state.lights.enabled, !!state.layers.lights];
    await openProject(new File([project], 'p.hairmask'));
    await settle();
    out.error = $('err').textContent;
    const reopened = render();
    out.reopen = spots.every(x => far(reopened(x, 30), painted(x, 30)) === 0);
    // The third shade alone, over natural hair.
    edit(() => {
      state.roots.amt = 0;
      syncHair();
    });
    const alone = render();
    out.alone = spots.map(x => far(alone(x, 30), alone(x, 10)) > 3).filter(Boolean).length;
    // Brush on the hair again.
    $('lightsBrush').click();
    out.brush = activeLayer() === state.layers.hair;
    out.glError = gl.getError();
    return out;
  });
  assert.deepEqual(r, {
    legacy: [false, 'image,mask'],
    layer: true,
    empty: true,
    lighter: Array(4).fill(true),
    elsewhere: true,
    maskKept: true,
    modes: Array(4).fill(true),
    undo: true,
    redo: true,
    fresh: [false, false],
    error: '',
    reopen: true,
    alone: r.alone,
    brush: true,
    glError: 0,
  });
  assert.ok(r.alone >= 3, String(r.alone));
  assert.deepEqual(errors, []);
});

test('highlights do not change smoothed skin', async t => {
  const { page, errors } = await openHair(t);
  const r = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = state.W;
    c.height = state.H;
    c.getContext('2d').fillRect(0, 0, state.W, state.H);
    makeLayer('skin', c);
    maskChanged('skin');
    state.sk.smooth = 100;
    const spots = [
        [4, 90],
        [39, 90],
        [81, 100],
        [121, 80],
      ],
      at = f => spots.flatMap(p => f(...p));
    render();
    state.bandsDirty = true;
    const before = at(render());
    ensureLights();
    return far(before, at(render()));
  });
  assert.equal(r, 0);
  assert.deepEqual(errors, []);
});

test('hair presets carry the Hair tab to another photo and can be undone', async t => {
  const { page, errors } = await openHair(t);
  const r = await page.evaluate(async () => {
    const out = [];
    edit(() => {
      Object.assign(state.roots, { adaptive: true, professional: true, level: 4, amt: 90, shine2: undefined });
      delete state.roots.shine2;
      Object.assign(state.tips, {
        enabled: true,
        adaptive: true,
        professional: true,
        level: 9,
        primary: 1,
        transition: 35,
        feather: 70,
        shine2: 20,
      });
      state.sk.lum = 25;
      syncHair();
    });
    let saved, name;
    window.showSaveFilePicker = async o => {
      name = o.suggestedName;
      return {
        createWritable: async () => ({
          write: async b => {
            saved = b;
          },
          close: async () => {},
        }),
      };
    };
    setView('color');
    setCTab('hair');
    dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true }));
    while (!saved) await new Promise(r => setTimeout(r, 10));
    const wanted = JSON.stringify(hairState()),
      text = await saved.text();
    out.push(name, /moles|makeup|mask/.test(text));
    await openFile(photo);
    await settle();
    const clean = JSON.stringify(hairState());
    await openAny(new File([saved], 'look.hmhair'));
    out.push(JSON.stringify(hairState()) === wanted, state.sk.lum, state.undo.length, $('transition').value);
    doUndo();
    out.push(JSON.stringify(hairState()) === clean);
    doRedo();
    out.push(JSON.stringify(hairState()) === wanted);
    const bad = [];
    for (const change of [
      d => (d.format = 'x'),
      d => (d.version = 2),
      d => (d.hair.hue = 400),
      d => (d.hair.tips.feather = '1'),
      d => (d.hair.extra = 1),
      d => delete d.hair,
      d => (d.hair.lights.level = 99),
    ]) {
      const d = JSON.parse(text);
      change(d);
      await openHairPreset(new File([JSON.stringify(d)], 'bad.hmhair'));
      bad.push(!!$('err').textContent && JSON.stringify(hairState()) === wanted && state.undo.length === 1);
    }
    out.push(bad.every(Boolean));
    return out;
  });
  assert.deepEqual(r, ['hair.hmhair', false, true, 0, 1, '35', true, true, true]);
  assert.deepEqual(errors, []);
});

test('looks switch in one click, undo and stay in the project', async t => {
  const { page, errors } = await openHair(t);
  const r = await page.evaluate(async () => {
    const out = [];
    toggleLooks();
    const dye = (hex, lum) =>
      edit(() => {
        pickHair(state.roots, '', hex);
        state.roots.amt = 100;
        state.sk.lum = lum;
        syncHair();
      });
    dye('#a04010', 5);
    $('lookAdd').click();
    dye('#e0c080', 10);
    $('lookAdd').click();
    out.push(state.looks.map(l => l.name).join(), state.looks[0].thumb !== state.looks[1].thumb);
    const buttons = () => [...document.querySelectorAll('.lookApply')];
    const pressed = () => {
      syncLooks();
      return buttons()
        .map(b => b.getAttribute('aria-pressed'))
        .join();
    };
    out.push(pressed());
    buttons()[0].click();
    out.push(state.sk.lum, hairHex(state.roots, ''), pressed());
    doUndo();
    out.push(state.sk.lum, hairHex(state.roots, ''));
    // Editing after a switch leaves the saved look alone.
    buttons()[0].click();
    edit(() => {
      state.sk.lum = 40;
    });
    out.push(state.looks[0].state.sk.lum, pressed());
    const name = document.querySelector('.look input');
    name.value = 'Copper <b>';
    name.onchange();
    const project = await projectBlob();
    document.querySelector('.look .ic').click();
    out.push(state.looks.length);
    doUndo();
    out.push(state.looks.length);
    await openFile(photo);
    await settle();
    out.push(state.looks.length);
    await openProject(new File([project], 'p.hairmask'));
    await settle();
    out.push($('err').textContent, state.looks.map(l => l.name).join());
    buttons()[1].click();
    out.push(state.sk.lum, hairHex(state.roots, ''), pressed(), document.querySelectorAll('.look b').length);
    const n = new DataView(await project.slice(8, 12).arrayBuffer()).getUint32(0, true),
      meta = JSON.parse(await project.slice(12, 12 + n).text()),
      bad = [];
    for (const change of [
      m => (m.looks[0].thumb = 'https://example.invalid/x.jpg'),
      m => (m.looks[0].name = 5),
      m => (m.looks[0].skin.lum = 1e3),
      m => (m.looks[0].faces = []),
      m => (m.looks[0].hair.hue = 'x'),
      m => (m.looks = Array(25).fill(m.looks[0])),
    ]) {
      const m = structuredClone(meta);
      change(m);
      const js = new TextEncoder().encode(JSON.stringify(m)),
        size = new DataView(new ArrayBuffer(4)),
        old = state.img;
      size.setUint32(0, js.length, true);
      await openProject(new File(['HMPROJ1\n', size.buffer, js, project.slice(12 + n)], 'x.hairmask'));
      bad.push(state.img === old && !!$('err').textContent);
    }
    out.push(bad.every(Boolean));
    return out;
  });
  assert.deepEqual(r, [
    'Look 1,Look 2',
    true,
    'false,true',
    5,
    '#a04010',
    'true,false',
    10,
    '#e0c080',
    5,
    'false,false',
    1,
    2,
    0,
    '',
    'Copper <b>,Look 2',
    10,
    '#e0c080',
    'false,true',
    0,
    true,
  ]);
  assert.deepEqual(errors, []);
});
