import { hairRGB } from './color.js';
import { $, HAIR_FINISH, defaultLights, defaultRoots, defaultTips, draw, state, touch } from './state.js';
import { hairControls } from './settings.js';
import { ensureLights } from './masks.js';
import { bindSlider, bindSwatch, editState, recordEdit } from './history.js';
import { HAIR_CHART, HAIR_REFLEXES, hairShade, reflexCode, shadeAnchors } from './hair.js';

/* ---------- Hair tab ---------- */
export function hairHex(t, s) {
  return (
    '#' +
    hairRGB(t, s)
      .map(c =>
        Math.round(255 * c)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function pickHair(t, s, hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map(v => parseInt(v, 16) / 255);
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo,
    l = (hi + lo) / 2;
  if (d) {
    const h = hi === r ? (g - b) / d : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
    t['hue' + s] = (60 * h + 360) % 360;
  }
  t['sat' + s] = d ? Math.min(100, (100 * d) / (1 - Math.abs(2 * l - 1))) : 0;
  t['light' + s] = 200 * l - 100;
  if (!t['amt' + s]) t['amt' + s] = 100;
  delete t.oldLift;
}
const hairTone = s => (s === '3' ? state.lights : s ? state.tips : state.roots);
const toneOf = el => (el.closest('#lights') ? state.lights : el.closest('#tips') ? state.tips : state.roots);
export function restoreHair({ tips: ends, lights: streaks, ...base }) {
  state.roots = { ...defaultRoots, ...base };
  state.tips = { ...defaultTips, ...ends };
  state.lights = { ...defaultLights, ...streaks };
  if (state.lights.enabled) ensureLights();
  // Legacy files used a shared lift even when the colour intensity was zero.
  if (base.lift != null && base.sat == null) {
    state.roots.amt = base.amt * 100;
    state.roots.light = base.lift * 100;
    if (base.amt || base.lift) state.roots.oldLift = base.lift;
    if (ends) {
      state.tips.light2 = state.roots.light;
      state.tips.oldLift = base.lift;
    }
    delete state.roots.lift;
  }
  syncHair();
}
export function syncHair() {
  $('twoTone').classList.toggle('on', state.tips.enabled);
  $('twoTone').setAttribute('aria-pressed', String(state.tips.enabled));
  $('tips').classList.toggle('hide', !state.tips.enabled);
  for (const [id, on] of [
    ['lightsB', state.lights.enabled],
    ['lightsBrush', state.lightsBrush],
  ]) {
    $(id).classList.toggle('on', on);
    $(id).setAttribute('aria-pressed', on);
  }
  $('lights').classList.toggle('hide', !state.lights.enabled);
  for (const [t, s] of [
    [state.roots, ''],
    [state.tips, '2'],
    [state.lights, '3'],
  ]) {
    const shade = hairShade(t);
    const mode = shade ? 'professional' : t.adaptive ? 'adaptive' : 'free';
    $('chart' + s).classList.toggle('hide', !shade);
    if (shade) syncChart(t, s, shade);
    for (const key of ['pick', 'hue', 'sat', 'light']) $(key + s).parentElement.classList.toggle('hide', !!shade);
    for (const [key] of HAIR_FINISH) $(key + s).parentElement.classList.toggle('hide', !t.adaptive);
    for (const button of $('hairMode' + s).children) {
      const on = button.dataset.mode === mode;
      button.classList.toggle('sel', on);
      button.setAttribute('aria-pressed', on);
    }
    const hex = hairHex(t, s);
    $('pick' + s).value = hex;
    $('hex' + s).value = hex.toUpperCase();
    $('hue' + s).style.setProperty('--c', hex);
  }
  for (const el of $('chair').querySelectorAll('input[type=range]')) {
    const t = toneOf(el);
    el.value = Math.round(t[el.id]);
    el.nextElementSibling.textContent =
      el.value + (el.id.startsWith('hue') ? '°' : el.id.startsWith('light') ? '' : '%');
  }
  state.colorDirty = true;
}
function syncChart(t, s, shade) {
  const code = reflexCode(t),
    levels = $('levels' + s);
  $('primary' + s).value = code[0];
  $('secondary' + s).value = code[1] || '0';
  $('secondary' + s).disabled = code === '0';
  $('shadeName' + s).textContent = shade.level + '.' + code + ' · ' + shade.name;
  for (const button of levels.children) {
    const c = HAIR_CHART[+button.dataset.level - 1];
    button.setAttribute('aria-pressed', c.level === shade.level);
    if (levels.dataset.code === code) continue;
    const label = c.level + '.' + code;
    button.title = label + ' · ' + c.name;
    button.setAttribute('aria-label', button.title);
    button.firstElementChild.textContent = label;
    const [dark, mid, light] = shadeAnchors(c, code).map(v => 'oklab(' + v.join(' ') + ')');
    button.style.background = `linear-gradient(155deg,${dark},${mid} 33%,${light} 52%,${mid} 72%,${dark})`;
  }
  levels.dataset.code = code;
}
function buildHairControls(id, s) {
  const label = s ? 'Color ' + s : 'Color',
    area = s === '3' ? 'highlights' : s ? 'ends' : 'roots';
  $(id).innerHTML =
    `<div class="frow"><span id="hairMode${s}" class="seg" role="group" aria-label="Mode ${s ? 'ends' : 'roots'}">
    <button data-mode="free" title="Free color">Free</button>
    <button data-mode="adaptive" title="Match color to hair lighting">Adaptive</button>
    <button data-mode="professional" title="Professional shade chart">Professional</button>
    </span></div>
    <div id="chart${s}" class="hide">
      <div class="frow"><span>Level</span><strong id="shadeName${s}"></strong></div>
      <div class="hairChart" id="levels${s}" role="group" aria-label="Shade level ${s ? 'ends' : 'roots'}">
        ${HAIR_CHART.map(c => `<button data-level="${c.level}"><span style="background:#0009;width:100%"></span></button>`).join('')}
      </div>
      <div class="frow">
        ${[
          ['primary', 'Primary'],
          ['secondary', 'Secondary'],
        ]
          .map(
            ([key, name]) => `
          <select class="hairReflex" id="${key + s}" title="${name} tone" aria-label="${name} tone ${s ? 'ends' : 'roots'}">
            ${HAIR_REFLEXES.map(([tone], i) => `<option value="${i}">${name} · ${tone}</option>`).join('')}
          </select>`,
          )
          .join('')}
      </div>
    </div><div class="swatch"><label for="pick${s}">${label}</label>
    <input type="color" id="pick${s}" title="Choose color">
    <input type="text" id="hex${s}" aria-label="${label} HEX" title="HEX" maxlength="7" spellcheck="false"></div>` +
    hairControls
      .concat(HAIR_FINISH)
      .map(
        ([
          k,
          name,
          min = -100,
          max = 100,
        ]) => `<label class="fctl" title="Double-click to reset">${name}${s ? ' ' + s : ''}
      <input type="range" id="${k + s}" min="${min}" max="${max}"><span class="val"></span></label>`,
      )
      .join('');
  for (const button of $(id).querySelectorAll('button[data-mode],button[data-level]')) {
    button.onclick = () => {
      const before = editState(),
        t = hairTone(s);
      if (button.dataset.level) t.level = +button.dataset.level;
      else {
        t.professional = button.dataset.mode === 'professional';
        t.adaptive = button.dataset.mode !== 'free';
      }
      if (t.professional && !t['amt' + s]) t['amt' + s] = 100;
      button.blur();
      syncHair();
      recordEdit(before);
      draw();
    };
  }
  for (const key of ['primary', 'secondary']) {
    const select = $(key + s);
    select.onchange = () => {
      const before = editState(),
        t = hairTone(s);
      t[key] = +select.value;
      if (!t.primary) t.secondary = 0;
      if (!t['amt' + s]) t['amt' + s] = 100;
      select.blur();
      syncHair();
      recordEdit(before);
      draw();
    };
  }
  const picker = $('pick' + s),
    field = $('hex' + s);
  const apply = hex => {
    pickHair(hairTone(s), s, hex);
    syncHair();
    touch();
    draw();
  };
  bindSwatch(picker, field, apply, () => hairHex(hairTone(s), s));
}
buildHairControls('roots', '');
buildHairControls('ends', '2');
buildHairControls('streaks', '3');
$('lightsB').onclick = () => {
  const before = editState();
  state.lights.enabled = !state.lights.enabled;
  state.lightsBrush = true;
  if (state.lights.enabled) ensureLights();
  syncHair();
  recordEdit(before);
  draw();
};
$('lightsBrush').onclick = () => {
  state.lightsBrush = !state.lightsBrush;
  $('lightsBrush').blur();
  syncHair();
  draw();
};
$('twoTone').onclick = () => {
  const before = editState();
  state.tips.enabled = !state.tips.enabled;
  syncHair();
  recordEdit(before);
  draw();
};
for (const el of $('chair').querySelectorAll('input[type=range]')) {
  bindSlider(
    el,
    v => {
      const t = toneOf(el);
      t[el.id] = v;
      if (hairControls.some(([key]) => el.id === key || el.id === key + '2')) delete t.oldLift;
      syncHair();
      draw();
    },
    (el.closest('#lights') ? defaultLights : el.closest('#tips') ? defaultTips : defaultRoots)[el.id],
  );
}
syncHair();
