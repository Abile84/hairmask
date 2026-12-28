/* ---------- view ---------- */
function resize(){
  dpr=devicePixelRatio||1;
  const r=cv.getBoundingClientRect();
  cv.width=tmp.width=Math.round(r.width*dpr);
  cv.height=tmp.height=Math.round(r.height*dpr);
  draw();
}
new ResizeObserver(resize).observe(cv);
function cssSize(){const r=cv.getBoundingClientRect(); return [r.width,r.height];}
function fit(){
  if(!img) return;
  zoomAnim++;
  const [cw,ch]=cssSize();
  s=Math.min(cw/W,ch/H)*0.96; ox=(cw-W*s)/2; oy=(ch-H*s)/2; draw();
}
/* frame the face (landmarks + margin) in the free area right of the face panel, animated */
let zoomAnim=0, preFaceView=null;
function fitFace(){
  if(!img || !face) return;
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const [x,y] of face){ x0=Math.min(x0,x); y0=Math.min(y0,y); x1=Math.max(x1,x); y1=Math.max(y1,y); }
  const mx=(x1-x0)*0.3, my=(y1-y0)*0.25; x0-=mx; x1+=mx; y0-=my*1.3; y1+=my;
  const [cw,ch]=cssSize(), pr=$('fpanel').getBoundingClientRect(), cr=cv.getBoundingClientRect();
  const left=$('fpanel').classList.contains('on') ? Math.min(cw*0.5,pr.right-cr.left+12) : 0;
  const aw=cw-left, ns=Math.min(32,Math.min(aw/(x1-x0),ch/(y1-y0)));
  animateView(ns,left+aw/2-(x0+x1)/2*ns,ch/2-(y0+y1)/2*ns);
}
function animateView(ns,tx,ty){
  const s0=s, ox0=ox, oy0=oy, t0=performance.now(), id=++zoomAnim;
  const step=now=>{
    if(id!==zoomAnim) return;
    const t=Math.min(1,(now-t0)/220), k=t*t*(3-2*t);
    // interpolate the scale geometrically, the offsets through the same image point
    s=s0*Math.pow(ns/s0,k); ox=ox0+(tx-ox0)*k; oy=oy0+(ty-oy0)*k; draw();
    if(t<1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function zoomAt(px,py,f){
  zoomAnim++;
  const ns=Math.min(32,Math.max(0.02,s*f));
  ox=px-(px-ox)*ns/s; oy=py-(py-oy)*ns/s; s=ns; draw();
}
let raf=0;
function draw(){ if(!raf) raf=requestAnimationFrame(render); }
function render(){
  raf=0;
  ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle='#141414'; ctx.fillRect(0,0,cv.width,cv.height);
  if(!img){ updInfo(); return; }
  setCursor();
  const smooth=s<2;
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.imageSmoothingEnabled=smooth;
  if(showOrig){
    ctx.drawImage(img,ox,oy,W*s,H*s);
  }else if(view==='over'){
    ctx.drawImage(img,ox,oy,W*s,H*s);
    if(layers.hair && opac>0){
      tctx.setTransform(1,0,0,1,0,0); tctx.globalCompositeOperation='source-over';
      tctx.clearRect(0,0,tmp.width,tmp.height);
      tctx.setTransform(dpr,0,0,dpr,0,0); tctx.imageSmoothingEnabled=smooth;
      tctx.drawImage(layers.hair.c,ox,oy,W*s,H*s);
      tctx.globalCompositeOperation='source-in'; tctx.fillStyle=COLOR; tctx.fillRect(ox,oy,W*s,H*s);
      tctx.globalCompositeOperation='source-over';
      ctx.setTransform(1,0,0,1,0,0); ctx.globalAlpha=opac; ctx.drawImage(tmp,0,0); ctx.globalAlpha=1;
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
  }else if(view==='color'||view==='face'){
    ctx.drawImage(renderColor()?glC:img,ox,oy,W*s,H*s);
    if(splitOn()) drawSplit();
  }else{
    ctx.fillStyle='#000'; ctx.fillRect(ox,oy,W*s,H*s);
    if(layers.hair) ctx.drawImage(layers.hair.c,ox,oy,W*s,H*s);
  }
  if(showIrisEdit()) drawIrisEdit();
  drawFaceOutlines();
  syncLooks();
  if(ptr && !pan && !spaceDown && activeLayer() && !nearSplit(ptr.x)){
    const r=Math.max(1,size/2*s), sub=activeLayer()===freeLayer ? freeTool==='deflate'||freeTool==='restore' : (stroke?stroke.mode:curMode(ptr.alt))==='sub';
    ctx.lineWidth=3; ctx.strokeStyle='#000a';
    ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r,0,7); ctx.stroke();
    ctx.lineWidth=1.2; ctx.strokeStyle='#fff';
    ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r,0,7); ctx.stroke();
    if(!moleTool && hard>0 && hard<100 && r>6){
      ctx.setLineDash([3,3]); ctx.strokeStyle='#fffa';
      ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r*hard/100,0,7); ctx.stroke(); ctx.setLineDash([]);
    }
    if(stroke?.pen && penSize()){
      ctx.lineWidth=1; ctx.strokeStyle='#8ab4f8';
      ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r*brushScale(stroke.p),0,7); ctx.stroke();
    }
    ctx.strokeStyle='#fff'; ctx.lineWidth=1.5; ctx.beginPath();
    ctx.moveTo(ptr.x-4,ptr.y); ctx.lineTo(ptr.x+4,ptr.y);
    if(!sub){ ctx.moveTo(ptr.x,ptr.y-4); ctx.lineTo(ptr.x,ptr.y+4); }
    ctx.stroke();
  }
  updInfo();
}
/* before/after: original left of the divider, result right of it */
function splitOn(){ return split && !showOrig && (view==='color'||view==='face'); }
function nearSplit(px){ return splitOn() && Math.abs(px-splitX*cssSize()[0])<8; }
function drawSplit(){
  const [cw,ch]=cssSize(), x=Math.round(splitX*cw)+0.5;
  ctx.save(); ctx.beginPath(); ctx.rect(0,0,x,ch); ctx.clip();
  ctx.fillStyle='#141414'; ctx.fillRect(0,0,x,ch);   // hide the result behind transparent areas
  ctx.drawImage(img,ox,oy,W*s,H*s); ctx.restore();
  ctx.save();
  ctx.lineWidth=3; ctx.strokeStyle='#000a'; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,ch); ctx.stroke();
  ctx.lineWidth=1.5; ctx.strokeStyle='#fff'; ctx.stroke();
  const y=ch/2; ctx.beginPath(); ctx.arc(x,y,13,0,7); ctx.fillStyle='#1c1c1cd0'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x-3,y-5); ctx.lineTo(x-8,y); ctx.lineTo(x-3,y+5); ctx.moveTo(x+3,y-5); ctx.lineTo(x+8,y); ctx.lineTo(x+3,y+5); ctx.stroke();
  ctx.restore();
}
function toggleSplit(){
  split=!split;
  if(split && img){   // start in the middle of the visible part of the photo
    const cw=cssSize()[0], x0=Math.max(0,ox), x1=Math.min(cw,ox+W*s);
    if(x1>x0) splitX=(x0+x1)/2/cw;
  } $('vSplit').classList.toggle('on',split); cv.style.cursor=''; colorDirty=true; draw(); }
function updInfo(){
  if(!img){ $('info').textContent=''; return; }
  let t=`${W} × ${H} px · ${Math.round(s*100)}%`;
  if(tModel!=null) t+=` · ${tModel.toFixed(1)} s`;
  $('info').textContent=t; $('info').title=t;
}
