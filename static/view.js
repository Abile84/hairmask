/* ---------- view ---------- */
function resize(){
  state.dpr=devicePixelRatio||1;
  const r=cv.getBoundingClientRect();
  cv.width=tmp.width=Math.round(r.width*state.dpr);
  cv.height=tmp.height=Math.round(r.height*state.dpr);
  draw();
}
new ResizeObserver(resize).observe(cv);
function cssSize(){const r=cv.getBoundingClientRect(); return [r.width,r.height];}
function fit(){
  if(!state.img) return;
  state.zoomAnim++;
  const [cw,ch]=cssSize();
  state.s=Math.min(cw/state.W,ch/state.H)*0.96; state.ox=(cw-state.W*state.s)/2; state.oy=(ch-state.H*state.s)/2; draw();
}
/* frame the face (landmarks + margin) in the free area right of the face panel, animated */
function fitFace(){
  if(!state.img || !state.face) return;
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const [x,y] of state.face){ x0=Math.min(x0,x); y0=Math.min(y0,y); x1=Math.max(x1,x); y1=Math.max(y1,y); }
  const mx=(x1-x0)*0.3, my=(y1-y0)*0.25; x0-=mx; x1+=mx; y0-=my*1.3; y1+=my;
  const [cw,ch]=cssSize(), pr=$('fpanel').getBoundingClientRect(), cr=cv.getBoundingClientRect();
  const left=$('fpanel').classList.contains('on') ? Math.min(cw*0.5,pr.right-cr.left+12) : 0;
  const aw=cw-left, ns=Math.min(32,Math.min(aw/(x1-x0),ch/(y1-y0)));
  animateView(ns,left+aw/2-(x0+x1)/2*ns,ch/2-(y0+y1)/2*ns);
}
function animateView(ns,tx,ty){
  const s0=state.s, ox0=state.ox, oy0=state.oy, t0=performance.now(), id=++state.zoomAnim;
  const step=now=>{
    if(id!==state.zoomAnim) return;
    const t=Math.min(1,(now-t0)/220), k=t*t*(3-2*t);
    // interpolate the scale geometrically, the offsets through the same image point
    state.s=s0*Math.pow(ns/s0,k); state.ox=ox0+(tx-ox0)*k; state.oy=oy0+(ty-oy0)*k; draw();
    if(t<1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function zoomAt(px,py,f){
  state.zoomAnim++;
  const ns=Math.min(32,Math.max(0.02,state.s*f));
  state.ox=px-(px-state.ox)*ns/state.s; state.oy=py-(py-state.oy)*ns/state.s; state.s=ns; draw();
}
let raf=0;
function draw(){ if(!raf) raf=requestAnimationFrame(render); }
function render(){
  raf=0;
  ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle='#141414'; ctx.fillRect(0,0,cv.width,cv.height);
  if(!state.img){ updInfo(); return; }
  setCursor();
  const smooth=state.s<2;
  ctx.setTransform(state.dpr,0,0,state.dpr,0,0); ctx.imageSmoothingEnabled=smooth;
  if(state.showOrig){
    ctx.drawImage(state.img,state.ox,state.oy,state.W*state.s,state.H*state.s);
  }else if(state.view==='over'){
    ctx.drawImage(state.img,state.ox,state.oy,state.W*state.s,state.H*state.s);
    if(state.layers.hair && state.opac>0){
      tctx.setTransform(1,0,0,1,0,0); tctx.globalCompositeOperation='source-over';
      tctx.clearRect(0,0,tmp.width,tmp.height);
      tctx.setTransform(state.dpr,0,0,state.dpr,0,0); tctx.imageSmoothingEnabled=smooth;
      tctx.drawImage(state.layers.hair.c,state.ox,state.oy,state.W*state.s,state.H*state.s);
      tctx.globalCompositeOperation='source-in'; tctx.fillStyle=COLOR; tctx.fillRect(state.ox,state.oy,state.W*state.s,state.H*state.s);
      tctx.globalCompositeOperation='source-over';
      ctx.setTransform(1,0,0,1,0,0); ctx.globalAlpha=state.opac; ctx.drawImage(tmp,0,0); ctx.globalAlpha=1;
      ctx.setTransform(state.dpr,0,0,state.dpr,0,0);
    }
  }else if(state.view==='color'||state.view==='face'){
    ctx.drawImage(renderColor()?glC:state.img,state.ox,state.oy,state.W*state.s,state.H*state.s);
    if(splitOn()) drawSplit();
  }else{
    ctx.fillStyle='#000'; ctx.fillRect(state.ox,state.oy,state.W*state.s,state.H*state.s);
    if(state.layers.hair) ctx.drawImage(state.layers.hair.c,state.ox,state.oy,state.W*state.s,state.H*state.s);
  }
  if(showIrisEdit()) drawIrisEdit();
  drawFaceOutlines();
  syncLooks();
  if(state.ptr && !state.pan && !state.spaceDown && activeLayer() && !nearSplit(state.ptr.x)){
    const r=Math.max(1,state.size/2*state.s), sub=activeLayer()===freeLayer ? state.freeTool==='deflate'||state.freeTool==='restore' : (state.stroke?state.stroke.mode:curMode(state.ptr.alt))==='sub';
    ctx.lineWidth=3; ctx.strokeStyle='#000a';
    ctx.beginPath(); ctx.arc(state.ptr.x,state.ptr.y,r,0,7); ctx.stroke();
    ctx.lineWidth=1.2; ctx.strokeStyle='#fff';
    ctx.beginPath(); ctx.arc(state.ptr.x,state.ptr.y,r,0,7); ctx.stroke();
    if(!moleTool && state.hard>0 && state.hard<100 && r>6){
      ctx.setLineDash([3,3]); ctx.strokeStyle='#fffa';
      ctx.beginPath(); ctx.arc(state.ptr.x,state.ptr.y,r*state.hard/100,0,7); ctx.stroke(); ctx.setLineDash([]);
    }
    if(state.stroke?.pen && penSize()){
      ctx.lineWidth=1; ctx.strokeStyle='#8ab4f8';
      ctx.beginPath(); ctx.arc(state.ptr.x,state.ptr.y,r*brushScale(state.stroke.p),0,7); ctx.stroke();
    }
    ctx.strokeStyle='#fff'; ctx.lineWidth=1.5; ctx.beginPath();
    ctx.moveTo(state.ptr.x-4,state.ptr.y); ctx.lineTo(state.ptr.x+4,state.ptr.y);
    if(!sub){ ctx.moveTo(state.ptr.x,state.ptr.y-4); ctx.lineTo(state.ptr.x,state.ptr.y+4); }
    ctx.stroke();
  }
  updInfo();
}
/* before/after: original left of the divider, result right of it */
function splitOn(){ return state.split && !state.showOrig && (state.view==='color'||state.view==='face'); }
function nearSplit(px){ return splitOn() && Math.abs(px-state.splitX*cssSize()[0])<8; }
function drawSplit(){
  const [cw,ch]=cssSize(), x=Math.round(state.splitX*cw)+0.5;
  ctx.save(); ctx.beginPath(); ctx.rect(0,0,x,ch); ctx.clip();
  ctx.fillStyle='#141414'; ctx.fillRect(0,0,x,ch);   // hide the result behind transparent areas
  ctx.drawImage(state.img,state.ox,state.oy,state.W*state.s,state.H*state.s); ctx.restore();
  ctx.save();
  ctx.lineWidth=3; ctx.strokeStyle='#000a'; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,ch); ctx.stroke();
  ctx.lineWidth=1.5; ctx.strokeStyle='#fff'; ctx.stroke();
  const y=ch/2; ctx.beginPath(); ctx.arc(x,y,13,0,7); ctx.fillStyle='#1c1c1cd0'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x-3,y-5); ctx.lineTo(x-8,y); ctx.lineTo(x-3,y+5); ctx.moveTo(x+3,y-5); ctx.lineTo(x+8,y); ctx.lineTo(x+3,y+5); ctx.stroke();
  ctx.restore();
}
function toggleSplit(){
  state.split=!state.split;
  if(state.split && state.img){   // start in the middle of the visible part of the photo
    const cw=cssSize()[0], x0=Math.max(0,state.ox), x1=Math.min(cw,state.ox+state.W*state.s);
    if(x1>x0) state.splitX=(x0+x1)/2/cw;
  } $('vSplit').classList.toggle('on',state.split); cv.style.cursor=''; state.colorDirty=true; draw(); }
function updInfo(){
  if(!state.img){ $('info').textContent=''; return; }
  let t=`${state.W} × ${state.H} px · ${Math.round(state.s*100)}%`;
  if(state.tModel!=null) t+=` · ${state.tModel.toFixed(1)} s`;
  $('info').textContent=t; $('info').title=t;
}
