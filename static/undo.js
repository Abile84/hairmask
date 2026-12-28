function irisValues(){
  if(!irisGeom) return null;
  const iris={};
  for(const S of ['R','L']){
    const {c,rx,ry,pc,prx,pry}=irisGeom[S];
    iris[S]={c:[...c],rx,ry,pc:[...pc],prx,pry};
  }
  return iris;
}
function editState(){
  const list=[];
  eachFace(i=>{ list[i]={fv:{...fv},mouth:{...mouth},makeup:makeupSettings(makeup),iris:irisValues()}; });
  return {kind:'state',face:faceIndex,faces:list,sk:{...sk},hair:hairState()};
}
// Takes ownership of the state. Faces it does not know keep their adjustments.
function applyState(state){
  sk=state.sk; restoreHair(state.hair);
  let moved=false;
  eachFace(i=>{
    const f=state.faces[i]; if(!f) return;
    ({fv,mouth,makeup}=f);
    if(!f.iris || !irisGeom || JSON.stringify(f.iris)===JSON.stringify(irisValues())) return;
    setIrisGeom(f.iris); moved=true;
  });
  if(moved) paintIris();
  if(state.face<faces.length) switchFace(state.face);   // show where the change is
  syncMakeup(); buildFacePanel(); buildColorPanels(); touch();
}
function undoCost(entry){
  if(entry.kind==='looks') return 4096+8192*entry.looks.length;
  if(entry.kind==='free') return entry.patches.reduce((n,p)=>n+p.data.byteLength,0);
  return entry.kind==='mask' ? (entry.d.data??entry.d).byteLength : 4096*entry.faces.length;   // ImageData or alpha
}
function pushUndo(entry){
  for(const u of redo) undoBytes-=undoCost(u);
  redo=[];
  undo.push(entry); undoBytes+=undoCost(entry);
  trimHistory(); updButtons();
}
function trimHistory(){   // undo and redo share the limit: drop the entries farthest from now
  while(undoBytes>UNDO_BYTES && (undo.length>1 || redo.length>1)) undoBytes-=undoCost((undo.length>1?undo:redo).shift());
}
function recordEdit(before){
  if(!img || JSON.stringify(before)===JSON.stringify(editState())) return;
  pushUndo(before);
  touch();
}
function bindSlider(el,set,initial=0){
  let start=null, clicks=[];
  el.onpointerdown=()=>{ start=editState(); };
  el.oninput=()=>{
    const before=start||editState();
    set(+el.value);
    if(start) touch(); else recordEdit(before); // keyboard
  };
  const finish=()=>{
    if(start) recordEdit(start);
    start=null;
  };
  el.onpointerup=()=>{ finish(); el.blur(); };
  el.onpointercancel=el.onlostpointercapture=finish;
  // A double click on the track may have already moved the thumb twice.
  el.addEventListener('mousedown',e=>{
    if(e.detail===1) clicks=[];
    if(start && e.detail<=2) clicks.push(start);
  });
  el.ondblclick=()=>{
    finish();
    const before=clicks[0]||editState();
    for(const state of clicks.reverse()){
      if(undo.at(-1)===state) undoBytes-=undoCost(undo.pop());
    }
    clicks=[]; el.value=initial; set(initial); recordEdit(before); updButtons();
  };
}
// What must be stored to come back here after applying u, over the same area.
function inverseOf(u){
  if(u.kind==='state') return editState();
  if(u.kind==='looks') return {kind:'looks',looks};
  if(u.kind==='free'){
    if(!fieldBox) return {kind:'free',box:null,patches:[]};
    return {kind:'free',box:{...fieldBox},patches:(u.box?u.patches:[fieldBox]).map(fieldPatch)};
  }
  const layer=layers[u.layer], {x,y,w,h}=u;
  const now={kind:'mask',layer:u.layer,x,y,w,h,modified:layer.modified};
  if(u.layer==='iris'){
    growIrisFix(x,y,w,h);
    now.d=irisFix.ctx.getImageData(x-irisFix.x,y-irisFix.y,w,h);
  }else now.d=alphaCopy(layer,x,y,w,h);
  if(u.precision!==undefined) Object.assign(now,{precision:precise,time:tModel});
  return now;
}
function applyEdit(u){
  if(u.kind==='free'){
    if(!u.box) initField();
    else{
      for(const patch of u.patches) restoreField(patch);
      fieldBox=u.box;
    }
    touch(); return;
  }
  if(u.kind==='state'){ applyState(u); return; }
  if(u.kind==='looks'){ looks=u.looks; touch(); buildLooks(); return; }
  const layer=layers[u.layer];
  if(u.precision!==undefined){
    selectPrecision(u.precision);
    tModel=u.time;
    touch();
  }
  layer.modified=u.modified;
  if(u.layer==='iris'){
    if(!u.modified){ irisFix=null; layer.A=null; }
    else irisFix.ctx.putImageData(u.d,u.x-irisFix.x,u.y-irisFix.y);
    paintIris();
  }else{
    layer.ctx.putImageData(alphaImage(u.d,u.w,u.h),u.x,u.y);
    readAlpha(layer,u.x,u.y,u.w,u.h);
    maskChanged(u.layer); skinStats();
  }
  touch(u.layer==='hair');
}
function stepHistory(from,to){
  if(busy) return;
  if(irisDrag || stroke) endStroke();   // a finished stroke is a new edit and empties redo
  const u=from.pop(); if(!u) return;
  const back=inverseOf(u);
  undoBytes+=undoCost(back)-undoCost(u);
  to.push(back); trimHistory();
  applyEdit(u);
  colorDirty=true; updButtons(); draw();
}
function doUndo(){ stepHistory(undo,redo); }
function doRedo(){ stepHistory(redo,undo); }
