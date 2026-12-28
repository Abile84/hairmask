/* ---------- controls ---------- */
const SMIN=1, SMAX=1500;
const s2slider=v=>Math.round(1000*Math.log(v/SMIN)/Math.log(SMAX/SMIN));
const slider2s=v=>Math.round(SMIN*Math.pow(SMAX/SMIN,v/1000));
function setSize(v){ size=Math.max(SMIN,Math.min(SMAX,Math.round(v))); $('size').value=s2slider(size); $('sizeV').textContent=size+' px'; draw(); }
function setHard(v){ hard=Math.max(0,Math.min(100,Math.round(v))); $('hard').value=hard; $('hardV').textContent=hard+'%'; draw(); }
function setOpac(v){ opac=Math.max(0,Math.min(1,v)); $('opac').value=Math.round(opac*100); $('opacV').textContent=Math.round(opac*100)+'%'; draw(); }
function setMode(m){ mode=m; $('mAdd').classList.toggle('on',m==='add'); $('mSub').classList.toggle('on',m==='sub'); draw(); }
function setView(v){
  const wasFace=view==='face';
  if(moleTool && v!=='color') toggleMoles();
  if(stroke?.layer===freeLayer) endStroke();
  view=v; for(const [id,n] of [['vOver','over'],['vMask','mask'],['vColor','color'],['vFace','face']]) $(id).classList.toggle('sel',v===n);
  $('cpanel').classList.toggle('on',v==='color');
  if(v==='color' && cTab==='skin' && skinErr) setErr(skinErr);
  $('fpanel').classList.toggle('on',v==='face');
  syncFreeControls();
  if(v==='face' && !wasFace){ preFaceView={s,ox,oy}; if(faces.length<2) fitFace(); }   // entering: remember the view, frame a single face
  else if(v!=='face' && wasFace && img){   // leaving: back to it (whole image if the photo was opened in this view)
    let p=preFaceView; preFaceView=null;
    if(!p){ const [cw,ch]=cssSize(), ns=Math.min(cw/W,ch/H)*0.96; p={s:ns,ox:(cw-W*ns)/2,oy:(ch-H*ns)/2}; }
    animateView(p.s,p.ox,p.oy);
  }
  warpOn=v==='face'||inMakeup(); colorDirty=true; setCursor();
  if((v==='color'||v==='face') && colorErr) setErr(colorErr);
  else if(inMakeup()) setErr(faceErr||skinErr);
  else if((v==='face'||(v==='color'&&cTab==='mouth')) && faceErr) setErr(faceErr);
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
  if(!img || layers.lights) return;
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  makeLayer('lights',c,new Uint8Array(W*H)); maskChanged('lights');
}
const hairTone=s=>s==='3'?lights:s?tips:roots;
const toneOf=el=>el.closest('#lights')?lights:el.closest('#tips')?tips:roots;
function restoreHair({tips:ends,lights:streaks,...base}){
  roots={...defaultRoots,...base};
  tips={...defaultTips,...ends};
  lights={...defaultLights,...streaks};
  if(lights.enabled) ensureLights();
  // Legacy files used a shared lift even when the colour intensity was zero.
  if(base.lift!=null && base.sat==null){
    roots.amt=base.amt*100;
    roots.light=base.lift*100;
    if(base.amt || base.lift) roots.oldLift=base.lift;
    if(ends){ tips.light2=roots.light; tips.oldLift=base.lift; }
    delete roots.lift;
  }
  syncHair();
}
function setCursor(){ cv.className = !img ? '' : (spaceDown||pan) ? 'pan' : activeLayer() ? 'brush' : editingFreckles() ? 'freckles' : ''; }
function updButtons(){ $('undo').disabled=busy||!undo.length; $('redo').disabled=busy||!redo.length; $('save').disabled=$('saveP').disabled=$('saveAs').disabled=!layers.hair||busy; $('saveC').disabled=!(layers.hair||face)||busy||!!colorErr||!!gl?.isContextLost(); }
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
  $('twoTone').classList.toggle('on',tips.enabled);
  $('twoTone').setAttribute('aria-pressed',String(tips.enabled));
  $('tips').classList.toggle('hide',!tips.enabled);
  for(const [id,on] of [['lightsB',lights.enabled],['lightsBrush',lightsBrush]]){
    $(id).classList.toggle('on',on); $(id).setAttribute('aria-pressed',on);
  }
  $('lights').classList.toggle('hide',!lights.enabled);
  for(const [t,s] of [[roots,''],[tips,'2'],[lights,'3']]){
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
  colorDirty=true;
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
  lights.enabled=!lights.enabled; lightsBrush=true;
  if(lights.enabled) ensureLights();
  syncHair(); recordEdit(before); draw();
};
$('lightsBrush').onclick=()=>{ lightsBrush=!lightsBrush; $('lightsBrush').blur(); syncHair(); draw(); };
$('hairSave').onclick=()=>{ $('hairSave').blur(); return saveHairPreset(); };
$('hairOpen').onclick=()=>{ $('hairOpen').blur(); $('hairFile').click(); };
$('hairFile').onchange=()=>{
  const f=$('hairFile').files[0]; $('hairFile').value='';
  if(f) return openHairPreset(f);
};
$('twoTone').onclick=()=>{
  const before=editState();
  tips.enabled=!tips.enabled; syncHair();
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
function zoomCenter(f){ if(!img) return; const [cw,ch]=cssSize(); zoomAt(cw/2,ch/2,f); }
function zoomTo(ns){ if(!img) return; const [cw,ch]=cssSize(); zoomAt(cw/2,ch/2,ns/s); }
$('zIn').onclick=()=>zoomCenter(1.25);
$('zOut').onclick=()=>zoomCenter(1/1.25);
$('z100').onclick=()=>zoomTo(1/dpr);
const helpDialog=$('help');
$('helpB').onclick=()=>helpDialog.showModal();
helpDialog.onclick=()=>helpDialog.close();
$('open').onclick=$('drop').onclick=pickFile;
$('save').onclick=save;
function selectPrecision(value){
  precise=value;
  document.querySelectorAll('.seg button[data-p]').forEach(x=>x.classList.toggle('sel',+x.dataset.p===value));
}
document.querySelectorAll('.seg button[data-p]').forEach(b=>b.onclick=()=>{
  if(busy) return;
  if(+b.dataset.p===precise && layers.hair) return;
  if(layers.hair?.modified && !confirm('Replace the retouched hair mask? You can undo this change.')) return;
  const previous=precise;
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
  if(e.key==='\\' || e.code==='Backquote'){ e.preventDefault(); if(!showOrig && img){ showOrig=true; colorDirty=true; draw(); } return; }
  if((e.ctrlKey||e.metaKey) && !e.altKey){  // AltGr = Ctrl+Alt: allow [ ] on Italian keyboards
    if(k==='z'){ e.preventDefault(); e.shiftKey?doRedo():doUndo(); }
    else if(k==='y'){ e.preventDefault(); doRedo(); }
    else if(k==='s'){ e.preventDefault(); if(e.shiftKey){ if(!$('saveC').disabled) saveColor(); } else if(!$('save').disabled) save(); }
    else if(k==='o'){ e.preventDefault(); pickFile(); }
    else if(e.key==='+'||e.key==='='||e.code==='NumpadAdd'){ e.preventDefault(); zoomCenter(1.25); }
    else if(e.key==='-'||e.code==='NumpadSubtract'){ e.preventDefault(); zoomCenter(1/1.25); }
    else if(e.code==='Digit1'||e.code==='Numpad1'){ e.preventDefault(); zoomTo(1/dpr); }
    else if(e.code==='Digit0'||e.code==='Numpad0'){ e.preventDefault(); fit(); }
    return;
  }
  if(e.key==='Alt'){ e.preventDefault(); if(ptr){ ptr.alt=true; draw(); } return; }
  if(e.key===' '){ e.preventDefault(); if(!spaceDown){ spaceDown=true; setCursor(); draw(); } return; }
  if(k==='b') setMode('add');
  else if(k==='e') setMode('sub');
  else if(k==='x') setMode(mode==='add'?'sub':'add');
  else if(k==='f') fit();
  else if(e.key==='+'||e.code==='NumpadAdd') zoomCenter(1.25);
  else if(e.key==='-'||e.code==='NumpadSubtract') zoomCenter(1/1.25);
  else if(k==='m') setView(view==='over'?'mask':'over');
  else if(k==='c') setView('color');
  else if(k==='v') setView('face');
  else if(k==='t'){ setView('color'); setCTab('makeup'); }
  else if((k==='i'||k==='o') && view==='color' && (cTab==='makeup'||cTab==='hair') && !e.altKey && !e.repeat){
    e.preventDefault(); $((cTab==='hair'?{i:'hairOpen',o:'hairSave'}:{i:'presetOpen',o:'presetSave'})[k]).click();
  }
  else if(k==='a' && inMakeup()) $('makeupShow').click();
  else if(k==='a' && view==='color' && cTab==='skin') toggleSkinShow();
  else if(k==='a' && view==='face' && fTab==='iris' && !irisHandlesOn){ irisShow=!irisShow; colorDirty=true; draw(); }
  else if(k==='h' && view==='face' && fTab==='iris') toggleIrisHandles();
  else if(view==='face' && ['p','g','s','u'].includes(k)) selectFree({p:'push',g:'inflate',s:'deflate',u:'restore'}[k]);
  else if(k==='d' && view==='face') toggleProtection();
  else if(k==='r' && view==='face') randomFace(e.shiftKey);
  else if(k==='y') toggleSplit();
  else if(k==='l') toggleLooks();
  else if(e.code==='BracketLeft'||k==='[') e.shiftKey?setHard(hard-10):setSize(Math.min(size-1,size/1.15));
  else if(e.code==='BracketRight'||k===']') e.shiftKey?setHard(hard+10):setSize(Math.max(size+1,size*1.15));
  else if(/^Digit[0-9]$/.test(e.code)){ const n=+e.code[5]; setOpac(n===0?1:n/10); }
});
addEventListener('keyup',e=>{
  if(e.key===' ' && spaceDown){ e.preventDefault(); spaceDown=false; setCursor(); draw(); }
  if(e.key==='Alt'){ e.preventDefault(); if(ptr){ ptr.alt=false; draw(); } }
  if(e.key==='\\' || e.code==='Backquote'){ showOrig=false; draw(); }
});
addEventListener('blur',()=>{ spaceDown=false; showOrig=false; setCursor(); draw(); });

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
addEventListener('beforeunload',e=>{ if(dirty||edited||batchRunning){ e.preventDefault(); e.returnValue=''; } });

function confirmLoss(){ return !(dirty||edited) || confirm('Discard unsaved changes?'); }
let starting=true, pendingFile=null;
function finishStart(){
  starting=false;
  if(pendingFile){ const f=pendingFile; pendingFile=null; openAny(f); }
}
function openAny(f){
  if(starting){ pendingFile=f; return; }
  if(/\.hmlook$/i.test(f.name)) return openMakeupPreset(f);
  if(/\.hmhair$/i.test(f.name)) return openHairPreset(f);
  if(!confirmLoss()) return;
  return /\.hairmask$/i.test(f.name) ? openProject(f) : openFile(f);
}
function setErr(t){ $('err').textContent=t||''; $('err').title=t||''; }
function setBusy(b){
  busy=b; $('spin').classList.toggle('on',b); updButtons(); draw();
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
  }finally{ $('spin').classList.toggle('on',busy); }
}
let opening=0;   // only the latest file requested may replace the editor contents
async function openFile(f,proj=null,ticket=++opening){
  setErr('');
  if(f.size>MAX_FILE){ setErr('The photo file is too large. The limit is 512 MB.'); return; }
  if(isHeic(f)){
    try{ f=await convertHeic(f); }
    catch(e){ if(ticket===opening) setErr(e.message||'Cannot read the HEIC photo.'); return; }
    if(ticket!==opening) return;
  }
  let bm;
  try{ bm=await createImageBitmap(f,{imageOrientation:'from-image',premultiplyAlpha:'none'}); }
  catch{ if(ticket===opening) setErr(proj?'Cannot read the project photo.':'Unsupported image format. Use JPG, PNG, WebP or HEIC.'); return; }
  if(ticket!==opening){ bm.close(); return; }
  if(proj && (bm.width!==proj.meta.w || bm.height!==proj.meta.h)){ setErr('The photo dimensions do not match the project.'); return; }
  photoRequests.abort(); photoRequests=new AbortController();
  file=f; baseName=f.name.replace(/\.[^.]+$/,''); preFaceView=null; projHandle=proj?.handle||null;
  img=bm; W=bm.width; H=bm.height;
  layers={}; looks=readLooks(proj?.meta.looks); buildLooks(); irisFix=null; skinBm=null; stroke=irisDrag=lastCentre=null; job++;
  strokeC=document.createElement('canvas'); strokeC.width=W; strokeC.height=H; sctx=strokeC.getContext('2d',{willReadFrequently:true});
  initField(proj?.field);
  initColor();
  clearFaces(); face=null; mouthBox=null;
  if(moleTool) toggleMoles();
  makeupPoints=makeupBox=detailTiles=null;
  $('paintFreckles').setAttribute('aria-pressed',false);
  makeupBypass=makeupShow=false;
  makeup=makeupSettings(proj?.meta.makeup); syncMakeup();
  applySettings(proj?.meta);
  if(proj?.irisFix){
    const {x,y}=proj.meta.irisFix, patch=proj.irisFix;
    irisFix=irisPatch(x,y,patch.width,patch.height);
    irisFix.ctx.drawImage(patch,0,0);
  }
  const pf=proj&&proj.meta.face;
  if(proj?.lights) applyLights(proj.lights);
  const requests=[];
  if(pf && pf.points) useFaces([pf,...(proj.meta.faces||[])]); else requests.push(runFace());
  if(proj?.skinMask){
    const c=document.createElement('canvas'); c.width=W; c.height=H;
    const layer=makeLayer('skin',c);
    layer.ctx.drawImage(proj.skinMask,0,0); layer.modified=true;
    skinErr=''; maskChanged('skin');
  }else requests.push(runSkin());
  undo=[]; redo=[]; undoBytes=0; dirty=false; edited=false; tModel=null; dropDraft();
  $('drop').classList.add('hidden'); setCursor(); fit(); updButtons();
  if(!proj) requests.push(runModel());
  photoReady=Promise.all(requests);
  if(!proj) return;
  applyMask(proj.mask);
  // Older projects cannot distinguish a generated mask from a painted one.
  layers.hair.modified=proj.meta.hairModified ?? true;
  setBusy(false);
  updButtons(); draw();
}

async function runModel(previous=precise){
  if(!file) return;
  const id=++job, t0=performance.now();
  setErr(''); setBusy(true);
  try{
    const r=await modelRequest('/mask?precise='+precise,{method:'POST',body:file,signal:photoRequests.signal});
    const bm=await createImageBitmap(await r.blob());
    if(id!==job) return;
    const old=layers.hair;
    applyMask(bm);
    if(old){
      pushUndo({kind:'mask',layer:'hair',x:0,y:0,w:W,h:H,d:old.A,
        modified:old.modified,precision:previous,time:tModel});
      dirty=true;
      touch();
    }
    tModel=(performance.now()-t0)/1000;
  }catch(e){
    if(id===job){
      if(layers.hair) selectPrecision(previous);
      setErr(e.message||'Error');
    }
  }
  finally{ if(id===job) setBusy(false); }
}

// grayscale mask bitmap -> alpha channel of a white layer
function applyMask(bm){ maskLayer('hair',bm); maskChanged(); skinStats(); }
function applyLights(bm){ maskLayer('lights',bm).modified=true; maskChanged('lights'); }
function maskLayer(name,bm){
  if(bm.width!==W || bm.height!==H) throw new Error(`Mask size ${bm.width} × ${bm.height} does not match image size ${W} × ${H}.`);
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(bm,0,0);
  const d=g.getImageData(0,0,W,H), p=d.data;
  for(let i=0;i<p.length;i+=4){ p[i+3]=p[i]; p[i]=p[i+1]=p[i+2]=255; }
  g.putImageData(d,0,0);
  const maskA=new Uint8Array(W*H);
  for(let i=0,j=3;i<maskA.length;i++,j+=4) maskA[i]=p[j];
  return makeLayer(name,c,maskA);
}

async function save(){
  if(!layers.hair || busy) return;
  const photo=img, name=baseName;
  setBusy(true); setErr('');
  try{
    const url=URL.createObjectURL(await maskPNG());
    const l=document.createElement('a'); l.href=url; l.download=name+'_mask.png'; l.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
    if(img===photo) dirty=false;
  }catch(e){ setErr(e.message||'Error'); }
  finally{ if(img===photo) setBusy(false); }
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
buildFacePanel(); buildColorPanels(); setSize(size); setHard(hard); setOpac(opac); setMode('add'); setView('over'); updButtons();
