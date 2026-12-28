import { $, activeLayer, cv, draw, editingFreckles, hooks, state } from './state.js';
import { gl } from './gl.js';

/* ---------- toolbar ---------- */
function penToggle(id) {
  const button = $(id),
    key = 'hairmask.' + id;
  let enabled = true;
  try {
    enabled = localStorage.getItem(key) !== '0';
  } catch {}
  function sync() {
    button.classList.toggle('on', enabled);
    button.setAttribute('aria-pressed', String(enabled));
  }
  sync();
  button.onclick = () => {
    enabled = !enabled;
    sync();
    try {
      localStorage.setItem(key, enabled ? '1' : '0');
    } catch {}
    draw();
  };
  return () => enabled;
}
export const penSize = penToggle('penSize'),
  penOpacity = penToggle('penOpacity');
document.addEventListener(
  'pointerdown',
  function detectPen(e) {
    if (e.pointerType !== 'pen') return;
    $('bar').classList.add('hasPen');
    document.removeEventListener('pointerdown', detectPen, true);
  },
  true,
);
export const pressure = e => (e.pointerType === 'pen' ? e.pressure ** 1.5 : 1);
export const brushScale = p => (penSize() ? 0.1 + 0.9 * p : 1);
export function grow(b, x0, y0, x1, y1) {
  b.x0 = Math.min(b.x0, x0);
  b.y0 = Math.min(b.y0, y0);
  b.x1 = Math.max(b.x1, x1);
  b.y1 = Math.max(b.y1, y1);
}
export const SMIN = 1,
  SMAX = 1500;
const s2slider = v => Math.round((1000 * Math.log(v / SMIN)) / Math.log(SMAX / SMIN));
const slider2s = v => Math.round(SMIN * Math.pow(SMAX / SMIN, v / 1000));
export function setSize(v) {
  state.size = Math.max(SMIN, Math.min(SMAX, Math.round(v)));
  $('size').value = s2slider(state.size);
  $('sizeV').textContent = state.size + ' px';
  draw();
}
export function setHard(v) {
  state.hard = Math.max(0, Math.min(100, Math.round(v)));
  $('hard').value = state.hard;
  $('hardV').textContent = state.hard + '%';
  draw();
}
export function setOpac(v) {
  state.opac = Math.max(0, Math.min(1, v));
  $('opac').value = Math.round(state.opac * 100);
  $('opacV').textContent = Math.round(state.opac * 100) + '%';
  draw();
}
export function setMode(m) {
  state.mode = m;
  $('mAdd').classList.toggle('on', m === 'add');
  $('mSub').classList.toggle('on', m === 'sub');
  draw();
}
export function setCursor() {
  cv.className = !state.img
    ? ''
    : state.spaceDown || state.pan
      ? 'pan'
      : activeLayer()
        ? 'brush'
        : editingFreckles()
          ? 'freckles'
          : '';
}
export function updButtons() {
  $('undo').disabled = state.busy || !state.undo.length;
  $('redo').disabled = state.busy || !state.redo.length;
  $('save').disabled = $('saveP').disabled = $('saveAs').disabled = !state.layers.hair || state.busy;
  $('saveC').disabled = !(state.layers.hair || state.face) || state.busy || !!state.colorErr || !!gl?.isContextLost();
}
$('size').oninput = e => setSize(slider2s(+e.target.value));
$('hard').oninput = e => setHard(+e.target.value);
$('opac').oninput = e => setOpac(e.target.value / 100);
$('mAdd').onclick = () => setMode('add');
$('mSub').onclick = () => setMode('sub');
export function selectPrecision(value) {
  state.precise = value;
  document.querySelectorAll('.seg button[data-p]').forEach(x => x.classList.toggle('sel', +x.dataset.p === value));
}
export function setErr(t) {
  $('err').textContent = t || '';
  $('err').title = t || '';
}
export function setBusy(b) {
  state.busy = b;
  $('spin').classList.toggle('on', b);
  updButtons();
  draw();
  if (!b) hooks.idle();
}
