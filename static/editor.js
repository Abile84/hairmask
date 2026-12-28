import { $, draw, inMakeup, state } from './state.js';
import { setCursor, setErr, setHard, setMode, setOpac, setSize, updButtons } from './ui.js';
import { fit, toggleSplit, zoomCenter, zoomTo } from './view.js';
import { toggleIrisHandles } from './iris.js';
import { buildColorPanels, setCTab, toggleSkinShow } from './skin.js';
import { initMakeupControls } from './makeup.js';
import { buildFacePanel, randomFace, selectFree, toggleProtection } from './face.js';
import { setView } from './panels.js';
import { modelRequest } from './detect.js';
import { toggleLooks } from './looks.js';
import { doRedo, doUndo } from './undo.js';
import { finishStart, pickFile, save, saveProject } from './files.js';
import { recoverDrafts } from './recover.js';
import { saveColor } from './export.js';
import './canvas.js';
import './brush.js';
import { batchRunning } from './batch.js';

/* ---------- shortcuts and startup ---------- */
initMakeupControls();
const helpDialog = $('help');
$('helpB').onclick = () => helpDialog.showModal();
helpDialog.onclick = () => helpDialog.close();
// keep keyboard shortcuts working after clicking a control
document
  .querySelectorAll('#bar button, #bar input, #cpanel input[type=range]')
  .forEach(el => el.addEventListener('pointerup', () => el.blur()));

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (e.key === 'F1') {
    e.preventDefault();
    if (!e.repeat) helpDialog.open ? helpDialog.close() : helpDialog.showModal();
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (e.target.matches?.('select,input,textarea,[contenteditable]') && !e.ctrlKey && !e.metaKey) return;
  if (e.key === ' ' && e.target.closest?.('button,input,select')) return;
  if ((e.ctrlKey || e.metaKey) && e.altKey && k === 's') {
    e.preventDefault();
    if (!$('saveP').disabled) saveProject(e.shiftKey);
    return;
  }
  if (e.key === '\\' || e.code === 'Backquote') {
    e.preventDefault();
    if (!state.showOrig && state.img) {
      state.showOrig = true;
      state.colorDirty = true;
      draw();
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    // AltGr = Ctrl+Alt: allow [ ] on Italian keyboards
    if (k === 'z') {
      e.preventDefault();
      e.shiftKey ? doRedo() : doUndo();
    } else if (k === 'y') {
      e.preventDefault();
      doRedo();
    } else if (k === 's') {
      e.preventDefault();
      if (e.shiftKey) {
        if (!$('saveC').disabled) saveColor();
      } else if (!$('save').disabled) save();
    } else if (k === 'o') {
      e.preventDefault();
      pickFile();
    } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
      e.preventDefault();
      zoomCenter(1.25);
    } else if (e.key === '-' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      zoomCenter(1 / 1.25);
    } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
      e.preventDefault();
      zoomTo(1 / state.dpr);
    } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
      e.preventDefault();
      fit();
    }
    return;
  }
  if (e.key === 'Alt') {
    e.preventDefault();
    if (state.ptr) {
      state.ptr.alt = true;
      draw();
    }
    return;
  }
  if (e.key === ' ') {
    e.preventDefault();
    if (!state.spaceDown) {
      state.spaceDown = true;
      setCursor();
      draw();
    }
    return;
  }
  if (k === 'b') setMode('add');
  else if (k === 'e') setMode('sub');
  else if (k === 'x') setMode(state.mode === 'add' ? 'sub' : 'add');
  else if (k === 'f') fit();
  else if (e.key === '+' || e.code === 'NumpadAdd') zoomCenter(1.25);
  else if (e.key === '-' || e.code === 'NumpadSubtract') zoomCenter(1 / 1.25);
  else if (k === 'm') setView(state.view === 'over' ? 'mask' : 'over');
  else if (k === 'c') setView('color');
  else if (k === 'v') setView('face');
  else if (k === 't') {
    setView('color');
    setCTab('makeup');
  } else if (
    (k === 'i' || k === 'o') &&
    state.view === 'color' &&
    (state.cTab === 'makeup' || state.cTab === 'hair') &&
    !e.altKey &&
    !e.repeat
  ) {
    e.preventDefault();
    $((state.cTab === 'hair' ? { i: 'hairOpen', o: 'hairSave' } : { i: 'presetOpen', o: 'presetSave' })[k]).click();
  } else if (k === 'a' && inMakeup()) $('makeupShow').click();
  else if (k === 'a' && state.view === 'color' && state.cTab === 'skin') toggleSkinShow();
  else if (k === 'a' && state.view === 'face' && state.fTab === 'iris' && !state.irisHandlesOn) {
    state.irisShow = !state.irisShow;
    state.colorDirty = true;
    draw();
  } else if (k === 'h' && state.view === 'face' && state.fTab === 'iris') toggleIrisHandles();
  else if (state.view === 'face' && ['p', 'g', 's', 'u'].includes(k))
    selectFree({ p: 'push', g: 'inflate', s: 'deflate', u: 'restore' }[k]);
  else if (k === 'd' && state.view === 'face') toggleProtection();
  else if (k === 'r' && state.view === 'face') randomFace(e.shiftKey);
  else if (k === 'y') toggleSplit();
  else if (k === 'l') toggleLooks();
  else if (e.code === 'BracketLeft' || k === '[')
    e.shiftKey ? setHard(state.hard - 10) : setSize(Math.min(state.size - 1, state.size / 1.15));
  else if (e.code === 'BracketRight' || k === ']')
    e.shiftKey ? setHard(state.hard + 10) : setSize(Math.max(state.size + 1, state.size * 1.15));
  else if (/^Digit[0-9]$/.test(e.code)) {
    const n = +e.code[5];
    setOpac(n === 0 ? 1 : n / 10);
  }
});
addEventListener('keyup', e => {
  if (e.key === ' ' && state.spaceDown) {
    e.preventDefault();
    state.spaceDown = false;
    setCursor();
    draw();
  }
  if (e.key === 'Alt') {
    e.preventDefault();
    if (state.ptr) {
      state.ptr.alt = false;
      draw();
    }
  }
  if (e.key === '\\' || e.code === 'Backquote') {
    state.showOrig = false;
    draw();
  }
});
addEventListener('blur', () => {
  state.spaceDown = false;
  state.showOrig = false;
  setCursor();
  draw();
});
addEventListener('beforeunload', e => {
  if (state.dirty || state.edited || batchRunning) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// /info runs on the model worker after the preload: it answers only when the models are ready
const splash = $('splash');
const splashDelay = setTimeout(() => splash.classList.add('visible', 'play'), 300);
modelRequest('/info')
  .then(r => {
    return r.json();
  })
  .then(c => {
    if (c.missing?.length) setErr('Missing models: ' + c.missing.join(', ') + '. Run setup.bat.');
    else if (c.preloadFailed) setErr('Model startup failed. Check the HairMask console.');
    if (c.version) $('appVersion').textContent = 'HairMask v' + c.version;
    $('ultra').classList.toggle('hide', !c.ultra);
    const d = $('dev');
    d.textContent = c.device === 'cuda' ? c.name : 'CPU';
    d.classList.toggle('gpu', c.device === 'cuda');
    d.title = `ViTMatte ${c.model} · ${c.size} px`;
  })
  .catch(e => {
    setErr(e.message);
    $('dev').textContent = '';
    $('dev').title = '';
  })
  .finally(async () => {
    clearTimeout(splashDelay);
    splash.classList.remove('visible');
    setTimeout(() => splash.remove(), 200);
    await recoverDrafts(); // files dropped meanwhile wait in pendingFile
    finishStart();
  });
buildFacePanel();
buildColorPanels();
setSize(state.size);
setHard(state.hard);
setOpac(state.opac);
setMode('add');
setView('over');
updButtons();
