import { $, draw, state, touch } from './state.js';
import { emptyMouth, makeupSettings, readFaceValues, resetSkin } from './settings.js';
import { applyLights, makeLayer, maskChanged, maskLayer } from './masks.js';
import { selectPrecision, setBusy, setCursor, setErr, updButtons } from './ui.js';
import { fit } from './view.js';
import { clearFaces } from './faces.js';
import { pushUndo } from './history.js';
import { initField } from './liquify.js';
import { irisPatch } from './iris.js';
import { buildColorPanels, skinStats, toggleMoles } from './skin.js';
import { syncMakeup } from './makeup.js';
import { endStroke } from './stroke.js';
import { initColor } from './webgl.js';
import { restoreHair } from './hairpanel.js';
import { buildFacePanel } from './face.js';
import { modelRequest, runFace, runSkin, useFaces } from './detect.js';
import { buildLooks, readLooks } from './looks.js';
import { PMAGIC, maskPNG, projectBlob, validateProject } from './project.js';
import { openHairPreset, openMakeupPreset } from './presets.js';
import { dropDraft } from './autosave.js';

/* ---------- opening and saving ---------- */
function applySettings(m = { precise: state.precise, hair: {}, face: {} }) {
  selectPrecision(m.precise === 2 && !$('ultra').classList.contains('hide') ? 2 : m.precise ? 1 : 0);
  restoreHair(m.hair);
  resetSkin();
  Object.assign(state.sk, m.skin);
  state.mouth = { ...emptyMouth(), ...m.mouth };
  buildColorPanels();
  state.fv = readFaceValues(m.face.values);
  buildFacePanel();
}
async function projectTarget(name, as) {
  if (state.projHandle && !as) {
    // The browser asks once before changing a file that was only opened.
    const h = state.projHandle,
      permission = await h.requestPermission?.({ mode: 'readwrite' });
    if (permission && permission !== 'granted')
      throw new Error('Permission to change the project file denied. Use Save project as.');
    return h;
  }
  if (!window.showSaveFilePicker) return null;
  try {
    return await showSaveFilePicker({
      suggestedName: name,
      types: [{ description: 'HairMask', accept: { 'application/x-hairmask': ['.hairmask'] } }],
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    return null;
  }
}
export async function saveProject(as = false) {
  if (!state.layers.hair || state.busy) return;
  if (state.stroke || state.irisDrag) endStroke();
  const photo = state.img,
    savedRevision = state.revision,
    name = state.projHandle?.name || state.baseName + '.hairmask';
  setErr('');
  setBusy(true);
  try {
    const [h, blob] = await Promise.all([projectTarget(name, as), projectBlob()]);
    if (h) {
      const w = await h.createWritable();
      try {
        await w.write(blob);
      } catch (e) {
        await w.abort?.().catch(() => {});
        throw e;
      } // leaves the previous project intact
      await w.close();
      if (state.img === photo) state.projHandle = h;
    } else {
      const url = URL.createObjectURL(blob),
        l = document.createElement('a');
      l.href = url;
      l.download = name;
      l.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
    if (state.img === photo && savedRevision === state.revision) {
      state.dirty = state.edited = false;
      dropDraft();
    }
  } catch (e) {
    if (e.name === 'NotFoundError') setErr('The project file was moved or deleted. Use Save project as.');
    else if (e.name !== 'AbortError') setErr(e.message || 'Error');
  } finally {
    if (state.img === photo) setBusy(false);
  }
}
export async function openProject(f) {
  const ticket = ++state.opening;
  setErr('');
  try {
    const head = await f.slice(0, 12).arrayBuffer();
    if (head.byteLength < 12 || new TextDecoder().decode(head.slice(0, 8)) !== PMAGIC)
      throw new Error('Invalid project file.');
    const n = new DataView(head).getUint32(8, true);
    if (n > f.size - 12) throw new Error('Incomplete project file.');
    const meta = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await f.slice(12, 12 + n).arrayBuffer()));
    const part = validateProject(meta, f, 12 + n);
    const proj = { meta, handle: fileHandles.get(f) };
    if (part.field) {
      const { x0, y0, x1, y1 } = meta.field || {};
      if (
        ![x0, y0, x1, y1].every(Number.isInteger) ||
        x0 < 0 ||
        y0 < 0 ||
        x1 <= x0 ||
        y1 <= y0 ||
        x1 > Math.ceil(meta.w / 2) ||
        y1 > Math.ceil(meta.h / 2) ||
        part.field.size !== 8 * (x1 - x0) * (y1 - y0)
      )
        throw new Error('Invalid liquify field.');
      const data = new Float32Array(await part.field.arrayBuffer());
      if (!data.every(Number.isFinite)) throw new Error('Invalid liquify offsets.');
      proj.field = { x0, y0, x1, y1, data };
    }
    for (const key of ['mask', 'skinMask', 'lights', 'irisFix']) {
      if (!part[key] && key !== 'mask') continue;
      const bm = await createImageBitmap(part[key]);
      if (key === 'irisFix') {
        const { x, y } = meta.irisFix || {};
        if (
          !meta.face?.points ||
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          x < 0 ||
          y < 0 ||
          x + bm.width > meta.w ||
          y + bm.height > meta.h
        )
          throw new Error('Invalid iris adjustments.');
      } else if (bm.width !== meta.w || bm.height !== meta.h) throw new Error('Invalid mask dimensions.');
      proj[key] = bm;
    }
    if (ticket !== state.opening) return;
    // Read the photo now: saving over the project makes the file it was opened from unreadable.
    const photo = await part.image.arrayBuffer();
    if (ticket !== state.opening) return;
    await openFile(new File([photo], meta.name, { type: meta.type }), proj, ticket);
  } catch (e) {
    if (ticket === state.opening) setErr(e.message || 'Invalid project file.');
  }
}
$('saveP').onclick = () => saveProject();
$('saveAs').onclick = () => saveProject(true);
if (!window.showSaveFilePicker) $('saveAs').classList.add('hide'); // every save is already a new download
$('open').onclick = $('drop').onclick = pickFile;
$('save').onclick = save;
document.querySelectorAll('.seg button[data-p]').forEach(
  b =>
    (b.onclick = () => {
      if (state.busy) return;
      if (+b.dataset.p === state.precise && state.layers.hair) return;
      if (state.layers.hair?.modified && !confirm('Replace the retouched hair mask? You can undo this change.')) return;
      const previous = state.precise;
      selectPrecision(+b.dataset.p);
      runModel(previous);
    }),
);

['dragenter', 'dragover'].forEach(t =>
  addEventListener(t, e => {
    e.preventDefault();
    $('drop').classList.add('over');
    document.body.classList.add('dragging');
  }),
);
['dragleave', 'drop'].forEach(t =>
  addEventListener(t, e => {
    e.preventDefault();
    $('drop').classList.remove('over');
    document.body.classList.remove('dragging');
  }),
);
export const fileHandles = new WeakMap(); // opened file -> its handle on disk, to save the project over it
addEventListener('drop', async e => {
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (/\.hairmask$/i.test(f.name)) {
    // Ask during the event: the items are gone afterwards. Without a handle, saving asks where.
    const item = [...e.dataTransfer.items].find(i => i.kind === 'file');
    const h = await item?.getAsFileSystemHandle?.().catch(() => null);
    if (h?.kind === 'file') fileHandles.set(f, h);
  }
  openAny(f);
});
export const PICK_TYPES = [
  {
    description: 'Photos and projects',
    accept: {
      'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.bmp', '.gif', '.heic', '.heif'],
      'application/x-hairmask': ['.hairmask'],
      'application/x-hmlook': ['.hmlook'],
      'application/x-hmhair': ['.hmhair'],
    },
  },
];
export async function pickFile() {
  if (!window.showOpenFilePicker) {
    $('file').click();
    return;
  }
  try {
    const [h] = await showOpenFilePicker({ types: PICK_TYPES }),
      f = await h.getFile();
    fileHandles.set(f, h);
    openAny(f);
  } catch (e) {
    if (e.name !== 'AbortError') setErr(e.message || 'Cannot open the file.');
  }
}
$('file').onchange = () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (f) openAny(f);
};

function confirmLoss() {
  return !(state.dirty || state.edited) || confirm('Discard unsaved changes?');
}
export let pendingFile = null;
export function finishStart() {
  state.starting = false;
  if (pendingFile) {
    const f = pendingFile;
    pendingFile = null;
    openAny(f);
  }
}
export function openAny(f) {
  if (state.starting) {
    pendingFile = f;
    return;
  }
  if (/\.hmlook$/i.test(f.name)) return openMakeupPreset(f);
  if (/\.hmhair$/i.test(f.name)) return openHairPreset(f);
  if (!confirmLoss()) return;
  return /\.hairmask$/i.test(f.name) ? openProject(f) : openFile(f);
}

const MAX_FILE = 512 * 2 ** 20; // same limit as app.py
export let photoReady = Promise.resolve(); // settles when they have all ended
// Browsers other than Safari cannot decode HEIC, and the models never do.
const isHeic = f => /\.hei[cf]$/i.test(f.name) || /^image\/hei[cf]/i.test(f.type);
async function convertHeic(f) {
  $('spin').classList.add('on');
  try {
    const r = await modelRequest('/convert', { method: 'POST', body: f });
    return new File([await r.blob()], f.name.replace(/\.[^.]+$/, '') + '.png', { type: 'image/png' });
  } finally {
    $('spin').classList.toggle('on', state.busy);
  }
}
export async function openFile(f, proj = null, ticket = ++state.opening) {
  setErr('');
  if (f.size > MAX_FILE) {
    setErr('The photo file is too large. The limit is 512 MB.');
    return;
  }
  if (isHeic(f)) {
    try {
      f = await convertHeic(f);
    } catch (e) {
      if (ticket === state.opening) setErr(e.message || 'Cannot read the HEIC photo.');
      return;
    }
    if (ticket !== state.opening) return;
  }
  let bm;
  try {
    bm = await createImageBitmap(f, { imageOrientation: 'from-image', premultiplyAlpha: 'none' });
  } catch {
    if (ticket === state.opening)
      setErr(proj ? 'Cannot read the project photo.' : 'Unsupported image format. Use JPG, PNG, WebP or HEIC.');
    return;
  }
  if (ticket !== state.opening) {
    bm.close();
    return;
  }
  if (proj && (bm.width !== proj.meta.w || bm.height !== proj.meta.h)) {
    setErr('The photo dimensions do not match the project.');
    return;
  }
  state.photoRequests.abort();
  state.photoRequests = new AbortController();
  state.file = f;
  state.baseName = f.name.replace(/\.[^.]+$/, '');
  state.preFaceView = null;
  state.projHandle = proj?.handle || null;
  state.img = bm;
  state.W = bm.width;
  state.H = bm.height;
  state.layers = {};
  state.looks = readLooks(proj?.meta.looks);
  buildLooks();
  state.irisFix = null;
  state.skinBm = null;
  state.stroke = state.irisDrag = state.lastCentre = null;
  state.job++;
  state.strokeC = document.createElement('canvas');
  state.strokeC.width = state.W;
  state.strokeC.height = state.H;
  state.sctx = state.strokeC.getContext('2d', { willReadFrequently: true });
  initField(proj?.field);
  initColor();
  clearFaces();
  state.face = null;
  state.mouthBox = null;
  if (state.moleTool) toggleMoles();
  state.makeupPoints = state.makeupBox = state.detailTiles = null;
  $('paintFreckles').setAttribute('aria-pressed', false);
  state.makeupBypass = state.makeupShow = false;
  state.makeup = makeupSettings(proj?.meta.makeup);
  syncMakeup();
  applySettings(proj?.meta);
  if (proj?.irisFix) {
    const { x, y } = proj.meta.irisFix,
      patch = proj.irisFix;
    state.irisFix = irisPatch(x, y, patch.width, patch.height);
    state.irisFix.ctx.drawImage(patch, 0, 0);
  }
  const pf = proj && proj.meta.face;
  if (proj?.lights) applyLights(proj.lights);
  const requests = [];
  if (pf && pf.points) useFaces([pf, ...(proj.meta.faces || [])]);
  else requests.push(runFace());
  if (proj?.skinMask) {
    const c = document.createElement('canvas');
    c.width = state.W;
    c.height = state.H;
    const layer = makeLayer('skin', c);
    layer.ctx.drawImage(proj.skinMask, 0, 0);
    layer.modified = true;
    state.skinErr = '';
    maskChanged('skin');
  } else requests.push(runSkin());
  state.undo = [];
  state.redo = [];
  state.undoBytes = 0;
  state.dirty = false;
  state.edited = false;
  state.tModel = null;
  dropDraft();
  $('drop').classList.add('hidden');
  setCursor();
  fit();
  updButtons();
  if (!proj) requests.push(runModel());
  photoReady = Promise.all(requests);
  if (!proj) return;
  applyMask(proj.mask);
  // Older projects cannot distinguish a generated mask from a painted one.
  state.layers.hair.modified = proj.meta.hairModified ?? true;
  setBusy(false);
  updButtons();
  draw();
}

async function runModel(previous = state.precise) {
  if (!state.file) return;
  const id = ++state.job,
    t0 = performance.now();
  setErr('');
  setBusy(true);
  try {
    const r = await modelRequest('/mask?precise=' + state.precise, {
      method: 'POST',
      body: state.file,
      signal: state.photoRequests.signal,
    });
    const bm = await createImageBitmap(await r.blob());
    if (id !== state.job) return;
    const old = state.layers.hair;
    applyMask(bm);
    if (old) {
      pushUndo({
        kind: 'mask',
        layer: 'hair',
        x: 0,
        y: 0,
        w: state.W,
        h: state.H,
        d: old.A,
        modified: old.modified,
        precision: previous,
        time: state.tModel,
      });
      state.dirty = true;
      touch();
    }
    state.tModel = (performance.now() - t0) / 1000;
  } catch (e) {
    if (id === state.job) {
      if (state.layers.hair) selectPrecision(previous);
      setErr(e.message || 'Error');
    }
  } finally {
    if (id === state.job) setBusy(false);
  }
}

// grayscale mask bitmap -> alpha channel of a white layer
function applyMask(bm) {
  maskLayer('hair', bm);
  maskChanged();
  skinStats();
}

export async function save() {
  if (!state.layers.hair || state.busy) return;
  const photo = state.img,
    name = state.baseName;
  setBusy(true);
  setErr('');
  try {
    const url = URL.createObjectURL(await maskPNG());
    const l = document.createElement('a');
    l.href = url;
    l.download = name + '_mask.png';
    l.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    if (state.img === photo) state.dirty = false;
  } catch (e) {
    setErr(e.message || 'Error');
  } finally {
    if (state.img === photo) setBusy(false);
  }
}
