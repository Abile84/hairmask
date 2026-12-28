import { state } from './state.js';
import { BROWS, EYE, FACE_DEF, FACE_GAIN, LIPS, NOSE, SIDED } from './settings.js';
import { eachFace } from './faces.js';
import { field, fieldAt } from './liquify.js';

/* ---------- face warps ---------- */
export const NW = 64;

export const ROUND_END = '2.2'; // end of the blend around the iris, in iris radii
// RGBA = eyelids, brows, nose, lips. Compute once per landmark set in photo
// coordinates so the protection follows head tilt, perspective and face size.
export const GUARD_SIZE = 256;
function faceGuard(P, d) {
  if (state.guardCache?.points === P) return state.guardCache;
  const groups = [[EYE.R.ring, EYE.L.ring], BROWS, [NOSE], [LIPS]];
  const points = groups.flat(2).map(i => P[i]);
  const xs = points.map(p => p[0]),
    ys = points.map(p => p[1]);
  const x = Math.min(...xs) - 0.4 * d,
    y = Math.min(...ys) - 0.4 * d;
  const span = Math.max(Math.max(...xs) - x, Math.max(...ys) - y) + 0.4 * d;
  const n = GUARD_SIZE,
    data = new Uint8Array(n * n * 4);
  // Distance outside each contour, in units of the iris separation.
  const distances = groups.map(rings => {
    const out = new Float32Array(n * n).fill(1);
    for (const ring of rings) {
      const poly = ring.map(i => [((P[i][0] - x) * n) / span, ((P[i][1] - y) * n) / span]);
      const edges = poly.map(([ax, ay], i) => {
        const [bx, by] = poly[(i + 1) % poly.length],
          dx = bx - ax,
          dy = by - ay;
        return { ax, ay, by, dx, dy, inv: 1 / (dx * dx + dy * dy || 1) };
      });
      const pad = (0.37 * d * n) / span,
        xx = poly.map(p => p[0]),
        yy = poly.map(p => p[1]);
      const left = Math.max(0, Math.floor(Math.min(...xx) - pad)),
        right = Math.min(n, Math.max(...xx) + pad);
      const top = Math.max(0, Math.floor(Math.min(...yy) - pad)),
        bottom = Math.min(n, Math.max(...yy) + pad);
      for (let j = top; j < bottom; j++)
        for (let i = left; i < right; i++) {
          let inside = false,
            best = Infinity;
          for (const e of edges) {
            const a = i + 0.5 - e.ax,
              b = j + 0.5 - e.ay;
            if (e.ay > j + 0.5 !== e.by > j + 0.5 && a < (b * e.dx) / e.dy) inside = !inside;
            const t = Math.max(0, Math.min(1, (a * e.dx + b * e.dy) * e.inv));
            best = Math.min(best, (a - t * e.dx) ** 2 + (b - t * e.dy) ** 2);
          }
          const k = j * n + i;
          out[k] = inside ? 0 : Math.min(out[k], (Math.sqrt(best) * span) / (n * d));
        }
    }
    return out;
  });
  const reach = [0.32, 0.29, 0.26, 0.35];
  for (let k = 0; k < n * n; k++)
    for (let c = 0; c < 4; c++) {
      const own = distances[c][k];
      if (own >= reach[c]) continue;
      let other = 1;
      for (let b = 0; b < 4; b++) if (b !== c) other = Math.min(other, distances[b][k]);
      // Keep a narrow fixed rim on adjacent features. Blend across the gap
      // rather than clipping the warp at the edge of the selected feature.
      const gap = Math.min(0.22, Math.max(0.04, own + other - 0.04));
      const t = Math.max(0, Math.min(1, (reach[c] - own) / (reach[c] - 0.035), (other - 0.02) / gap));
      data[4 * k + c] = Math.round(255 * t * t * (3 - 2 * t));
    }
  return (state.guardCache = { points: P, x, y, span, data, pending: true });
}
function guardWeights(g, q) {
  const n = GUARD_SIZE,
    coord = a => Math.max(0, Math.min(n - 1, (a * n) / g.span - 0.5));
  const x = coord(q[0] - g.x),
    y = coord(q[1] - g.y),
    i = Math.floor(x),
    j = Math.floor(y);
  const at = (u, v, c) => g.data[4 * (Math.min(v, n - 1) * n + Math.min(u, n - 1)) + c];
  const row = (v, c) => at(i, v, c) * (1 - x + i) + at(i + 1, v, c) * (x - i);
  const w = [0, 1, 2, 3].map(c => (row(j, c) * (1 - y + j) + row(j + 1, c) * (y - j)) / 255);
  return [1, ...w, 1 - Math.max(...w)];
}
function warpPrims() {
  const P = state.face,
    pt = i => P[i],
    mid = (...ix) => {
      let x = 0,
        y = 0;
      for (const i of ix) {
        x += P[i][0];
        y += P[i][1];
      }
      return [x / ix.length, y / ix.length];
    };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const eR = pt(468),
    eL = pt(473),
    d = dist(eR, eL),
    u = [(eL[0] - eR[0]) / d, (eL[1] - eR[1]) / d],
    v = [-u[1], u[0]];
  const C = [],
    A = [],
    T = [];
  let group = 0;
  let bx0 = 1e9,
    by0 = 1e9,
    bx1 = -1e9,
    by1 = -1e9;
  const add = (c, r, m, t) => {
    if (C.length / 4 >= NW) return;
    C.push(c[0], c[1], 1 / (r * r), state.fv.protect ? group : group > 5 ? -group : 0);
    A.push(m[0], m[1], m[2], m[3]);
    T.push(t[0], t[1]);
    bx0 = Math.min(bx0, c[0] - r);
    by0 = Math.min(by0, c[1] - r);
    bx1 = Math.max(bx1, c[0] + r);
    by1 = Math.max(by1, c[1] + r);
  };
  // local frame helpers: scale (su, sv) along u/v, rotation, translation (du, dv) in units of d
  const scale = (c, r, su, sv) => {
    if (su === 1 && sv === 1) return;
    const a = su - 1,
      b = sv - 1;
    add(
      c,
      r,
      [
        a * u[0] * u[0] + b * v[0] * v[0],
        a * u[0] * u[1] + b * v[0] * v[1],
        a * u[1] * u[0] + b * v[1] * v[0],
        a * u[1] * u[1] + b * v[1] * v[1],
      ],
      [0, 0],
    );
  };
  const rot = (c, r, th) => {
    if (!th) return;
    const cs = Math.cos(th) - 1,
      sn = Math.sin(th);
    add(c, r, [cs, -sn, sn, cs], [0, 0]);
  };
  const move = (c, r, du, dv) => {
    if (!du && !dv) return;
    add(c, r, [0, 0, 0, 0], [(du * u[0] + dv * v[0]) * d, (du * u[1] + dv * v[1]) * d]);
  };
  // Several extreme adjustments can fold the narrow transition to a fixed
  // neighbour. Limit their combined magnitude per feature, never across sides.
  const limit = (controls, side = '') =>
    state.fv.protect
      ? Math.max(
          100,
          Math.hypot(
            ...controls.map(([k]) =>
              !SIDED.has(k)
                ? state.fv[k] || 0
                : side
                  ? state.fv[k + side] || 0
                  : Math.max(Math.abs(state.fv[k + 'L'] || 0), Math.abs(state.fv[k + 'R'] || 0)),
            ),
          ),
        )
      : 100;
  let range = 100;
  const x = (k, b = k) => ((state.fv[k] || 0) / range) * FACE_GAIN[b];
  for (const [S, s] of [
    ['R', -1],
    ['L', 1],
  ]) {
    const E = EYE[S],
      ec = mid(...E.c, E.up, E.lo),
      ew = dist(pt(E.c[0]), pt(E.c[1])),
      k = n => x(n + S, n);
    group = 1;
    range = limit(
      FACE_DEF.eyes.ctl.filter(([key]) => key.startsWith('eye')),
      S,
    );
    scale(ec, 1.5 * ew, 1 + k('eyeSize'), 1 + k('eyeSize'));
    if (state.fv.roundIris) group = s < 0 ? 6 : 7;
    scale(ec, 1.4 * ew, 1, 1 + k('eyeOpen'));
    scale(ec, 1.5 * ew, 1 + k('eyeWidth'), 1);
    group = 1;
    move(pt(E.c[1]), 0.44 * ew, 0, -k('eyeInner'));
    move(pt(E.c[0]), 0.48 * ew, 0, -k('eyeOuter'));
    rot(ec, 1.4 * ew, -s * k('eyeTilt'));
    move(ec, 1.8 * ew, 0, -k('eyeY'));
    move(ec, 1.8 * ew, s * k('eyeDist'), 0);
    group = 2;
    range = limit(
      FACE_DEF.eyes.ctl.filter(([key]) => key.startsWith('brow')),
      S,
    );
    const bc = mid(...E.brow),
      bw = dist(pt(E.brow[0]), pt(E.brow[4]));
    move(bc, 1.1 * bw, 0, -k('browY'));
    move(pt(E.brow[0]), 0.6 * bw, 0, -k('browTilt'));
    group = 1;
    range = 100;
    const ir = P[E.iris],
      rr = dist(ir, P[E.iris + 1]);
    scale(ir, 2.2 * rr, 1 + x('irisSize'), 1 + x('irisSize'));
  }
  // nose
  group = 3;
  range = limit(FACE_DEF.nose.ctl);
  const nw = dist(pt(129), pt(358)),
    nb = mid(129, 358),
    nc = mid(6, 2),
    nl = dist(pt(6), pt(2));
  scale(nc, 1.2 * nl, 1 + x('noseSize'), 1 + x('noseSize'));
  scale(nb, 1.1 * nw, 1 + x('noseWidth'), 1);
  move(nc, 1.1 * nl, 0, -x('noseY'));
  move(mid(1, 2), 0.8 * nw, 0, x('noseLen'));
  scale(pt(1), 0.55 * nw, 1 + x('noseTip'), 1 + x('noseTip'));
  scale(mid(6, 197), 0.45 * d, 1 + x('noseBridge'), 1);
  for (const [S, i] of [
    ['R', 98],
    ['L', 327],
  ]) {
    range = limit(FACE_DEF.nose.ctl, S);
    const v = x('nostril' + S, 'nostril');
    scale(pt(i), 0.35 * nw, 1 + v, 1 + v);
  }
  // mouth (smile: corners up, and out by 0.3 of that)
  group = 4;
  const mw = dist(pt(61), pt(291)),
    mc = mid(13, 14);
  for (const [S, s, i] of [
    ['R', -1, 61],
    ['L', 1, 291],
  ]) {
    range = limit(FACE_DEF.mouth.ctl, S);
    const v = x('smile' + S, 'smile');
    move(pt(i), 0.5 * mw, 0.3 * s * v, -v);
  }
  range = limit(FACE_DEF.mouth.ctl);
  scale(mc, 1.0 * mw, 1 + x('mouthSize'), 1 + x('mouthSize'));
  scale(mc, 1.0 * mw, 1 + x('mouthWidth'), 1);
  scale(mc, 0.9 * mw, 1, 1 + x('mouthH'));
  move(pt(0), 0.45 * mw, 0, -x('lipUp'));
  move(pt(17), 0.45 * mw, 0, x('lipLow'));
  move(mc, 1.0 * mw, 0, -x('mouthY'));
  move(pt(164), 0.3 * d, 0, x('philtrum'));
  // structure
  group = 5;
  range = 100;
  for (const [S, s, side, jaw, cb, ck] of [
    ['R', -1, 132, 172, 116, 205],
    ['L', 1, 361, 397, 345, 425],
  ]) {
    const k = n => x(n + S, n);
    move(pt(s < 0 ? 127 : 356), 0.66 * d, s * k('temples'), 0);
    move(pt(side), 0.85 * d, s * k('faceWidth'), 0);
    move(pt(jaw), 0.6 * d, s * k('jaw'), 0);
    move(pt(cb), 0.55 * d, s * k('cheekbone'), 0);
    move(pt(cb), 0.55 * d, 0, -k('cheekY'));
    scale(pt(ck), 0.5 * d, 1 + k('cheeks'), 1 + k('cheeks'));
  }
  move(pt(152), 0.75 * d, 0, x('chinY'));
  scale(pt(152), 0.6 * d, 1 + x('chinW'), 1);
  move(pt(10), 0.9 * d, 0, -x('forehead'));
  const fc = mid(10, 152, 234, 454),
    fsz = dist(pt(10), pt(152));
  group = 0; // whole-face scaling intentionally moves every feature
  scale(fc, 1.1 * fsz, 1 + x('faceSize') + x('faceScaleX'), 1 + x('faceSize') + x('faceHeight'));
  const n = C.length / 4;
  const pad = 0.15 * d,
    guard = n && state.fv.protect ? faceGuard(P, d) : null;
  // Move and scale each iris as its centre would, keeping its proportions and area.
  const round = [],
    roundMove = [];
  for (const [S, id] of [
    ['R', 6],
    ['L', 7],
  ]) {
    const c = pt(EYE[S].iris),
      weight = guard ? guardWeights(guard, c)[1] : 1;
    let a = 1,
      b = 0,
      e = 0,
      f = 1,
      dx = 0,
      dy = 0;
    for (let i = 0; i < n; i++)
      if (Math.abs(C[4 * i + 3]) === id) {
        const x = c[0] - C[4 * i],
          y = c[1] - C[4 * i + 1],
          w = weight * Math.max(0, 1 - (x * x + y * y) * C[4 * i + 2]) ** 2;
        a += w * A[4 * i];
        b += w * A[4 * i + 1];
        e += w * A[4 * i + 2];
        f += w * A[4 * i + 3];
        dx += w * (A[4 * i] * x + A[4 * i + 1] * y);
        dy += w * (A[4 * i + 2] * x + A[4 * i + 3] * y);
      }
    round.push(c[0], c[1], 1 / Math.max(1, dist(c, pt(EYE[S].iris + 1))), Math.sqrt(a * f - b * e) - 1);
    roundMove.push(dx, dy, 0, 0);
  }
  return {
    n,
    guard,
    texture: state.texGuard,
    round: new Float32Array(round),
    roundMove: new Float32Array(roundMove),
    C: new Float32Array(C),
    A: new Float32Array(A),
    T: new Float32Array(T),
    box: new Float32Array([bx0 - pad, by0 - pad, bx1 + pad, by1 + pad]),
  };
}
// One warp for each adjusted face, in a fixed order. The last also applies Liquify.
export function warpPasses() {
  if (!state.warpOn || !state.face) return [null];
  const list = [];
  eachFace(i => {
    list[i] = warpPrims();
  });
  return [...list.slice(1).filter(w => w.n), list[0]];
}
export const ssf = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/* handles: drawn and grabbed on the liquified image, so map with the same warp */
export function warpFns() {
  const passes = warpPasses(),
    free = state.warpOn && (state.fieldBox || state.fTab === 'free');
  const steps = passes.map((w, i) => warpStep(w, free && i === passes.length - 1));
  return {
    fwd: p => steps.reduce((q, step) => step.fwd(q), p),
    inv: p => steps.reduceRight((q, step) => step.inv(q), p),
    last: steps.at(-1),
  }; // Liquify offsets are stored between the other warps and the last one
}
function warpStep(w, free) {
  if (!free && !w?.n) return { fwd: p => p, inv: p => p };
  const disp = q => {
    let [dx, dy] = free && field ? fieldAt(q) : [0, 0];
    const weights = w?.guard && guardWeights(w.guard, q),
      stretch = [
        [0, 0],
        [0, 0],
      ];
    for (let i = 0; i < (w?.n || 0); i++) {
      const ex = q[0] - w.C[4 * i],
        ey = q[1] - w.C[4 * i + 1],
        t = (ex * ex + ey * ey) * w.C[4 * i + 2];
      if (t < 1) {
        const g = w.C[4 * i + 3],
          f = (1 - t) * (1 - t) * (weights ? weights[g > 5 ? 1 : g] : 1),
          mx = f * (w.A[4 * i] * ex + w.A[4 * i + 1] * ey + w.T[2 * i]),
          my = f * (w.A[4 * i + 2] * ex + w.A[4 * i + 3] * ey + w.T[2 * i + 1]);
        if (Math.abs(g) > 5) {
          const m = stretch[Math.abs(g) - 6];
          m[0] += mx;
          m[1] += my;
        } else {
          dx += mx;
          dy += my;
        }
      }
    }
    if (w?.n)
      stretch.forEach((m, i) => {
        const [cx, cy, inv, scale] = w.round.subarray(4 * i, 4 * i + 4),
          ex = q[0] - cx,
          ey = q[1] - cy,
          t = ssf(1, +ROUND_END, Math.hypot(ex, ey) * inv);
        dx += m[0] * t + (1 - t) * (w.roundMove[4 * i] + scale * ex);
        dy += m[1] * t + (1 - t) * (w.roundMove[4 * i + 1] + scale * ey);
      });
    return [dx, dy];
  };
  return {
    fwd: p => {
      const d = disp(p);
      return [p[0] + d[0], p[1] + d[1]];
    },
    inv: p => {
      let q = p;
      for (let k = 0; k < 8; k++) {
        const d = disp(q);
        q = free ? [0.2 * q[0] + 0.8 * (p[0] - d[0]), 0.2 * q[1] + 0.8 * (p[1] - d[1])] : [p[0] - d[0], p[1] - d[1]];
      }
      return q;
    },
  };
}
