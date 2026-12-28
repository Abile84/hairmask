const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

// Two dark discs as irises on a light photo.
async function openEyes(page) {
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#eee';
    g.fillRect(0, 0, 160, 160);
    g.fillStyle = '#111';
    for (const x of [45, 115]) {
      g.beginPath();
      g.arc(x, 70, 8, 0, 7);
      g.fill();
    }
    window.photo = new File([await new Promise(r => c.toBlob(r))], 'eyes.png', { type: 'image/png' });
    await openFile(photo);
    while (state.busy || !state.layers.hair || !state.layers.skin || !state.faceErr)
      await new Promise(r => setTimeout(r, 10));
    const points = Array.from({ length: 478 }, (_, i) => [80 + 50 * Math.cos(i), 90 + 50 * Math.sin(i)]);
    NOSE.forEach((p, i) => (points[p] = [80 + 6 * Math.cos(i / 3), 100 + 6 * Math.sin(i / 3)]));
    LIPS.forEach((p, i) => (points[p] = [80 + 14 * Math.cos(i / 3), 130 + 5 * Math.sin(i / 3)]));
    for (const [S, x] of [
      ['R', 45],
      ['L', 115],
    ]) {
      const E = EYE[S],
        out = S === 'R' ? -1 : 1;
      E.ring.forEach(
        (p, i) => (points[p] = [x + 20 * Math.cos((i * Math.PI) / 8), 70 + 10 * Math.sin((i * Math.PI) / 8)]),
      );
      points[E.c[0]] = [x + 20 * out, 70];
      points[E.c[1]] = [x - 20 * out, 70];
      points[E.up] = [x, 60];
      points[E.lo] = [x, 80];
      BROWS[S === 'R' ? 0 : 1].forEach(
        (p, i) => (points[p] = [x + 20 * Math.cos((i * Math.PI) / 5), 38 + 3 * Math.sin((i * Math.PI) / 5)]),
      );
      [
        [0, 0],
        [9, 0],
        [0, -9],
        [-9, 0],
        [0, 9],
      ].forEach(([dx, dy], i) => (points[E.iris + i] = [x + dx, 70 + dy]));
    }
    useFace(points);
    // Width and height of each rendered disc.
    window.discs = () => {
      state.warpOn = true;
      state.colorDirty = true;
      renderColor();
      const d = new Uint8Array(4 * 160 * 160);
      gl.readPixels(0, 0, 160, 160, gl.RGBA, gl.UNSIGNED_BYTE, d);
      const dark = (x, y) => (238 - d[4 * ((159 - y) * 160 + x)]) / 221;
      return [45, 115].map(x => {
        let w = 0,
          h = 0;
        for (let i = -20; i < 20; i++) {
          w += (dark(x + i, 69) + dark(x + i, 70)) / 2;
          h += (dark(x - 1, 70 + i) + dark(x, 70 + i)) / 2;
        }
        return [w, h];
      });
    };
    window.set = values => {
      resetFace();
      Object.assign(state.fv, values);
    };
  });
}

test('irises stay round under Opening and Width', async t => {
  const { page, errors } = await editor(t);
  await openEyes(page);
  const result = await page.evaluate(() => {
    const ratio = values => {
      set(values);
      return discs().map(([w, h]) => h / w);
    };
    const out = { round: [], oval: [] };
    for (const protect of [true, false])
      for (const k of ['eyeOpen', 'eyeWidth'])
        for (const v of [-100, 100]) {
          const values = { protect, [k + 'L']: v, [k + 'R']: v };
          out.round.push(...ratio(values));
          out.oval.push(...ratio({ ...values, roundIris: false }));
        }
    out.one = ratio({ eyeOpenL: 100, roundIris: false });
    // Size still scales the iris; handles follow the same warp as the pixels.
    set({});
    const plain = discs()[0][0];
    set({ irisSize: 100 });
    out.size = discs()[0][0] / plain;
    set({ eyeOpenR: 100, eyeWidthR: -40 });
    const { fwd, inv } = warpFns(),
      a = fwd([37, 70]),
      b = fwd([53, 70]),
      back = inv(fwd([48, 64]));
    out.handles = Math.abs(b[0] - a[0] - discs()[0][0]);
    // With only Liquify left, nothing remains of the previous iris correction.
    set({});
    restoreField({ x0: 0, y0: 0, x1: fw, y1: fh, data: new Float32Array(2 * fw * fh) });
    out.cleared = Math.abs(discs()[0][0] - plain);
    initField();
    out.inverse = Math.hypot(back[0] - 48, back[1] - 64);
    return out;
  });
  for (const r of result.round) assert.ok(Math.abs(r - 1) < 0.05, 'round ' + result.round);
  for (const r of result.oval) assert.ok(Math.abs(r - 1) > 0.15, 'oval ' + result.oval);
  assert.ok(Math.abs(result.one[0] - 1) < 0.02 && result.one[1] > 1.15, 'one eye ' + result.one);
  assert.ok(result.size > 1.1, 'size ' + result.size);
  assert.ok(result.handles < 0.6 && result.inverse < 0.1 && result.cleared < 0.01, JSON.stringify(result));
  assert.deepEqual(errors, []);
});

test('projects keep their irises and store the option only when needed', async t => {
  const { page, errors } = await editor(t);
  await openEyes(page);
  const result = await page.evaluate(async () => {
    const reopen = async (values, strip) => {
      set(values);
      let blob = await projectBlob();
      const n = new DataView(await blob.slice(8, 12).arrayBuffer()).getUint32(0, true);
      const meta = JSON.parse(await blob.slice(12, 12 + n).text());
      const stored = 'roundIris' in meta.face.values;
      if (strip) {
        // as written by 0.1.1
        delete meta.face.values.roundIris;
        const js = new TextEncoder().encode(JSON.stringify(meta)),
          len = new DataView(new ArrayBuffer(4));
        len.setUint32(0, js.length, true);
        blob = new Blob([PMAGIC, len.buffer, js, blob.slice(12 + n)]);
      }
      await openProject(new File([blob], 'p.hairmask'));
      return [$('err').textContent, stored, state.fv.roundIris];
    };
    const out = {
      unused: await reopen({ eyeSizeL: 20 }),
      round: await reopen({ eyeOpenL: 50 }),
      oval: await reopen({ eyeOpenL: 50, roundIris: false }),
      off: await reopen({ roundIris: false }),
      old: await reopen({ eyeWidthR: 50 }, true),
    };
    state.view = 'face';
    state.fTab = 'eyes';
    buildFacePanel();
    const pressed = () => $('fRound').getAttribute('aria-pressed');
    out.button = [pressed()];
    $('fRound').click();
    out.button.push(pressed(), state.fv.roundIris);
    doUndo();
    out.button.push(pressed(), state.fv.roundIris);
    await openFile(photo);
    out.next = state.fv.roundIris;
    return out;
  });
  assert.deepEqual(result, {
    unused: ['', false, true],
    round: ['', true, true],
    oval: ['', false, false],
    off: ['', true, false],
    old: ['', true, false],
    button: ['false', 'true', true, 'false', false],
    next: true,
  });
  assert.deepEqual(errors, []);
});

test('Restore fades Liquify under the brush only', async t => {
  const { page, errors } = await editor(t);
  await openEyes(page);
  await page.setViewportSize({ width: 1000, height: 800 });
  const result = await page.evaluate(async () => {
    cv.setPointerCapture = () => {};
    const drag = (tool, x0, y0, x1, y1, pen) => {
      selectFree(tool);
      const send = (type, x, y) => {
        const r = cv.getBoundingClientRect();
        cv.dispatchEvent(
          new PointerEvent(type, {
            clientX: r.left + state.ox + state.s * x,
            clientY: r.top + state.oy + state.s * y,
            pointerId: 1,
            button: 0,
            pointerType: pen ? 'pen' : 'mouse',
            pressure: pen || 0.5,
          }),
        );
      };
      send('pointerdown', x0, y0);
      for (let i = 1; i <= 8; i++) send('pointermove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
      send('pointerup', x1, y1);
    };
    const at = (x, y) => Math.hypot(...fieldAt([x, y])),
      out = {};
    set({ smileL: 30, smileR: 30 });
    setView('face');
    setSize(40);
    setHard(50);
    drag('restore', 40, 40, 60, 40);
    out.nothing = [state.undo.length, field];
    drag('push', 40, 40, 60, 40);
    drag('push', 110, 130, 125, 130);
    const before = field.slice(),
      start = at(50, 40),
      far = at(118, 130),
      entries = state.undo.length;
    drag('restore', 5, 150, 15, 150);
    out.outside = state.undo.length - entries;
    const values = [start];
    let overshoot = 0;
    for (let i = 0; i < 25; i++) {
      drag('restore', 25, 40, 75, 40);
      values.push(at(50, 40));
      for (let k = 0; k < field.length; k++)
        if (field[k] * before[k] < 0 || Math.abs(field[k]) > Math.abs(before[k])) overshoot++;
    }
    out.values = values;
    out.overshoot = overshoot;
    out.far = at(118, 130) === far && far > 1;
    out.smile = state.fv.smileL;
    const last = field.slice(),
      same = a => field.every((v, i) => v === a[i]);
    const blob = await projectBlob();
    while (state.undo.length > entries) doUndo();
    out.undo = same(before);
    while (state.redo.length) doRedo();
    out.redo = same(last);
    await openProject(new File([blob], 'p.hairmask'));
    out.saved = $('err').textContent + same(last);
    // A light pen fades less than a firm one.
    const fade = pressure => {
      initField();
      restoreField({ x0: 0, y0: 0, x1: fw, y1: fh, data: new Float32Array(2 * fw * fh).fill(6) });
      drag('restore', 30, 40, 70, 40, pressure);
      return at(50, 40);
    };
    if (!penOpacity()) $('penOpacity').click();
    out.pen = [fade(0.2), fade(1)];
    selectFree('push');
    return out;
  });
  assert.deepEqual(result.nothing, [0, null]);
  assert.equal(result.outside, 0);
  const v = result.values;
  assert.ok(v[0] > 1 && v[1] < v[0] * 0.8 && v[1] > v[0] * 0.1, 'one pass ' + v.slice(0, 4));
  assert.ok(
    v.every((x, i) => !i || x <= v[i - 1]),
    String(v),
  );
  assert.equal(v.at(-1), 0);
  assert.equal(result.overshoot, 0);
  assert.deepEqual([result.far, result.smile, result.undo, result.redo, result.saved], [true, 30, true, true, 'true']);
  assert.ok(result.pen[1] < result.pen[0] - 0.5, 'pen ' + result.pen);
  await page.keyboard.press('u');
  assert.equal(await page.evaluate(() => state.freeTool), 'restore');
  assert.deepEqual(errors, []);
});

test('the two sides of the face, nose and mouth move separately', async t => {
  const { page, errors } = await editor(t);
  await openEyes(page);
  const result = await page.evaluate(async () => {
    state.warpOn = true;
    const wrong = [],
      marks = {
        nostril: [98, 327],
        smile: [61, 291],
        faceWidth: [132, 361],
        temples: [127, 356],
        jaw: [172, 397],
        cheekbone: [116, 345],
        cheekY: [116, 345],
        cheeks: [205, 425],
      };
    // A roomier synthetic face, so that opposite sides do not overlap.
    const points = structuredClone(state.face);
    for (const [i, x, y] of [
      [98, 70, 100],
      [327, 90, 100],
      [129, 68, 100],
      [358, 92, 100],
      [61, 64, 130],
      [291, 96, 130],
      [132, 15, 95],
      [361, 145, 95],
      [127, 18, 60],
      [356, 142, 60],
      [172, 28, 135],
      [397, 132, 135],
      [116, 28, 85],
      [345, 132, 85],
      [205, 40, 110],
      [425, 120, 110],
    ])
      points[i] = [x, y];
    useFace(points);
    state.fv.protect = false;
    const shift = i => {
      const p = [points[i][0] + 1, points[i][1] + 1],
        q = warpFns().fwd(p);
      return Math.hypot(q[0] - p[0], q[1] - p[1]);
    };
    for (const k of PAIRED)
      for (const [S, own, other] of [
        ['R', 0, 1],
        ['L', 1, 0],
      ]) {
        set({ protect: false, [k + S]: 100 });
        const a = shift(marks[k][own]),
          b = shift(marks[k][other]);
        if (!(a > 0.2 && b < a * 0.1)) wrong.push([k + S, a, b]);
      }
    // Protection damps combined sliders: one side must not change the other.
    const near = () => {
      const p = [points[327][0] + 1, points[327][1] + 1];
      return warpFns().fwd(p).join();
    };
    set({ nostrilL: 80 });
    const alone = near();
    set({ nostrilL: 80, nostrilR: 100 });
    if (near() !== alone) wrong.push('damping');

    // Panel: Left is the left of the photo.
    setView('face');
    state.fTab = 'shape';
    resetFace();
    buildFacePanel();
    const slide = (k, v) => {
      const e = document.querySelector(`[data-k="${k}"]`);
      e.value = v;
      e.dispatchEvent(new Event('input'));
    };
    document.querySelector('[data-side="left"]').click();
    slide('jaw', 40);
    slide('chinY', 10);
    const panel = [state.fv.jawR, state.fv.jawL, state.fv.chinY, !!$('fRound')];
    state.fTab = 'mouth';
    buildFacePanel();
    document.querySelector('[data-side="both"]').click();
    slide('smile', 25);
    panel.push(state.fv.smileL, state.fv.smileR);
    doUndo();
    panel.push(state.fv.smileL, state.fv.smileR);
    doRedo();
    panel.push(state.fv.smileL);

    const edited = { ...state.fv },
      blob = await projectBlob();
    const n = new DataView(await blob.slice(8, 12).arrayBuffer()).getUint32(0, true);
    const meta = JSON.parse(await blob.slice(12, 12 + n).text()),
      v = meta.face.values;
    const stored = [v.jaw, v.jawL, v.jawR, v.smile, 'smileL' in v];
    await openProject(new File([blob], 'p.hairmask'));
    const reopened = JSON.stringify(Object.entries(state.fv).sort()) === JSON.stringify(Object.entries(edited).sort());
    const open = async values => {
      const js = new TextEncoder().encode(JSON.stringify({ ...meta, face: { ...meta.face, values } })),
        len = new DataView(new ArrayBuffer(4));
      len.setUint32(0, js.length, true);
      await openProject(new File([PMAGIC, len.buffer, js, blob.slice(12 + n)], 'q.hairmask'));
      return [$('err').textContent, state.fv.jawL, state.fv.jawR, 'jaw' in state.fv];
    };
    return {
      wrong,
      panel,
      stored,
      reopened,
      old: await open({ jaw: -30, protect: true }),
      both: await open({ jaw: 5, jawL: 9 }),
    };
  });
  assert.deepEqual(result, {
    wrong: [],
    panel: [40, 0, 10, false, 25, 25, 0, 0, 25],
    stored: [undefined, 0, 40, 25, false],
    reopened: true,
    old: ['', -30, -30, false],
    both: ['Invalid project data.', -30, -30, false],
  });
  assert.deepEqual(errors, []);
});
