import { $, activeLayer, ctx, draw, editingFreckles, freeLayer, inMakeup, state, touch } from './state.js';
import { setCursor, setErr } from './ui.js';
import { animateView, cssSize, fitFace } from './view.js';
import { eachFace, faceCircle, faceOutline, pointsOf, switchFace } from './faces.js';
import { irisValues } from './history.js';
import { warpFns } from './warp.js';
import { paintIris, setIrisGeom } from './iris.js';
import { buildColorPanels, toggleMoles } from './skin.js';
import { syncMakeup } from './makeup.js';
import { endStroke } from './stroke.js';
import { restoreHair } from './hairpanel.js';
import { buildFacePanel, syncFreeControls } from './face.js';

/* ---------- changing view, face or adjustments ---------- */
function canPickFace() {
  return (
    state.img &&
    state.faces.length > 1 &&
    !state.busy &&
    !state.showOrig &&
    !activeLayer() &&
    !editingFreckles() &&
    (state.view === 'face' || inMakeup() || (state.view === 'color' && state.cTab === 'mouth'))
  );
}
export function faceAt(ix, iy) {
  if (!canPickFace()) return -1;
  const [x, y] = warpFns().inv([ix, iy]);
  let found = -1,
    best = Infinity;
  for (let i = 0; i < state.faces.length; i++) {
    const ring = faceOutline(pointsOf(i));
    let inside = false;
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [ax, ay] = ring[a],
        [bx, by] = ring[b];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    if (!inside) continue;
    const [cx, cy, scale] = faceCircle(i),
      d = ((x - cx) ** 2 + (y - cy) ** 2) * scale;
    if (d < best) {
      best = d;
      found = i;
    }
  }
  return found;
}
export function selectFace(i) {
  if (state.stroke || state.irisDrag) endStroke();
  switchFace(i);
  state.hoverFace = -1;
  buildFacePanel();
  buildColorPanels();
  syncMakeup();
  if (state.view === 'face') fitFace();
  state.colorDirty = true;
  draw();
}
export function drawFaceOutlines() {
  if (state.hoverFace < 0 || state.hoverFace === state.faceIndex || !canPickFace()) return;
  const { fwd } = warpFns();
  for (const [i, colour] of [
    [state.faceIndex, '#8ab4f8'],
    [state.hoverFace, '#fff'],
  ]) {
    ctx.beginPath();
    for (const p of faceOutline(pointsOf(i))) {
      const [x, y] = fwd(p);
      ctx.lineTo(state.ox + x * state.s, state.oy + y * state.s);
    }
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#000a';
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
}
// Takes ownership of the state. Faces it does not know keep their adjustments.
export function applyState(saved) {
  state.sk = saved.sk;
  restoreHair(saved.hair);
  let moved = false;
  eachFace(i => {
    const f = saved.faces[i];
    if (!f) return;
    ({ fv: state.fv, mouth: state.mouth, makeup: state.makeup } = f);
    if (!f.iris || !state.irisGeom || JSON.stringify(f.iris) === JSON.stringify(irisValues())) return;
    setIrisGeom(f.iris);
    moved = true;
  });
  if (moved) paintIris();
  if (saved.face < state.faces.length) switchFace(saved.face); // show where the change is
  syncMakeup();
  buildFacePanel();
  buildColorPanels();
  touch();
}
export function setView(v) {
  const wasFace = state.view === 'face';
  if (state.moleTool && v !== 'color') toggleMoles();
  if (state.stroke?.layer === freeLayer) endStroke();
  state.view = v;
  for (const [id, n] of [
    ['vOver', 'over'],
    ['vMask', 'mask'],
    ['vColor', 'color'],
    ['vFace', 'face'],
  ])
    $(id).classList.toggle('sel', v === n);
  $('cpanel').classList.toggle('on', v === 'color');
  if (v === 'color' && state.cTab === 'skin' && state.skinErr) setErr(state.skinErr);
  $('fpanel').classList.toggle('on', v === 'face');
  syncFreeControls();
  if (v === 'face' && !wasFace) {
    state.preFaceView = { s: state.s, ox: state.ox, oy: state.oy };
    if (state.faces.length < 2) fitFace();
  } // entering: remember the view, frame a single face
  else if (v !== 'face' && wasFace && state.img) {
    // leaving: back to it (whole image if the photo was opened in this view)
    let p = state.preFaceView;
    state.preFaceView = null;
    if (!p) {
      const [cw, ch] = cssSize(),
        ns = Math.min(cw / state.W, ch / state.H) * 0.96;
      p = { s: ns, ox: (cw - state.W * ns) / 2, oy: (ch - state.H * ns) / 2 };
    }
    animateView(p.s, p.ox, p.oy);
  }
  state.warpOn = v === 'face' || inMakeup();
  state.colorDirty = true;
  setCursor();
  if ((v === 'color' || v === 'face') && state.colorErr) setErr(state.colorErr);
  else if (inMakeup()) setErr(state.faceErr || state.skinErr);
  else if ((v === 'face' || (v === 'color' && state.cTab === 'mouth')) && state.faceErr) setErr(state.faceErr);
  draw();
}
$('vOver').onclick = () => setView('over');
$('vMask').onclick = () => setView('mask');
$('vColor').onclick = () => setView('color');
$('vFace').onclick = () => setView('face');
