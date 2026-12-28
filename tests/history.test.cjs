const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

async function openPortrait(page, png) {
  await page.evaluate(
    async bytes => {
      await openFile(new File([new Uint8Array(bytes)], 'p.png', { type: 'image/png' }));
      while (state.busy || !state.layers.hair || !state.layers.skin || !state.faceErr)
        await new Promise(r => setTimeout(r, 10));
      // A synthetic face, enough for the irises.
      const points = Array.from({ length: 478 }, (_, i) => [80 + 40 * Math.cos(i), 80 + 40 * Math.sin(i)]);
      for (const [centre, x] of [
        [468, 55],
        [473, 105],
      ])
        [
          [0, 0],
          [8, 0],
          [0, -8],
          [-8, 0],
          [0, 8],
        ].forEach(([dx, dy], i) => (points[centre + i] = [x + dx, 70 + dy]));
      useFace(points);
      cv.setPointerCapture = () => {};
      window.paint = (x, y, button = 0) => {
        const at = d => {
          const [u, v] = warpFns().fwd([x + d, y]);
          return { clientX: state.ox + state.s * u, clientY: state.oy + state.s * v, pointerId: 1, button };
        };
        cv.dispatchEvent(new PointerEvent('pointerdown', at(0)));
        cv.dispatchEvent(new PointerEvent('pointermove', at(6)));
        cv.dispatchEvent(new PointerEvent('pointerup', at(6)));
      };
      window.snapshot = () => {
        const alpha = name => {
          const d = state.layers[name].ctx.getImageData(0, 0, state.W, state.H).data;
          let h = 0;
          for (let i = 3; i < d.length; i += 4) h = (h * 31 + d[i]) | 0;
          return h;
        };
        let f = 0;
        if (state.fieldBox) for (const v of field) f = (f * 31 + Math.round(v * 1000)) | 0;
        return JSON.stringify([
          editState(),
          alpha('hair'),
          alpha('skin'),
          alpha('iris'),
          f,
          state.fieldBox,
          state.precise,
          ['hair', 'skin', 'iris'].map(n => state.layers[n].modified),
          state.layers.hair.A.every(
            (v, i) => v === state.layers.hair.ctx.getImageData(i % state.W, (i / state.W) | 0, 1, 1).data[3] || i % 97,
          ),
        ]);
      };
      window.costs = () => [...state.undo, ...state.redo].reduce((n, u) => n + undoCost(u), 0) === state.undoBytes;
    },
    [...png],
  );
}

test('redo repeats masks, irises, liquify, adjustments and mask modes', async t => {
  const { page, png, errors } = await editor(t);
  await openPortrait(page, png);
  const result = await page.evaluate(async () => {
    window.confirm = () => true;
    setSize(14);
    const change = run => () => {
      const b = editState();
      run();
      recordEdit(b);
      buildColorPanels();
    };
    const steps = {
      hair: () => {
        setView('over');
        paint(30, 30);
      },
      hairRemove: () => paint(32, 30, 2),
      skin: () => {
        setView('color');
        setCTab('skin');
        paint(60, 60);
      },
      slider: change(() => {
        state.sk.lum = 20;
        state.roots.amt = 40;
      }),
      iris: () => {
        setView('face');
        state.fTab = 'iris';
        state.irisHandlesOn = false;
        buildFacePanel();
        paint(55, 70);
      },
      irisWider: () => paint(105, 72, 2),
      irisShape: change(() => {
        state.irisGeom.R.rx += 2;
        paintIris();
      }),
      push: () => {
        selectFree('push');
        paint(80, 100);
      },
      bloat: () => {
        selectFree('inflate');
        paint(120, 120);
      },
      restore: () => {
        selectFree('restore');
        paint(120, 120);
      },
      resetLiquify: () => $('fReset').click(),
      pushAgain: () => {
        selectFree('push');
        paint(40, 120);
      },
      mode: async () => {
        document.querySelector('[data-p="0"]').click();
        while (state.busy) await new Promise(r => setTimeout(r, 10));
      },
      last: change(() => {
        state.mouth.amount = 10;
      }),
    };
    const names = Object.keys(steps),
      seen = [snapshot()],
      wrong = [];
    for (const name of names) {
      await steps[name]();
      if (state.undo.length !== seen.length) wrong.push('no entry: ' + name);
      seen.push(snapshot());
    }
    for (let i = 1; i < seen.length; i++) if (seen[i] === seen[i - 1]) wrong.push('no change: ' + names[i - 1]);
    for (let round = 0; round < 2; round++) {
      for (let i = names.length - 1; i >= 0; i--) {
        doUndo();
        if (snapshot() !== seen[i]) wrong.push('undo ' + names[i]);
      }
      if (state.undo.length || !$('undo').disabled || $('redo').disabled) wrong.push('start');
      for (let i = 0; i < names.length; i++) {
        doRedo();
        if (snapshot() !== seen[i + 1]) wrong.push('redo ' + names[i]);
      }
      if (state.redo.length || !$('redo').disabled) wrong.push('end');
      if (!costs()) wrong.push('memory count');
    }
    const compact = state.undo.find(u => u.layer === 'hair');
    return { wrong, compact: compact.d.length === compact.w * compact.h, edited: state.edited };
  });
  assert.deepEqual(result, { wrong: [], compact: true, edited: true });
  assert.deepEqual(errors, []);
});

test('redo shortcuts, new edits and the shared memory limit', async t => {
  const { page, png, errors } = await editor(t);
  await openPortrait(page, png);
  const add = lum =>
    page.evaluate(lum => {
      const b = editState();
      state.sk.lum = lum;
      recordEdit(b);
    }, lum);
  const lum = () => page.evaluate(() => state.sk.lum);
  await add(1);
  await add(2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal(await lum(), 0);
  await page.keyboard.press('Control+y');
  assert.equal(await lum(), 1);
  await page.keyboard.press('Control+Shift+Z');
  assert.equal(await lum(), 2);
  await page.click('#undo');
  await page.click('#redo');
  await page.click('#undo');
  assert.equal(await lum(), 1);
  await add(9);
  assert.deepEqual(
    await page.evaluate(() => {
      doRedo();
      return [state.sk.lum, state.redo.length, costs()];
    }),
    [9, 0, true],
  );
  const limited = await page.evaluate(() => {
    // Large entries on both sides of the current state.
    const big = () => ({ kind: 'free', box: null, patches: [{ data: { byteLength: UNDO_BYTES / 3 } }] });
    state.undo = [big(), big()];
    state.redo = [big(), big()];
    state.undoBytes = (4 * UNDO_BYTES) / 3;
    trimHistory();
    return [state.undo.length, state.redo.length, state.undoBytes <= UNDO_BYTES, costs()];
  });
  assert.deepEqual(limited, [1, 2, true, true]);
  await page.evaluate(bytes => openFile(new File([new Uint8Array(bytes)], 'two.png')), [...png]);
  assert.deepEqual(
    await page.evaluate(() => [state.undo.length, state.redo.length, state.undoBytes, $('redo').disabled]),
    [0, 0, 0, true],
  );
  assert.deepEqual(errors, []);
});
