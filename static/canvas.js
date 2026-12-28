import { $, COLOR, activeLayer, ctx, cv, draw, freeLayer, hooks, state, tctx, tmp } from './state.js';
import { glC } from './gl.js';
import { brushScale, penSize, setCursor } from './ui.js';
import { cssSize, nearSplit, splitOn } from './view.js';
import { drawIrisEdit, showIrisEdit } from './iris.js';
import { curMode } from './stroke.js';
import { renderColor } from './webgl.js';
import { drawFaceOutlines } from './panels.js';
import { syncLooks } from './looks.js';

/* ---------- drawing the canvas ---------- */
function resize() {
  state.dpr = devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  cv.width = tmp.width = Math.round(r.width * state.dpr);
  cv.height = tmp.height = Math.round(r.height * state.dpr);
  draw();
}
new ResizeObserver(resize).observe(cv);
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (!state.img) {
    updInfo();
    return;
  }
  setCursor();
  const smooth = state.s < 2;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.imageSmoothingEnabled = smooth;
  if (state.showOrig) {
    ctx.drawImage(state.img, state.ox, state.oy, state.W * state.s, state.H * state.s);
  } else if (state.view === 'over') {
    ctx.drawImage(state.img, state.ox, state.oy, state.W * state.s, state.H * state.s);
    if (state.layers.hair && state.opac > 0) {
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.globalCompositeOperation = 'source-over';
      tctx.clearRect(0, 0, tmp.width, tmp.height);
      tctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      tctx.imageSmoothingEnabled = smooth;
      tctx.drawImage(state.layers.hair.c, state.ox, state.oy, state.W * state.s, state.H * state.s);
      tctx.globalCompositeOperation = 'source-in';
      tctx.fillStyle = COLOR;
      tctx.fillRect(state.ox, state.oy, state.W * state.s, state.H * state.s);
      tctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = state.opac;
      ctx.drawImage(tmp, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    }
  } else if (state.view === 'color' || state.view === 'face') {
    ctx.drawImage(renderColor() ? glC : state.img, state.ox, state.oy, state.W * state.s, state.H * state.s);
    if (splitOn()) drawSplit();
  } else {
    ctx.fillStyle = '#000';
    ctx.fillRect(state.ox, state.oy, state.W * state.s, state.H * state.s);
    if (state.layers.hair) ctx.drawImage(state.layers.hair.c, state.ox, state.oy, state.W * state.s, state.H * state.s);
  }
  if (showIrisEdit()) drawIrisEdit();
  drawFaceOutlines();
  syncLooks();
  if (state.ptr && !state.pan && !state.spaceDown && activeLayer() && !nearSplit(state.ptr.x)) {
    const r = Math.max(1, (state.size / 2) * state.s),
      sub =
        activeLayer() === freeLayer
          ? state.freeTool === 'deflate' || state.freeTool === 'restore'
          : (state.stroke ? state.stroke.mode : curMode(state.ptr.alt)) === 'sub';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000a';
    ctx.beginPath();
    ctx.arc(state.ptr.x, state.ptr.y, r, 0, 7);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(state.ptr.x, state.ptr.y, r, 0, 7);
    ctx.stroke();
    if (!state.moleTool && state.hard > 0 && state.hard < 100 && r > 6) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#fffa';
      ctx.beginPath();
      ctx.arc(state.ptr.x, state.ptr.y, (r * state.hard) / 100, 0, 7);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (state.stroke?.pen && penSize()) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#8ab4f8';
      ctx.beginPath();
      ctx.arc(state.ptr.x, state.ptr.y, r * brushScale(state.stroke.p), 0, 7);
      ctx.stroke();
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(state.ptr.x - 4, state.ptr.y);
    ctx.lineTo(state.ptr.x + 4, state.ptr.y);
    if (!sub) {
      ctx.moveTo(state.ptr.x, state.ptr.y - 4);
      ctx.lineTo(state.ptr.x, state.ptr.y + 4);
    }
    ctx.stroke();
  }
  updInfo();
}
function drawSplit() {
  const [cw, ch] = cssSize(),
    x = Math.round(state.splitX * cw) + 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, x, ch);
  ctx.clip();
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, x, ch); // hide the result behind transparent areas
  ctx.drawImage(state.img, state.ox, state.oy, state.W * state.s, state.H * state.s);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#000a';
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, ch);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  const y = ch / 2;
  ctx.beginPath();
  ctx.arc(x, y, 13, 0, 7);
  ctx.fillStyle = '#1c1c1cd0';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 3, y - 5);
  ctx.lineTo(x - 8, y);
  ctx.lineTo(x - 3, y + 5);
  ctx.moveTo(x + 3, y - 5);
  ctx.lineTo(x + 8, y);
  ctx.lineTo(x + 3, y + 5);
  ctx.stroke();
  ctx.restore();
}
function updInfo() {
  if (!state.img) {
    $('info').textContent = '';
    return;
  }
  let t = `${state.W} × ${state.H} px · ${Math.round(state.s * 100)}%`;
  if (state.tModel != null) t += ` · ${state.tModel.toFixed(1)} s`;
  $('info').textContent = t;
  $('info').title = t;
}
hooks.render = render;
