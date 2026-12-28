import { $, ctx, cv, draw, state, touch } from './state.js';
import { EYE } from './settings.js';
import { readAlpha } from './masks.js';
import { ssf, warpFns } from './warp.js';

/* ---------- irises ---------- */
/* The landmark iris circle is only a start: it is often 10-20% too large and a little off
   centre, which on small irises spills the color onto the white of the eye. Measure the real
   limbus on the photo: along rays to the left and right (top and bottom are usually under the
   eyelids) take the strongest dark -> bright step, then use the median radius and the
   left/right asymmetry to correct centre. */
function measureIris(c, r0, ux) {
  const R = Math.ceil(r0 * 2),
    x0 = Math.max(0, Math.floor(c[0] - R)),
    y0 = Math.max(0, Math.floor(c[1] - R));
  const w = Math.min(state.W, Math.ceil(c[0] + R)) - x0,
    h = Math.min(state.H, Math.ceil(c[1] + R)) - y0;
  if (w < 4 || h < 4) return { c, r: r0 * 0.9 };
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const g = t.getContext('2d', { willReadFrequently: true });
  g.drawImage(state.img, x0, y0, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data,
    L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  const at = (x, y) => {
    x -= x0;
    y -= y0;
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return NaN;
    const ix = x | 0,
      iy = y | 0,
      fx = x - ix,
      fy = y - iy,
      i = iy * w + ix;
    return (L[i] * (1 - fx) + L[i + 1] * fx) * (1 - fy) + (L[i + w] * (1 - fx) + L[i + w + 1] * fx) * fy;
  };
  const step = Math.max(0.2, r0 / 60),
    win = Math.max(1, 0.12 * r0);
  const radii = { l: [], r: [] };
  for (const [side, base] of [
    ['r', 0],
    ['l', Math.PI],
  ]) {
    for (let a = -50; a <= 50; a += 5) {
      const th = base + (a * Math.PI) / 180 + ux,
        dx = Math.cos(th),
        dy = Math.sin(th);
      let best = 0,
        br = 0;
      for (let rr = 0.6 * r0; rr <= 1.35 * r0; rr += step) {
        let inn = 0,
          out = 0,
          n = 0;
        for (let k = 0; k <= win; k += step) {
          inn += at(c[0] + dx * (rr - k), c[1] + dy * (rr - k));
          out += at(c[0] + dx * (rr + k), c[1] + dy * (rr + k));
          n++;
        }
        const e = (out - inn) / n;
        if (e > best) {
          best = e;
          br = rr;
        }
      }
      if (best > 12) radii[side].push(br); // a real iris -> sclera step, not noise
    }
  }
  const med = a => {
    const s = [...a].sort((x, y) => x - y);
    return s[s.length >> 1];
  };
  const all = [...radii.l, ...radii.r];
  if (all.length < 5) return { c, r: r0 * 0.9 };
  let r = Math.min(1.2 * r0, Math.max(0.65 * r0, med(all)));
  let cc = c;
  if (radii.l.length >= 3 && radii.r.length >= 3) {
    const sh = Math.max(-0.25 * r0, Math.min(0.25 * r0, (med(radii.r) - med(radii.l)) / 2));
    cc = [c[0] + Math.cos(ux) * sh, c[1] + Math.sin(ux) * sh];
    r = Math.min(1.2 * r0, Math.max(0.65 * r0, (med(radii.r) + med(radii.l)) / 2));
  }
  return { c: cc, r };
}
/* Iris geometry per eye: ellipse (centre c, radii rx along the eye axis, ry across it) and
   pupil ratio pr; measured automatically, then editable with handles on the canvas.
   The pixels and the eyelid opening are read once per eye (irisData); the mask is repainted
   from the geometry: inside the ellipse and the eyelids; near the rim the pixels clearly
   brighter than the iris (white of the eye) are left out; the pupil ellipse is left out. */
function readEye(E, c, r) {
  const R = Math.ceil(r * 2.6) + 2,
    x0 = Math.max(0, Math.floor(c[0] - R)),
    y0 = Math.max(0, Math.floor(c[1] - R));
  const w = Math.min(state.W, Math.ceil(c[0] + R)) - x0,
    h = Math.min(state.H, Math.ceil(c[1] + R)) - y0;
  if (w < 2 || h < 2) return null;
  const t = document.createElement('canvas');
  t.width = w;
  t.height = h;
  const tg = t.getContext('2d', { willReadFrequently: true });
  tg.drawImage(state.img, x0, y0, w, h, 0, 0, w, h);
  const px = tg.getImageData(0, 0, w, h).data;
  tg.clearRect(0, 0, w, h);
  tg.fillStyle = tg.strokeStyle = '#fff';
  tg.beginPath();
  E.ring.forEach((i, j) => {
    const x = state.face[i][0] - x0,
      y = state.face[i][1] - y0;
    j ? tg.lineTo(x, y) : tg.moveTo(x, y);
  });
  tg.closePath();
  tg.fill();
  tg.lineJoin = 'round';
  tg.lineWidth = Math.max(1.5, 0.4 * r);
  tg.stroke(); // landmark lids sit a bit inside
  const ld = tg.getImageData(0, 0, w, h).data,
    n = w * h,
    L = new Float32Array(n),
    lid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = 0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2];
    lid[i] = ld[4 * i + 3] / 255;
  }
  return { x0, y0, w, h, L, lid };
}
const quant = (a, f) => {
  if (!a.length) return NaN;
  a.sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(a.length * f))];
};
function eyeDist(D, c, rx, ry, angle = state.irisAng) {
  // normalized elliptical distance of every pixel of the eye region
  const { x0, y0, w, h } = D,
    n = w * h,
    out = new Float32Array(n),
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  for (let i = 0; i < n; i++) {
    const x = (i % w) + x0 + 0.5 - c[0],
      y = ((i / w) | 0) + y0 + 0.5 - c[1];
    out[i] = Math.hypot((x * cs + y * sn) / rx, (-x * sn + y * cs) / ry);
  }
  return out;
}
function autoPupil(D, G, d) {
  // where luminance climbs halfway from the darkest to the iris level
  const iris = [],
    dark = [];
  for (let i = 0; i < d.length; i++) {
    if (D.lid[i] < 0.5) continue;
    if (d[i] > 0.45 && d[i] < 0.8) iris.push(D.L[i]);
    else if (d[i] < 0.2) dark.push(D.L[i]);
  }
  const li = quant(iris, 0.5),
    lp = quant(dark, 0.3);
  // In very dark eyes the pupil boundary is often indistinguishable.
  // Start with an editable central disc so black sensor noise isn't dyed.
  if (!(li - lp > 25)) return li < 50 ? 0.39 : 0;
  const thr = lp + 0.5 * (li - lp),
    rs = [],
    r = Math.min(G.rx, G.ry);
  for (let a = 0; a < 360; a += 15) {
    const dx = Math.cos((a * Math.PI) / 180),
      dy = Math.sin((a * Math.PI) / 180);
    for (let rr = 0; rr < 0.75 * r; rr += 0.25) {
      const X = Math.round(G.c[0] + dx * rr) - D.x0,
        Y = Math.round(G.c[1] + dy * rr) - D.y0;
      if (X < 0 || Y < 0 || X >= D.w || Y >= D.h) break;
      if (D.L[Y * D.w + X] > thr) {
        rs.push(rr);
        break;
      }
    }
  }
  return rs.length > 8 ? quant(rs, 0.5) / r : 0;
}
// Store the two brush weights in red and green, independently of the ellipses.
// Only the rectangle containing actual strokes is kept and saved.
export function irisPatch(x, y, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (state.irisFix) ctx.drawImage(state.irisFix.c, state.irisFix.x - x, state.irisFix.y - y);
  return { x, y, c, ctx };
}
export function growIrisFix(x, y, w, h) {
  const left = Math.min(x, state.irisFix?.x ?? x),
    top = Math.min(y, state.irisFix?.y ?? y);
  const right = Math.max(x + w, state.irisFix ? state.irisFix.x + state.irisFix.c.width : 0);
  const bottom = Math.max(y + h, state.irisFix ? state.irisFix.y + state.irisFix.c.height : 0);
  if (
    !state.irisFix ||
    left !== state.irisFix.x ||
    top !== state.irisFix.y ||
    right - left !== state.irisFix.c.width ||
    bottom - top !== state.irisFix.c.height
  )
    state.irisFix = irisPatch(left, top, right - left, bottom - top);
}
export function commitIrisStroke(x, y, w, h, mode) {
  growIrisFix(x, y, w, h);
  const { x: left, y: top, ctx: g } = state.irisFix,
    before = g.getImageData(x - left, y - top, w, h);
  const next = g.createImageData(w, h),
    coverage = state.sctx.getImageData(x, y, w, h).data;
  for (let i = 0; i < coverage.length; i += 4) {
    const v = coverage[i],
      keep = (255 - v) / 255;
    next.data[i] = before.data[i] * keep + (mode === 'add' ? v : 0);
    next.data[i + 1] = before.data[i + 1] * keep + (mode === 'sub' ? v : 0);
    next.data[i + 3] = 255;
  }
  g.putImageData(next, x - left, y - top);
  paintIris();
  return before;
}
function applyIrisFix(g) {
  const { x, y, c, ctx } = state.irisFix;
  const weights = ctx.getImageData(0, 0, c.width, c.height).data;
  const im = g.getImageData(x, y, c.width, c.height),
    p = im.data;
  for (let i = 0; i < p.length; i += 4) {
    const add = weights[i],
      sub = weights[i + 1];
    if (!add && !sub) continue;
    p[i] = p[i + 1] = p[i + 2] = 255;
    p[i + 3] = add + (p[i + 3] * (255 - add - sub)) / 255;
  }
  g.putImageData(im, x, y);
}
// Eyes of all the faces: they share the layer.
function allEyes() {
  return state.faces.flatMap((f, i) => {
    const {
      irisData: data,
      irisGeom: geom,
      irisAng: angle,
    } = i === state.faceIndex ? { irisData: state.irisData, irisGeom: state.irisGeom, irisAng: state.irisAng } : f;
    return data ? ['R', 'L'].filter(S => data[S]).map(S => ({ D: data[S], G: geom[S], angle })) : [];
  });
}
export function paintIris() {
  const g = state.layers.iris.ctx;
  g.clearRect(0, 0, state.W, state.H);
  for (const { D, G, angle } of allEyes()) {
    const d = eyeDist(D, G.c, G.rx, G.ry, angle),
      n = d.length,
      iris = [],
      scl = [];
    const hasP = G.prx >= 1 && G.pry >= 1,
      dp = hasP ? eyeDist(D, G.pc, G.prx, G.pry, angle) : null;
    for (let i = 0; i < n; i++) {
      if (D.lid[i] < 0.5) continue;
      if (d[i] > 0.45 && d[i] < 0.8 && !(dp && dp[i] < 1.2)) iris.push(D.L[i]);
      else if (d[i] > 1.15 && d[i] < 2) scl.push(D.L[i]);
    }
    const li = quant(iris, 0.5),
      ls = quant(scl, 0.75),
      useScl = ls - li > 15,
      lo = li + 0.45 * (ls - li),
      hi = li + 0.8 * (ls - li);
    const e = Math.max(1, 0.1 * Math.min(G.rx, G.ry)) / Math.min(G.rx, G.ry);
    const ep = hasP ? Math.max(0.7, 0.12 * Math.min(G.prx, G.pry)) / Math.min(G.prx, G.pry) : 0;
    const im = g.createImageData(D.w, D.h),
      o = im.data;
    for (let i = 0; i < n; i++) {
      const di = d[i];
      if (di > 1 + e) continue;
      let m = D.lid[i] * (1 - ssf(1 - e, 1 + 0.5 * e, di));
      if (useScl && di > 0.82) m *= 1 - ssf(lo, hi, D.L[i]) * ssf(0.82, 0.95, di);
      // Protect even dim catchlights relative to this eye's median brightness.
      if (Number.isFinite(li)) {
        const delta = Math.max(14, Math.min(50, 0.45 * li));
        m *= 1 - ssf(li + delta, li + 2.3 * delta, D.L[i]);
      }
      m *= 1 - 0.42 * ssf(0.78, 1, di);
      if (hasP) m *= ssf(1 - ep, 1 + ep, dp[i]);
      o[4 * i] = o[4 * i + 1] = o[4 * i + 2] = 255;
      o[4 * i + 3] = Math.round(m * 255);
    }
    const t = document.createElement('canvas');
    t.width = D.w;
    t.height = D.h;
    t.getContext('2d').putImageData(im, 0, 0);
    g.drawImage(t, D.x0, D.y0); // drawImage, not putImageData: the two eye regions may overlap
  }
  if (state.irisFix) applyIrisFix(g);
  // Only the two eye regions and the correction patch can contain nonzero alpha.
  if (state.layers.iris.A) readIrisAlpha();
  state.irisTexDirty = state.colorDirty = true;
}
export function readIrisAlpha() {
  for (const { D } of allEyes()) readAlpha(state.layers.iris, D.x0, D.y0, D.w, D.h);
  if (state.irisFix)
    readAlpha(state.layers.iris, state.irisFix.x, state.irisFix.y, state.irisFix.c.width, state.irisFix.c.height);
}
export function measureEyes() {
  state.irisAng = Math.atan2(state.face[473][1] - state.face[468][1], state.face[473][0] - state.face[468][0]);
  state.irisData = {};
  state.irisGeom = {};
  for (const [S, E] of Object.entries(EYE)) {
    const c0 = state.face[E.iris];
    let r0 = 0;
    for (let i = 1; i <= 4; i++) r0 += Math.hypot(state.face[E.iris + i][0] - c0[0], state.face[E.iris + i][1] - c0[1]);
    r0 /= 4;
    const { c, r } = measureIris(c0, r0, state.irisAng);
    const D = readEye(E, c, r);
    state.irisData[S] = D;
    const pr = D ? autoPupil(D, { c, rx: r, ry: r }, eyeDist(D, c, r, r)) : 0;
    const G = { c, rx: r, ry: r, pc: [...c], prx: pr * r, pry: pr * r };
    state.irisGeom[S] = { ...G, auto: { ...G, c: [...c], pc: [...c] } };
  }
}
export function setIrisGeom(iris) {
  if (iris)
    for (const S of ['R', 'L'])
      if (iris[S]) {
        const g = iris[S];
        Object.assign(state.irisGeom[S], { c: [...g.c], rx: g.rx, ry: g.ry, pc: [...g.pc], prx: g.prx, pry: g.pry });
      }
}
export function resetIrisGeom(S) {
  for (const k of S ? [S] : ['R', 'L']) {
    const a = state.irisGeom[k].auto;
    Object.assign(state.irisGeom[k], { c: [...a.c], rx: a.rx, ry: a.ry, pc: [...a.pc], prx: a.prx, pry: a.pry });
  }
  paintIris();
}
/* Iris: blue handles on its rim set width/height, dragging inside the ring moves it (and the pupil).
   Pupil: white handles on its rim, dragging inside it moves only the pupil. */
function irisHandles() {
  // [{S,kind,p}] in original image coordinates
  const out = [],
    cs = Math.cos(state.irisAng),
    sn = Math.sin(state.irisAng),
    U = [cs, sn],
    V = [-sn, cs];
  for (const S of ['R', 'L']) {
    const G = state.irisGeom[S],
      at = (c, a, b) => [c[0] + U[0] * a + V[0] * b, c[1] + U[1] * a + V[1] * b];
    for (const sg of [1, -1])
      out.push({ S, kind: 'u', p: at(G.c, sg * G.rx, 0) }, { S, kind: 'v', p: at(G.c, 0, sg * G.ry) });
    for (const sg of [1, -1])
      out.push({ S, kind: 'pu', p: at(G.pc, sg * G.prx, 0) }, { S, kind: 'pv', p: at(G.pc, 0, sg * G.pry) });
  }
  return out;
}
function ellD(p, c, rx, ry) {
  const cs = Math.cos(state.irisAng),
    sn = Math.sin(state.irisAng),
    x = p[0] - c[0],
    y = p[1] - c[1];
  return Math.hypot((x * cs + y * sn) / Math.max(rx, 1e-3), (-x * sn + y * cs) / Math.max(ry, 1e-3));
}
export function showIrisEdit() {
  return (
    state.view === 'face' &&
    state.fTab === 'iris' &&
    state.irisHandlesOn &&
    state.irisGeom &&
    !state.busy &&
    !state.showOrig
  );
}
export function toggleIrisHandles() {
  state.irisHandlesOn = !state.irisHandlesOn;
  const b = $('fHandles');
  if (b) b.classList.toggle('on', state.irisHandlesOn);
  cv.style.cursor = '';
  state.colorDirty = true;
  draw();
}
export function drawIrisEdit() {
  const { fwd } = warpFns(),
    cs = Math.cos(state.irisAng),
    sn = Math.sin(state.irisAng),
    sc = p => {
      const q = fwd(p);
      return [state.ox + q[0] * state.s, state.oy + q[1] * state.s];
    };
  ctx.save();
  for (const S of ['R', 'L']) {
    const G = state.irisGeom[S];
    for (const [c, rx, ry, dash] of [
      [G.c, G.rx, G.ry, []],
      [G.pc, G.prx, G.pry, [4, 3]],
    ]) {
      if (rx < 1 || ry < 1) continue;
      ctx.beginPath();
      for (let a = 0; a <= 64; a++) {
        const t = (a / 64) * 2 * Math.PI,
          x = Math.cos(t) * rx,
          y = Math.sin(t) * ry;
        const p = sc([c[0] + x * cs - y * sn, c[1] + x * sn + y * cs]);
        a ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
      }
      ctx.setLineDash(dash);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000a';
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  for (const h of irisHandles()) {
    const [x, y] = sc(h.p),
      pupil = h.kind[0] === 'p';
    ctx.beginPath();
    if (pupil) ctx.rect(x - 3.5, y - 3.5, 7, 7);
    else ctx.arc(x, y, 4, 0, 7);
    ctx.fillStyle = pupil ? '#fff' : '#8ab4f8';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#000';
    ctx.stroke();
  }
  ctx.restore();
}
export function hitIris(px, py) {
  // rim handles first, then inside the pupil, then inside the iris
  if (!showIrisEdit()) return null;
  const { fwd, inv } = warpFns();
  let best = null,
    bd = 10;
  for (const h of irisHandles()) {
    const q = fwd(h.p),
      d = Math.hypot(state.ox + q[0] * state.s - px, state.oy + q[1] * state.s - py);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  if (best) return best;
  const m = inv([(px - state.ox) / state.s, (py - state.oy) / state.s]);
  for (const S of ['R', 'L']) {
    const G = state.irisGeom[S];
    if (G.prx * state.s >= 3 && G.pry * state.s >= 3 && ellD(m, G.pc, G.prx, G.pry) < 1) return { S, kind: 'pmove' };
  }
  for (const S of ['R', 'L']) {
    const G = state.irisGeom[S];
    if (ellD(m, G.c, G.rx, G.ry) < 1) return { S, kind: 'move' };
  }
  return null;
}
export function dragIris(px, py, shift) {
  const { inv } = warpFns(),
    m = inv([(px - state.ox) / state.s, (py - state.oy) / state.s]),
    G = state.irisGeom[state.irisDrag.S],
    k = state.irisDrag.kind;
  const cs = Math.cos(state.irisAng),
    sn = Math.sin(state.irisAng);
  const proj = c => {
    const dx = m[0] - c[0],
      dy = m[1] - c[1];
    return [Math.abs(dx * cs + dy * sn), Math.abs(-dx * sn + dy * cs)];
  };
  const dx = m[0] - state.irisDrag.m0[0],
    dy = m[1] - state.irisDrag.m0[1];
  if (k === 'move') {
    G.c = [state.irisDrag.c0[0] + dx, state.irisDrag.c0[1] + dy];
    G.pc = [state.irisDrag.pc0[0] + dx, state.irisDrag.pc0[1] + dy];
  } else if (k === 'pmove') G.pc = [state.irisDrag.pc0[0] + dx, state.irisDrag.pc0[1] + dy];
  else if (k === 'u') {
    const r = Math.max(2, proj(G.c)[0]);
    if (shift) G.ry *= r / G.rx;
    G.rx = r;
  } else if (k === 'v') {
    const r = Math.max(2, proj(G.c)[1]);
    if (shift) G.rx *= r / G.ry;
    G.ry = r;
  } else if (k === 'pu') {
    const r = proj(G.pc)[0];
    if (shift && G.prx > 0) G.pry *= r / G.prx;
    G.prx = r;
  } else if (k === 'pv') {
    const r = proj(G.pc)[1];
    if (shift && G.pry > 0) G.prx *= r / G.pry;
    G.pry = r;
  }
  touch();
  paintIris();
  draw();
}
