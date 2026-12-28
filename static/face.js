import { hsv } from './color.js';
import { $, draw, state, touch } from './state.js';
import { FACE_DEF, SIDED, defaultIrisHue, resetFace } from './settings.js';
import { bindSlider, editState, pushUndo, recordEdit } from './history.js';
import { fieldPatch, initField } from './liquify.js';
import { resetIrisGeom, toggleIrisHandles } from './iris.js';
import { endStroke } from './stroke.js';

/* ---------- Face panel ---------- */
/* random face: slight changes of the liquify sliders (iris colour and ellipses untouched).
   Click: new face from zero; Shift: varies the current one. Sided controls share a base value
   plus a small natural asymmetry. */
const RAND_SIGMA = 8,
  RAND_MAX = 20,
  RAND_P = 0.6,
  RAND_ASYM = 0.25;
function gauss() {
  let u = 0;
  while (!u) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}
export function randomFace(add) {
  if (!state.face) return;
  const before = editState();
  const r = () => (Math.random() < RAND_P ? gauss() * RAND_SIGMA : 0);
  const lim = v => Math.round(Math.max(-RAND_MAX, Math.min(RAND_MAX, v)));
  for (const g of Object.values(FACE_DEF))
    for (const [k, , lo] of g.ctl) {
      if (lo !== undefined) continue;
      if (SIDED.has(k)) {
        const b = r();
        for (const S of ['L', 'R'])
          state.fv[k + S] = lim((add ? state.fv[k + S] : 0) + b + (b ? gauss() * RAND_ASYM * RAND_SIGMA : 0));
      } else state.fv[k] = lim((add ? state.fv[k] : 0) + r());
    }
  recordEdit(before);
  buildFacePanel();
  state.colorDirty = true;
  draw();
}
let fSide = 'both';
function sideKeys(k) {
  return !SIDED.has(k) ? [k] : fSide === 'both' ? [k + 'L', k + 'R'] : [k + (fSide === 'left' ? 'R' : 'L')];
}
const freeTools = {
  push: ['Push (P)', 'M3 12h18m-7-7 7 7-7 7'],
  inflate: ['Bloat (G)', 'M4 10V4h6M4 4l6 6m10 4v6h-6m6 0-6-6M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6'],
  deflate: ['Pucker (S)', 'M4 4l6 6m-6 0h6V4m10 16-6-6m6 0h-6v6M20 4l-6 6m6 0h-6V4M4 20l6-6m-6 0h6v6'],
  restore: ['Restore (U)', 'M3 8q3-6 6 0t6 0 6 0M3 17h18'],
};
export function selectFree(tool) {
  if (state.stroke) endStroke();
  state.freeTool = tool;
  state.fTab = 'free';
  buildFacePanel();
  state.colorDirty = true;
  draw();
}
export function toggleProtection() {
  if (state.stroke || state.irisDrag || state.fTab === 'free') return;
  const before = editState();
  state.fv.protect = !state.fv.protect;
  recordEdit(before);
  buildFacePanel();
  state.colorDirty = true;
  draw();
}
function toggleRoundIris() {
  if (state.stroke || state.irisDrag) return;
  const before = editState();
  state.fv.roundIris = !state.fv.roundIris;
  recordEdit(before);
  buildFacePanel();
  state.colorDirty = true;
  draw();
}
export function buildFacePanel() {
  const p = $('fpanel'),
    g = FACE_DEF[state.fTab];
  let h =
    '<div class="frow"><span class="seg">' +
    Object.entries(FACE_DEF)
      .map(([k, t]) => `<button data-tab="${k}" class="${k === state.fTab ? 'sel' : ''}">${t.label}</button>`)
      .join('') +
    '</span><span style="display:flex;gap:3px">' +
    (state.fTab === 'free'
      ? ''
      : `<button class="ic${state.fv.protect ? ' on' : ''}" id="fProtect" title="Protect nearby features (D)"><svg viewBox="0 0 24 24"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M8 12l3 3 5-6"/></svg></button>`) +
    `<button class="ic" id="fRand" title="Random face (R) · Shift to vary current face"${state.face ? '' : ' disabled'}><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="3"/></svg></button>` +
    '<button class="ic" id="fReset" title="Reset all"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H8"/><path d="M8 1v6h6" transform="translate(-2 0)"/></svg></button></span></div>';
  if (state.fTab === 'free')
    h +=
      '<div style="display:flex;gap:6px">' +
      Object.entries(freeTools)
        .map(
          ([k, [title, path]]) =>
            `<button class="ic${state.freeTool === k ? ' on' : ''}" data-free="${k}" title="${title}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></button>`,
        )
        .join('') +
      '</div>';
  if (state.fTab === 'iris')
    h += `<div class="frow"><button class="ic${state.irisHandlesOn ? ' on' : ''}" id="fHandles" title="Iris handles / brush (H)"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>`;
  if (g.ctl.some(([k]) => SIDED.has(k)))
    h +=
      '<div class="frow"><span class="seg">' +
      [
        ['both', 'Both'],
        ['left', 'Left'],
        ['right', 'Right'],
      ]
        .map(([k, t]) => `<button data-side="${k}" class="${k === fSide ? 'sel' : ''}">${t}</button>`)
        .join('') +
      `</span>${state.fTab === 'eyes' ? `<button class="ic${state.fv.roundIris ? ' on' : ''}" id="fRound" title="Keep irises round" aria-pressed="${state.fv.roundIris}"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="4.5"/></svg></button>` : ''}</div>`;
  for (const [k, t, lo, hi] of g.ctl) {
    h += `<label class="fctl" title="Double-click to reset">${t}<input type="range" data-k="${k}" min="${lo ?? -100}" max="${hi ?? 100}"${k === 'irisHue' ? ' id="ihue"' : ''}><span class="val"></span></label>`;
  }
  if (state.faceErr) h += '<div class="ferr"></div>';
  else if (!state.face) h += '<div class="ferr"><span class="mini"></span></div>';
  p.innerHTML = h;
  if (state.faceErr) p.querySelector('.ferr').textContent = state.faceErr;
  $('fProtect')?.setAttribute('aria-pressed', String(state.fv.protect));
  p.querySelectorAll('[data-free]').forEach(b => (b.onclick = () => selectFree(b.dataset.free)));
  p.querySelectorAll('[data-tab]').forEach(
    b =>
      (b.onclick = () => {
        state.fTab = b.dataset.tab;
        buildFacePanel();
        state.colorDirty = true;
        draw();
      }),
  );
  p.querySelectorAll('[data-side]').forEach(
    b =>
      (b.onclick = () => {
        fSide = b.dataset.side;
        buildFacePanel();
      }),
  );
  if ($('fHandles')) $('fHandles').onclick = toggleIrisHandles;
  if ($('fProtect')) $('fProtect').onclick = toggleProtection;
  if ($('fRound')) $('fRound').onclick = toggleRoundIris;
  $('fRand').onclick = e => {
    randomFace(e.shiftKey);
    $('fRand')?.blur();
  };
  $('fReset').title = state.fTab === 'free' ? 'Reset liquify' : 'Reset face and iris adjustments';
  $('fReset').onclick = () => {
    if (state.fTab === 'free') {
      if (!state.fieldBox) return;
      pushUndo({ kind: 'free', box: state.fieldBox, patches: [fieldPatch(state.fieldBox)] });
      initField();
      state.colorDirty = true;
      touch();
      draw();
      return;
    }
    const before = editState();
    resetFace();
    if (state.irisGeom) resetIrisGeom();
    recordEdit(before);
    buildFacePanel();
    state.colorDirty = true;
    draw();
  };
  p.querySelectorAll('input[data-k]').forEach(el => {
    const k = el.dataset.k,
      sv = el.nextElementSibling,
      unit = k === 'irisHue' ? '°' : k === 'irisAmt' ? '%' : '';
    el.value = state.fv[sideKeys(k)[0]];
    sv.textContent = el.value + unit;
    bindSlider(
      el,
      v => {
        for (const key of sideKeys(k)) state.fv[key] = v;
        sv.textContent = v + unit;
        state.colorDirty = true;
        draw();
        if (k === 'irisHue') tintHue();
      },
      k === 'irisHue' ? defaultIrisHue : 0,
    );
  });
  syncFreeControls();
  tintHue();
}
export function syncFreeControls() {
  const free = state.view === 'face' && state.fTab === 'free';
  $('penOpacity').title = free ? 'Pressure controls strength' : 'Pressure controls opacity';
  $('mAdd').disabled = $('mSub').disabled = free;
}
function tintHue() {
  const e = $('ihue');
  if (!e) return;
  const [r, g, b] = hsv(state.fv.irisHue, 0.9).map(c => Math.round(c * 255));
  e.style.setProperty('--c', `rgb(${r},${g},${b})`);
}
