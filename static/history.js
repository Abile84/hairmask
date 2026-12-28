import { UNDO_BYTES, state, touch } from './state.js';
import { makeupSettings } from './settings.js';
import { updButtons } from './ui.js';
import { eachFace } from './faces.js';

/* ---------- recording edits ---------- */
export function irisValues() {
  if (!state.irisGeom) return null;
  const iris = {};
  for (const S of ['R', 'L']) {
    const { c, rx, ry, pc, prx, pry } = state.irisGeom[S];
    iris[S] = { c: [...c], rx, ry, pc: [...pc], prx, pry };
  }
  return iris;
}
export function editState() {
  const list = [];
  eachFace(i => {
    list[i] = {
      fv: { ...state.fv },
      mouth: { ...state.mouth },
      makeup: makeupSettings(state.makeup),
      iris: irisValues(),
    };
  });
  return { kind: 'state', face: state.faceIndex, faces: list, sk: { ...state.sk }, hair: hairState() };
}
export function undoCost(entry) {
  if (entry.kind === 'looks') return 4096 + 8192 * entry.looks.length;
  if (entry.kind === 'free') return entry.patches.reduce((n, p) => n + p.data.byteLength, 0);
  return entry.kind === 'mask' ? (entry.d.data ?? entry.d).byteLength : 4096 * entry.faces.length; // ImageData or alpha
}
export function pushUndo(entry) {
  for (const u of state.redo) state.undoBytes -= undoCost(u);
  state.redo = [];
  state.undo.push(entry);
  state.undoBytes += undoCost(entry);
  trimHistory();
  updButtons();
}
export function trimHistory() {
  // undo and redo share the limit: drop the entries farthest from now
  while (state.undoBytes > UNDO_BYTES && (state.undo.length > 1 || state.redo.length > 1))
    state.undoBytes -= undoCost((state.undo.length > 1 ? state.undo : state.redo).shift());
}
export function recordEdit(before) {
  if (!state.img || JSON.stringify(before) === JSON.stringify(editState())) return;
  pushUndo(before);
  touch();
}
export function bindSlider(el, set, initial = 0) {
  let start = null,
    clicks = [];
  el.onpointerdown = () => {
    start = editState();
  };
  el.oninput = () => {
    const before = start || editState();
    set(+el.value);
    if (start) touch();
    else recordEdit(before); // keyboard
  };
  const finish = () => {
    if (start) recordEdit(start);
    start = null;
  };
  el.onpointerup = () => {
    finish();
    el.blur();
  };
  el.onpointercancel = el.onlostpointercapture = finish;
  // A double click on the track may have already moved the thumb twice.
  el.addEventListener('mousedown', e => {
    if (e.detail === 1) clicks = [];
    if (start && e.detail <= 2) clicks.push(start);
  });
  el.ondblclick = () => {
    finish();
    const before = clicks[0] || editState();
    for (const entry of clicks.reverse()) {
      if (state.undo.at(-1) === entry) state.undoBytes -= undoCost(state.undo.pop());
    }
    clicks = [];
    el.value = initial;
    set(initial);
    recordEdit(before);
    updButtons();
  };
}

// All the settings of the Hair tab. Masks and painted highlights belong to the photo.
export function hairState() {
  return { ...state.roots, tips: { ...state.tips }, lights: { ...state.lights } };
}
export function bindSwatch(picker, field, apply, current) {
  let before = null;
  picker.oninput = () => {
    before ??= editState();
    apply(picker.value);
  };
  picker.onchange = () => {
    if (!before) {
      before = editState();
      apply(picker.value);
    }
    recordEdit(before);
    before = null;
    picker.blur();
  };
  field.onfocus = () => field.select();
  field.onchange = () => {
    const hex = field.value.trim().replace(/^#/, '');
    if (!/^[a-f0-9]{6}$/i.test(hex)) {
      field.value = current().toUpperCase();
      return;
    }
    const start = editState();
    apply('#' + hex);
    recordEdit(start);
  };
  field.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') field.value = current().toUpperCase();
    if (e.key === 'Enter' || e.key === 'Escape') field.blur();
  };
}
