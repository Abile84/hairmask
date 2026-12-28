/* ---------- looks ----------
   Named copies of the adjustments on the same photo. They share masks, painted highlights and
   Liquify. The list is replaced, never changed, so the history can keep the previous one. */
const MAX_LOOKS=24, THUMB_SIDE=132;
let looks=[], looksOpen=false, looksSeen='';
function lookState(){ const {faces,sk,hair}=editState(); return {faces,sk,hair}; }
function lookThumb(){
  const prev=warpOn; warpOn=true; colorDirty=true;
  const shown=renderColor(true), scale=Math.min(1,THUMB_SIDE/Math.max(W,H));
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(W*scale)); c.height=Math.max(1,Math.round(H*scale));
  const g=c.getContext('2d');
  g.fillStyle='#141414'; g.fillRect(0,0,c.width,c.height);
  g.imageSmoothingQuality='high'; g.drawImage(shown?glC:img,0,0,c.width,c.height);
  warpOn=prev; colorDirty=true;
  return c.toDataURL('image/jpeg',.8);
}
function setLooks(list){
  pushUndo({kind:'looks',looks});
  looks=list; touch(); buildLooks(); draw();
}
function addLook(){
  if(!img || busy || looks.length>=MAX_LOOKS) return;
  if(stroke || irisDrag) endStroke();
  let n=looks.length+1;
  while(looks.some(l=>l.name==='Look '+n)) n++;
  setLooks([...looks,{name:'Look '+n,thumb:lookThumb(),state:lookState()}]);
}
function applyLook(look){
  if(busy) return;
  if(stroke || irisDrag) endStroke();
  if(JSON.stringify(look.state)===JSON.stringify(lookState())) return;
  const before=editState();
  applyState({...structuredClone(look.state),face:faceIndex});
  recordEdit(before); draw();
}
function toggleLooks(){
  looksOpen=!looksOpen;
  $('looks').classList.toggle('on',looksOpen); $('looksB').classList.toggle('on',looksOpen);
  $('looksB').setAttribute('aria-pressed',looksOpen);
  buildLooks();
}
function buildLooks(){
  $('lookList').replaceChildren(...looks.map(look=>{
    const row=document.createElement('div'); row.className='look';
    const apply=document.createElement('button'), image=document.createElement('img');
    image.src=look.thumb; image.alt='';
    apply.className='lookApply'; apply.title=look.name; apply.setAttribute('aria-label',look.name); apply.append(image);
    apply.onclick=()=>{ apply.blur(); applyLook(look); };
    const name=document.createElement('input');
    name.value=look.name; name.maxLength=60; name.setAttribute('aria-label','Look name'); name.spellcheck=false;
    name.onchange=()=>{
      const text=name.value.trim();
      if(text && text!==look.name) setLooks(looks.map(l=>l===look?{...l,name:text}:l)); else name.value=look.name;
    };
    name.onkeydown=e=>{ e.stopPropagation(); if(e.key==='Escape') name.value=look.name; if(e.key==='Enter'||e.key==='Escape') name.blur(); };
    const remove=document.createElement('button');
    remove.className='ic'; remove.title='Delete look'; remove.setAttribute('aria-label','Delete look');
    remove.innerHTML='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    remove.onclick=()=>setLooks(looks.filter(l=>l!==look));
    row.append(apply,name,remove); return row;
  }));
  looksSeen=''; syncLooks();
}
function syncLooks(){   // mark the look in use
  if(!looksOpen) return;
  $('lookAdd').disabled=!img || busy || !!colorErr || looks.length>=MAX_LOOKS;
  const key=revision+'|'+looks.length;
  if(key===looksSeen) return;
  looksSeen=key;
  const now=img?JSON.stringify(lookState()):'';
  [...$('lookList').children].forEach((row,i)=>row.firstChild.setAttribute('aria-pressed',JSON.stringify(looks[i].state)===now));
}
function savedLooks(){
  return looks.map(({name,thumb,state:{faces,sk,hair}})=>({name,thumb,hair,skin:sk,
    faces:faces.map(({fv,...rest})=>({values:fv,...rest}))}));
}
function readLooks(list=[]){
  return list.map(({name,thumb,hair,skin,faces})=>({name,thumb,state:{
    faces:faces.map(({values,mouth,makeup,iris})=>({fv:{...faceDefaults(),...values},mouth:{...emptyMouth(),...mouth},makeup:makeupSettings(makeup),iris:iris??null})),
    sk:{...skinDefaults(),...skin},
    hair:{...defaultRoots,...hair,tips:{...defaultTips,...hair.tips},lights:{...defaultLights,...hair.lights}}}}));
}
$('looksB').onclick=toggleLooks;
$('lookAdd').onclick=()=>{ $('lookAdd').blur(); addLook(); };
