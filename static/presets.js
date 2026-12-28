/* ---------- presets ---------- */
async function savePreset(extension,description,data){
  if(!state.img){ setErr('Open a photo first.'); return; }
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'}), name=state.baseName+extension;
  setErr('');
  try{
    if(window.showSaveFilePicker){
      const handle=await window.showSaveFilePicker({suggestedName:name,
        types:[{description,accept:{'application/json':[extension]}}]});
      const stream=await handle.createWritable();
      await stream.write(blob); await stream.close();
    }else downloadBlob(blob,name);
  }catch(e){
    if(e.name!=='AbortError') setErr('Could not save the preset.');
  }
}
function downloadBlob(blob,name){
  const url=URL.createObjectURL(blob), link=document.createElement('a');
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}

// All the settings of the Hair tab. Masks and painted highlights belong to the photo.
function hairState(){ return {...state.roots,tips:{...state.tips},lights:{...state.lights}}; }
function saveHairPreset(){
  return savePreset('.hmhair','HairMask hair preset',{format:'HairMask.Hair',version:1,hair:hairState()});
}
function readHairPreset(text){
  const invalid=new Error('Invalid hair preset.');
  let data;
  try{ data=JSON.parse(text); }catch{ throw invalid; }
  if(data?.format!=='HairMask.Hair') throw invalid;
  if(data.version!==1) throw new Error('Unsupported preset version.');
  try{
    valid.check(data.hair?.hue!==undefined && data.hair.tips);
    return valid.hair(data.hair);
  }catch{ throw invalid; }
}
async function openHairPreset(f){
  const target=state.img;
  if(!target){ setErr('Open a photo first.'); return; }
  let hair;
  try{
    if(f.size>65536) throw new Error('Hair preset is too large.');
    hair=readHairPreset(await f.text());
  }catch(e){
    if(state.img===target) setErr(e.message||'Could not read the preset.');
    return;
  }
  if(state.img!==target) return;
  if(state.stroke || state.irisDrag) endStroke();
  const before=editState();
  restoreHair(hair); recordEdit(before);
  if(state.view!=='color') setView('color');
  if(cTab!=='hair') setCTab('hair');
  setErr(colorErr||''); draw();
}
