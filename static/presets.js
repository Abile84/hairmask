import { $, draw, inMakeup, state } from './state.js';
import { MAKEUP_ZONES, portableMakeup } from './settings.js';
import { setErr } from './ui.js';
import { editState, hairState, recordEdit } from './history.js';
import { setCTab } from './skin.js';
import { syncMakeup } from './makeup.js';
import { endStroke } from './stroke.js';
import { restoreHair } from './hairpanel.js';
import { setView } from './panels.js';
import { valid } from './project.js';

/* ---------- makeup and hair presets ---------- */
function readMakeupPreset(text) {
  const invalid = new Error('Invalid makeup preset.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid;
  }
  if (data?.format !== 'HairMask.Makeup') throw invalid;
  if (data.version !== 1) throw new Error('Unsupported preset version.');
  const raw = data.makeup;
  if (!raw || !Number.isFinite(raw.total) || raw.total < 0 || raw.total > 100) throw invalid;
  const settings = portableMakeup(raw);
  // Reject missing or out-of-range values before changing the current look.
  for (const [key] of MAKEUP_ZONES) {
    const zone = raw[key];
    if (!zone || Array.isArray(zone) || Object.keys(zone).length !== Object.keys(settings[key]).length) throw invalid;
    for (const [field, value] of Object.entries(settings[key])) {
      if (Array.isArray(value)) {
        if (!Array.isArray(zone[field]) || value.length !== zone[field].length) throw invalid;
      } else if (zone[field] !== value) throw invalid;
    }
  }
  return settings;
}

function saveMakeupPreset() {
  return savePreset('.hmlook', 'HairMask makeup preset', {
    format: 'HairMask.Makeup',
    version: 1,
    makeup: portableMakeup(state.makeup),
  });
}

export async function openMakeupPreset(f) {
  const target = state.img;
  if (!target) {
    setErr('Open a photo first.');
    return;
  }
  let settings;
  try {
    if (f.size > 65536) throw new Error('Makeup preset is too large.');
    settings = readMakeupPreset(await f.text());
  } catch (e) {
    if (state.img === target) setErr(e.message || 'Could not read the preset.');
    return;
  }
  if (state.img !== target) return;
  if (state.stroke || state.irisDrag) endStroke();
  const before = editState();
  settings.freckles.points = state.makeup.freckles.points;
  state.makeup = settings;
  state.makeupShow = state.makeupBypass = false;
  $('paintFreckles').setAttribute('aria-pressed', false);
  recordEdit(before);
  if (!inMakeup()) {
    setView('color');
    setCTab('makeup');
  }
  syncMakeup();
  setErr(state.colorErr || state.faceErr || state.skinErr || '');
}
async function savePreset(extension, description, data) {
  if (!state.img) {
    setErr('Open a photo first.');
    return;
  }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' }),
    name = state.baseName + extension;
  setErr('');
  try {
    if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description, accept: { 'application/json': [extension] } }],
      });
      const stream = await handle.createWritable();
      await stream.write(blob);
      await stream.close();
    } else downloadBlob(blob, name);
  } catch (e) {
    if (e.name !== 'AbortError') setErr('Could not save the preset.');
  }
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

$('presetOpen').onclick = () => {
  $('presetOpen').blur();
  $('presetFile').click();
};
$('presetFile').onchange = () => {
  const f = $('presetFile').files[0];
  $('presetFile').value = '';
  if (f) return openMakeupPreset(f);
};
$('presetSave').onclick = () => {
  $('presetSave').blur();
  return saveMakeupPreset();
};
function saveHairPreset() {
  return savePreset('.hmhair', 'HairMask hair preset', { format: 'HairMask.Hair', version: 1, hair: hairState() });
}
function readHairPreset(text) {
  const invalid = new Error('Invalid hair preset.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid;
  }
  if (data?.format !== 'HairMask.Hair') throw invalid;
  if (data.version !== 1) throw new Error('Unsupported preset version.');
  try {
    valid.check(data.hair?.hue !== undefined && data.hair.tips);
    return valid.hair(data.hair);
  } catch {
    throw invalid;
  }
}
export async function openHairPreset(f) {
  const target = state.img;
  if (!target) {
    setErr('Open a photo first.');
    return;
  }
  let hair;
  try {
    if (f.size > 65536) throw new Error('Hair preset is too large.');
    hair = readHairPreset(await f.text());
  } catch (e) {
    if (state.img === target) setErr(e.message || 'Could not read the preset.');
    return;
  }
  if (state.img !== target) return;
  if (state.stroke || state.irisDrag) endStroke();
  const before = editState();
  restoreHair(hair);
  recordEdit(before);
  if (state.view !== 'color') setView('color');
  if (state.cTab !== 'hair') setCTab('hair');
  setErr(state.colorErr || '');
  draw();
}
$('hairSave').onclick = () => {
  $('hairSave').blur();
  return saveHairPreset();
};
$('hairOpen').onclick = () => {
  $('hairOpen').blur();
  $('hairFile').click();
};
$('hairFile').onchange = () => {
  const f = $('hairFile').files[0];
  $('hairFile').value = '';
  if (f) return openHairPreset(f);
};
