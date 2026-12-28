import { state } from './state.js';

/* ---------- WebGL context, textures and programs ---------- */
export let gl = null,
  glC = null;
export let pColor = null; // colour pass, whose uniforms are set by several files
export function openContext(lost, restored) {
  glC = document.createElement('canvas');
  gl = glC.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false });
  glC.addEventListener('webglcontextlost', lost);
  glC.addEventListener('webglcontextrestored', restored);
}
export function setColorProgram(program) {
  pColor = program;
}
export function newProgram(vs, fs, names) {
  const pr = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const o = gl.createShader(type);
    gl.shaderSource(o, src);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
    gl.attachShader(pr, o);
  }
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const u = { pr };
  for (const n of names) u[n] = gl.getUniformLocation(pr, n);
  u.loc = gl.getAttribLocation(pr, 'p');
  return u;
}
export function newTexture(filter) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, filter],
    [gl.TEXTURE_MAG_FILTER, filter],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
export function faceTextures() {
  gl.activeTexture(gl.TEXTURE6); // free between passes
  state.texGuard = newTexture(gl.LINEAR);
  upload(6, state.texGuard, null);
  state.texMakeup = newTexture(gl.LINEAR);
  upload(6, state.texMakeup, null);
  state.texMouth = newTexture(gl.NEAREST);
  upload(6, state.texMouth, null);
}
export function upload(unit, t, src) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}
