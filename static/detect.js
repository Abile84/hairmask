import { draw, inMakeup, state } from './state.js';
import { BROWS, EYE, LIPS, makeupSettings, readFaceValues } from './settings.js';
import { makeLayer } from './masks.js';
import { setErr, updButtons } from './ui.js';
import { fitFace } from './view.js';
import { clearFaces, eachFace, newFace } from './faces.js';
import { measureEyes, paintIris, setIrisGeom } from './iris.js';
import { buildMouth, skinStats } from './skin.js';
import { buildFacePanel } from './face.js';

/* ---------- requests to the models ---------- */
export async function modelRequest(url, options) {
  let r;
  try {
    r = await fetch(url, options);
  } catch {
    throw new Error('Cannot reach HairMask. Restart HairMask.bat.');
  }
  if (!r.ok) {
    const message = await r.text();
    throw new Error(
      !message || (r.status >= 500 && message.trimStart().startsWith('<'))
        ? 'Processing failed. Check the HairMask console.'
        : message,
    );
  }
  return r;
}
export async function runFace() {
  const f = state.file;
  clearFaces();
  state.face = null;
  delete state.layers.iris;
  state.irisGeom = null;
  state.irisData = null;
  state.faceErr = '';
  state.irisTexDirty = state.colorDirty = true;
  buildFacePanel();
  try {
    const r = await modelRequest('/face', { method: 'POST', body: f, signal: state.photoRequests.signal });
    if (f !== state.file) return;
    const j = await r.json();
    if (f !== state.file) return;
    if (j.w !== state.W || j.h !== state.H) throw new Error('Face landmarks do not match the image.');
    useFaces(j.faces.map(points => ({ points })));
  } catch (e) {
    if (f === state.file) state.faceErr = e.message || 'Error';
  }
  if (f === state.file) {
    buildFacePanel();
    buildSkin();
    if ((inMakeup() || state.view === 'face' || (state.view === 'color' && state.cTab === 'mouth')) && state.faceErr)
      setErr(state.faceErr);
    if (state.view === 'face' && state.face && state.faces.length < 2) fitFace();
    draw();
    updButtons();
  }
}
export async function runSkin() {
  const f = state.file;
  state.skinBm = null;
  delete state.layers.skin;
  state.skinErr = '';
  state.skinTexDirty = state.colorDirty = true;
  try {
    const r = await modelRequest('/skin', { method: 'POST', body: f, signal: state.photoRequests.signal });
    if (f !== state.file) return;
    const bm = await createImageBitmap(await r.blob());
    if (f !== state.file) return;
    if (bm.width !== state.W || bm.height !== state.H) throw new Error('The skin mask does not match the image.');
    state.skinBm = bm;
    buildSkin();
  } catch (e) {
    if (f === state.file) {
      state.skinErr = e.message || 'Error';
      if (inMakeup() || (state.view === 'color' && state.cTab === 'skin')) setErr(state.skinErr);
    }
  }
}
function buildSkin() {
  if (!state.skinBm || (!state.face && !state.faceErr)) return;
  const c = document.createElement('canvas');
  c.width = state.W;
  c.height = state.H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(state.skinBm, 0, 0);
  const d = g.getImageData(0, 0, state.W, state.H),
    p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    p[i + 3] = p[i];
    p[i] = p[i + 1] = p[i + 2] = 255;
  }
  g.putImageData(d, 0, 0);
  if (state.face) {
    // eyes, brows, lips are not skin
    eachFace(() => {
      const iod = Math.hypot(state.face[473][0] - state.face[468][0], state.face[473][1] - state.face[468][1]);
      const polys = [EYE.R.ring, EYE.L.ring, ...BROWS, LIPS];
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.filter = `blur(${Math.max(1, 0.025 * iod)}px)`;
      g.fillStyle = g.strokeStyle = '#000';
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, 0.05 * iod);
      for (const P of polys) {
        g.beginPath();
        P.forEach((i, j) =>
          j ? g.lineTo(state.face[i][0], state.face[i][1]) : g.moveTo(state.face[i][0], state.face[i][1]),
        );
        g.closePath();
        g.fill();
        g.stroke();
      }
      g.restore();
    });
  }
  makeLayer('skin', c);
  state.skinBm = null;
  skinStats();
  state.skinTexDirty = state.colorDirty = true;
  draw();
}
// list: points of each face, with the values stored in a project if any. The first keeps the current adjustments.
export function useFaces(list) {
  clearFaces();
  state.face = list[0].points;
  state.faceErr = '';
  for (const { points, values, mouth, makeup } of list.slice(1)) {
    const f = newFace(points);
    if (values) f.fv = readFaceValues(values);
    if (mouth) f.mouth = { ...f.mouth, ...mouth };
    if (makeup) f.makeup = makeupSettings(makeup);
    state.faces.push(f);
  }
  const c = document.createElement('canvas');
  c.width = state.W;
  c.height = state.H;
  makeLayer('iris', c).modified = !!state.irisFix;
  eachFace(i => {
    measureEyes();
    setIrisGeom(list[i].iris);
    buildMouth();
  });
  paintIris();
  state.bandsDirty = state.colorDirty = true;
  buildFacePanel();
  buildSkin();
  updButtons();
  draw();
}
export function useFace(points, iris) {
  useFaces([{ points, iris }]);
}
