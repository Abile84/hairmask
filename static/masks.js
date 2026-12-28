import { state } from './state.js';

/* ---------- masks painted over the photo ---------- */
export function makeLayer(name, c, A = null) {
  return (state.layers[name] = { name, c, ctx: c.getContext('2d', { willReadFrequently: true }), A, modified: false });
}
export function maskChanged(name = 'hair') {
  if (name === 'skin') state.skinTexDirty = true;
  else if (name === 'iris') state.irisTexDirty = true;
  else state.maskTexDirty = true;
  if (state.layers[name]) state.layers[name].png = null; // encoded copy kept by autosave
  state.colorDirty = true;
}
export function readAlpha(layer, x, y, w, h) {
  if (layer.name === 'hair') {
    layer.axis = layer.profile = layer.curveKey = null;
    state.colorDirty = true;
  }
  const d = layer.ctx.getImageData(x, y, w, h).data;
  for (let j = 0, p = 3; j < h; j++)
    for (let i = 0, bi = (y + j) * state.W + x; i < w; i++, bi++, p += 4) layer.A[bi] = d[p];
}
// History keeps only the alpha of hair and skin: a quarter of the RGBA pixels.
export function alphaCopy(layer, x, y, w, h) {
  const d = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) d.set(layer.A.subarray((y + j) * state.W + x, (y + j) * state.W + x + w), j * w);
  return d;
}
export function alphaImage(d, w, h) {
  const im = new ImageData(w, h),
    o = im.data;
  for (let i = 0, p = 0; i < d.length; i++, p += 4) {
    o[p] = o[p + 1] = o[p + 2] = 255;
    o[p + 3] = d[i];
  }
  return im;
}
// Empty until painted. Outside the hair mask it has no effect.
export function ensureLights() {
  if (!state.img || state.layers.lights) return;
  const c = document.createElement('canvas');
  c.width = state.W;
  c.height = state.H;
  makeLayer('lights', c, new Uint8Array(state.W * state.H));
  maskChanged('lights');
}
export function applyLights(bm) {
  maskLayer('lights', bm).modified = true;
  maskChanged('lights');
}
export function maskLayer(name, bm) {
  if (bm.width !== state.W || bm.height !== state.H)
    throw new Error(`Mask size ${bm.width} × ${bm.height} does not match image size ${state.W} × ${state.H}.`);
  const c = document.createElement('canvas');
  c.width = state.W;
  c.height = state.H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bm, 0, 0);
  const d = g.getImageData(0, 0, state.W, state.H),
    p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    p[i + 3] = p[i];
    p[i] = p[i + 1] = p[i + 2] = 255;
  }
  g.putImageData(d, 0, 0);
  const maskA = new Uint8Array(state.W * state.H);
  for (let i = 0, j = 3; i < maskA.length; i++, j += 4) maskA[i] = p[j];
  return makeLayer(name, c, maskA);
}
