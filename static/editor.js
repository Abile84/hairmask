/* ---------- controls ---------- */
const SMIN=1, SMAX=1500;
const s2slider=v=>Math.round(1000*Math.log(v/SMIN)/Math.log(SMAX/SMIN));
const slider2s=v=>Math.round(SMIN*Math.pow(SMAX/SMIN,v/1000));
function setSize(v){ state.size=Math.max(SMIN,Math.min(SMAX,Math.round(v))); $('size').value=s2slider(state.size); $('sizeV').textContent=state.size+' px'; draw(); }
function setHard(v){ state.hard=Math.max(0,Math.min(100,Math.round(v))); $('hard').value=state.hard; $('hardV').textContent=state.hard+'%'; draw(); }
function setOpac(v){ state.opac=Math.max(0,Math.min(1,v)); $('opac').value=Math.round(state.opac*100); $('opacV').textContent=Math.round(state.opac*100)+'%'; draw(); }
function setMode(m){ state.mode=m; $('mAdd').classList.toggle('on',m==='add'); $('mSub').classList.toggle('on',m==='sub'); draw(); }
function setView(v){
  const wasFace=state.view==='face';
  if(moleTool && v!=='color') toggleMoles();
  if(state.stroke?.layer===freeLayer) endStroke();
  state.view=v; for(const [id,n] of [['vOver','over'],['vMask','mask'],['vColor','color'],['vFace','face']]) $(id).classList.toggle('sel',v===n);
  $('cpanel').classList.toggle('on',v==='color');
  if(v==='color' && cTab==='skin' && state.skinErr) setErr(state.skinErr);
  $('fpanel').classList.toggle('on',v==='face');
  syncFreeControls();
  if(v==='face' && !wasFace){ state.preFaceView={s:state.s,ox:state.ox,oy:state.oy}; if(faces.length<2) fitFace(); }   // entering: remember the view, frame a single face
  else if(v!=='face' && wasFace && state.img){   // leaving: back to it (whole image if the photo was opened in this view)
    let p=state.preFaceView; state.preFaceView=null;
    if(!p){ const [cw,ch]=cssSize(), ns=Math.min(cw/state.W,ch/state.H)*0.96; p={s:ns,ox:(cw-state.W*ns)/2,oy:(ch-state.H*ns)/2}; }
    animateView(p.s,p.ox,p.oy);
  }
  state.warpOn=v==='face'||inMakeup(); state.colorDirty=true; setCursor();
  if((v==='color'||v==='face') && colorErr) setErr(colorErr);
  else if(inMakeup()) setErr(state.faceErr||state.skinErr);
  else if((v==='face'||(v==='color'&&cTab==='mouth')) && state.faceErr) setErr(state.faceErr);
  draw();
}
// HSL lightness 0..1 maps to the signed slider. Preserve fractional
// coordinates so converting an arbitrary HEX to sliders and back is lossless.
function hairRGB(t,s=''){
  const l=(t['light'+s]+100)/200, a=Math.min(l,1-l)*t['sat'+s]/100;
  return hsv(t['hue'+s],1).map(c=>l+a*(2*c-1));
}
function hairHex(t,s){
  return '#'+hairRGB(t,s).map(c=>Math.round(255*c).toString(16).padStart(2,'0')).join('');
}
function hairStrength(amount,oldLift){
  return oldLift==null?amount/100:Math.min(1,1.6*amount/100);
}
function pickHair(t,s,hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255);
  const hi=Math.max(r,g,b), lo=Math.min(r,g,b), d=hi-lo, l=(hi+lo)/2;
  if(d){
    const h=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4;
    t['hue'+s]=(60*h+360)%360;
  }
  t['sat'+s]=d?Math.min(100,100*d/(1-Math.abs(2*l-1))):0;
  t['light'+s]=200*l-100;
  if(!t['amt'+s]) t['amt'+s]=100;
  delete t.oldLift;
}
// Empty until painted. Outside the hair mask it has no effect.
function ensureLights(){
  if(!state.img || state.layers.lights) return;
  const c=document.createElement('canvas'); c.width=state.W; c.height=state.H;
  makeLayer('lights',c,new Uint8Array(state.W*state.H)); maskChanged('lights');
}
const hairTone=s=>s==='3'?state.lights:s?state.tips:state.roots;
const toneOf=el=>el.closest('#lights')?state.lights:el.closest('#tips')?state.tips:state.roots;
function restoreHair({tips:ends,lights:streaks,...base}){
  state.roots={...defaultRoots,...base};
  state.tips={...defaultTips,...ends};
  state.lights={...defaultLights,...streaks};
  if(state.lights.enabled) ensureLights();
  // Legacy files used a shared lift even when the colour intensity was zero.
  if(base.lift!=null && base.sat==null){
    state.roots.amt=base.amt*100;
    state.roots.light=base.lift*100;
    if(base.amt || base.lift) state.roots.oldLift=base.lift;
    if(ends){ state.tips.light2=state.roots.light; state.tips.oldLift=base.lift; }
    delete state.roots.lift;
  }
  syncHair();
}
function setCursor(){ cv.className = !state.img ? '' : (state.spaceDown||state.pan) ? 'pan' : activeLayer() ? 'brush' : editingFreckles() ? 'freckles' : ''; }
function updButtons(){ $('undo').disabled=state.busy||!state.undo.length; $('redo').disabled=state.busy||!state.redo.length; $('save').disabled=$('saveP').disabled=$('saveAs').disabled=!state.layers.hair||state.busy; $('saveC').disabled=!(state.layers.hair||state.face)||state.busy||!!colorErr||!!gl?.isContextLost(); }
$('size').oninput=e=>setSize(slider2s(+e.target.value));
$('hard').oninput=e=>setHard(+e.target.value);
$('opac').oninput=e=>setOpac(e.target.value/100);
$('mAdd').onclick=()=>setMode('add');
$('mSub').onclick=()=>setMode('sub');
$('vOver').onclick=()=>setView('over');
$('vMask').onclick=()=>setView('mask');
$('vColor').onclick=()=>setView('color');
$('vFace').onclick=()=>setView('face');
const hairControls=[['hue','Hue',0,359],['sat','Saturation',0,100],
  ['light','Brightness',-100,100],['amt','Intensity',0,100]];
function syncHair(){
  $('twoTone').classList.toggle('on',state.tips.enabled);
  $('twoTone').setAttribute('aria-pressed',String(state.tips.enabled));
  $('tips').classList.toggle('hide',!state.tips.enabled);
  for(const [id,on] of [['lightsB',state.lights.enabled],['lightsBrush',state.lightsBrush]]){
    $(id).classList.toggle('on',on); $(id).setAttribute('aria-pressed',on);
  }
  $('lights').classList.toggle('hide',!state.lights.enabled);
  for(const [t,s] of [[state.roots,''],[state.tips,'2'],[state.lights,'3']]){
    const shade=hairShade(t);
    const mode=shade?'professional':t.adaptive?'adaptive':'free';
    $('chart'+s).classList.toggle('hide',!shade);
    if(shade) syncChart(t,s,shade);
    for(const key of ['pick','hue','sat','light'])
      $(key+s).parentElement.classList.toggle('hide',!!shade);
    for(const [key] of HAIR_FINISH)
      $(key+s).parentElement.classList.toggle('hide',!t.adaptive);
    for(const button of $('hairMode'+s).children){
      const on=button.dataset.mode===mode;
      button.classList.toggle('sel',on); button.setAttribute('aria-pressed',on);
    }
    const hex=hairHex(t,s);
    $('pick'+s).value=hex;
    $('hex'+s).value=hex.toUpperCase();
    $('hue'+s).style.setProperty('--c',hex);
  }
  for(const el of $('chair').querySelectorAll('input[type=range]')){
    const t=toneOf(el);
    el.value=Math.round(t[el.id]);
    el.nextElementSibling.textContent=el.value+(el.id.startsWith('hue')?'°':el.id.startsWith('light')?'':'%');
  }
  state.colorDirty=true;
}
function syncChart(t,s,shade){
  const code=reflexCode(t), levels=$('levels'+s);
  $('primary'+s).value=code[0];
  $('secondary'+s).value=code[1]||'0';
  $('secondary'+s).disabled=code==='0';
  $('shadeName'+s).textContent=shade.level+'.'+code+' · '+shade.name;
  for(const button of levels.children){
    const c=HAIR_CHART[+button.dataset.level-1];
    button.setAttribute('aria-pressed',c.level===shade.level);
    if(levels.dataset.code===code) continue;
    const label=c.level+'.'+code;
    button.title=label+' · '+c.name;
    button.setAttribute('aria-label',button.title);
    button.firstElementChild.textContent=label;
    const [dark,mid,light]=shadeAnchors(c,code).map(v=>'oklab('+v.join(' ')+')');
    button.style.background=`linear-gradient(155deg,${dark},${mid} 33%,${light} 52%,${mid} 72%,${dark})`;
  }
  levels.dataset.code=code;
}
function buildHairControls(id,s){
  const label=s?'Color '+s:'Color', area=s==='3'?'highlights':s?'ends':'roots';
  $(id).innerHTML=`<div class="frow"><span id="hairMode${s}" class="seg" role="group" aria-label="Mode ${s?'ends':'roots'}">
    <button data-mode="free" title="Free color">Free</button>
    <button data-mode="adaptive" title="Match color to hair lighting">Adaptive</button>
    <button data-mode="professional" title="Professional shade chart">Professional</button>
    </span></div>
    <div id="chart${s}" class="hide">
      <div class="frow"><span>Level</span><strong id="shadeName${s}"></strong></div>
      <div class="hairChart" id="levels${s}" role="group" aria-label="Shade level ${s?'ends':'roots'}">
        ${HAIR_CHART.map(c=>`<button data-level="${c.level}"><span style="background:#0009;width:100%"></span></button>`).join('')}
      </div>
      <div class="frow">
        ${[['primary','Primary'],['secondary','Secondary']].map(([key,name])=>`
          <select class="hairReflex" id="${key+s}" title="${name} tone" aria-label="${name} tone ${s?'ends':'roots'}">
            ${HAIR_REFLEXES.map(([tone],i)=>`<option value="${i}">${name} · ${tone}</option>`).join('')}
          </select>`).join('')}
      </div>
    </div><div class="swatch"><label for="pick${s}">${label}</label>
    <input type="color" id="pick${s}" title="Choose color">
    <input type="text" id="hex${s}" aria-label="${label} HEX" title="HEX" maxlength="7" spellcheck="false"></div>`
    +hairControls.concat(HAIR_FINISH).map(([k,name,min=-100,max=100])=>`<label class="fctl" title="Double-click to reset">${name}${s?' '+s:''}
      <input type="range" id="${k+s}" min="${min}" max="${max}"><span class="val"></span></label>`).join('');
  for(const button of $(id).querySelectorAll('button[data-mode],button[data-level]')){
    button.onclick=()=>{
      const before=editState(), t=hairTone(s);
      if(button.dataset.level) t.level=+button.dataset.level;
      else {
        t.professional=button.dataset.mode==='professional';
        t.adaptive=button.dataset.mode!=='free';
      }
      if(t.professional && !t['amt'+s]) t['amt'+s]=100;
      button.blur(); syncHair(); recordEdit(before); draw();
    };
  }
  for(const key of ['primary','secondary']){
    const select=$(key+s);
    select.onchange=()=>{
      const before=editState(), t=hairTone(s);
      t[key]=+select.value;
      if(!t.primary) t.secondary=0;
      if(!t['amt'+s]) t['amt'+s]=100;
      select.blur(); syncHair(); recordEdit(before); draw();
    };
  }
  const picker=$('pick'+s), field=$('hex'+s);
  const apply=hex=>{ pickHair(hairTone(s),s,hex); syncHair(); touch(); draw(); };
  bindSwatch(picker,field,apply,()=>hairHex(hairTone(s),s));
}
function bindSwatch(picker,field,apply,current){
  let before=null;
  picker.oninput=()=>{ before??=editState(); apply(picker.value); };
  picker.onchange=()=>{
    if(!before){ before=editState(); apply(picker.value); }
    recordEdit(before); before=null; picker.blur();
  };
  field.onfocus=()=>field.select();
  field.onchange=()=>{
    const hex=field.value.trim().replace(/^#/,'');
    if(!/^[a-f0-9]{6}$/i.test(hex)){ field.value=current().toUpperCase(); return; }
    const start=editState(); apply('#'+hex); recordEdit(start);
  };
  field.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape') field.value=current().toUpperCase();
    if(e.key==='Enter'||e.key==='Escape') field.blur();
  };
}
initMakeupControls();
buildHairControls('roots',''); buildHairControls('ends','2'); buildHairControls('streaks','3');
$('lightsB').onclick=()=>{
  const before=editState();
  state.lights.enabled=!state.lights.enabled; state.lightsBrush=true;
  if(state.lights.enabled) ensureLights();
  syncHair(); recordEdit(before); draw();
};
$('lightsBrush').onclick=()=>{ state.lightsBrush=!state.lightsBrush; $('lightsBrush').blur(); syncHair(); draw(); };
$('hairSave').onclick=()=>{ $('hairSave').blur(); return saveHairPreset(); };
$('hairOpen').onclick=()=>{ $('hairOpen').blur(); $('hairFile').click(); };
$('hairFile').onchange=()=>{
  const f=$('hairFile').files[0]; $('hairFile').value='';
  if(f) return openHairPreset(f);
};
$('twoTone').onclick=()=>{
  const before=editState();
  state.tips.enabled=!state.tips.enabled; syncHair();
  recordEdit(before); draw();
};
for(const el of $('chair').querySelectorAll('input[type=range]')){
  bindSlider(el,v=>{
    const t=toneOf(el);
    t[el.id]=v;
    if(hairControls.some(([key])=>el.id===key || el.id===key+'2')) delete t.oldLift;
    syncHair(); draw();
  },(el.closest('#lights')?defaultLights:el.closest('#tips')?defaultTips:defaultRoots)[el.id]);
}
syncHair();
$('vSplit').onclick=toggleSplit;
$('saveP').onclick=()=>saveProject();
$('saveAs').onclick=()=>saveProject(true);
if(!window.showSaveFilePicker) $('saveAs').classList.add('hide');   // every save is already a new download
$('saveC').onclick=saveColor;
$('undo').onclick=doUndo;
$('redo').onclick=doRedo;
$('fit').onclick=fit;
function zoomCenter(f){ if(!state.img) return; const [cw,ch]=cssSize(); zoomAt(cw/2,ch/2,f); }
function zoomTo(ns){ if(!state.img) return; const [cw,ch]=cssSize(); zoomAt(cw/2,ch/2,ns/state.s); }
$('zIn').onclick=()=>zoomCenter(1.25);
$('zOut').onclick=()=>zoomCenter(1/1.25);
$('z100').onclick=()=>zoomTo(1/state.dpr);
const helpDialog=$('help');
$('helpB').onclick=()=>helpDialog.showModal();
helpDialog.onclick=()=>helpDialog.close();
$('open').onclick=$('drop').onclick=pickFile;
$('save').onclick=save;
function selectPrecision(value){
  state.precise=value;
  document.querySelectorAll('.seg button[data-p]').forEach(x=>x.classList.toggle('sel',+x.dataset.p===value));
}
document.querySelectorAll('.seg button[data-p]').forEach(b=>b.onclick=()=>{
  if(state.busy) return;
  if(+b.dataset.p===state.precise && state.layers.hair) return;
  if(state.layers.hair?.modified && !confirm('Replace the retouched hair mask? You can undo this change.')) return;
  const previous=state.precise;
  selectPrecision(+b.dataset.p);
  runModel(previous);
});
// keep keyboard shortcuts working after clicking a control
document.querySelectorAll('#bar button, #bar input, #cpanel input[type=range]').forEach(el=>el.addEventListener('pointerup',()=>el.blur()));

addEventListener('keydown',e=>{
  const k=e.key.toLowerCase();
  if(e.key==='F1'){
    e.preventDefault();
    if(!e.repeat) helpDialog.open?helpDialog.close():helpDialog.showModal();
    return;
  }
  if(document.querySelector('dialog[open]')) return;
  if(e.target.matches?.('select,input,textarea,[contenteditable]') && !e.ctrlKey && !e.metaKey) return;
  if(e.key===' ' && e.target.closest?.('button,input,select')) return;
  if((e.ctrlKey||e.metaKey) && e.altKey && k==='s'){ e.preventDefault(); if(!$('saveP').disabled) saveProject(e.shiftKey); return; }
  if(e.key==='\\' || e.code==='Backquote'){ e.preventDefault(); if(!state.showOrig && state.img){ state.showOrig=true; state.colorDirty=true; draw(); } return; }
  if((e.ctrlKey||e.metaKey) && !e.altKey){  // AltGr = Ctrl+Alt: allow [ ] on Italian keyboards
    if(k==='z'){ e.preventDefault(); e.shiftKey?doRedo():doUndo(); }
    else if(k==='y'){ e.preventDefault(); doRedo(); }
    else if(k==='s'){ e.preventDefault(); if(e.shiftKey){ if(!$('saveC').disabled) saveColor(); } else if(!$('save').disabled) save(); }
    else if(k==='o'){ e.preventDefault(); pickFile(); }
    else if(e.key==='+'||e.key==='='||e.code==='NumpadAdd'){ e.preventDefault(); zoomCenter(1.25); }
    else if(e.key==='-'||e.code==='NumpadSubtract'){ e.preventDefault(); zoomCenter(1/1.25); }
    else if(e.code==='Digit1'||e.code==='Numpad1'){ e.preventDefault(); zoomTo(1/state.dpr); }
    else if(e.code==='Digit0'||e.code==='Numpad0'){ e.preventDefault(); fit(); }
    return;
  }
  if(e.key==='Alt'){ e.preventDefault(); if(state.ptr){ state.ptr.alt=true; draw(); } return; }
  if(e.key===' '){ e.preventDefault(); if(!state.spaceDown){ state.spaceDown=true; setCursor(); draw(); } return; }
  if(k==='b') setMode('add');
  else if(k==='e') setMode('sub');
  else if(k==='x') setMode(state.mode==='add'?'sub':'add');
  else if(k==='f') fit();
  else if(e.key==='+'||e.code==='NumpadAdd') zoomCenter(1.25);
  else if(e.key==='-'||e.code==='NumpadSubtract') zoomCenter(1/1.25);
  else if(k==='m') setView(state.view==='over'?'mask':'over');
  else if(k==='c') setView('color');
  else if(k==='v') setView('face');
  else if(k==='t'){ setView('color'); setCTab('makeup'); }
  else if((k==='i'||k==='o') && state.view==='color' && (cTab==='makeup'||cTab==='hair') && !e.altKey && !e.repeat){
    e.preventDefault(); $((cTab==='hair'?{i:'hairOpen',o:'hairSave'}:{i:'presetOpen',o:'presetSave'})[k]).click();
  }
  else if(k==='a' && inMakeup()) $('makeupShow').click();
  else if(k==='a' && state.view==='color' && cTab==='skin') toggleSkinShow();
  else if(k==='a' && state.view==='face' && fTab==='iris' && !irisHandlesOn){ state.irisShow=!state.irisShow; state.colorDirty=true; draw(); }
  else if(k==='h' && state.view==='face' && fTab==='iris') toggleIrisHandles();
  else if(state.view==='face' && ['p','g','s','u'].includes(k)) selectFree({p:'push',g:'inflate',s:'deflate',u:'restore'}[k]);
  else if(k==='d' && state.view==='face') toggleProtection();
  else if(k==='r' && state.view==='face') randomFace(e.shiftKey);
  else if(k==='y') toggleSplit();
  else if(k==='l') toggleLooks();
  else if(e.code==='BracketLeft'||k==='[') e.shiftKey?setHard(state.hard-10):setSize(Math.min(state.size-1,state.size/1.15));
  else if(e.code==='BracketRight'||k===']') e.shiftKey?setHard(state.hard+10):setSize(Math.max(state.size+1,state.size*1.15));
  else if(/^Digit[0-9]$/.test(e.code)){ const n=+e.code[5]; setOpac(n===0?1:n/10); }
});
addEventListener('keyup',e=>{
  if(e.key===' ' && state.spaceDown){ e.preventDefault(); state.spaceDown=false; setCursor(); draw(); }
  if(e.key==='Alt'){ e.preventDefault(); if(state.ptr){ state.ptr.alt=false; draw(); } }
  if(e.key==='\\' || e.code==='Backquote'){ state.showOrig=false; draw(); }
});
addEventListener('blur',()=>{ state.spaceDown=false; state.showOrig=false; setCursor(); draw(); });

/* ---------- files ---------- */
['dragenter','dragover'].forEach(t=>addEventListener(t,e=>{e.preventDefault(); $('drop').classList.add('over'); document.body.classList.add('dragging');}));
['dragleave','drop'].forEach(t=>addEventListener(t,e=>{e.preventDefault(); $('drop').classList.remove('over'); document.body.classList.remove('dragging');}));
const fileHandles=new WeakMap();   // opened file -> its handle on disk, to save the project over it
addEventListener('drop',async e=>{
  const f=e.dataTransfer.files[0]; if(!f) return;
  if(/\.hairmask$/i.test(f.name)){
    // Ask during the event: the items are gone afterwards. Without a handle, saving asks where.
    const item=[...e.dataTransfer.items].find(i=>i.kind==='file');
    const h=await item?.getAsFileSystemHandle?.().catch(()=>null);
    if(h?.kind==='file') fileHandles.set(f,h);
  }
  openAny(f);
});
const PICK_TYPES=[{description:'Photos and projects',accept:{
  'image/*':['.jpg','.jpeg','.png','.webp','.avif','.bmp','.gif','.heic','.heif'],
  'application/x-hairmask':['.hairmask'],'application/x-hmlook':['.hmlook'],'application/x-hmhair':['.hmhair']}}];
async function pickFile(){
  if(!window.showOpenFilePicker){ $('file').click(); return; }
  try{
    const [h]=await showOpenFilePicker({types:PICK_TYPES}), f=await h.getFile();
    fileHandles.set(f,h); openAny(f);
  }catch(e){ if(e.name!=='AbortError') setErr(e.message||'Cannot open the file.'); }
}
$('file').onchange=()=>{ const f=$('file').files[0]; $('file').value=''; if(f) openAny(f); };
addEventListener('beforeunload',e=>{ if(state.dirty||state.edited||batchRunning){ e.preventDefault(); e.returnValue=''; } });

function confirmLoss(){ return !(state.dirty||state.edited) || confirm('Discard unsaved changes?'); }
let pendingFile=null;
function finishStart(){
  state.starting=false;
  if(pendingFile){ const f=pendingFile; pendingFile=null; openAny(f); }
}
function openAny(f){
  if(state.starting){ pendingFile=f; return; }
  if(/\.hmlook$/i.test(f.name)) return openMakeupPreset(f);
  if(/\.hmhair$/i.test(f.name)) return openHairPreset(f);
  if(!confirmLoss()) return;
  return /\.hairmask$/i.test(f.name) ? openProject(f) : openFile(f);
}
function setErr(t){ $('err').textContent=t||''; $('err').title=t||''; }
function setBusy(b){
  state.busy=b; $('spin').classList.toggle('on',b); updButtons(); draw();
  if(!b && draftRevision!==revision) scheduleDraft();   // edits made while busy
}

const MAX_FILE=512*2**20;   // same limit as app.py
let photoRequests=new AbortController();   // model requests for the open photo
let photoReady=Promise.resolve();         // settles when they have all ended
// Browsers other than Safari cannot decode HEIC, and the models never do.
const isHeic=f=>/\.hei[cf]$/i.test(f.name) || /^image\/hei[cf]/i.test(f.type);
async function convertHeic(f){
  $('spin').classList.add('on');
  try{
    const r=await modelRequest('/convert',{method:'POST',body:f});
    return new File([await r.blob()],f.name.replace(/\.[^.]+$/,'')+'.png',{type:'image/png'});
  }finally{ $('spin').classList.toggle('on',state.busy); }
}
async function openFile(f,proj=null,ticket=++state.opening){
  setErr('');
  if(f.size>MAX_FILE){ setErr('The photo file is too large. The limit is 512 MB.'); return; }
  if(isHeic(f)){
    try{ f=await convertHeic(f); }
    catch(e){ if(ticket===state.opening) setErr(e.message||'Cannot read the HEIC photo.'); return; }
    if(ticket!==state.opening) return;
  }
  let bm;
  try{ bm=await createImageBitmap(f,{imageOrientation:'from-image',premultiplyAlpha:'none'}); }
  catch{ if(ticket===state.opening) setErr(proj?'Cannot read the project photo.':'Unsupported image format. Use JPG, PNG, WebP or HEIC.'); return; }
  if(ticket!==state.opening){ bm.close(); return; }
  if(proj && (bm.width!==proj.meta.w || bm.height!==proj.meta.h)){ setErr('The photo dimensions do not match the project.'); return; }
  photoRequests.abort(); photoRequests=new AbortController();
  state.file=f; state.baseName=f.name.replace(/\.[^.]+$/,''); state.preFaceView=null; state.projHandle=proj?.handle||null;
  state.img=bm; state.W=bm.width; state.H=bm.height;
  state.layers={}; state.looks=readLooks(proj?.meta.looks); buildLooks(); state.irisFix=null; state.skinBm=null; state.stroke=state.irisDrag=state.lastCentre=null; state.job++;
  state.strokeC=document.createElement('canvas'); state.strokeC.width=state.W; state.strokeC.height=state.H; state.sctx=state.strokeC.getContext('2d',{willReadFrequently:true});
  initField(proj?.field);
  initColor();
  clearFaces(); state.face=null; state.mouthBox=null;
  if(moleTool) toggleMoles();
  state.makeupPoints=state.makeupBox=state.detailTiles=null;
  $('paintFreckles').setAttribute('aria-pressed',false);
  state.makeupBypass=state.makeupShow=false;
  state.makeup=makeupSettings(proj?.meta.makeup); syncMakeup();
  applySettings(proj?.meta);
  if(proj?.irisFix){
    const {x,y}=proj.meta.irisFix, patch=proj.irisFix;
    state.irisFix=irisPatch(x,y,patch.width,patch.height);
    state.irisFix.ctx.drawImage(patch,0,0);
  }
  const pf=proj&&proj.meta.face;
  if(proj?.lights) applyLights(proj.lights);
  const requests=[];
  if(pf && pf.points) useFaces([pf,...(proj.meta.faces||[])]); else requests.push(runFace());
  if(proj?.skinMask){
    const c=document.createElement('canvas'); c.width=state.W; c.height=state.H;
    const layer=makeLayer('skin',c);
    layer.ctx.drawImage(proj.skinMask,0,0); layer.modified=true;
    state.skinErr=''; maskChanged('skin');
  }else requests.push(runSkin());
  state.undo=[]; state.redo=[]; state.undoBytes=0; state.dirty=false; state.edited=false; state.tModel=null; dropDraft();
  $('drop').classList.add('hidden'); setCursor(); fit(); updButtons();
  if(!proj) requests.push(runModel());
  photoReady=Promise.all(requests);
  if(!proj) return;
  applyMask(proj.mask);
  // Older projects cannot distinguish a generated mask from a painted one.
  state.layers.hair.modified=proj.meta.hairModified ?? true;
  setBusy(false);
  updButtons(); draw();
}

async function runModel(previous=state.precise){
  if(!state.file) return;
  const id=++state.job, t0=performance.now();
  setErr(''); setBusy(true);
  try{
    const r=await modelRequest('/mask?precise='+state.precise,{method:'POST',body:state.file,signal:photoRequests.signal});
    const bm=await createImageBitmap(await r.blob());
    if(id!==state.job) return;
    const old=state.layers.hair;
    applyMask(bm);
    if(old){
      pushUndo({kind:'mask',layer:'hair',x:0,y:0,w:state.W,h:state.H,d:old.A,
        modified:old.modified,precision:previous,time:state.tModel});
      state.dirty=true;
      touch();
    }
    state.tModel=(performance.now()-t0)/1000;
  }catch(e){
    if(id===state.job){
      if(state.layers.hair) selectPrecision(previous);
      setErr(e.message||'Error');
    }
  }
  finally{ if(id===state.job) setBusy(false); }
}

// grayscale mask bitmap -> alpha channel of a white layer
function applyMask(bm){ maskLayer('hair',bm); maskChanged(); skinStats(); }
function applyLights(bm){ maskLayer('lights',bm).modified=true; maskChanged('lights'); }
function maskLayer(name,bm){
  if(bm.width!==state.W || bm.height!==state.H) throw new Error(`Mask size ${bm.width} × ${bm.height} does not match image size ${state.W} × ${state.H}.`);
  const c=document.createElement('canvas'); c.width=state.W; c.height=state.H;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(bm,0,0);
  const d=g.getImageData(0,0,state.W,state.H), p=d.data;
  for(let i=0;i<p.length;i+=4){ p[i+3]=p[i]; p[i]=p[i+1]=p[i+2]=255; }
  g.putImageData(d,0,0);
  const maskA=new Uint8Array(state.W*state.H);
  for(let i=0,j=3;i<maskA.length;i++,j+=4) maskA[i]=p[j];
  return makeLayer(name,c,maskA);
}

async function save(){
  if(!state.layers.hair || state.busy) return;
  const photo=state.img, name=state.baseName;
  setBusy(true); setErr('');
  try{
    const url=URL.createObjectURL(await maskPNG());
    const l=document.createElement('a'); l.href=url; l.download=name+'_mask.png'; l.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
    if(state.img===photo) state.dirty=false;
  }catch(e){ setErr(e.message||'Error'); }
  finally{ if(state.img===photo) setBusy(false); }
}

// /info runs on the model worker after the preload: it answers only when the models are ready
const splash=$('splash');
const splashDelay=setTimeout(()=>splash.classList.add('visible','play'),300);
modelRequest('/info').then(r=>{
  return r.json();
}).then(c=>{
  if(c.missing?.length) setErr('Missing models: '+c.missing.join(', ')+'. Run setup.bat.');
  else if(c.preloadFailed) setErr('Model startup failed. Check the HairMask console.');
  if(c.version) $('appVersion').textContent='HairMask v'+c.version;
  $('ultra').classList.toggle('hide',!c.ultra);
  const d=$('dev'); d.textContent=c.device==='cuda'?c.name:'CPU'; d.classList.toggle('gpu',c.device==='cuda');
  d.title=`ViTMatte ${c.model} · ${c.size} px`;
}).catch(e=>{ setErr(e.message); $('dev').textContent=''; $('dev').title=''; }).finally(async()=>{
  clearTimeout(splashDelay);
  splash.classList.remove('visible');
  setTimeout(()=>splash.remove(),200);
  await recoverDrafts();   // files dropped meanwhile wait in pendingFile
  finishStart();
});
buildFacePanel(); buildColorPanels(); setSize(state.size); setHard(state.hard); setOpac(state.opac); setMode('add'); setView('over'); updButtons();
