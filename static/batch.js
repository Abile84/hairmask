/* ---------- folder of photos ----------
   The photos open in a hidden copy of this page, so the current one keeps its edits and history. */
import { $, batchPage, state } from './state.js';
import { FACE_DEF, MAKEUP_ZONES, SIDED, SKIN_DEF, makeupSettings, portableMakeup } from './settings.js';
import { selectPrecision, setErr } from './ui.js';
import { hairState } from './history.js';
import { restoreHair } from './hairpanel.js';
import { maskPNG } from './project.js';
import { openFile, photoReady } from './files.js';
import { EXPORT_TYPES, editedBlob, exportOptions } from './export.js';

const BATCH_PHOTO = /\.(jpe?g|png|webp|avif|bmp|gif|hei[cf])$/i;
export let batchRunning = false,
  batchStop = null;

async function batchReady() {
  while (state.starting) await new Promise(r => setTimeout(r, 50));
}
function batchAbort() {
  state.photoRequests.abort();
}
async function batchPhoto(f, text) {
  const settings = JSON.parse(text),
    before = state.img;
  selectPrecision(settings.precise);
  await openFile(f);
  if (state.img === before) throw new Error($('err').textContent || 'Cannot read the photo.');
  await photoReady;
  if (!state.layers.hair) throw new Error($('err').textContent || 'Processing failed. Check the HairMask console.');
  if (state.colorErr) throw new Error(state.colorErr);
  restoreHair(settings.hair);
  Object.assign(state.sk, settings.skin);
  state.fv = settings.fv;
  state.mouth = settings.mouth;
  state.makeup = makeupSettings(settings.makeup);
  const note = (settings.usesFace && state.faceErr) || (settings.usesSkin && state.skinErr) || '';
  return { edit: await editedBlob(settings.export), mask: await maskPNG(), note };
}

// The page that opened this one calls them.
if (batchPage) Object.assign(window, { batchReady, batchAbort, batchPhoto });

// Everything that can move to another photo: no strokes, Liquify, beauty marks or iris outlines.
function batchSettings() {
  const usesMakeup = !!state.makeup.total && MAKEUP_ZONES.some(([key]) => state.makeup[key].amount);
  return {
    precise: state.precise,
    hair: hairState(),
    skin: { ...state.sk, moles: [] },
    fv: state.fv,
    mouth: state.mouth,
    makeup: portableMakeup(state.makeup),
    export: { ...exportOptions, compare: false },
    usesFace:
      usesMakeup ||
      !!(state.mouth.amount || state.mouth.gloss || state.mouth.teeth || state.fv.irisAmt || state.sk.circles) ||
      Object.values(FACE_DEF).some(g =>
        g.ctl.some(
          ([k, , lo]) => lo === undefined && (SIDED.has(k) ? state.fv[k + 'L'] || state.fv[k + 'R'] : state.fv[k]),
        ),
      ),
    usesSkin: usesMakeup || SKIN_DEF.some(([k]) => state.sk[k]),
  };
}
async function outputFolder(dir) {
  // always a new one: nothing is overwritten
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'HairMask' : 'HairMask ' + n;
    try {
      await dir.getDirectoryHandle(name);
    } catch (e) {
      if (e.name === 'TypeMismatchError') continue; // a file has this name
      if (e.name !== 'NotFoundError') throw e;
      return dir.getDirectoryHandle(name, { create: true });
    }
  }
}
async function writeFile(dir, name, blob) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(blob);
  } catch (e) {
    await w.abort?.().catch(() => {});
    throw e;
  }
  await w.close();
}
async function openBatchPage() {
  const frame = document.createElement('iframe');
  frame.id = 'batchPage';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.src = '/#batch';
  await new Promise(resolve => {
    frame.onload = resolve;
    document.body.append(frame);
  });
  await frame.contentWindow.batchReady();
  return frame;
}
export const batchDialog = $('batchDialog');
function batchRow(name) {
  const row = document.createElement('tr');
  for (const text of [name, '']) row.append(Object.assign(document.createElement('td'), { textContent: text }));
  $('batchList').append(row);
  return (text, failed = false) => {
    row.lastChild.textContent = text;
    row.lastChild.classList.toggle('failed', failed);
    row.scrollIntoView({ block: 'nearest' });
  };
}
export async function startBatch() {
  let dir;
  try {
    dir = await showDirectoryPicker({ id: 'hairmask-batch', mode: 'readwrite' });
  } catch (e) {
    if (e.name !== 'AbortError') setErr(e.message || 'Cannot open the folder.');
    return;
  }
  return runBatch(dir);
}
async function runBatch(dir) {
  if (batchRunning) return;
  setErr('');
  const settings = batchSettings(),
    text = JSON.stringify(settings),
    extension = EXPORT_TYPES[settings.export.format][1];
  let frame,
    stopped = false;
  batchRunning = true;
  batchStop = () => {
    stopped = true;
    $('batchStop').disabled = true;
    frame?.contentWindow.batchAbort();
  };
  try {
    const photos = [];
    for await (const h of dir.values()) if (h.kind === 'file' && BATCH_PHOTO.test(h.name)) photos.push(h);
    if (!photos.length) {
      setErr('No photos in this folder.');
      return;
    }
    photos.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    $('batchList').replaceChildren();
    $('batchClose').disabled = true;
    $('batchStop').disabled = false;
    $('batchProgress').max = photos.length;
    const progress = n => {
      $('batchProgress').value = n;
      $('batchCount').textContent = n + ' / ' + photos.length;
    };
    progress(0);
    batchDialog.showModal();
    const out = await outputFolder(dir);
    $('batchFolder').textContent = dir.name + ' / ' + out.name;
    frame = await openBatchPage();
    // a.jpg and a.png would give the same names: keep the extension of both.
    const stem = name => name.replace(/\.[^.]+$/, ''),
      count = {};
    for (const { name } of photos) {
      const k = stem(name).toLowerCase();
      count[k] = (count[k] || 0) + 1;
    }
    for (let i = 0; i < photos.length && !stopped; i++) {
      const { name } = photos[i],
        status = batchRow(name);
      status('…');
      try {
        const { edit, mask, note } = await frame.contentWindow.batchPhoto(await photos[i].getFile(), text);
        const base = count[stem(name).toLowerCase()] > 1 ? name : stem(name);
        await writeFile(out, base + '_edit' + extension, edit);
        await writeFile(out, base + '_mask.png', mask);
        status(note || 'Done', !!note);
      } catch (e) {
        status(stopped ? 'Stopped' : e.message || 'Error', true);
        if (stopped) break;
      }
      progress(i + 1);
    }
  } catch (e) {
    setErr(e.message || 'Error');
    if (batchDialog.open) batchRow(dir.name)(e.message || 'Error', true);
  } finally {
    frame?.remove();
    batchRunning = false;
    batchStop = null;
    $('batchStop').disabled = true;
    $('batchClose').disabled = false;
  }
}
if (!window.showDirectoryPicker) $('batchB').classList.add('hide');
$('batchB').onclick = () => {
  $('batchB').blur();
  return startBatch();
};
$('batchStop').onclick = () => batchStop?.();
$('batchClose').onclick = () => batchDialog.close();
batchDialog.addEventListener('cancel', e => {
  if (batchRunning) e.preventDefault();
});
