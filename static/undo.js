import { $, draw, state, touch } from './state.js';
import { alphaCopy, alphaImage, maskChanged, readAlpha } from './masks.js';
import { selectPrecision, updButtons } from './ui.js';
import { editState, trimHistory, undoCost } from './history.js';
import { fieldPatch, initField, restoreField } from './liquify.js';
import { growIrisFix, paintIris } from './iris.js';
import { skinStats } from './skin.js';
import { endStroke } from './stroke.js';
import { applyState } from './panels.js';
import { buildLooks } from './looks.js';

/* ---------- undo and redo ---------- */
// What must be stored to come back here after applying u, over the same area.
function inverseOf(u) {
  if (u.kind === 'state') return editState();
  if (u.kind === 'looks') return { kind: 'looks', looks: state.looks };
  if (u.kind === 'free') {
    if (!state.fieldBox) return { kind: 'free', box: null, patches: [] };
    return {
      kind: 'free',
      box: { ...state.fieldBox },
      patches: (u.box ? u.patches : [state.fieldBox]).map(fieldPatch),
    };
  }
  const layer = state.layers[u.layer],
    { x, y, w, h } = u;
  const now = { kind: 'mask', layer: u.layer, x, y, w, h, modified: layer.modified };
  if (u.layer === 'iris') {
    growIrisFix(x, y, w, h);
    now.d = state.irisFix.ctx.getImageData(x - state.irisFix.x, y - state.irisFix.y, w, h);
  } else now.d = alphaCopy(layer, x, y, w, h);
  if (u.precision !== undefined) Object.assign(now, { precision: state.precise, time: state.tModel });
  return now;
}
function applyEdit(u) {
  if (u.kind === 'free') {
    if (!u.box) initField();
    else {
      for (const patch of u.patches) restoreField(patch);
      state.fieldBox = u.box;
    }
    touch();
    return;
  }
  if (u.kind === 'state') {
    applyState(u);
    return;
  }
  if (u.kind === 'looks') {
    state.looks = u.looks;
    touch();
    buildLooks();
    return;
  }
  const layer = state.layers[u.layer];
  if (u.precision !== undefined) {
    selectPrecision(u.precision);
    state.tModel = u.time;
    touch();
  }
  layer.modified = u.modified;
  if (u.layer === 'iris') {
    if (!u.modified) {
      state.irisFix = null;
      layer.A = null;
    } else state.irisFix.ctx.putImageData(u.d, u.x - state.irisFix.x, u.y - state.irisFix.y);
    paintIris();
  } else {
    layer.ctx.putImageData(alphaImage(u.d, u.w, u.h), u.x, u.y);
    readAlpha(layer, u.x, u.y, u.w, u.h);
    maskChanged(u.layer);
    skinStats();
  }
  touch(u.layer === 'hair');
}
function stepHistory(from, to) {
  if (state.busy) return;
  if (state.irisDrag || state.stroke) endStroke(); // a finished stroke is a new edit and empties redo
  const u = from.pop();
  if (!u) return;
  const back = inverseOf(u);
  state.undoBytes += undoCost(back) - undoCost(u);
  to.push(back);
  trimHistory();
  applyEdit(u);
  state.colorDirty = true;
  updButtons();
  draw();
}
export function doUndo() {
  stepHistory(state.undo, state.redo);
}
export function doRedo() {
  stepHistory(state.redo, state.undo);
}
$('undo').onclick = doUndo;
$('redo').onclick = doRedo;
