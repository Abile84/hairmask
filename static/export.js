import { $, state } from './state.js';
import { gl, glC } from './gl.js';
import { setBusy, setErr } from './ui.js';
import { contextError, contextGeneration, renderColor } from './webgl.js';
import { downloadBlob } from './presets.js';

/* ---------- image export ---------- */
export const EXPORT_TYPES = { png: ['image/png', '.png'], jpeg: ['image/jpeg', '.jpg'], webp: ['image/webp', '.webp'] };
export const defaultExport = { format: 'png', quality: 90, max: 0, compare: false };
export function readExport(text) {
  const out = { ...defaultExport };
  try {
    const o = JSON.parse(text);
    if (Object.hasOwn(EXPORT_TYPES, o.format)) out.format = o.format;
    if (Number.isInteger(o.quality) && o.quality >= 1 && o.quality <= 100) out.quality = o.quality;
    if (Number.isInteger(o.max) && o.max >= 0) out.max = o.max;
    out.compare = o.compare === true;
  } catch {}
  return out;
}
export let exportOptions = defaultExport;
try {
  exportOptions = readExport(localStorage.getItem('hairmask.export'));
} catch {}

// max limits the long side of the file, both halves included. It never enlarges the photo.
export async function editedBlob({ format, quality, max, compare }) {
  if (gl?.isContextLost()) throw new Error(contextError);
  const generation = contextGeneration,
    prev = state.warpOn;
  state.warpOn = true;
  state.colorDirty = true;
  try {
    if (!renderColor(true)) throw new Error(state.colorErr || contextError);
    const columns = compare ? 2 : 1,
      scale = Math.min(1, max ? max / Math.max(columns * state.W, state.H) : 1);
    let canvas = glC;
    if (format !== 'png' || compare || scale < 1) {
      const w = Math.max(1, Math.round(state.W * scale)),
        h = Math.max(1, Math.round(state.H * scale));
      canvas = document.createElement('canvas');
      canvas.width = columns * w;
      canvas.height = h;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('Export failed. Set a smaller maximum side.');
      if (format === 'jpeg') {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, columns * w, h);
      } // JPEG has no transparency
      g.imageSmoothingQuality = 'high';
      if (compare) g.drawImage(state.img, 0, 0, w, h);
      g.drawImage(glC, (columns - 1) * w, 0, w, h);
    }
    const [type] = EXPORT_TYPES[format];
    const blob = await new Promise(r => canvas.toBlob(r, type, quality / 100));
    if (gl.isContextLost() || generation !== contextGeneration)
      throw new Error('Graphics reset during export. Try again.');
    if (!blob)
      throw new Error(
        compare || format === 'webp' ? 'Export failed. Set a smaller maximum side.' : 'Export failed. Try again.',
      );
    if (blob.type !== type) throw new Error('This browser cannot save this format. Choose another one.');
    return blob;
  } finally {
    state.warpOn = prev;
    state.colorDirty = true;
  }
}
export async function saveColor() {
  if (state.busy || (!state.layers.hair && !state.face)) return;
  const photo = state.img,
    options = exportOptions,
    name = state.baseName + (options.compare ? '_before-after' : '_edit') + EXPORT_TYPES[options.format][1];
  setErr('');
  setBusy(true);
  try {
    downloadBlob(await editedBlob(options), name);
  } catch (e) {
    setErr(e.message || 'Error');
  } finally {
    if (state.img === photo) setBusy(false);
  }
}

const exportDialog = $('exportDialog');
function syncExport() {
  const o = exportOptions;
  $('exportFormat').value = o.format;
  $('exportQuality').value = o.quality;
  $('exportQuality').nextElementSibling.textContent = o.quality + '%';
  $('exportQuality').parentElement.classList.toggle('hide', o.format === 'png');
  $('exportMax').value = o.max || '';
  $('exportCompare').checked = o.compare;
}
export function setExport(change) {
  exportOptions = readExport(JSON.stringify({ ...exportOptions, ...change }));
  try {
    localStorage.setItem('hairmask.export', JSON.stringify(exportOptions));
  } catch {}
  syncExport();
}
$('exportB').onclick = () => {
  syncExport();
  exportDialog.showModal();
};
$('exportFormat').onchange = e => setExport({ format: e.target.value });
$('exportQuality').oninput = e => setExport({ quality: +e.target.value });
$('exportMax').onchange = e => setExport({ max: Math.max(0, Math.round(+e.target.value) || 0) });
$('exportCompare').onchange = e => setExport({ compare: e.target.checked });
$('exportCancel').onclick = () => exportDialog.close();
$('exportSave').onclick = () => {
  exportDialog.close();
  saveColor();
};
$('saveC').onclick = saveColor;
