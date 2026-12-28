function irisValues(){
  if(!state.irisGeom) return null;
  const iris={};
  for(const S of ['R','L']){
    const {c,rx,ry,pc,prx,pry}=state.irisGeom[S];
    iris[S]={c:[...c],rx,ry,pc:[...pc],prx,pry};
  }
  return iris;
}
function editState(){
  const list=[];
  eachFace(i=>{ list[i]={fv:{...state.fv},mouth:{...state.mouth},makeup:makeupSettings(state.makeup),iris:irisValues()}; });
  return {kind:'state',face:faceIndex,faces:list,sk:{...state.sk},hair:hairState()};
}
// Takes ownership of the state. Faces it does not know keep their adjustments.
function applyState(saved){
  state.sk=saved.sk; restoreHair(saved.hair);
  let moved=false;
  eachFace(i=>{
    const f=saved.faces[i]; if(!f) return;
    ({fv:state.fv,mouth:state.mouth,makeup:state.makeup}=f);
    if(!f.iris || !state.irisGeom || JSON.stringify(f.iris)===JSON.stringify(irisValues())) return;
    setIrisGeom(f.iris); moved=true;
  });
  if(moved) paintIris();
  if(saved.face<faces.length) switchFace(saved.face);   // show where the change is
  syncMakeup(); buildFacePanel(); buildColorPanels(); touch();
}
function undoCost(entry){
  if(entry.kind==='looks') return 4096+8192*entry.looks.length;
  if(entry.kind==='free') return entry.patches.reduce((n,p)=>n+p.data.byteLength,0);
  return entry.kind==='mask' ? (entry.d.data??entry.d).byteLength : 4096*entry.faces.length;   // ImageData or alpha
}
function pushUndo(entry){
  for(const u of state.redo) state.undoBytes-=undoCost(u);
  state.redo=[];
  state.undo.push(entry); state.undoBytes+=undoCost(entry);
  trimHistory(); updButtons();
}
function trimHistory(){   // undo and redo share the limit: drop the entries farthest from now
  while(state.undoBytes>UNDO_BYTES && (state.undo.length>1 || state.redo.length>1)) state.undoBytes-=undoCost((state.undo.length>1?state.undo:state.redo).shift());
}
function recordEdit(before){
  if(!state.img || JSON.stringify(before)===JSON.stringify(editState())) return;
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
    for(const entry of clicks.reverse()){
      if(state.undo.at(-1)===entry) state.undoBytes-=undoCost(state.undo.pop());
    }
    clicks=[]; el.value=initial; set(initial); recordEdit(before); updButtons();
  };
}
// What must be stored to come back here after applying u, over the same area.
function inverseOf(u){
  if(u.kind==='state') return editState();
  if(u.kind==='looks') return {kind:'looks',looks:state.looks};
  if(u.kind==='free'){
    if(!state.fieldBox) return {kind:'free',box:null,patches:[]};
    return {kind:'free',box:{...state.fieldBox},patches:(u.box?u.patches:[state.fieldBox]).map(fieldPatch)};
  }
  const layer=state.layers[u.layer], {x,y,w,h}=u;
  const now={kind:'mask',layer:u.layer,x,y,w,h,modified:layer.modified};
  if(u.layer==='iris'){
    growIrisFix(x,y,w,h);
    now.d=state.irisFix.ctx.getImageData(x-state.irisFix.x,y-state.irisFix.y,w,h);
  }else now.d=alphaCopy(layer,x,y,w,h);
  if(u.precision!==undefined) Object.assign(now,{precision:state.precise,time:state.tModel});
  return now;
}
function applyEdit(u){
  if(u.kind==='free'){
    if(!u.box) initField();
    else{
      for(const patch of u.patches) restoreField(patch);
      state.fieldBox=u.box;
    }
    touch(); return;
  }
  if(u.kind==='state'){ applyState(u); return; }
  if(u.kind==='looks'){ state.looks=u.looks; touch(); buildLooks(); return; }
  const layer=state.layers[u.layer];
  if(u.precision!==undefined){
    selectPrecision(u.precision);
    state.tModel=u.time;
    touch();
  }
  layer.modified=u.modified;
  if(u.layer==='iris'){
    if(!u.modified){ state.irisFix=null; layer.A=null; }
    else state.irisFix.ctx.putImageData(u.d,u.x-state.irisFix.x,u.y-state.irisFix.y);
    paintIris();
  }else{
    layer.ctx.putImageData(alphaImage(u.d,u.w,u.h),u.x,u.y);
    readAlpha(layer,u.x,u.y,u.w,u.h);
    maskChanged(u.layer); skinStats();
  }
  touch(u.layer==='hair');
}
function stepHistory(from,to){
  if(state.busy) return;
  if(state.irisDrag || state.stroke) endStroke();   // a finished stroke is a new edit and empties redo
  const u=from.pop(); if(!u) return;
  const back=inverseOf(u);
  state.undoBytes+=undoCost(back)-undoCost(u);
  to.push(back); trimHistory();
  applyEdit(u);
  state.colorDirty=true; updButtons(); draw();
}
function doUndo(){ stepHistory(state.undo,state.redo); }
function doRedo(){ stepHistory(state.redo,state.undo); }
