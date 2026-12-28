import { $, cv, draw, state } from './state.js';

/* ---------- zoom and position of the photo ---------- */
export function cssSize() {
  const r = cv.getBoundingClientRect();
  return [r.width, r.height];
}
export function fit() {
  if (!state.img) return;
  state.zoomAnim++;
  const [cw, ch] = cssSize();
  state.s = Math.min(cw / state.W, ch / state.H) * 0.96;
  state.ox = (cw - state.W * state.s) / 2;
  state.oy = (ch - state.H * state.s) / 2;
  draw();
}
/* frame the face (landmarks + margin) in the free area right of the face panel, animated */
export function fitFace() {
  if (!state.img || !state.face) return;
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9;
  for (const [x, y] of state.face) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const mx = (x1 - x0) * 0.3,
    my = (y1 - y0) * 0.25;
  x0 -= mx;
  x1 += mx;
  y0 -= my * 1.3;
  y1 += my;
  const [cw, ch] = cssSize(),
    pr = $('fpanel').getBoundingClientRect(),
    cr = cv.getBoundingClientRect();
  const left = $('fpanel').classList.contains('on') ? Math.min(cw * 0.5, pr.right - cr.left + 12) : 0;
  const aw = cw - left,
    ns = Math.min(32, Math.min(aw / (x1 - x0), ch / (y1 - y0)));
  animateView(ns, left + aw / 2 - ((x0 + x1) / 2) * ns, ch / 2 - ((y0 + y1) / 2) * ns);
}
export function animateView(ns, tx, ty) {
  const s0 = state.s,
    ox0 = state.ox,
    oy0 = state.oy,
    t0 = performance.now(),
    id = ++state.zoomAnim;
  const step = now => {
    if (id !== state.zoomAnim) return;
    const t = Math.min(1, (now - t0) / 220),
      k = t * t * (3 - 2 * t);
    // interpolate the scale geometrically, the offsets through the same image point
    state.s = s0 * Math.pow(ns / s0, k);
    state.ox = ox0 + (tx - ox0) * k;
    state.oy = oy0 + (ty - oy0) * k;
    draw();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function zoomAt(px, py, f) {
  state.zoomAnim++;
  const ns = Math.min(32, Math.max(0.02, state.s * f));
  state.ox = px - ((px - state.ox) * ns) / state.s;
  state.oy = py - ((py - state.oy) * ns) / state.s;
  state.s = ns;
  draw();
}
/* before/after: original left of the divider, result right of it */
export function splitOn() {
  return state.split && !state.showOrig && (state.view === 'color' || state.view === 'face');
}
export function nearSplit(px) {
  return splitOn() && Math.abs(px - state.splitX * cssSize()[0]) < 8;
}
export function toggleSplit() {
  state.split = !state.split;
  if (state.split && state.img) {
    // start in the middle of the visible part of the photo
    const cw = cssSize()[0],
      x0 = Math.max(0, state.ox),
      x1 = Math.min(cw, state.ox + state.W * state.s);
    if (x1 > x0) state.splitX = (x0 + x1) / 2 / cw;
  }
  $('vSplit').classList.toggle('on', state.split);
  cv.style.cursor = '';
  state.colorDirty = true;
  draw();
}
export function toImg(e) {
  const r = cv.getBoundingClientRect();
  const px = e.clientX - r.left,
    py = e.clientY - r.top;
  return [px, py, (px - state.ox) / state.s, (py - state.oy) / state.s];
}
$('vSplit').onclick = toggleSplit;
$('fit').onclick = fit;
export function zoomCenter(f) {
  if (!state.img) return;
  const [cw, ch] = cssSize();
  zoomAt(cw / 2, ch / 2, f);
}
export function zoomTo(ns) {
  if (!state.img) return;
  const [cw, ch] = cssSize();
  zoomAt(cw / 2, ch / 2, ns / state.s);
}
$('zIn').onclick = () => zoomCenter(1.25);
$('zOut').onclick = () => zoomCenter(1 / 1.25);
$('z100').onclick = () => zoomTo(1 / state.dpr);
