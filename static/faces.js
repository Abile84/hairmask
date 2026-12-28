import { inMakeup, state } from './state.js';
import { faceTextures, gl } from './gl.js';
import { MAKEUP_ZONES, emptyMouth, faceDefaults, makeupSettings } from './settings.js';

// On a turned head the far jaw projects inside the visible cheek.
// Enclose the projected mesh, then intersect with the actual skin and hair masks.
export function visibleOutline(points) {
  const ids = points
    .slice(0, 468)
    .map((_, i) => i)
    .sort((a, b) => points[a][0] - points[b][0] || points[a][1] - points[b][1]);
  function half(order) {
    const hull = [];
    for (const i of order) {
      const [x, y] = points[i];
      while (hull.length > 1) {
        const [ax, ay] = points[hull.at(-2)],
          [bx, by] = points[hull.at(-1)];
        if ((bx - ax) * (y - ay) > (by - ay) * (x - ax)) break;
        hull.pop();
      }
      hull.push(i);
    }
    hull.pop();
    return hull;
  }
  return half(ids).concat(half(ids.reverse()));
}
/* ---------- several faces ----------
   The editor works on one face at a time through fields of state such as face, fv and makeup.
   switchFace swaps them with the entry of another face. faces[0], the largest, also sets the
   direction of the hair and is the only face in projects saved before faces were selectable. */
export const MAX_FACES = 10; // same limit as segment.py
export function newFace(points) {
  return {
    face: points,
    fv: faceDefaults(),
    irisData: null,
    irisGeom: null,
    irisAng: 0,
    mouth: emptyMouth(),
    mouthBox: null,
    makeup: makeupSettings(),
    makeupPoints: null,
    makeupBox: null,
    detailTiles: null,
    contours: null,
    guardCache: null,
    texGuard: null,
    texMouth: null,
    texMakeup: null,
  };
}
const FACE_FIELDS = Object.keys(newFace(null));
export function faceEntry() {
  return Object.fromEntries(FACE_FIELDS.map(k => [k, state[k]]));
}
export function switchFace(i) {
  if (i === state.faceIndex) return;
  state.faces[state.faceIndex] = faceEntry();
  state.faceIndex = i;
  for (const k of FACE_FIELDS) state[k] = state.faces[i][k];
  if (gl && !state.texMouth) faceTextures();
}
export function eachFace(run) {
  const selected = state.faceIndex;
  try {
    for (let i = 0; i < state.faces.length; i++) {
      switchFace(i);
      run(i);
    }
  } finally {
    switchFace(selected);
  }
}
export function clearFaces() {
  state.faces.forEach((f, i) => {
    if (gl && i !== state.faceIndex) for (const t of [f.texGuard, f.texMouth, f.texMakeup]) gl.deleteTexture(t);
  });
  state.faces = [{}];
  state.faceIndex = 0;
  state.hoverFace = -1;
}

const faceOutlines = new WeakMap();
export function faceOutline(points) {
  let ring = faceOutlines.get(points);
  if (!ring) {
    ring = visibleOutline(points).map(i => points[i]);
    faceOutlines.set(points, ring);
  }
  return ring;
}
export function faceBounds(points) {
  const ring = faceOutline(points),
    xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
export function pointsOf(i) {
  return i === state.faceIndex ? state.face : state.faces[i].face;
}
// Each pixel takes the makeup and iris colour of the face it is closest to, relative to its size.
export function faceCircle(i) {
  const [x0, y0, x1, y1] = faceBounds(pointsOf(i)),
    r = Math.max(1, Math.hypot(x1 - x0, y1 - y0) / 2);
  return [(x0 + x1) / 2, (y0 + y1) / 2, 1 / (r * r), 0];
}
export function hasFaceColour() {
  let found = !!state.sk.circles || (inMakeup() && state.makeupShow);
  eachFace(() => {
    found ||= !!(
      state.mouth.amount ||
      state.mouth.gloss ||
      state.mouth.teeth ||
      state.fv.irisAmt ||
      (state.makeup.total && MAKEUP_ZONES.some(([key]) => state.makeup[key].amount))
    );
  });
  return found;
}
