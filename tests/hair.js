// Run the actual colour pass on strips with known lightness and mask edges.
async function testHair() {
  const check = (ok, label) => {
    if (!ok) throw Error(label + ' ' + state.colorErr);
  };
  while (state.starting) await new Promise(resolve => setTimeout(resolve, 50));
  state.W = 128;
  state.H = 64;
  const photo = document.createElement('canvas'),
    mask = document.createElement('canvas');
  photo.width = mask.width = state.W;
  photo.height = mask.height = state.H;
  const g = photo.getContext('2d'),
    m = mask.getContext('2d', { willReadFrequently: true });
  for (let col = 0; col < state.W; col++) {
    const v = col < 16 ? 255 : col < 44 ? 42 : col < 84 ? (col % 2 ? 122 : 102) : col < 112 ? 170 : 215;
    g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
    g.fillRect(col, 0, 1, state.H);
  }
  g.fillStyle = '#eee';
  g.fillRect(102, 0, 1, state.H);
  m.fillStyle = '#fff';
  m.fillRect(16, 0, state.W - 16, state.H);
  state.img = await createImageBitmap(photo);
  const layer = makeLayer('hair', mask, new Uint8Array(state.W * state.H));
  readAlpha(layer, 0, 0, state.W, state.H);
  initColor();
  state.roots = { ...defaultRoots, adaptive: true };
  pickHair(state.roots, '', '#865636');
  function row(changes = {}) {
    Object.assign(state.roots, hairFinishDefaults(''), changes);
    state.colorDirty = true;
    check(renderColor(), 'render');
    const data = new Uint8Array(4 * state.W);
    gl.readPixels(0, state.H / 2, state.W, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    check(gl.getError() === gl.NO_ERROR, 'WebGL');
    return x => data[x * 4 + 1];
  }
  const base = row(),
    shadows = row({ shadows: 80 }),
    lights = row({ highlights: 80 });
  check(shadows(30) > base(30) && shadows(120) === base(120), 'shadow range');
  check(lights(120) > base(120) && lights(30) === base(30), 'highlight range');
  const matte = row({ shine: -90 }),
    gloss = row({ shine: 90 });
  check(matte(102) < base(102) && base(102) < gloss(102) && gloss(30) === base(30), 'specular');
  const soft = row({ strand: -90 }),
    sharp = row({ strand: 90 });
  const contrast = v => v(61) - v(60);
  check(contrast(soft) < contrast(base) && contrast(base) < contrast(sharp), 'strand contrast');
  check(sharp(16) === base(16) && soft(16) === base(16) && sharp(15) === 255, 'no background bleed');
  state.tips = { ...defaultTips, enabled: true, adaptive: true, amt2: 100, transition: 100, feather: 0 };
  const onlyRoots = row({ highlights: 100 });
  state.tips.strand2 = 80;
  check(row({ highlights: 100 })(102) === onlyRoots(102), 'root lights independent of tip detail');
  state.tips.strand2 = 0;
  state.tips.transition = 0;
  const tipsBase = row();
  state.tips.shadows2 = 80;
  check(row()(30) > tipsBase(30), 'tips alone');
  state.roots.adaptive = false;
  check(row()(30) > tipsBase(30), 'adaptive tips with free roots');
  state.tips.enabled = false;
  const free = row();
  check(row({ shadows: 90, shine: 80, strand: 85 })(30) === free(30), 'free colour unchanged');
  let previous = -1;
  for (let level = 1; level <= 10; level++) {
    const tone = row({ adaptive: true, professional: true, level });
    check(tone(15) === 255 && tone(30) < tone(61) && tone(61) < tone(120), 'natural range ' + level);
    check(tone(61) > previous, 'level progression ' + level);
    previous = tone(61);
  }
  const neutral = row({ level: 6 });
  const copper = row({ primary: 4 }),
    intense = row({ secondary: 4 });
  check(neutral(61) > copper(61) && copper(61) > intense(61), 'copper intensity');
  check(intense(15) === 255 && row({ primary: 0 })(61) === neutral(61), 'neutral and mask edge');
  for (const shade of HAIR_CHART) {
    const base = shadeAnchors(shade, '0');
    for (let i = 1; i < HAIR_REFLEXES.length; i++) {
      const primary = shadeAnchors(shade, String(i)),
        secondary = shadeAnchors(shade, '1' + i);
      const ash = shadeAnchors(shade, '1');
      check(
        primary.every(([l], j) => l === base[j][0]),
        'preserve lightness',
      );
      for (const k of [1, 2])
        check(Math.abs(secondary[1][k] - ash[1][k] - 0.5 * (primary[1][k] - base[1][k])) < 1e-8, 'secondary weight');
    }
  }
  const sparse = new Uint8Array(state.W * state.H);
  sparse.fill(255, 10 * state.W, 40 * state.W);
  const bounds = hairAxis({ A: sparse }, null, true);
  sparse[state.W * state.H - 1] = 255;
  check(
    hairAxis({ A: sparse }, null, true).every((v, i) => v === bounds[i]),
    'ignore isolated alpha',
  );
  const modes = [{ adaptive: false }, { adaptive: true }, { adaptive: true, professional: true }];
  for (const a of modes)
    for (const b of modes) {
      state.roots = { ...defaultRoots, ...a, level: 2, amt: 100, hue: 225 };
      state.tips = { ...defaultTips, ...b, level: 9, amt2: 100, enabled: true, feather: 0, transition: 100 };
      const dark = row()(61);
      state.tips.transition = 0;
      const light = row()(61);
      state.tips.feather = 80;
      state.tips.transition = 50;
      const middle = row()(61);
      check(dark < middle && middle < light, 'mixed engines ' + JSON.stringify([a, b]));
      state.tips.enabled = false;
      check(row()(61) === dark, 'roots endpoint');
    }
  for (const profile of [
    [0.02, 0.04, 0.08, 0.14, 0.26],
    [0.55, 0.76, 0.88, 0.94, 0.98],
  ]) {
    for (let level = 1; level <= 10; level++) {
      const lut = dyeCurve(profile, { professional: true, level }, '');
      for (let j = 5; j < lut.length; j += 4) check(lut[j] > lut[j - 4], 'monotone LUT');
      check((lut[25] - lut[21]) / (1 - lut[20]) < 2.201, 'highlight rolloff');
    }
  }
  const extension = gl.getExtension('WEBGL_lose_context');
  check(extension, 'loss simulation');
  const event = name => new Promise(resolve => glC.addEventListener(name, resolve, { once: true }));
  const lost = event('webglcontextlost');
  const expected = row()(61);
  let downloads = 0;
  HTMLAnchorElement.prototype.click = () => {
    downloads++;
  };
  extension.loseContext();
  await saveColor();
  await lost;
  check(!renderColor() && $('saveC').disabled && !downloads && $('err').textContent, 'block lost context');
  const restored = event('webglcontextrestored');
  await new Promise(resolve => setTimeout(resolve, 100));
  extension.restoreContext();
  await restored;
  const actual = row()(61);
  check(
    !$('saveC').disabled && actual === expected,
    'restore graphics ' + actual + ' vs ' + expected + ' disabled ' + $('saveC').disabled,
  );
  await saveColor();
  check(downloads === 1, 'export after recovery');
  return 'PASS';
}
