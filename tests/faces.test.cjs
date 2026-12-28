const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

// Two people side by side: the larger face on the right.
async function openGroup(t) {
  const e = await editor(t);
  await e.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#c8a08c';
    g.fillRect(0, 0, 320, 160);
    for (let x = 0; x < 320; x += 8) {
      g.fillStyle = '#a07864';
      g.fillRect(x, 0, 3, 160);
    }
    const blob = await new Promise(r => c.toBlob(r));
    g.clearRect(0, 0, 320, 160);
    const mask = await new Promise(r => c.toBlob(r));
    const real = fetch;
    window.fetch = (url, o) => (/^\/(mask|skin)/.test(url) ? Promise.resolve(new Response(mask)) : real(url, o));
    window.person = (cx, k) => {
      const at = (x, y) => [cx + k * x, 80 + k * y];
      const points = Array.from({ length: 478 }, (_, i) => at(40 * Math.cos(i), 50 * Math.sin(i)));
      NOSE.forEach((p, i) => (points[p] = at(6 * Math.cos(i / 3), 8 + 6 * Math.sin(i / 3))));
      LIPS.forEach(
        (p, i) => (points[p] = at(14 * Math.cos((i * Math.PI) / 10), 28 + 6 * Math.sin((i * Math.PI) / 10))),
      );
      INNER_LIPS.forEach((p, i) => (points[p] = at(8 * Math.cos((i * Math.PI) / 10), 28)));
      for (const [S, x] of [
        ['R', -18],
        ['L', 18],
      ]) {
        const E = EYE[S],
          out = S === 'R' ? -1 : 1;
        E.ring.forEach(
          (p, i) => (points[p] = at(x + 11 * Math.cos((i * Math.PI) / 8), -10 + 6 * Math.sin((i * Math.PI) / 8))),
        );
        points[E.c[0]] = at(x + 11 * out, -10);
        points[E.c[1]] = at(x - 11 * out, -10);
        points[E.up] = at(x, -16);
        points[E.lo] = at(x, -4);
        [
          [0, 0],
          [5, 0],
          [0, -5],
          [-5, 0],
          [0, 5],
        ].forEach(([dx, dy], i) => (points[E.iris + i] = at(x + dx, -10 + dy)));
      }
      return points;
    };
    await openFile(new File([blob], 'group.png', { type: 'image/png' }));
    while (state.busy || !state.layers.hair || !state.faceErr) await new Promise(r => setTimeout(r, 10));
    useFaces([{ points: person(235, 1.2) }, { points: person(75, 1) }]);
    cv.setPointerCapture = () => {};
    window.render = () => {
      state.warpOn = true;
      state.colorDirty = true;
      renderColor(true);
      const d = new Uint8Array(4 * state.W * state.H);
      gl.readPixels(0, 0, state.W, state.H, gl.RGBA, gl.UNSIGNED_BYTE, d);
      return d;
    };
    // Changed pixels in the left and in the right half.
    window.changed = (a, b) => {
      const n = [0, 0];
      for (let i = 0; i < a.length; i += 4)
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n[+((i / 4) % state.W >= 160)]++;
      return n;
    };
    window.edit = run => {
      const b = editState();
      run();
      recordEdit(b);
    };
    window.at = (x, y) => ({
      clientX: state.ox + state.s * x,
      clientY: state.oy + state.s * y,
      pointerId: 1,
      button: 0,
      bubbles: true,
    });
  });
  return e;
}

test('each face keeps its own shape, irises, lips and makeup', async t => {
  const { page, errors } = await openGroup(t);
  const r = await page.evaluate(() => {
    const out = {},
      plain = render();
    out.first = [state.faceIndex, state.faces.length];
    edit(() => {
      state.fv.eyeSizeL = state.fv.eyeSizeR = 80;
    });
    const large = render();
    out.warpLarge = changed(plain, large);
    switchFace(1);
    out.fresh = [state.fv.eyeSizeL, state.mouth.amount];
    edit(() => {
      state.fv.jawL = state.fv.jawR = 90;
    });
    const both = render();
    out.warpSmall = changed(large, both);
    edit(() => {
      state.mouth.amount = 100;
      state.mouth.hue = 120;
    });
    const lips = render();
    out.lips = changed(both, lips);
    edit(() => {
      state.fv.irisAmt = 100;
      state.fv.irisHue = 120;
    });
    const iris = render();
    out.iris = changed(lips, iris);
    // The result does not depend on which face is selected.
    switchFace(0);
    out.selection = changed(iris, render());
    edit(() => {
      state.mouth.amount = 100;
      state.mouth.hue = 240;
    });
    out.otherLips = changed(iris, render());
    edit(() => {
      state.makeup.brows.amount = 90;
    });
    out.glError = gl.getError();
    // Undo goes back through both faces and shows the one it changes.
    const seen = [];
    while (state.undo.length) {
      doUndo();
      seen.push(state.faceIndex);
    }
    out.undo = seen;
    out.back = changed(plain, render());
    while (state.redo.length) doRedo();
    switchFace(1);
    out.redo = [state.fv.jawL, state.mouth.hue, state.fv.eyeSizeL];
    switchFace(0);
    out.redo.push(state.fv.eyeSizeL, state.mouth.hue, state.makeup.brows.amount);
    return out;
  });
  assert.deepEqual(r.first, [0, 2]);
  for (const [key, side] of [
    ['warpLarge', 1],
    ['warpSmall', 0],
    ['lips', 0],
    ['iris', 0],
    ['otherLips', 1],
  ]) {
    assert.ok(r[key][side] > 20, key + ' ' + r[key]);
    assert.equal(r[key][1 - side], 0, key + ' ' + r[key]);
  }
  assert.deepEqual(r.fresh, [0, 0]);
  assert.deepEqual(r.selection, [0, 0]);
  assert.equal(r.glError, 0);
  assert.deepEqual(r.undo, [0, 0, 1, 1, 1, 0]);
  assert.deepEqual(r.back, [0, 0]);
  assert.deepEqual(r.redo, [90, 120, 0, 80, 240, 90]);
  assert.deepEqual(errors, []);
});

test('a click on the photo selects another face', async t => {
  const { page, errors } = await openGroup(t);
  const r = await page.evaluate(async () => {
    const out = [];
    setView('face');
    fit();
    render();
    const move = (x, y) => cv.dispatchEvent(new PointerEvent('pointermove', at(x, y)));
    const press = (x, y) => {
      cv.dispatchEvent(new PointerEvent('pointerdown', at(x, y)));
      cv.dispatchEvent(new PointerEvent('pointerup', at(x, y)));
    };
    move(75, 60);
    out.push(state.hoverFace, cv.style.cursor);
    move(155, 5);
    out.push(state.hoverFace, cv.style.cursor);
    press(155, 5);
    out.push(state.faceIndex);
    press(75, 60);
    out.push(state.faceIndex);
    state.zoomAnim++;
    fit();
    // A brush keeps working over the faces.
    selectFree('push');
    move(235, 80);
    out.push(state.hoverFace);
    press(235, 80);
    out.push(state.faceIndex);
    // The handles map through the warps of both faces and back.
    edit(() => {
      state.fv.faceSize = 60;
    });
    switchFace(0);
    edit(() => {
      state.fv.faceSize = -60;
      state.fv.jawL = 80;
    });
    state.warpOn = true;
    const { fwd, inv } = warpFns();
    let worst = 0;
    for (const p of [
      [75, 50],
      [150, 80],
      [240, 90],
      [200, 120],
    ]) {
      const q = inv(fwd(p));
      worst = Math.max(worst, Math.hypot(q[0] - p[0], q[1] - p[1]));
    }
    out.push(worst < 0.2);
    // Skin and hair brushes ignore the faces.
    setView('over');
    move(75, 60);
    out.push(state.hoverFace);
    return out;
  });
  assert.deepEqual(r, [1, 'pointer', -1, '', 0, 1, -1, 1, true, -1]);
  assert.deepEqual(errors, []);
});

test('projects restore every face and older files keep their only one', async t => {
  const { page, errors } = await openGroup(t);
  const r = await page.evaluate(async () => {
    edit(() => {
      state.fv.eyeSizeL = 30;
    });
    switchFace(1);
    edit(() => {
      state.fv.jawL = 40;
      state.fv.eyeOpenL = 20;
      state.mouth.amount = 50;
      state.makeup.lips.amount = 70;
      state.irisGeom.R.rx += 3;
      paintIris();
    });
    const before = render(),
      rx = state.irisGeom.R.rx,
      saved = await projectBlob();
    const settle = async () => {
      while (state.busy) await new Promise(r => setTimeout(r, 10));
    };
    await openProject(new File([saved], 'group.hairmask'));
    await settle();
    const out = [$('err').textContent, state.faces.length, state.faceIndex, state.fv.eyeSizeL, state.fv.jawL];
    switchFace(1);
    out.push(
      state.fv.jawL,
      state.fv.jawR,
      state.fv.eyeOpenL,
      state.mouth.amount,
      state.makeup.lips.amount,
      state.irisGeom.R.rx === rx,
    );
    out.push(...changed(before, render()));
    const n = new DataView(await saved.slice(8, 12).arrayBuffer()).getUint32(0, true);
    const meta = JSON.parse(await saved.slice(12, 12 + n).text());
    const project = change => {
      const m = structuredClone(meta);
      change(m);
      const js = new TextEncoder().encode(JSON.stringify(m)),
        size = new DataView(new ArrayBuffer(4));
      size.setUint32(0, js.length, true);
      return new File(['HMPROJ1\n', size.buffer, js, saved.slice(12 + n)], 'x.hairmask');
    };
    const rejected = [];
    for (const change of [
      m => (m.faces[0].values.jawL = 101),
      m => (m.faces[0].points = null),
      m => (m.faces[0].iris.R.rx = 'x'),
      m => (m.faces[0].mouth.hue = 360),
      m => (m.faces = {}),
      m => (m.faces = Array(10).fill(m.faces[0])),
    ]) {
      const old = state.img;
      await openProject(project(change));
      rejected.push(state.img === old && !!$('err').textContent);
    }
    await openProject(project(m => delete m.faces));
    await settle();
    out.push(rejected.every(Boolean), state.faces.length, state.fv.eyeSizeL);
    return out;
  });
  assert.deepEqual(r, ['', 2, 0, 30, 0, 40, 0, 20, 50, 70, true, 0, 0, true, 1, 30]);
  assert.deepEqual(errors, []);
});
