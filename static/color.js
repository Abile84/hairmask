/* ---------- colour conversions ---------- */
export function hsv(h, s) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return 1 - s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}
export function dyeColor(h, k) {
  // dye transmission (linear), brightest channel = 1
  const lin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const dens = 0.4 + 1.2 * k,
    t = hsv(h, 0.9).map(c => Math.pow(Math.max(lin(c), 0.02), dens)),
    m = Math.max(...t);
  return t.map(c => c / m);
}
export function lab(r, g, b) {
  // sRGB 0..255 -> Oklab
  const L = v => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  r = L(r);
  g = L(g);
  b = L(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
// HSL lightness 0..1 maps to the signed slider. Preserve fractional
// coordinates so converting an arbitrary HEX to sliders and back is lossless.
export function hairRGB(t, s = '') {
  const l = (t['light' + s] + 100) / 200,
    a = (Math.min(l, 1 - l) * t['sat' + s]) / 100;
  return hsv(t['hue' + s], 1).map(c => l + a * (2 * c - 1));
}
export function hairStrength(amount, oldLift) {
  return oldLift == null ? amount / 100 : Math.min(1, (1.6 * amount) / 100);
}
