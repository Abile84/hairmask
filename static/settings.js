import { state } from './state.js';

/* ---------- adjustments: controls, ranges and default values ---------- */
// Channel order is shared by the mask atlas and the colour pass.
// The lip mask already exists in the mouth texture.
export const MAKEUP_ZONES = [
  ['base', 'Foundation', '#c89877'],
  ['cheeks', 'Cheeks', '#c65768'],
  ['high', 'Cheekbones', '#efbf9e'],
  ['temples', 'Temples', '#a96c50'],
  ['jaw', 'Jawline', '#89553e'],
  ['nose', 'Nose', '#b98268'],
  ['lids', 'Eyelids', '#855a74'],
  ['brows', 'Brows', '#523931'],
  ['lips', 'Lipstick', '#aa394e'],
  ['blush', 'Blush', '#cf6771'],
  ['bronzer', 'Bronzer', '#ac6238'],
  ['highlight', 'Highlighter', '#ffe3bd'],
  ['contourCheeks', 'Cheek contour', '#80574a'],
  ['contourJaw', 'Jaw contour', '#795549'],
  ['contourNose', 'Nose contour', '#936958'],
  ['eyeshadow', 'Eyeshadow', '#783e68'],
  ['eyeLight', 'Inner highlight', '#ffe5c7'],
  ['eyeliner', 'Eyeliner', '#20191e'],
  ['pencil', 'Eye pencil', '#493336'],
  ['freckles', 'Freckles', '#85482e'],
  ['mascara', 'Mascara', '#21191b'],
];
export const CONTOURS = ['contourCheeks', 'contourJaw', 'contourNose'];
export const LINERS = ['eyeliner', 'pencil'];
export const EYE_PRODUCTS = ['eyeshadow', 'eyeLight', ...LINERS, 'mascara'];
export const LINE_CONTROLS = { x: 'Length', y: 'Spacing', size: 'Thickness' };

const SHAPE_CONTROLS = { x: 'Horizontal', y: 'Vertical', size: 'Spread', soft: 'Feather' };
const LIP_CONTROLS = { coverage: 'Coverage', edge: 'Edge', finish: 'Finish' };
const BROW_CONTROLS = {
  fill: 'Fill',
  definition: 'Definition',
  thickness: 'Thickness',
  soft: 'Feather',
  gradient: 'Gradient',
};
export const BASE_CONTROLS = { coverage: 'Coverage', evenness: 'Evenness', finish: 'Finish' };
export const FRECKLE_CONTROLS = {
  density: 'Density',
  radius: 'Size',
  spread: 'Spread',
  balance: 'Nose / Cheeks',
  soft: 'Feather',
};
export const MASCARA_CONTROLS = {
  length: 'Length',
  density: 'Density',
  thickness: 'Thickness',
  curl: 'Curl',
  lower: 'Lower lashes',
};
const SPECIAL_CONTROLS = {
  mascara: MASCARA_CONTROLS,
  freckles: FRECKLE_CONTROLS,
  base: BASE_CONTROLS,
  brows: BROW_CONTROLS,
  lips: LIP_CONTROLS,
};
const PRODUCTS = MAKEUP_ZONES.slice(9)
  .map(([key]) => key)
  .filter(key => !SPECIAL_CONTROLS[key]);
export const ZONE_CONTROLS = {
  ...MASCARA_CONTROLS,
  ...BROW_CONTROLS,
  ...FRECKLE_CONTROLS,
  ...SHAPE_CONTROLS,
  ...BASE_CONTROLS,
  ...LIP_CONTROLS,
};
export const controlMin = field =>
  ['lower', 'coverage', 'evenness', 'fill', 'definition', 'gradient'].includes(field) ? 0 : -100;

export function makeupSettings(source) {
  const percent = (n, fallback) => (Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : fallback);
  const result = { total: percent(source?.total, 100) };
  for (const [key, , fallback] of MAKEUP_ZONES) {
    const zone = source?.[key],
      hex = zone?.hex;
    result[key] = {
      hex: typeof hex === 'string' && /^#[a-f0-9]{6}$/i.test(hex) ? hex : fallback,
      amount: percent(zone?.amount, 0),
    };
    const controls = SPECIAL_CONTROLS[key] || (PRODUCTS.includes(key) ? SHAPE_CONTROLS : {});
    for (const field in controls) {
      const n = zone?.[field];
      result[key][field] = Number.isFinite(n) ? Math.max(controlMin(field), Math.min(100, n)) : 0;
    }
  }
  const f = source?.freckles;
  result.freckles.seed = Number.isInteger(f?.seed) ? f.seed >>> 0 : 1;
  result.freckles.points = Array.isArray(f?.points)
    ? f.points
        .filter(pt => Array.isArray(pt) && pt.length === 2 && pt.every(v => Number.isFinite(v) && v >= 0 && v <= 1))
        .map(pt => [...pt])
    : [];
  result.freckles.hidden = Array.isArray(f?.hidden)
    ? f.hidden.filter(i => Number.isInteger(i) && i >= 0 && i < 360)
    : [];
  return result;
}
state.makeup = makeupSettings();

// A preset contains only transferable makeup. Manual dots are in photo
// coordinates, while hidden IDs refer to the seeded, face-relative pattern.
export function portableMakeup(source) {
  const settings = makeupSettings(source);
  delete settings.freckles.points;
  return settings;
}
/* ---------- face ----------
   Landmarks from /face (MediaPipe Face Landmarker, 478 points). Every control becomes local
   affine warps in the face frame: u = right-eye -> left-eye axis, v = u turned 90° (down),
   d = distance between the iris centers. Side s = -1 image-left eye, +1 image-right. */
export const FACE_DEF = {
  eyes: {
    label: 'Eyes',
    ctl: [
      ['eyeSize', 'Size'],
      ['eyeOpen', 'Opening'],
      ['eyeWidth', 'Width'],
      ['eyeInner', 'Inner corner'],
      ['eyeOuter', 'Outer corner'],
      ['eyeTilt', 'Tilt'],
      ['eyeY', 'Height'],
      ['eyeDist', 'Spacing'],
      ['browY', 'Brows'],
      ['browTilt', 'Brow arch'],
    ],
  },
  iris: {
    label: 'Irises',
    ctl: [
      ['irisSize', 'Size'],
      ['irisHue', 'Hue', 0, 359],
      ['irisAmt', 'Intensity', 0, 100],
    ],
  },
  nose: {
    label: 'Nose',
    ctl: [
      ['noseSize', 'Size'],
      ['noseWidth', 'Width'],
      ['noseY', 'Height'],
      ['noseLen', 'Length'],
      ['noseTip', 'Tip'],
      ['noseBridge', 'Bridge'],
      ['nostril', 'Nostrils'],
    ],
  },
  mouth: {
    label: 'Mouth',
    ctl: [
      ['smile', 'Smile'],
      ['mouthSize', 'Size'],
      ['mouthWidth', 'Width'],
      ['mouthH', 'Lip height'],
      ['lipUp', 'Upper lip'],
      ['lipLow', 'Lower lip'],
      ['mouthY', 'Position'],
      ['philtrum', 'Philtrum'],
    ],
  },
  shape: {
    label: 'Shape',
    ctl: [
      ['faceHeight', 'Face height'],
      ['faceScaleX', 'Face width'],
      ['faceWidth', 'Face sides'],
      ['temples', 'Temples'],
      ['jaw', 'Jaw'],
      ['cheekbone', 'Cheekbones'],
      ['cheekY', 'Cheek height'],
      ['cheeks', 'Cheeks'],
      ['chinY', 'Chin height'],
      ['chinW', 'Chin width'],
      ['forehead', 'Forehead'],
      ['faceSize', 'Whole face'],
    ],
  },
  free: { label: 'Liquify', ctl: [] },
};
// Controls with separate left and right values. Projects up to 0.1.1 store a single value for PAIRED.
export const PAIRED = ['nostril', 'smile', 'faceWidth', 'temples', 'jaw', 'cheekbone', 'cheekY', 'cheeks'];
export const SIDED = new Set([...FACE_DEF.eyes.ctl.map(c => c[0]), ...PAIRED]);
/* effect of each liquify slider at ±100: scale factor - 1, rotation in radians, move in units of
   the iris distance. FACE_GAIN_V1: the first, much wider ranges (projects v1 are converted). */
export const FACE_GAIN = {
  eyeSize: 0.25,
  eyeOpen: 0.3,
  eyeWidth: 0.2,
  eyeInner: 0.035,
  eyeOuter: 0.045,
  eyeTilt: 0.15,
  eyeY: 0.06,
  eyeDist: 0.06,
  browY: 0.08,
  browTilt: 0.08,
  irisSize: 0.2,
  noseSize: 0.2,
  noseWidth: 0.25,
  noseY: 0.06,
  noseLen: 0.05,
  noseTip: 0.25,
  noseBridge: 0.3,
  nostril: 0.3,
  smile: 0.05,
  mouthSize: 0.2,
  mouthWidth: 0.2,
  mouthH: 0.3,
  lipUp: 0.03,
  lipLow: 0.03,
  mouthY: 0.05,
  philtrum: 0.03,
  faceHeight: 0.12,
  faceScaleX: 0.11,
  temples: 0.055,
  faceWidth: 0.07,
  jaw: 0.07,
  cheekbone: 0.05,
  cheekY: 0.05,
  cheeks: 0.15,
  chinY: 0.08,
  chinW: 0.25,
  forehead: 0.08,
  faceSize: 0.1,
};
const FACE_GAIN_V1 = {
  eyeSize: 0.8,
  eyeOpen: 1.0,
  eyeWidth: 0.7,
  eyeTilt: 0.6,
  eyeY: 0.22,
  eyeDist: 0.22,
  browY: 0.25,
  browTilt: 0.25,
  irisSize: 0.6,
  noseSize: 0.6,
  noseWidth: 0.8,
  noseY: 0.18,
  noseLen: 0.16,
  noseTip: 0.8,
  noseBridge: 1.0,
  nostril: 0.9,
  smile: 0.16,
  mouthSize: 0.6,
  mouthWidth: 0.6,
  mouthH: 0.9,
  lipUp: 0.09,
  lipLow: 0.09,
  mouthY: 0.15,
  philtrum: 0.08,
  faceWidth: 0.22,
  jaw: 0.2,
  cheekbone: 0.16,
  cheekY: 0.14,
  cheeks: 0.5,
  chinY: 0.25,
  chinW: 0.8,
  forehead: 0.25,
  faceSize: 0.35,
};
export function faceValuesV1(vals) {
  // v1 project slider values -> same deformation on the new scale (clipped at ±100)
  const out = {};
  for (const [key, v] of Object.entries(vals)) {
    const b = SIDED.has(key.slice(0, -1)) ? key.slice(0, -1) : key,
      g = FACE_GAIN_V1[b];
    out[key] = g ? Math.max(-100, Math.min(100, Math.round((v * g) / FACE_GAIN[b]))) : v;
  }
  return out;
}
export const defaultIrisHue = 200;
export function faceDefaults() {
  const fv = { irisHue: defaultIrisHue, irisAmt: 0, protect: true, roundIris: true };
  for (const g of Object.values(FACE_DEF))
    for (const [k, , lo] of g.ctl)
      if (lo === undefined) {
        if (SIDED.has(k)) {
          fv[k + 'L'] = 0;
          fv[k + 'R'] = 0;
        } else fv[k] = 0;
      }
  return fv;
}
export function resetFace() {
  state.fv = faceDefaults();
}
resetFace();
export const EYE = {
  R: {
    c: [33, 133],
    up: 159,
    lo: 145,
    iris: 468,
    ring: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    brow: [70, 63, 105, 66, 107],
  },
  L: {
    c: [263, 362],
    up: 386,
    lo: 374,
    iris: 473,
    ring: [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398],
    brow: [300, 293, 334, 296, 336],
  },
};
export const BROWS = [
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
];
export const NOSE = [168, 193, 122, 196, 3, 49, 129, 64, 98, 97, 2, 326, 327, 294, 358, 279, 248, 419, 351, 417];

export const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
export const INNER_LIPS = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
export const MOUTH_DEF = [
  ['hue', 'Hue', 0, 359],
  ['amount', 'Intensity', 0, 100],
  ['gloss', 'Gloss', 0, 100],
  ['teeth', 'Teeth', 0, 100],
];
export const emptyMouth = () => ({ hue: 0, amount: 0, gloss: 0, teeth: 0 });
state.mouth = emptyMouth();
export const SKIN_DEF = [
  ['lum', 'Brightness'],
  ['temp', 'Temperature'],
  ['tint', 'Tint'],
  ['sat', 'Saturation'],
  ['red', 'Redness'],
  ['unif', 'Even tone', 0, 100],
  ['tan', 'Tan'],
  ['smooth', 'Smooth', 0, 100],
  ['detail', 'Detail'],
  ['circles', 'Dark circles'],
];
export function skinDefaults() {
  return { moles: [], ...Object.fromEntries(SKIN_DEF.map(([k]) => [k, 0])) };
}
export function resetSkin() {
  Object.assign(state.sk, skinDefaults());
}
resetSkin();
// Projects without roundIris keep the oval irises they were saved with.
const stretchedEyes = v => ['eyeOpenL', 'eyeOpenR', 'eyeWidthL', 'eyeWidthR'].some(k => v[k]);
// Version 0.1.1 rejects roundIris and separate sides: store them only when they matter.
export function faceValues() {
  const { roundIris, ...values } = state.fv;
  for (const k of PAIRED)
    if (values[k + 'L'] === values[k + 'R']) {
      values[k] = values[k + 'L'];
      delete values[k + 'L'];
      delete values[k + 'R'];
    }
  if (roundIris !== !stretchedEyes(values)) values.roundIris = roundIris;
  return values;
}
export function readFaceValues(values = {}) {
  const fv = faceDefaults();
  // Older projects with existing warps must reopen with the original falloff.
  if (values.protect === undefined && Object.keys(values).some(k => k !== 'irisHue' && k !== 'irisAmt' && values[k]))
    fv.protect = false;
  fv.roundIris = !stretchedEyes(values);
  Object.assign(fv, values);
  for (const k of PAIRED)
    if (k in fv) {
      fv[k + 'L'] = fv[k + 'R'] = fv[k];
      delete fv[k];
    }
  return fv;
}
export const hairControls = [
  ['hue', 'Hue', 0, 359],
  ['sat', 'Saturation', 0, 100],
  ['light', 'Brightness', -100, 100],
  ['amt', 'Intensity', 0, 100],
];
