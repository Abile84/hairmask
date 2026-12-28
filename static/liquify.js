import { state } from './state.js';
import { gl, newTexture, upload } from './gl.js';
import { brushScale, grow, penOpacity } from './ui.js';

/* ---------- Liquify ----------
   Forward displacement in photo pixels, sampled at the centres of a half-size grid. */
export let field = null,
  fieldDirty = null,
  fw = 0,
  fh = 0;
export let texField,
  floatField,
  fieldAllocated = false;
export function initField(patch) {
  fw = Math.ceil(state.W / 2);
  fh = Math.ceil(state.H / 2);
  field = state.fieldBox = fieldDirty = null;
  fieldAllocated = false;
  if (patch) restoreField(patch);
}
export function initFieldTexture() {
  floatField = !!(gl.getExtension('OES_texture_float') && gl.getExtension('OES_texture_float_linear'));
  texField = newTexture(gl.LINEAR);
  upload(6, texField, null);
  fieldAllocated = false;
  fieldDirty = state.fieldBox && { ...state.fieldBox };
}
function unionBox(a, b) {
  if (!a) return { ...b };
  grow(a, b.x0, b.y0, b.x1, b.y1);
  return a;
}
function copyRect(src, srcWidth, dst, x, y, w, h, write) {
  for (let j = 0; j < h; j++) {
    const a = 2 * ((y + j) * srcWidth + x),
      b = 2 * j * w;
    if (write) src.set(dst.subarray(b, b + 2 * w), a);
    else dst.set(src.subarray(a, a + 2 * w), b);
  }
}
export function fieldPatch(box) {
  const { x0, y0, x1, y1 } = box,
    w = x1 - x0,
    h = y1 - y0;
  const data = new Float32Array(2 * w * h);
  copyRect(field, fw, data, x0, y0, w, h, false);
  return { x0, y0, x1, y1, data };
}
export function restoreField(patch) {
  const { x0, y0, x1, y1, data } = patch;
  field ??= new Float32Array(2 * fw * fh);
  copyRect(field, fw, data, x0, y0, x1 - x0, y1 - y0, true);
  state.fieldBox = unionBox(state.fieldBox, { x0, y0, x1, y1 });
  fieldDirty = unionBox(fieldDirty, { x0, y0, x1, y1 });
}
export function bindField(pWarp) {
  gl.activeTexture(gl.TEXTURE6);
  gl.bindTexture(gl.TEXTURE_2D, texField);
  gl.uniform1i(pWarp.uField, 6);
  gl.uniform1i(pWarp.uFree, state.warpOn && state.fieldBox ? (floatField ? 1 : 2) : 0);
  if (!state.warpOn || !state.fieldBox) return;
  const b = state.fieldBox;
  gl.uniform4f(
    pWarp.uRegion,
    ((b.x0 - 1) * state.W) / fw,
    ((b.y0 - 1) * state.H) / fh,
    ((b.x1 + 1) * state.W) / fw,
    ((b.y1 + 1) * state.H) / fh,
  );
  if (!fieldDirty) return;
  const { x0, y0, x1, y1 } = fieldAllocated ? fieldDirty : { x0: 0, y0: 0, x1: fw, y1: fh };
  let data = fieldAllocated ? fieldPatch(fieldDirty).data : field;
  const fmt = floatField ? gl.LUMINANCE_ALPHA : gl.RGBA,
    type = floatField ? gl.FLOAT : gl.UNSIGNED_BYTE;
  if (!floatField) {
    // Two signed fixed-point components. Linear decoding commutes with bilinear filtering.
    const bytes = new Uint8Array(data.length * 2);
    for (let i = 0; i < data.length; i++) {
      const n = Math.max(0, Math.min(65535, Math.round(data[i] * 16) + 32768));
      bytes[i * 2] = n >> 8;
      bytes[i * 2 + 1] = n & 255;
    }
    data = bytes;
  }
  if (fieldAllocated) gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, fmt, type, data);
  else gl.texImage2D(gl.TEXTURE_2D, 0, fmt, fw, fh, 0, fmt, type, data);
  fieldAllocated = true;
  fieldDirty = null;
}
export function fieldAt([x, y]) {
  const u = Math.max(0, Math.min(fw - 1, (x * fw) / state.W - 0.5)),
    v = Math.max(0, Math.min(fh - 1, (y * fh) / state.H - 0.5));
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j;
  const at = (x, y, k) => field[2 * (Math.min(y, fh - 1) * fw + Math.min(x, fw - 1)) + k];
  const row = (y, k) => at(i, y, k) * (1 - a) + at(i + 1, y, k) * a;
  return [0, 1].map(k => row(j, k) * (1 - b) + row(j + 1, k) * b);
}
export function freeDab(st, x, y, p) {
  const dx = x - st.lastX,
    dy = y - st.lastY;
  st.lastX = x;
  st.lastY = y;
  const push = st.tool === 'push',
    restore = st.tool === 'restore';
  if (restore && !state.fieldBox) return;
  let strength = penOpacity() ? p : 1;
  if (!push) {
    // A pressure ramp at rest counts as one tap, regardless of the pen's sample rate.
    const spacing = Math.max(0.5, state.size * brushScale(p) * 0.08);
    const previous = Math.max(0, st.applied - Math.hypot(dx, dy) / spacing);
    st.applied = Math.max(previous, strength);
    strength = st.applied - previous;
  }
  if (!strength || (push && !dx && !dy)) return;
  const r = Math.max(2, (state.size * brushScale(p)) / 2);
  const [cx, cy] = st.source([x - dx / 2, y - dy / 2]);
  const edge = restore ? state.fieldBox : { x0: 0, y0: 0, x1: fw, y1: fh };
  const x0 = Math.max(edge.x0, Math.floor(((cx - r) * fw) / state.W)),
    x1 = Math.min(edge.x1, Math.ceil(((cx + r) * fw) / state.W));
  const y0 = Math.max(edge.y0, Math.floor(((cy - r) * fh) / state.H)),
    y1 = Math.min(edge.y1, Math.ceil(((cy + r) * fh) / state.H));
  if (x0 >= x1 || y0 >= y1) return;
  field ??= new Float32Array(2 * fw * fh);
  // Snapshot each touched tile only once, including on a looping stroke.
  for (let j = y0 & ~31; j < y1; j += 32)
    for (let i = x0 & ~31; i < x1; i += 32) {
      const key = j * fw + i;
      if (!st.tiles.has(key))
        st.tiles.set(key, fieldPatch({ x0: i, y0: j, x1: Math.min(fw, i + 32), y1: Math.min(fh, j + 32) }));
    }
  const core = (0.65 * state.hard) / 100,
    sign = st.tool === 'inflate' ? 1 : -1;
  const gain = strength * (push ? 0.26 : restore ? 0.15 : 0.075 * sign);
  if (!restore) st.changed = true;
  for (let j = y0; j < y1; j++)
    for (let i = x0; i < x1; i++) {
      const ex = ((i + 0.5) * state.W) / fw - cx,
        ey = ((j + 0.5) * state.H) / fh - cy;
      const d = Math.sqrt(ex * ex + ey * ey) / r;
      if (d >= 1) continue;
      // Keep a soft rim even at full hardness to avoid tearing the image.
      const t = Math.max(0, (d - core) / (1 - core)),
        w = gain * (1 - t * t * (3 - 2 * t)),
        n = 2 * (j * fw + i);
      if (restore) {
        if (!field[n] && !field[n + 1]) continue;
        // Fade towards the original. Drop what is too small to see, so the area gets there.
        for (const k of [n, n + 1]) {
          field[k] *= 1 - w;
          if (Math.abs(field[k]) < 0.03) field[k] = 0;
        }
        st.changed = true;
        continue;
      }
      field[n] += w * (push ? dx : ex);
      field[n + 1] += w * (push ? dy : ey);
    }
  state.fieldBox = unionBox(state.fieldBox, { x0, y0, x1, y1 });
  fieldDirty = unionBox(fieldDirty, { x0, y0, x1, y1 });
}
