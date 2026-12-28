/* ---------- several faces ----------
   The editor works on one face at a time through globals such as face, fv and makeup.
   switchFace swaps them with the entry of another face. faces[0], the largest, also sets the
   direction of the hair and is the only face in projects saved before faces were selectable. */
const MAX_FACES=10;   // same limit as segment.py
let faces=[{}], faceIndex=0;
let shownFace=0, hoverFace=-1;   // face selected by the user while each one is drawn; face under the pointer
function faceEntry(){
  return {face,fv,irisData,irisGeom,irisAng,mouth,mouthBox,makeup,makeupPoints,makeupBox,
    detailTiles,contours,guardCache,texGuard,texMouth,texMakeup};
}
function newFace(points){
  return {face:points,fv:faceDefaults(),irisData:null,irisGeom:null,irisAng:0,mouth:emptyMouth(),mouthBox:null,
    makeup:makeupSettings(),makeupPoints:null,makeupBox:null,detailTiles:null,contours:null,guardCache:null,
    texGuard:null,texMouth:null,texMakeup:null};
}
function switchFace(i){
  if(i===faceIndex) return;
  faces[faceIndex]=faceEntry(); faceIndex=i;
  ({face,fv,irisData,irisGeom,irisAng,mouth,mouthBox,makeup,makeupPoints,makeupBox,
    detailTiles,contours,guardCache,texGuard,texMouth,texMakeup}=faces[i]);
  if(gl && !texMouth) faceTextures();
}
function eachFace(run){
  const selected=faceIndex;
  try{ for(let i=0;i<faces.length;i++){ switchFace(i); run(i); } }
  finally{ switchFace(selected); }
}
function clearFaces(){
  faces.forEach((f,i)=>{
    if(gl && i!==faceIndex) for(const t of [f.texGuard,f.texMouth,f.texMakeup]) gl.deleteTexture(t);
  });
  faces=[{}]; faceIndex=0; hoverFace=-1;
}
// list: points of each face, with the values stored in a project if any. The first keeps the current adjustments.
function useFaces(list){
  clearFaces();
  face=list[0].points; faceErr='';
  for(const {points,values,mouth,makeup} of list.slice(1)){
    const f=newFace(points);
    if(values) f.fv=readFaceValues(values);
    if(mouth) f.mouth={...f.mouth,...mouth};
    if(makeup) f.makeup=makeupSettings(makeup);
    faces.push(f);
  }
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  makeLayer('iris',c).modified=!!irisFix;
  eachFace(i=>{ measureEyes(); setIrisGeom(list[i].iris); buildMouth(); });
  paintIris(); bandsDirty=colorDirty=true;
  buildFacePanel(); buildSkin(); updButtons(); draw();
}
function useFace(points,iris){ useFaces([{points,iris}]); }

const faceOutlines=new WeakMap();
function faceOutline(points){
  let ring=faceOutlines.get(points);
  if(!ring){ ring=visibleOutline(points).map(i=>points[i]); faceOutlines.set(points,ring); }
  return ring;
}
function faceBounds(points){
  const ring=faceOutline(points), xs=ring.map(p=>p[0]), ys=ring.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
function pointsOf(i){ return i===faceIndex ? face : faces[i].face; }
// Each pixel takes the makeup and iris colour of the face it is closest to, relative to its size.
function faceCircle(i){
  const [x0,y0,x1,y1]=faceBounds(pointsOf(i)), r=Math.max(1,Math.hypot(x1-x0,y1-y0)/2);
  return [(x0+x1)/2,(y0+y1)/2,1/(r*r),0];
}
function hasFaceColour(){
  let found=!!sk.circles || (inMakeup() && makeupShow);
  eachFace(()=>{ found||=!!(mouth.amount || mouth.gloss || mouth.teeth || fv.irisAmt ||
    (makeup.total && MAKEUP_ZONES.some(([key])=>makeup[key].amount))); });
  return found;
}

function canPickFace(){
  return img && faces.length>1 && !busy && !showOrig && !activeLayer() && !editingFreckles() &&
    (view==='face' || inMakeup() || (view==='color' && cTab==='mouth'));
}
function faceAt(ix,iy){
  if(!canPickFace()) return -1;
  const [x,y]=warpFns().inv([ix,iy]);
  let found=-1, best=Infinity;
  for(let i=0;i<faces.length;i++){
    const ring=faceOutline(pointsOf(i));
    let inside=false;
    for(let a=0,b=ring.length-1;a<ring.length;b=a++){
      const [ax,ay]=ring[a], [bx,by]=ring[b];
      if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside;
    }
    if(!inside) continue;
    const [cx,cy,scale]=faceCircle(i), d=((x-cx)**2+(y-cy)**2)*scale;
    if(d<best){ best=d; found=i; }
  }
  return found;
}
function selectFace(i){
  if(stroke || irisDrag) endStroke();
  switchFace(i); hoverFace=-1;
  buildFacePanel(); buildColorPanels(); syncMakeup();
  if(view==='face') fitFace();
  colorDirty=true; draw();
}
function drawFaceOutlines(){
  if(hoverFace<0 || hoverFace===faceIndex || !canPickFace()) return;
  const {fwd}=warpFns();
  for(const [i,colour] of [[faceIndex,'#8ab4f8'],[hoverFace,'#fff']]){
    ctx.beginPath();
    for(const p of faceOutline(pointsOf(i))){ const [x,y]=fwd(p); ctx.lineTo(ox+x*s,oy+y*s); }
    ctx.closePath();
    ctx.lineWidth=4; ctx.strokeStyle='#000a'; ctx.stroke();
    ctx.lineWidth=1.8; ctx.strokeStyle=colour; ctx.stroke();
  }
}
