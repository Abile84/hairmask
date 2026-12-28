/* ---------- brush ----------
   Dabs go into a grayscale stroke buffer with 'lighten' (max), not on top of each other:
   stacked semi-transparent dabs would add up to a hard edge whatever the hardness. */
function penToggle(id){
  const button=$(id), key='hairmask.'+id;
  let enabled=true;
  try{ enabled=localStorage.getItem(key)!=='0'; }catch{}
  function sync(){
    button.classList.toggle('on',enabled);
    button.setAttribute('aria-pressed',String(enabled));
  }
  sync();
  button.onclick=()=>{
    enabled=!enabled; sync();
    try{ localStorage.setItem(key,enabled?'1':'0'); }catch{}
    draw();
  };
  return ()=>enabled;
}
const penSize=penToggle('penSize'), penOpacity=penToggle('penOpacity');
document.addEventListener('pointerdown',function detectPen(e){
  if(e.pointerType!=='pen') return;
  $('bar').classList.add('hasPen');
  document.removeEventListener('pointerdown',detectPen,true);
},true);
const pressure=e=>e.pointerType==='pen'?e.pressure**1.5:1;
const brushScale=p=>penSize()?0.1+0.9*p:1;
let stamp=null, stampKey='';
const shade=document.createElement('canvas').getContext('2d',{alpha:false});
function getStamp(){
  const key=state.size+'|'+state.hard;
  if(key===stampKey) return stamp;
  const d=Math.ceil(state.size)+2, c=document.createElement('canvas'); c.width=c.height=d;
  const g=c.getContext('2d'), r=state.size/2, cx=d/2;
  g.fillStyle='#000'; g.fillRect(0,0,d,d);
  if(state.hard>=100 || r<1.5){ g.fillStyle='#fff'; g.beginPath(); g.arc(cx,cx,r,0,7); g.fill(); }
  else{
    const h=state.hard/100, gr=g.createRadialGradient(cx,cx,0,cx,cx,r), v=a=>{const n=Math.round(255*a); return `rgb(${n},${n},${n})`;};
    gr.addColorStop(0,'#fff');
    if(h>0) gr.addColorStop(h,'#fff');
    for(let i=1;i<=8;i++){ const t=i/8; gr.addColorStop(h+(1-h)*t,v(1-t*t*(3-2*t))); }
    g.fillStyle=gr; g.fillRect(0,0,d,d);
  }
  stamp=c; stampKey=key; return c;
}
function grow(b,x0,y0,x1,y1){ b.x0=Math.min(b.x0,x0); b.y0=Math.min(b.y0,y0); b.x1=Math.max(b.x1,x1); b.y1=Math.max(b.y1,y1); }
function dab(x,y,p){
  if(state.stroke.layer===freeLayer) return freeDab(state.stroke,x,y,p);
  const opacity=penOpacity()?Math.round(255*p):255;
  if(!opacity) return;
  const st=getStamp(), d=st.width*brushScale(p), o=d/2;
  if(opacity===255) state.sctx.drawImage(st,x-o,y-o,d,d);
  else{
    // Lighten needs opaque gray. Applying alpha directly would build up on repeated passes.
    const n=Math.ceil(d);
    if(shade.canvas.width<n || shade.canvas.height<n) shade.canvas.width=shade.canvas.height=st.width;
    shade.drawImage(st,0,0,n,n);
    shade.globalAlpha=1-opacity/255;
    shade.fillRect(0,0,n,n);
    shade.globalAlpha=1;
    state.sctx.drawImage(shade.canvas,0,0,n,n,x-o,y-o,d,d);
  }
  grow(state.stroke,x-o,y-o,x+o,y+o);
  if(!state.stroke.dirty) state.stroke.dirty={x0:1e9,y0:1e9,x1:-1e9,y1:-1e9};
  grow(state.stroke.dirty,x-o,y-o,x+o,y+o);
}
// mask = stroke-start mask combined with the stroke coverage, over the area touched since the last flush
function flush(){
  const b=state.stroke&&state.stroke.dirty; if(!b) return;
  state.stroke.dirty=null;
  const x0=Math.max(0,Math.floor(b.x0)), y0=Math.max(0,Math.floor(b.y0));
  const x1=Math.min(state.W,Math.ceil(b.x1)), y1=Math.min(state.H,Math.ceil(b.y1));
  if(x1<=x0 || y1<=y0) return;
  const {layer}=state.stroke;
  const w=x1-x0, h=y1-y0, sd=state.sctx.getImageData(x0,y0,w,h).data, out=layer.ctx.createImageData(w,h), o=out.data;
  const add=state.stroke.mode==='add';
  for(let j=0,p=0;j<h;j++){
    for(let i=0,bi=(y0+j)*state.W+x0;i<w;i++,bi++,p+=4){
      const sv=sd[p], bv=layer.A[bi];
      o[p]=o[p+1]=o[p+2]=255;
      o[p+3]=add ? bv+((sv*(255-bv)+127)/255|0) : ((bv*(255-sv)+127)/255|0);
    }
  }
  layer.ctx.putImageData(out,x0,y0);
  maskChanged(layer.name);
}
function readAlpha(layer,x,y,w,h){
  if(layer.name==='hair'){ layer.axis=layer.profile=layer.curveKey=null; state.colorDirty=true; }
  const d=layer.ctx.getImageData(x,y,w,h).data;
  for(let j=0,p=3;j<h;j++) for(let i=0,bi=(y+j)*state.W+x;i<w;i++,bi++,p+=4) layer.A[bi]=d[p];
}
// History keeps only the alpha of hair and skin: a quarter of the RGBA pixels.
function alphaCopy(layer,x,y,w,h){
  const d=new Uint8Array(w*h);
  for(let j=0;j<h;j++) d.set(layer.A.subarray((y+j)*state.W+x,(y+j)*state.W+x+w),j*w);
  return d;
}
function alphaImage(d,w,h){
  const im=new ImageData(w,h), o=im.data;
  for(let i=0,p=0;i<d.length;i++,p+=4){ o[p]=o[p+1]=o[p+2]=255; o[p+3]=d[i]; }
  return im;
}
function strokeTo(x,y,p){
  const st=state.stroke, dx=x-st.x, dy=y-st.y, dist=Math.hypot(dx,dy);
  const step=v=>Math.max(0.5,state.size*brushScale(v)*0.08);
  let t=-st.rem, sp=step(st.p);
  while(dist>0 && t+sp<=dist){
    t+=sp;
    const f=t/dist, v=st.p+(p-st.p)*f;
    dab(st.x+dx*f,st.y+dy*f,v);
    sp=step(v);
  }
  // A stationary pen can change pressure without travelling a full step.
  if(p!==st.p && t<dist){ dab(x,y,p); t=dist; }
  st.rem=dist-t; st.x=x; st.y=y; st.p=p;
}
function curMode(inv){ return inv ? (state.mode==='add'?'sub':'add') : state.mode; }
function toImg(e){ const r=cv.getBoundingClientRect(); const px=e.clientX-r.left, py=e.clientY-r.top; return [px,py,(px-state.ox)/state.s,(py-state.oy)/state.s]; }

cv.addEventListener('pointerdown',e=>{
  if(!state.img || state.stroke) return;
  const [px,py,ix,iy]=toImg(e);
  if(e.button===1 || state.spaceDown){ e.preventDefault(); state.zoomAnim++; state.pan={x:px,y:py,ox:state.ox,oy:state.oy}; cv.setPointerCapture(e.pointerId); cv.className='pan'; return; }
  if(e.button===0 && nearSplit(px)){ state.splitDrag=true; cv.setPointerCapture(e.pointerId); return; }
  const ih=e.button===0 && hitIris(px,py);
  if(ih){
    const {inv}=warpFns(), G=state.irisGeom[ih.S];
    state.irisDrag={before:editState(),S:ih.S,kind:ih.kind,m0:inv([ix,iy]),c0:[...G.c],pc0:[...G.pc],x:px,y:py,moved:false};
    cv.setPointerCapture(e.pointerId); return;
  }
  if(editingFreckles() && (e.button===0 || e.button===2)){
    placeFreckle(warpFns().inv([ix,iy]),e.button===2); return;
  }
  const other=e.button===0 ? faceAt(ix,iy) : -1;
  if(other>=0 && other!==faceIndex){ selectFace(other); return; }
  const layer=activeLayer();
  if(!layer || (e.button!==0 && e.button!==2)) return;
  if(moleTool && layer===state.layers.skin){
    placeMole(ix,iy,e.button===2||curMode(e.altKey)==='sub'); return;
  }
  if(layer===freeLayer){
    if(e.button!==0) return;
    cv.setPointerCapture(e.pointerId);
    state.ptr={x:px,y:py,alt:false};
    state.stroke={layer,tool:state.freeTool,applied:0,x:ix,y:iy,lastX:ix,lastY:iy,rem:0,p:pressure(e),
      pen:e.pointerType==='pen',id:e.pointerId,inv:p=>p,source:warpFns().last.inv,
      box:state.fieldBox && {...state.fieldBox},tiles:new Map()};
    dab(ix,iy,state.stroke.p); draw(); return;
  }
  if(!layer.A){
    layer.A=new Uint8Array(state.W*state.H);
    if(layer.name==='iris') readIrisAlpha(); else readAlpha(layer,0,0,state.W,state.H);
  }
  const inv=layer.name==='iris' ? warpFns().inv : p=>p;
  const [x,y]=inv([ix,iy]);
  cv.setPointerCapture(e.pointerId);
  state.sctx.globalCompositeOperation='source-over'; state.sctx.fillStyle='#000'; state.sctx.fillRect(0,0,state.W,state.H);
  state.sctx.globalCompositeOperation='lighten';
  state.ptr={x:px,y:py,alt:e.altKey};
  state.stroke={layer,inv,x,y,rem:0,p:pressure(e),pen:e.pointerType==='pen',id:e.pointerId,
    mode:curMode(e.button===2||e.altKey),x0:1e9,y0:1e9,x1:-1e9,y1:-1e9,dirty:null};
  dab(x,y,state.stroke.p); flush(); draw();
});
cv.addEventListener('pointermove',e=>{
  if(state.stroke && state.stroke.id!==e.pointerId) return;
  const [px,py,ix,iy]=toImg(e);
  state.ptr={x:px,y:py,alt:e.altKey};
  if(state.pan){ state.ox=state.pan.ox+px-state.pan.x; state.oy=state.pan.oy+py-state.pan.y; draw(); return; }
  if(state.splitDrag){ state.splitX=Math.max(0,Math.min(1,px/cssSize()[0])); draw(); return; }
  if(state.irisDrag){ if(Math.hypot(px-state.irisDrag.x,py-state.irisDrag.y)>3) state.irisDrag.moved=true; if(state.irisDrag.moved) dragIris(px,py,e.shiftKey); return; }
  if(state.view==='face'||state.view==='color'){
    const h=nearSplit(px)?{kind:'split'}:state.view==='face'?hitIris(px,py):null;
    cv.style.cursor=!h?'':h.kind==='split'?'ew-resize':(h.kind==='move'||h.kind==='pmove')?'move':'pointer';
    state.hoverFace=h?-1:faceAt(ix,iy);
    if(state.hoverFace>=0 && state.hoverFace!==faceIndex) cv.style.cursor='pointer';
  }
  if(state.stroke){
    const evs=e.getCoalescedEvents?.();
    for(const ev of (evs&&evs.length?evs:[e])){ const [,,ix,iy]=toImg(ev); strokeTo(...state.stroke.inv([ix,iy]),pressure(ev)); }
    flush();
  }
  draw();
});
function endStroke(e){
  if(e && state.stroke && state.stroke.id!==e.pointerId) return;
  if(state.pan){ state.pan=null; setCursor(); }
  state.splitDrag=false;
  if(state.irisDrag && !state.irisDrag.moved && (state.irisDrag.kind==='move'||state.irisDrag.kind==='pmove')){
    // two clicks (no drag) at the same spot inside an iris: back to the automatic iris
    const now=performance.now(), lc=state.lastCentre, d=state.irisDrag;
    state.lastCentre={S:d.S,t:now,x:d.x,y:d.y};
    if(lc && lc.S===d.S && now-lc.t<400 && Math.hypot(lc.x-d.x,lc.y-d.y)<6){ state.lastCentre=null; resetIrisGeom(d.S); touch(); draw(); }
  }else if(state.irisDrag) state.lastCentre=null;
  if(state.irisDrag) recordEdit(state.irisDrag.before);
  state.irisDrag=null;
  if(!state.stroke) return;
  flush();
  const b=state.stroke; state.stroke=null;
  if(b.layer===freeLayer){
    if(b.tool==='push' && (b.x!==b.lastX || b.y!==b.lastY)){
      freeDab(b,b.x,b.y,b.p);
    }
    if(b.changed){
      pushUndo({kind:'free',box:b.box,patches:[...b.tiles.values()]});
      touch();
    }
    draw(); return;
  }
  const x0=Math.max(0,Math.floor(b.x0)), y0=Math.max(0,Math.floor(b.y0));
  const x1=Math.min(state.W,Math.ceil(b.x1)), y1=Math.min(state.H,Math.ceil(b.y1));
  if(x1>x0 && y1>y0){
    const {layer}=b, w=x1-x0, h=y1-y0;
    let d;
    if(layer.name==='iris') d=commitIrisStroke(x0,y0,w,h,b.mode);
    else{
      d=alphaCopy(layer,x0,y0,w,h);
      readAlpha(layer,x0,y0,w,h);
      skinStats();
    }
    pushUndo({kind:'mask',layer:layer.name,x:x0,y:y0,w,h,d,modified:layer.modified});
    layer.modified=true;
    touch(layer.name==='hair');
  }
  updButtons(); draw();
}
cv.addEventListener('pointerup',endStroke);
cv.addEventListener('pointercancel',endStroke);
cv.addEventListener('pointerleave',()=>{ if(!state.stroke&&!state.pan){ state.ptr=null; state.hoverFace=-1; draw(); } });
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('wheel',e=>{
  e.preventDefault(); if(!state.img) return;
  const d=Math.sign(e.deltaY||e.deltaX); if(!d) return;
  if(e.shiftKey) setSize(d<0?Math.max(state.size+1,state.size*1.1):Math.min(state.size-1,state.size/1.1));
  else if(e.ctrlKey) setHard(state.hard-d*5);
  else { const [px,py]=toImg(e); zoomAt(px,py,d<0?1.2:1/1.2); }
},{passive:false});
