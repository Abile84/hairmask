import { HAIR_FINISH, defaultLights, state } from './state.js';
import {
  FACE_DEF,
  MOUTH_DEF,
  PAIRED,
  SIDED,
  SKIN_DEF,
  faceValues,
  faceValuesV1,
  hairControls,
  makeupSettings,
} from './settings.js';
import { SMAX } from './ui.js';
import { MAX_FACES, eachFace } from './faces.js';
import { irisValues } from './history.js';
import { fieldPatch } from './liquify.js';
import { HAIR_CHART, HAIR_REFLEXES } from './hair.js';
import { MAX_LOOKS, savedLooks } from './looks.js';

/* ---------- project (.hairmask) ----------
   One file: "HMPROJ1\n", uint32 LE length of a JSON header, the JSON, then the parts it lists
   (original photo bytes, edited mask as grayscale PNG). The face points are stored too, so the
   liquify and the iris ellipses come back exactly even if the face model changes. */
export const PMAGIC = 'HMPROJ1\n';
function pngBlob(c) {
  return new Promise((resolve, reject) =>
    c.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Could not save the mask.'));
    }, 'image/png'),
  );
}
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
// Canvas PNGs are RGBA. Keep the original single-channel, 8-bit mask format.
function pngChunk(type, data) {
  const bytes = new Uint8Array(12 + data.length),
    view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  let crc = -1;
  for (let i = 4; i < bytes.length - 4; i++) crc = (crc >>> 8) ^ CRC[(crc ^ bytes[i]) & 255];
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}
// Lets input events run. Timers would be throttled in hidden tabs.
function pause() {
  return new Promise(resolve => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      resolve();
    };
    c.port2.postMessage(0);
  });
}
export async function maskPNG(A = state.layers.hair.A) {
  const { W, H } = state;
  const header = new Uint8Array(13),
    view = new DataView(header.buffer);
  view.setUint32(0, W);
  view.setUint32(4, H);
  header[8] = 8;
  const rows = new Uint8Array((W + 1) * H); // filter byte 0 before each scanline
  for (let y = 0; y < H; y++) rows.set(A.subarray(y * W, (y + 1) * W), y * (W + 1) + 1);
  // Compression runs on this thread: feed it in small steps.
  const deflate = new CompressionStream('deflate'),
    writer = deflate.writable.getWriter();
  const write = async () => {
    for (let i = 0; i < rows.length; i += 2 ** 19) {
      await writer.write(rows.subarray(i, i + 2 ** 19));
      await pause();
    }
    await writer.close();
  };
  const [buffer] = await Promise.all([new Response(deflate.readable).arrayBuffer(), write()]);
  const compressed = new Uint8Array(buffer);
  return new Blob(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', compressed),
      pngChunk('IEND', new Uint8Array()),
    ],
    { type: 'image/png' },
  );
}
// The photo comes right after the header: autosave stores it apart from the rest.
// reuse: keep the encoded masks until maskChanged().
// HairMask 0.2.0 rejects the third shade: store it only when it was used.
const usesLights = () =>
  state.layers.lights?.modified || JSON.stringify(state.lights) !== JSON.stringify(defaultLights);
export async function projectParts(reuse = false) {
  const encode = (layer, run) => {
    if (!reuse) return run();
    if (!layer.png) {
      const png = (layer.png = run());
      png.catch(() => {
        if (layer.png === png) layer.png = null;
      });
    }
    return layer.png;
  };
  const list = [];
  eachFace(i => {
    list[i] = {
      values: faceValues(),
      points: state.face,
      iris: irisValues(),
      mouth: state.mouth,
      makeup: makeupSettings(state.makeup),
    };
  });
  const [first, ...others] = list;
  const meta = structuredClone({
    app: 'HairMask',
    v: 2,
    name: state.file.name,
    type: state.file.type,
    w: state.W,
    h: state.H,
    precise: state.precise,
    hairModified: state.layers.hair.modified,
    makeup: first.makeup,
    hair: { ...state.roots, tips: state.tips, ...(usesLights() ? { lights: state.lights } : {}) },
    skin: state.sk,
    mouth: first.mouth,
    face: { values: first.values, points: first.points, iris: first.iris },
  });
  if (others.length) meta.faces = structuredClone(others);
  if (state.looks.length) meta.looks = structuredClone(savedLooks());
  // Start all canvas snapshots before yielding to the picker or other edits.
  const entries = { image: state.file, mask: encode(state.layers.hair, () => maskPNG()) };
  if (state.fieldBox) {
    const { data, ...box } = fieldPatch(state.fieldBox);
    meta.field = box;
    entries.field = new Blob([data]);
  }
  if (state.layers.skin?.modified) entries.skinMask = encode(state.layers.skin, () => pngBlob(state.layers.skin.c));
  if (state.layers.lights?.modified) entries.lights = encode(state.layers.lights, () => maskPNG(state.layers.lights.A));
  if (state.irisFix) {
    meta.irisFix = { x: state.irisFix.x, y: state.irisFix.y };
    entries.irisFix = pngBlob(state.irisFix.c);
  }
  const parts = await Promise.all(Object.values(entries));
  meta.parts = Object.keys(entries).map((name, i) => [name, parts[i].size]);
  const js = new TextEncoder().encode(JSON.stringify(meta)),
    len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, js.length, true);
  const [image, ...tail] = parts;
  return { head: [PMAGIC, len, js], image, tail };
}
export async function projectBlob() {
  const { head, image, tail } = await projectParts();
  return new Blob([...head, image, ...tail], { type: 'application/octet-stream' });
}
// Checks shared by projects and presets. They throw before anything in the editor changes.
export const valid = {
  check(ok) {
    if (!ok) throw new Error('Invalid project data.');
  },
  range: (lo, hi) => v => Number.isFinite(v) && v >= lo && v <= hi,
  bool: v => typeof v === 'boolean',
  record(obj) {
    valid.check(obj && typeof obj === 'object' && !Array.isArray(obj));
  },
  settings(obj, rules) {
    valid.record(obj);
    for (const [key, value] of Object.entries(obj)) valid.check(Object.hasOwn(rules, key) && rules[key](value));
  },
  sliders(defs, suffix = '') {
    const rules = {};
    for (const [key, , lo = -100, hi = 100] of defs) rules[key + suffix] = valid.range(lo, hi);
    return rules;
  },
  skin(skin, w, h) {
    valid.settings(skin, {
      ...valid.sliders(SKIN_DEF),
      moles: list =>
        Array.isArray(list) &&
        list.every(
          p =>
            Array.isArray(p) &&
            p.length === 3 &&
            p.every(Number.isFinite) &&
            p[0] >= 0 &&
            p[0] < w &&
            p[1] >= 0 &&
            p[1] < h &&
            p[2] > 0 &&
            p[2] <= SMAX / 2,
        ),
    });
  },
  hair(hair) {
    const { range, bool, record, settings, sliders, check } = valid,
      percent = range(0, 100);
    const reflex = v => Number.isInteger(v) && v >= 0 && v < HAIR_REFLEXES.length;
    const hairRules = s => ({
      ...sliders(hairControls.concat(HAIR_FINISH), s),
      // The colour picker can generate fractional hues above the slider's 359.
      ['hue' + s]: v => Number.isFinite(v) && v >= 0 && v < 360,
      level: v => HAIR_CHART.some(shade => shade.level === v),
      primary: reflex,
      secondary: reflex,
      adaptive: bool,
      professional: bool,
      oldLift: range(-1, 1),
    });
    record(hair);
    const { tips: ends, lights: streaks, ...base } = hair;
    // Older colour pickers rounded some fully saturated colours just above 100.
    for (const [obj, key] of [
      [base, 'sat'],
      [ends, 'sat2'],
    ]) {
      if (range(100, 100 + 1e-10)(obj?.[key])) obj[key] = 100;
    }
    settings(base, { ...hairRules(''), lift: range(-1, 1) });
    if (base.lift !== undefined && base.sat === undefined) check(range(0, 1)(base.amt));
    if (ends !== undefined) settings(ends, { ...hairRules('2'), enabled: bool, transition: percent, feather: percent });
    if (streaks !== undefined) settings(streaks, { ...hairRules('3'), enabled: bool });
    return { ...base, tips: ends, lights: streaks };
  },
  faceValues(values) {
    const rules = { protect: valid.bool, roundIris: valid.bool };
    for (const group of Object.values(FACE_DEF)) {
      for (const def of group.ctl)
        for (const suffix of SIDED.has(def[0]) ? ['L', 'R'] : ['']) Object.assign(rules, valid.sliders([def], suffix));
      Object.assign(rules, valid.sliders(group.ctl.filter(([k]) => PAIRED.includes(k))));
    }
    valid.settings(values, rules);
    valid.check(!PAIRED.some(k => k in values && (k + 'L' in values || k + 'R' in values)));
  },
};
export function validateProject(m, file, start) {
  const { check, range, bool, record, settings, sliders } = valid;
  record(m);
  if (m.app !== 'HairMask' || ![1, 2].includes(m.v)) throw new Error('Unsupported project version.');
  check(typeof m.name === 'string' && typeof m.type === 'string' && [0, 1, 2].includes(m.precise));
  check([m.w, m.h].every(v => Number.isSafeInteger(v) && v > 0));
  if (m.hairModified !== undefined) check(bool(m.hairModified));
  valid.skin(m.skin, m.w, m.h);
  if (m.mouth !== undefined) settings(m.mouth, sliders(MOUTH_DEF));
  m.hair = valid.hair(m.hair);
  record(m.face);
  valid.faceValues(m.face.values);
  if (m.v === 1) m.face.values = faceValuesV1(m.face.values);
  // Landmarks may extend beyond the photo when a face is partially cropped.
  const extent = 2 * Math.max(m.w, m.h);
  const point = p => Array.isArray(p) && p.length === 2 && p.every(range(-extent, extent));
  const geometry = ({ points, iris }) => {
    if (points != null) check(Array.isArray(points) && points.length === 478 && points.every(point));
    if (iris == null) return;
    record(iris);
    check(points && Object.keys(iris).every(k => k === 'L' || k === 'R'));
    for (const g of Object.values(iris)) {
      record(g);
      check(point(g.c) && point(g.pc) && [g.rx, g.ry, g.prx, g.pry].every(range(0, extent)));
    }
  };
  geometry(m.face);
  if (m.faces !== undefined) {
    check(m.face.points && Array.isArray(m.faces) && m.faces.length < MAX_FACES);
    for (const f of m.faces) {
      record(f);
      check(f.points);
      geometry(f);
      valid.faceValues(f.values);
      settings(f.mouth, sliders(MOUTH_DEF));
      record(f.makeup);
    }
  }
  if (m.looks !== undefined) {
    check(Array.isArray(m.looks) && m.looks.length <= MAX_LOOKS);
    for (const look of m.looks) {
      record(look);
      check(typeof look.name === 'string' && look.name && look.name.length <= 60);
      check(
        typeof look.thumb === 'string' &&
          look.thumb.length < 65536 &&
          /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(look.thumb),
      );
      look.hair = valid.hair(look.hair);
      valid.skin(look.skin, m.w, m.h);
      check(Array.isArray(look.faces) && look.faces.length > 0 && look.faces.length <= MAX_FACES);
      for (const f of look.faces) {
        record(f);
        valid.faceValues(f.values);
        settings(f.mouth, sliders(MOUTH_DEF));
        record(f.makeup);
        geometry({ points: m.face.points, iris: f.iris });
      }
    }
  }
  const parts = Object.create(null);
  check(Array.isArray(m.parts));
  for (const entry of m.parts) {
    check(Array.isArray(entry) && entry.length === 2);
    const [key, size] = entry;
    check(['image', 'mask', 'skinMask', 'lights', 'field', 'irisFix'].includes(key) && !parts[key]);
    check(Number.isSafeInteger(size) && size > 0 && size <= file.size - start);
    parts[key] = file.slice(start, start + size);
    start += size;
  }
  check(parts.image && parts.mask && start === file.size);
  check(!!parts.field === (m.field != null) && !!parts.irisFix === (m.irisFix != null));
  return parts;
}
