import { draw, freeLayer, state, touch } from './state.js';
import { alphaCopy, maskChanged, readAlpha } from './masks.js';
import { brushScale, grow, penOpacity, setCursor, updButtons } from './ui.js';
import { pushUndo, recordEdit } from './history.js';
import { freeDab } from './liquify.js';
import { commitIrisStroke, resetIrisGeom } from './iris.js';
import { skinStats } from './skin.js';

/* ---------- brush ----------
   Dabs go into a grayscale stroke buffer with 'lighten' (max), not on top of each other:
   stacked semi-transparent dabs would add up to a hard edge whatever the hardness. */
let stamp = null,
  stampKey = '';
const shade = document.createElement('canvas').getContext('2d', { alpha: false });
function getStamp() {
  const key = state.size + '|' + state.hard;
  if (key === stampKey) return stamp;
  const d = Math.ceil(state.size) + 2,
    c = document.createElement('canvas');
  c.width = c.height = d;
  const g = c.getContext('2d'),
    r = state.size / 2,
    cx = d / 2;
  g.fillStyle = '#000';
  g.fillRect(0, 0, d, d);
  if (state.hard >= 100 || r < 1.5) {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(cx, cx, r, 0, 7);
    g.fill();
  } else {
    const h = state.hard / 100,
      gr = g.createRadialGradient(cx, cx, 0, cx, cx, r),
      v = a => {
        const n = Math.round(255 * a);
        return `rgb(${n},${n},${n})`;
      };
    gr.addColorStop(0, '#fff');
    if (h > 0) gr.addColorStop(h, '#fff');
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      gr.addColorStop(h + (1 - h) * t, v(1 - t * t * (3 - 2 * t)));
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, d, d);
  }
  stamp = c;
  stampKey = key;
  return c;
}
export function dab(x, y, p) {
  if (state.stroke.layer === freeLayer) return freeDab(state.stroke, x, y, p);
  const opacity = penOpacity() ? Math.round(255 * p) : 255;
  if (!opacity) return;
  const st = getStamp(),
    d = st.width * brushScale(p),
    o = d / 2;
  if (opacity === 255) state.sctx.drawImage(st, x - o, y - o, d, d);
  else {
    // Lighten needs opaque gray. Applying alpha directly would build up on repeated passes.
    const n = Math.ceil(d);
    if (shade.canvas.width < n || shade.canvas.height < n) shade.canvas.width = shade.canvas.height = st.width;
    shade.drawImage(st, 0, 0, n, n);
    shade.globalAlpha = 1 - opacity / 255;
    shade.fillRect(0, 0, n, n);
    shade.globalAlpha = 1;
    state.sctx.drawImage(shade.canvas, 0, 0, n, n, x - o, y - o, d, d);
  }
  grow(state.stroke, x - o, y - o, x + o, y + o);
  if (!state.stroke.dirty) state.stroke.dirty = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  grow(state.stroke.dirty, x - o, y - o, x + o, y + o);
}
// mask = stroke-start mask combined with the stroke coverage, over the area touched since the last flush
export function flush() {
  const b = state.stroke && state.stroke.dirty;
  if (!b) return;
  state.stroke.dirty = null;
  const x0 = Math.max(0, Math.floor(b.x0)),
    y0 = Math.max(0, Math.floor(b.y0));
  const x1 = Math.min(state.W, Math.ceil(b.x1)),
    y1 = Math.min(state.H, Math.ceil(b.y1));
  if (x1 <= x0 || y1 <= y0) return;
  const { layer } = state.stroke;
  const w = x1 - x0,
    h = y1 - y0,
    sd = state.sctx.getImageData(x0, y0, w, h).data,
    out = layer.ctx.createImageData(w, h),
    o = out.data;
  const add = state.stroke.mode === 'add';
  for (let j = 0, p = 0; j < h; j++) {
    for (let i = 0, bi = (y0 + j) * state.W + x0; i < w; i++, bi++, p += 4) {
      const sv = sd[p],
        bv = layer.A[bi];
      o[p] = o[p + 1] = o[p + 2] = 255;
      o[p + 3] = add ? bv + (((sv * (255 - bv) + 127) / 255) | 0) : ((bv * (255 - sv) + 127) / 255) | 0;
    }
  }
  layer.ctx.putImageData(out, x0, y0);
  maskChanged(layer.name);
}
export function strokeTo(x, y, p) {
  const st = state.stroke,
    dx = x - st.x,
    dy = y - st.y,
    dist = Math.hypot(dx, dy);
  const step = v => Math.max(0.5, state.size * brushScale(v) * 0.08);
  let t = -st.rem,
    sp = step(st.p);
  while (dist > 0 && t + sp <= dist) {
    t += sp;
    const f = t / dist,
      v = st.p + (p - st.p) * f;
    dab(st.x + dx * f, st.y + dy * f, v);
    sp = step(v);
  }
  // A stationary pen can change pressure without travelling a full step.
  if (p !== st.p && t < dist) {
    dab(x, y, p);
    t = dist;
  }
  st.rem = dist - t;
  st.x = x;
  st.y = y;
  st.p = p;
}
export function curMode(inv) {
  return inv ? (state.mode === 'add' ? 'sub' : 'add') : state.mode;
}
export function endStroke(e) {
  if (e && state.stroke && state.stroke.id !== e.pointerId) return;
  if (state.pan) {
    state.pan = null;
    setCursor();
  }
  state.splitDrag = false;
  if (state.irisDrag && !state.irisDrag.moved && (state.irisDrag.kind === 'move' || state.irisDrag.kind === 'pmove')) {
    // two clicks (no drag) at the same spot inside an iris: back to the automatic iris
    const now = performance.now(),
      lc = state.lastCentre,
      d = state.irisDrag;
    state.lastCentre = { S: d.S, t: now, x: d.x, y: d.y };
    if (lc && lc.S === d.S && now - lc.t < 400 && Math.hypot(lc.x - d.x, lc.y - d.y) < 6) {
      state.lastCentre = null;
      resetIrisGeom(d.S);
      touch();
      draw();
    }
  } else if (state.irisDrag) state.lastCentre = null;
  if (state.irisDrag) recordEdit(state.irisDrag.before);
  state.irisDrag = null;
  if (!state.stroke) return;
  flush();
  const b = state.stroke;
  state.stroke = null;
  if (b.layer === freeLayer) {
    if (b.tool === 'push' && (b.x !== b.lastX || b.y !== b.lastY)) {
      freeDab(b, b.x, b.y, b.p);
    }
    if (b.changed) {
      pushUndo({ kind: 'free', box: b.box, patches: [...b.tiles.values()] });
      touch();
    }
    draw();
    return;
  }
  const x0 = Math.max(0, Math.floor(b.x0)),
    y0 = Math.max(0, Math.floor(b.y0));
  const x1 = Math.min(state.W, Math.ceil(b.x1)),
    y1 = Math.min(state.H, Math.ceil(b.y1));
  if (x1 > x0 && y1 > y0) {
    const { layer } = b,
      w = x1 - x0,
      h = y1 - y0;
    let d;
    if (layer.name === 'iris') d = commitIrisStroke(x0, y0, w, h, b.mode);
    else {
      d = alphaCopy(layer, x0, y0, w, h);
      readAlpha(layer, x0, y0, w, h);
      skinStats();
    }
    pushUndo({ kind: 'mask', layer: layer.name, x: x0, y: y0, w, h, d, modified: layer.modified });
    layer.modified = true;
    touch(layer.name === 'hair');
  }
  updButtons();
  draw();
}
