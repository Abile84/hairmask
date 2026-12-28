import { hsv, lab } from './color.js';
import { $, draw, inMakeup, state } from './state.js';
import { gl, pColor, upload } from './gl.js';
import { EYE, INNER_LIPS, LIPS, MOUTH_DEF, SKIN_DEF, emptyMouth, resetSkin } from './settings.js';
import { setCursor, setErr, setMode, setSize } from './ui.js';
import { bindSlider, editState, recordEdit } from './history.js';

/* ---------- skin ----------
   Mask from /skin (Selfie Multiclass body + face skin); eyes, brows and lips cut out with the
   face landmarks; hair taken out in the shader with the edited hair mask. */
let skinMean = [0.03, 0.03],
  skinShow = false;
// Immutable point lists are shared by undo snapshots. Cache only the occupied patch.
let moleBox, savedBrushSize, savedBrushMode;
export function toggleMoles() {
  state.moleTool = !state.moleTool;
  if (state.moleTool) {
    savedBrushSize = state.size;
    savedBrushMode = state.mode;
    setMode('add');
    const d = state.face
      ? Math.hypot(state.face[468][0] - state.face[473][0], state.face[468][1] - state.face[473][1])
      : state.W / 5;
    setSize(Math.max(3, 0.045 * d));
  } else {
    setSize(savedBrushSize);
    setMode(savedBrushMode);
  }
  $('moleTool').classList.toggle('on', state.moleTool);
  $('moleTool').setAttribute('aria-pressed', state.moleTool);
}
export function placeMole(x, y, remove) {
  const before = editState();
  if (remove) {
    let best = -1,
      nearest = Infinity;
    state.sk.moles.forEach(([cx, cy, r], i) => {
      const d = Math.hypot(x - cx, y - cy);
      if (d < nearest && d <= r + 4 / state.s) {
        best = i;
        nearest = d;
      }
    });
    if (best < 0) return;
    state.sk.moles = state.sk.moles.filter((_, i) => i !== best);
  } else {
    if (
      x < 0 ||
      y < 0 ||
      x >= state.W ||
      y >= state.H ||
      !state.layers.skin.ctx.getImageData(x, y, 1, 1).data[3] ||
      state.layers.hair?.ctx.getImageData(x, y, 1, 1).data[3] === 255
    )
      return;
    state.sk.moles = [...state.sk.moles, [x, y, state.size / 2]];
  }
  recordEdit(before);
  state.colorDirty = true;
  draw();
}
function bindMoles() {
  const points = state.sk.moles;
  if (points !== state.cachedMoles) {
    state.cachedMoles = points;
    moleBox = [0, 0, 0, 0];
    if (points.length) {
      let left = state.W,
        top = state.H,
        right = 0,
        bottom = 0;
      for (const [x, y, r] of points) {
        left = Math.min(left, Math.floor(x - r));
        top = Math.min(top, Math.floor(y - r));
        right = Math.max(right, Math.ceil(x + r));
        bottom = Math.max(bottom, Math.ceil(y + r));
      }
      left = Math.max(0, left);
      top = Math.max(0, top);
      right = Math.min(state.W, right);
      bottom = Math.min(state.H, bottom);
      const c = document.createElement('canvas');
      c.width = right - left;
      c.height = bottom - top;
      const g = c.getContext('2d');
      for (const [x, y, r] of points) {
        g.setTransform(r, 0, 0, r * 0.91, x - left, y - top);
        const gradient = g.createRadialGradient(-0.09, 0.06, 0, 0, 0, 1);
        gradient.addColorStop(0, '#000');
        gradient.addColorStop(0.55, '#000d');
        gradient.addColorStop(1, '#0000');
        g.fillStyle = gradient;
        g.fillRect(-1, -1, 2, 2);
      }
      upload(6, state.texMoles, c);
      moleBox = [left / state.W, top / state.H, c.width / state.W, c.height / state.H];
    } else upload(6, state.texMoles, null);
  }
  // Unit 6 is available between the blur and warp passes.
  gl.activeTexture(gl.TEXTURE6);
  gl.bindTexture(gl.TEXTURE_2D, state.texMoles);
  gl.uniform1i(pColor.uMoles, 6);
  gl.uniform4fv(pColor.uMoleBox, moleBox);
}
export function skinStats() {
  // mean skin colour (Oklab a, b), hair left out, on a 512 px copy
  if (!state.layers.skin || !state.img) return;
  const k = Math.min(1, 512 / Math.max(state.W, state.H)),
    w = Math.max(1, Math.round(state.W * k)),
    h = Math.max(1, Math.round(state.H * k));
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const g = t.getContext('2d', { willReadFrequently: true });
  g.drawImage(state.img, 0, 0, w, h);
  const pi = g.getImageData(0, 0, w, h).data;
  g.clearRect(0, 0, w, h);
  g.drawImage(state.layers.skin.c, 0, 0, w, h);
  const ps = g.getImageData(0, 0, w, h).data;
  let ph = null;
  if (state.layers.hair) {
    g.clearRect(0, 0, w, h);
    g.drawImage(state.layers.hair.c, 0, 0, w, h);
    ph = g.getImageData(0, 0, w, h).data;
  }
  let sa = 0,
    sb = 0,
    sw = 0,
    red = 0,
    green = 0,
    blue = 0;
  for (let i = 0; i < w * h; i++) {
    const wt = (ps[4 * i + 3] / 255) * (ph ? 1 - ph[4 * i + 3] / 255 : 1);
    if (wt < 0.5) continue;
    const o = lab(pi[4 * i], pi[4 * i + 1], pi[4 * i + 2]);
    if (o[0] < 0.25 || o[0] > 0.95) continue; // skip deep shadows and highlights
    sa += o[1] * wt;
    sb += o[2] * wt;
    sw += wt;
    red += pi[4 * i] * wt;
    green += pi[4 * i + 1] * wt;
    blue += pi[4 * i + 2] * wt;
  }
  state.colorDirty = true;
  if (sw <= 50) return;
  skinMean = [sa / sw, sb / sw];
  return (
    '#' +
    [red, green, blue]
      .map(sum =>
        Math.round(sum / sw)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function skinActive() {
  return skinShow || SKIN_DEF.some(([k]) => state.sk[k]);
}
export function skinUniforms(exporting, bands) {
  bindMoles();
  const x = k => state.sk[k] / 100,
    t = x('tan');
  gl.uniform1i(pColor.uBands, bands ? 7 : 0);
  gl.uniform3f(pColor.uRetouch, 0.88 * x('smooth'), 0.65 * x('detail'), state.face ? x('circles') : 0);
  if (state.face && state.sk.circles) {
    for (const [eye, loc] of [
      [EYE.R, pColor.uRightEye],
      [EYE.L, pColor.uLeftEye],
    ]) {
      const a = state.face[eye.ring[0]],
        b = state.face[eye.ring[8]],
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      const width2 = Math.max(1, dx * dx + dy * dy);
      gl.uniform4f(loc, state.face[eye.lo][0], state.face[eye.lo][1], dx / width2, dy / width2);
    }
  }
  gl.uniform1f(pColor.uSkOn, state.layers.skin && skinActive() ? 1 : 0);
  const showSkin = state.layers.skin && skinShow && state.view === 'color' && state.cTab === 'skin';
  const showIris =
    state.layers.iris && state.irisShow && state.view === 'face' && state.fTab === 'iris' && !state.irisHandlesOn;
  gl.uniform1f(pColor.uShow, exporting ? 0 : showIris ? 2 : showSkin ? 1 : 0);
  gl.uniform1f(pColor.uSkL, Math.exp(-0.35 * x('lum') + 0.3 * t));
  gl.uniform1f(pColor.uSkC, (1 + 0.45 * x('sat')) * (1 + 0.15 * t));
  gl.uniform1f(pColor.uSkR, 0.85 * x('red'));
  gl.uniform1f(pColor.uSkU, 0.8 * x('unif'));
  gl.uniform2f(pColor.uSkAB, 0.014 * x('tint') + 0.003 * x('temp') + 0.006 * t, 0.017 * x('temp') + 0.014 * t);
  gl.uniform2f(pColor.uSkMean, skinMean[0], skinMean[1]);
}
export function toggleSkinShow() {
  skinShow = !skinShow;
  $('skinShow').classList.toggle('on', skinShow);
  state.colorDirty = true;
  draw();
}
export function setCTab(t) {
  if (state.moleTool && t !== 'skin') toggleMoles();
  state.cTab = t;
  document.querySelectorAll('[data-ctab]').forEach(b => b.classList.toggle('sel', b.dataset.ctab === t));
  for (const id of ['twoTone', 'lightsB', 'hairOpen', 'hairSave']) $(id).classList.toggle('hide', t !== 'hair');
  $('chair').classList.toggle('hide', t !== 'hair');
  $('cskin').classList.toggle('hide', t !== 'skin');
  $('skinShow').classList.toggle('hide', t !== 'skin');
  $('cmakeup').classList.toggle('hide', t !== 'makeup');
  state.warpOn = state.view === 'face' || inMakeup();
  $('cmouth').classList.toggle('hide', t !== 'mouth');
  setCursor();
  setErr(
    t === 'skin' ? state.skinErr : t === 'mouth' ? state.faceErr : t === 'makeup' ? state.faceErr || state.skinErr : '',
  );
  state.colorDirty = true;
  draw();
}
export function buildColorPanels() {
  buildColorPanel('cskin', SKIN_DEF, state.sk, 'skReset', resetSkin);
  $('skReset').insertAdjacentHTML(
    'beforebegin',
    `<button class="ic${state.moleTool ? ' on' : ''}" id="moleTool" aria-pressed="${state.moleTool}" title="Beauty marks (click to add, right-click to remove)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="14" cy="10" r="2.5" fill="currentColor"/></svg></button>`,
  );
  $('moleTool').onclick = toggleMoles;
  buildColorPanel('cmouth', MOUTH_DEF, state.mouth, 'mouthReset', () => Object.assign(state.mouth, emptyMouth()));
}
function buildColorPanel(id, defs, values, resetId, reset) {
  const p = $(id);
  p.innerHTML =
    defs
      .map(
        ([k, t, lo, hi]) =>
          `<label class="fctl" title="Double-click to reset">${t}<input type="range" data-sk="${k}"${k === 'hue' ? ' id="mhue"' : ''} min="${lo ?? -100}" max="${hi ?? 100}"><span class="val"></span></label>`,
      )
      .join('') +
    '<div class="frow" style="justify-content:flex-end"><button class="ic" id="' +
    resetId +
    '" title="Reset"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H8"/><path d="M8 1v6h6" transform="translate(-2 0)"/></svg></button></div>';
  p.querySelectorAll('input[data-sk]').forEach(el => {
    const k = el.dataset.sk,
      v = el.nextElementSibling;
    el.value = values[k];
    if (k === 'red' || k === 'circles')
      el.parentElement.title = 'Left to enhance, right to soften, double-click to reset';
    const update = () => {
      v.textContent = values[k] + (k === 'hue' ? '°' : id === 'cmouth' ? '%' : '');
      if (k === 'hue') el.style.setProperty('--c', `rgb(${hsv(values[k], 0.9).map(c => Math.round(c * 255))})`);
    };
    update();
    bindSlider(el, n => {
      values[k] = n;
      update();
      state.colorDirty = true;
      draw();
    });
  });
  $(resetId).onclick = () => {
    const before = editState();
    reset();
    recordEdit(before);
    buildColorPanels();
    state.colorDirty = true;
    draw();
  };
}
document.querySelectorAll('[data-ctab]').forEach(b => (b.onclick = () => setCTab(b.dataset.ctab)));
$('skinShow').onclick = toggleSkinShow;
/* Mouth texture cropped to the lips. R = lip coverage, G = teeth, B = local highlights. */
export function buildMouth() {
  state.mouthBox = null;
  if (!state.face || !gl || state.colorErr) return;
  const distance = (i, j) => Math.hypot(state.face[i][0] - state.face[j][0], state.face[i][1] - state.face[j][1]);
  const iod = distance(473, 468),
    feather = Math.max(0.6, iod * 0.009),
    pad = Math.ceil(4 * feather);
  const xs = LIPS.map(i => state.face[i][0]),
    ys = LIPS.map(i => state.face[i][1]);
  const x = Math.max(0, Math.floor(Math.min(...xs)) - pad),
    y = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const w = Math.min(state.W, Math.ceil(Math.max(...xs)) + pad) - x,
    h = Math.min(state.H, Math.ceil(Math.max(...ys)) + pad) - y;
  if (w <= 0 || h <= 0) return;
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d', { willReadFrequently: true });
  };
  const g = canvas(),
    mean = canvas();
  g.drawImage(state.img, -x, -y);
  const out = g.getImageData(0, 0, w, h),
    pixels = out.data;
  const path = ring => {
    const p = new Path2D();
    for (const i of ring) p.lineTo(state.face[i][0] - x, state.face[i][1] - y);
    p.closePath();
    return p;
  };
  const inner = path(INNER_LIPS),
    lips = path(LIPS);
  lips.addPath(inner);
  g.fillStyle = 'black';
  g.fillRect(0, 0, w, h);
  g.filter = `blur(${feather}px)`;
  g.fillStyle = 'red';
  g.fill(lips, 'evenodd');
  if (distance(13, 14) > Math.max(1, 0.018 * iod)) {
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'lime';
    g.fill(inner);
  }
  const mask = g.getImageData(0, 0, w, h),
    m = mask.data;
  const light = new Float32Array(w * h);
  const ramp = (v, lo, hi) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  for (let i = 0; i < pixels.length; i += 4) {
    const [l, a, b] = lab(pixels[i], pixels[i + 1], pixels[i + 2]);
    light[i / 4] = l;
    pixels[i] = m[i];
    pixels[i + 1] = m[i + 1] * ramp(l, 0.55, 0.77) * (1 - ramp(Math.hypot(a, b), 0.045, 0.115));
    m[i] = m[i + 1] = m[i + 2] = 255 * l;
    m[i + 3] = pixels[i];
  }
  // Blur with lip coverage as alpha so skin and the dark mouth do not create false highlights.
  g.putImageData(mask, 0, 0);
  mean.filter = `blur(${Math.max(1, 0.035 * iod)}px)`;
  mean.drawImage(g.canvas, 0, 0);
  const local = mean.getImageData(0, 0, w, h).data;
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i + 2] = pixels[i] * ramp(light[i / 4] - local[i] / 255, 0.015, 0.18);
    pixels[i + 3] = 255;
  }
  upload(5, state.texMouth, out);
  state.mouthBox = [x / state.W, y / state.H, w / state.W, h / state.H];
  state.colorDirty = true;
}
