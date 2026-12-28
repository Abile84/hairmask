import { activeLayer, cv, draw, editingFreckles, freeLayer, state } from './state.js';
import { readAlpha } from './masks.js';
import { pressure, setHard, setSize } from './ui.js';
import { cssSize, nearSplit, toImg, zoomAt } from './view.js';
import { editState } from './history.js';
import { warpFns } from './warp.js';
import { dragIris, hitIris, readIrisAlpha } from './iris.js';
import { placeMole } from './skin.js';
import { placeFreckle } from './makeup.js';
import { curMode, dab, endStroke, flush, strokeTo } from './stroke.js';
import { faceAt, selectFace } from './panels.js';

/* ---------- pointer on the photo ---------- */
cv.addEventListener('pointerdown', e => {
  if (!state.img || state.stroke) return;
  const [px, py, ix, iy] = toImg(e);
  if (e.button === 1 || state.spaceDown) {
    e.preventDefault();
    state.zoomAnim++;
    state.pan = { x: px, y: py, ox: state.ox, oy: state.oy };
    cv.setPointerCapture(e.pointerId);
    cv.className = 'pan';
    return;
  }
  if (e.button === 0 && nearSplit(px)) {
    state.splitDrag = true;
    cv.setPointerCapture(e.pointerId);
    return;
  }
  const ih = e.button === 0 && hitIris(px, py);
  if (ih) {
    const { inv } = warpFns(),
      G = state.irisGeom[ih.S];
    state.irisDrag = {
      before: editState(),
      S: ih.S,
      kind: ih.kind,
      m0: inv([ix, iy]),
      c0: [...G.c],
      pc0: [...G.pc],
      x: px,
      y: py,
      moved: false,
    };
    cv.setPointerCapture(e.pointerId);
    return;
  }
  if (editingFreckles() && (e.button === 0 || e.button === 2)) {
    placeFreckle(warpFns().inv([ix, iy]), e.button === 2);
    return;
  }
  const other = e.button === 0 ? faceAt(ix, iy) : -1;
  if (other >= 0 && other !== state.faceIndex) {
    selectFace(other);
    return;
  }
  const layer = activeLayer();
  if (!layer || (e.button !== 0 && e.button !== 2)) return;
  if (state.moleTool && layer === state.layers.skin) {
    placeMole(ix, iy, e.button === 2 || curMode(e.altKey) === 'sub');
    return;
  }
  if (layer === freeLayer) {
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    state.ptr = { x: px, y: py, alt: false };
    state.stroke = {
      layer,
      tool: state.freeTool,
      applied: 0,
      x: ix,
      y: iy,
      lastX: ix,
      lastY: iy,
      rem: 0,
      p: pressure(e),
      pen: e.pointerType === 'pen',
      id: e.pointerId,
      inv: p => p,
      source: warpFns().last.inv,
      box: state.fieldBox && { ...state.fieldBox },
      tiles: new Map(),
    };
    dab(ix, iy, state.stroke.p);
    draw();
    return;
  }
  if (!layer.A) {
    layer.A = new Uint8Array(state.W * state.H);
    if (layer.name === 'iris') readIrisAlpha();
    else readAlpha(layer, 0, 0, state.W, state.H);
  }
  const inv = layer.name === 'iris' ? warpFns().inv : p => p;
  const [x, y] = inv([ix, iy]);
  cv.setPointerCapture(e.pointerId);
  state.sctx.globalCompositeOperation = 'source-over';
  state.sctx.fillStyle = '#000';
  state.sctx.fillRect(0, 0, state.W, state.H);
  state.sctx.globalCompositeOperation = 'lighten';
  state.ptr = { x: px, y: py, alt: e.altKey };
  state.stroke = {
    layer,
    inv,
    x,
    y,
    rem: 0,
    p: pressure(e),
    pen: e.pointerType === 'pen',
    id: e.pointerId,
    mode: curMode(e.button === 2 || e.altKey),
    x0: 1e9,
    y0: 1e9,
    x1: -1e9,
    y1: -1e9,
    dirty: null,
  };
  dab(x, y, state.stroke.p);
  flush();
  draw();
});
cv.addEventListener('pointermove', e => {
  if (state.stroke && state.stroke.id !== e.pointerId) return;
  const [px, py, ix, iy] = toImg(e);
  state.ptr = { x: px, y: py, alt: e.altKey };
  if (state.pan) {
    state.ox = state.pan.ox + px - state.pan.x;
    state.oy = state.pan.oy + py - state.pan.y;
    draw();
    return;
  }
  if (state.splitDrag) {
    state.splitX = Math.max(0, Math.min(1, px / cssSize()[0]));
    draw();
    return;
  }
  if (state.irisDrag) {
    if (Math.hypot(px - state.irisDrag.x, py - state.irisDrag.y) > 3) state.irisDrag.moved = true;
    if (state.irisDrag.moved) dragIris(px, py, e.shiftKey);
    return;
  }
  if (state.view === 'face' || state.view === 'color') {
    const h = nearSplit(px) ? { kind: 'split' } : state.view === 'face' ? hitIris(px, py) : null;
    cv.style.cursor = !h
      ? ''
      : h.kind === 'split'
        ? 'ew-resize'
        : h.kind === 'move' || h.kind === 'pmove'
          ? 'move'
          : 'pointer';
    state.hoverFace = h ? -1 : faceAt(ix, iy);
    if (state.hoverFace >= 0 && state.hoverFace !== state.faceIndex) cv.style.cursor = 'pointer';
  }
  if (state.stroke) {
    const evs = e.getCoalescedEvents?.();
    for (const ev of evs && evs.length ? evs : [e]) {
      const [, , ix, iy] = toImg(ev);
      strokeTo(...state.stroke.inv([ix, iy]), pressure(ev));
    }
    flush();
  }
  draw();
});
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);
cv.addEventListener('pointerleave', () => {
  if (!state.stroke && !state.pan) {
    state.ptr = null;
    state.hoverFace = -1;
    draw();
  }
});
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    if (!state.img) return;
    const d = Math.sign(e.deltaY || e.deltaX);
    if (!d) return;
    if (e.shiftKey)
      setSize(d < 0 ? Math.max(state.size + 1, state.size * 1.1) : Math.min(state.size - 1, state.size / 1.1));
    else if (e.ctrlKey) setHard(state.hard - d * 5);
    else {
      const [px, py] = toImg(e);
      zoomAt(px, py, d < 0 ? 1.2 : 1 / 1.2);
    }
  },
  { passive: false },
);
