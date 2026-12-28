/* ---------- several faces ----------
   The editor works on one face at a time through fields of state such as face, fv and makeup.
   switchFace swaps them with the entry of another face. faces[0], the largest, also sets the
   direction of the hair and is the only face in projects saved before faces were selectable. */
const MAX_FACES=10;   // same limit as segment.py
let faces=[{}], faceIndex=0;
function newFace(points){
  return {face:points,fv:faceDefaults(),irisData:null,irisGeom:null,irisAng:0,mouth:emptyMouth(),mouthBox:null,
    makeup:makeupSettings(),makeupPoints:null,makeupBox:null,detailTiles:null,contours:null,guardCache:null,
    texGuard:null,texMouth:null,texMakeup:null};
}
const FACE_FIELDS=Object.keys(newFace(null));
function faceEntry(){ return Object.fromEntries(FACE_FIELDS.map(k=>[k,state[k]])); }
function switchFace(i){
  if(i===faceIndex) return;
  faces[faceIndex]=faceEntry(); faceIndex=i;
  for(const k of FACE_FIELDS) state[k]=faces[i][k];
  if(gl && !state.texMouth) faceTextures();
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
  faces=[{}]; faceIndex=0; state.hoverFace=-1;
}
// list: points of each face, with the values stored in a project if any. The first keeps the current adjustments.
function useFaces(list){
  clearFaces();
  state.face=list[0].points; state.faceErr='';
  for(const {points,values,mouth,makeup} of list.slice(1)){
    const f=newFace(points);
    if(values) f.fv=readFaceValues(values);
    if(mouth) f.mouth={...f.mouth,...mouth};
    if(makeup) f.makeup=makeupSettings(makeup);
    faces.push(f);
  }
  const c=document.createElement('canvas'); c.width=state.W; c.height=state.H;
  makeLayer('iris',c).modified=!!state.irisFix;
  eachFace(i=>{ measureEyes(); setIrisGeom(list[i].iris); buildMouth(); });
  paintIris(); state.bandsDirty=state.colorDirty=true;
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
function pointsOf(i){ return i===faceIndex ? state.face : faces[i].face; }
// Each pixel takes the makeup and iris colour of the face it is closest to, relative to its size.
function faceCircle(i){
  const [x0,y0,x1,y1]=faceBounds(pointsOf(i)), r=Math.max(1,Math.hypot(x1-x0,y1-y0)/2);
  return [(x0+x1)/2,(y0+y1)/2,1/(r*r),0];
}
function hasFaceColour(){
  let found=!!state.sk.circles || (inMakeup() && state.makeupShow);
  eachFace(()=>{ found||=!!(state.mouth.amount || state.mouth.gloss || state.mouth.teeth || state.fv.irisAmt ||
    (state.makeup.total && MAKEUP_ZONES.some(([key])=>state.makeup[key].amount))); });
  return found;
}

function canPickFace(){
  return state.img && faces.length>1 && !state.busy && !state.showOrig && !activeLayer() && !editingFreckles() &&
    (state.view==='face' || inMakeup() || (state.view==='color' && cTab==='mouth'));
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
  if(state.stroke || state.irisDrag) endStroke();
  switchFace(i); state.hoverFace=-1;
  buildFacePanel(); buildColorPanels(); syncMakeup();
  if(state.view==='face') fitFace();
  state.colorDirty=true; draw();
}
function drawFaceOutlines(){
  if(state.hoverFace<0 || state.hoverFace===faceIndex || !canPickFace()) return;
  const {fwd}=warpFns();
  for(const [i,colour] of [[faceIndex,'#8ab4f8'],[state.hoverFace,'#fff']]){
    ctx.beginPath();
    for(const p of faceOutline(pointsOf(i))){ const [x,y]=fwd(p); ctx.lineTo(state.ox+x*state.s,state.oy+y*state.s); }
    ctx.closePath();
    ctx.lineWidth=4; ctx.strokeStyle='#000a'; ctx.stroke();
    ctx.lineWidth=1.8; ctx.strokeStyle=colour; ctx.stroke();
  }
}
