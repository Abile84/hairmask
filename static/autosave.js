/* ---------- autosave ----------
   Unsaved work is copied to IndexedDB after a pause. Each tab owns one draft and holds a Web Lock
   with its id: the browser frees the lock when the tab closes or crashes, so an unlocked draft is
   lost work that another tab can offer. The photo is stored apart to write it only once. */
const DRAFT_PAUSE=2000, DRAFT_MAX_WAIT=30000;
// The hidden page of a folder in progress has nothing to recover.
const draftsOn=!(window!==parent && location.hash==='#batch') && !!(window.indexedDB && navigator.locks && crypto.randomUUID);
let draftId=draftsOn?crypto.randomUUID():'', draftUnlock=null, draftDb=null;
let draftPhoto=null;        // image whose photo is already stored under draftId
let draftRevision=0;        // last revision stored, or that needs no copy
let draftToken=0;           // bumped when the copy is removed, to drop a write in progress
let draftTimer=0, draftSince=0, draftWriting=false, draftFailed=false;

function openDrafts(){
  return draftDb??=new Promise((resolve,reject)=>{
    const forget=()=>{ draftDb=draftPhoto=null; };
    const r=indexedDB.open('hairmask',1);
    r.onupgradeneeded=()=>{ r.result.createObjectStore('drafts',{keyPath:'id'}); r.result.createObjectStore('photos'); };
    r.onsuccess=()=>{
      const db=r.result;
      db.onclose=forget;   // site data cleared while the tab is open
      db.onversionchange=()=>{ db.close(); forget(); };
      resolve(db);
    };
    r.onerror=()=>{ forget(); reject(r.error); };
  });
}
// Runs one transaction. The caller must not await between opening the database and this call.
function draftTx(db,mode,run){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['drafts','photos'],mode,{durability:'strict'});
    const r=run(tx.objectStore('drafts'),tx.objectStore('photos'));
    tx.oncomplete=()=>resolve(r?.result);
    tx.onabort=()=>reject(tx.error||new Error('Autosave interrupted.'));
  });
}
// Resolves to a release function, or null when another tab holds the draft.
function lockDraft(id){
  return new Promise((resolve,reject)=>{
    navigator.locks.request('hairmask-draft-'+id,{ifAvailable:true},lock=>{
      if(!lock){ resolve(null); return; }
      return new Promise(release=>resolve(release));
    }).catch(reject);
  });
}

function scheduleDraft(wait=DRAFT_PAUSE){
  if(!draftsOn) return;
  const now=performance.now();
  draftSince||=now;
  clearTimeout(draftTimer);
  draftTimer=setTimeout(writeDraft,Math.max(0,Math.min(wait,draftSince+DRAFT_MAX_WAIT-now)));
}
async function writeDraft(){
  clearTimeout(draftTimer); draftTimer=0; draftSince=0;
  if(draftRevision===revision || !state.img) return;
  // setBusy(false) schedules again once the hair mask is ready.
  if(state.busy || !state.layers.hair) return;
  if(draftWriting || state.stroke || state.irisDrag){ scheduleDraft(); return; }
  draftWriting=true;
  const photo=state.img, saved=revision, token=draftToken, image=state.file, name=state.file.name;
  // After a recovery, Save project still updates the same file.
  const handle=window.FileSystemFileHandle && state.projHandle instanceof FileSystemFileHandle ? state.projHandle : null;
  try{
    const [{head,tail},db]=await Promise.all([projectParts(true),openDrafts()]);
    draftUnlock??=await lockDraft(draftId);
    if(token!==draftToken) return;
    await draftTx(db,'readwrite',(drafts,photos)=>{
      if(draftPhoto!==photo) photos.put(image,draftId);
      drafts.put({id:draftId,name,handle,time:Date.now(),head:new Blob(head),tail:new Blob(tail)});
    });
    if(token!==draftToken) return;
    draftPhoto=photo; draftRevision=saved;
    if(draftFailed){ draftFailed=false; if($('err').textContent.startsWith('Autosave')) setErr(''); }
  }catch(e){
    if(token!==draftToken) return;
    if(!draftFailed) setErr(e.name==='QuotaExceededError'
      ?'Autosave failed: the browser storage is full. Save the project.'
      :'Autosave failed. Save the project.');
    draftFailed=true;
  }finally{ draftWriting=false; }
}
async function deleteDraft(id){
  await draftTx(await openDrafts(),'readwrite',(drafts,photos)=>{ drafts.delete(id); photos.delete(id); });
}
// The work is saved in a project, or the user replaced it.
function dropDraft(){
  clearTimeout(draftTimer); draftTimer=0; draftSince=0;
  draftRevision=revision; draftToken++; draftPhoto=null;
  if(draftUnlock) deleteDraft(draftId).catch(e=>console.warn('Could not delete the autosave copy',e));
}
document.addEventListener('visibilitychange',()=>{ if(document.hidden && draftTimer) writeDraft(); });

const recoverDialog=document.getElementById('recover');   // $ is defined later, in editor.js
function askRecover(draft){
  $('recoverName').textContent=draft.name;
  $('recoverTime').textContent=new Date(draft.time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  return new Promise(resolve=>{
    let choice='';
    $('recoverYes').onclick=()=>{ choice='restore'; recoverDialog.close(); };
    $('recoverNo').onclick=()=>{ choice='discard'; recoverDialog.close(); };
    recoverDialog.onclose=()=>resolve(choice);
    recoverDialog.showModal();
  });
}
async function recoverDrafts(){
  if(!draftsOn) return;
  const list=openDrafts().then(db=>draftTx(db,'readonly',drafts=>drafts.getAll()));
  try{
    // A slow or blocked database must not stop the editor from starting.
    const drafts=await Promise.race([list,new Promise(resolve=>setTimeout(resolve,3000))]);
    if(drafts) return await offerDrafts(drafts);
    const ticket=state.opening;
    // The timer lets the editor finish starting first.
    list.then(late=>setTimeout(offerLate,0,late,ticket),draftError);
  }catch(e){ draftError(e); }
}
function draftError(e){ if(!$('err').textContent) setErr(e.message||'Could not read the autosave copy.'); }
// The database answered after the editor had started. Never interrupt a photo opened meanwhile.
async function offerLate(drafts,ticket){
  try{
    if(!state.img && state.opening===ticket){
      state.starting=true;   // files opened during the choice wait, as at startup
      try{ await offerDrafts(drafts); }
      finally{ finishStart(); }
      return;
    }
    for(const {id} of drafts){
      const unlock=await lockDraft(id);
      if(!unlock) continue;   // in use in this or another tab
      unlock();
      setErr([$('err').textContent,'Unsaved work found. Reload the page to recover it.'].filter(Boolean).join(' '));
      return;
    }
  }catch(e){ draftError(e); }
}
// Offers the drafts left by closed tabs, latest first. Esc keeps a draft for the next start.
async function offerDrafts(drafts){
  for(const {id} of drafts.sort((a,b)=>b.time-a.time)){
    const unlock=await lockDraft(id);
    if(!unlock) continue;
    let kept=false;
    try{
      // Read it again: its tab may have changed or removed it before closing.
      let photo;
      const draft=await draftTx(await openDrafts(),'readonly',(drafts,photos)=>{
        photo=photos.get(id); return drafts.get(id);
      });
      if(!draft) continue;
      const choice=await askRecover(draft);
      if(choice==='discard') await deleteDraft(id);
      if(choice!=='restore') continue;
      if(!photo.result) throw new Error('The autosave copy is incomplete.');
      const before=state.img;
      const work=new Blob([draft.head,photo.result,draft.tail]);
      if(draft.handle) fileHandles.set(work,draft.handle);
      await openProject(work);
      if(state.img===before) return;   // openProject has shown the error
      draftId=id; draftUnlock=unlock; draftPhoto=state.img; draftRevision=revision; kept=true;
      state.edited=true;
      return;
    }finally{ if(!kept) unlock(); }
  }
}
