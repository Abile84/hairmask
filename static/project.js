/* ---------- project (.hairmask) ----------
   One file: "HMPROJ1\n", uint32 LE length of a JSON header, the JSON, then the parts it lists
   (original photo bytes, edited mask as grayscale PNG). The face points are stored too, so the
   liquify and the iris ellipses come back exactly even if the face model changes. */
const PMAGIC='HMPROJ1\n';
// Projects without roundIris keep the oval irises they were saved with.
const stretchedEyes=v=>['eyeOpenL','eyeOpenR','eyeWidthL','eyeWidthR'].some(k=>v[k]);
// Version 0.1.1 rejects roundIris and separate sides: store them only when they matter.
function faceValues(){
  const {roundIris,...values}=state.fv;
  for(const k of PAIRED) if(values[k+'L']===values[k+'R']){
    values[k]=values[k+'L']; delete values[k+'L']; delete values[k+'R'];
  }
  if(roundIris!==!stretchedEyes(values)) values.roundIris=roundIris;
  return values;
}
function readFaceValues(values={}){
  const fv=faceDefaults();
  // Older projects with existing warps must reopen with the original falloff.
  if(values.protect===undefined && Object.keys(values).some(k=>k!=='irisHue' && k!=='irisAmt' && values[k])) fv.protect=false;
  fv.roundIris=!stretchedEyes(values);
  Object.assign(fv,values);
  for(const k of PAIRED) if(k in fv){ fv[k+'L']=fv[k+'R']=fv[k]; delete fv[k]; }
  return fv;
}
function applySettings(m={precise:state.precise,hair:{},face:{}}){
  selectPrecision(m.precise===2 && !$('ultra').classList.contains('hide')?2:m.precise?1:0);
  restoreHair(m.hair);
  resetSkin(); Object.assign(state.sk,m.skin);
  state.mouth={...emptyMouth(),...m.mouth}; buildColorPanels();
  state.fv=readFaceValues(m.face.values);
  buildFacePanel();
}
function pngBlob(c){
  return new Promise((resolve,reject)=>c.toBlob(blob=>{
    if(blob) resolve(blob); else reject(new Error('Could not save the mask.'));
  },'image/png'));
}
const CRC=Uint32Array.from({length:256},(_,n)=>{ for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0); return n; });
// Canvas PNGs are RGBA. Keep the original single-channel, 8-bit mask format.
function pngChunk(type,data){
  const bytes=new Uint8Array(12+data.length), view=new DataView(bytes.buffer);
  view.setUint32(0,data.length);
  bytes.set(new TextEncoder().encode(type),4);
  bytes.set(data,8);
  let crc=-1;
  for(let i=4;i<bytes.length-4;i++) crc=(crc>>>8)^CRC[(crc^bytes[i])&255];
  view.setUint32(bytes.length-4,~crc);
  return bytes;
}
// Lets input events run. Timers would be throttled in hidden tabs.
function pause(){
  return new Promise(resolve=>{ const c=new MessageChannel(); c.port1.onmessage=()=>{ c.port1.close(); resolve(); }; c.port2.postMessage(0); });
}
async function maskPNG(A=state.layers.hair.A){
  const {W,H}=state;
  const header=new Uint8Array(13), view=new DataView(header.buffer);
  view.setUint32(0,W); view.setUint32(4,H); header[8]=8;
  const rows=new Uint8Array((W+1)*H); // filter byte 0 before each scanline
  for(let y=0;y<H;y++) rows.set(A.subarray(y*W,(y+1)*W),y*(W+1)+1);
  // Compression runs on this thread: feed it in small steps.
  const deflate=new CompressionStream('deflate'), writer=deflate.writable.getWriter();
  const write=async()=>{
    for(let i=0;i<rows.length;i+=2**19){ await writer.write(rows.subarray(i,i+2**19)); await pause(); }
    await writer.close();
  };
  const [buffer]=await Promise.all([new Response(deflate.readable).arrayBuffer(),write()]);
  const compressed=new Uint8Array(buffer);
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),
    pngChunk('IHDR',header),pngChunk('IDAT',compressed),pngChunk('IEND',new Uint8Array())],
    {type:'image/png'});
}
// The photo comes right after the header: autosave stores it apart from the rest.
// reuse: keep the encoded masks until maskChanged().
// HairMask 0.2.0 rejects the third shade: store it only when it was used.
const usesLights=()=>state.layers.lights?.modified || JSON.stringify(state.lights)!==JSON.stringify(defaultLights);
async function projectParts(reuse=false){
  const encode=(layer,run)=>{
    if(!reuse) return run();
    if(!layer.png){ const png=layer.png=run(); png.catch(()=>{ if(layer.png===png) layer.png=null; }); }
    return layer.png;
  };
  const list=[];
  eachFace(i=>{ list[i]={values:faceValues(),points:state.face,iris:irisValues(),mouth:state.mouth,makeup:makeupSettings(state.makeup)}; });
  const [first,...others]=list;
  const meta=structuredClone({app:'HairMask',v:2,name:state.file.name,type:state.file.type,w:state.W,h:state.H,precise:state.precise,
    hairModified:state.layers.hair.modified,makeup:first.makeup,hair:{...state.roots,tips:state.tips,...(usesLights()?{lights:state.lights}:{})},
    skin:state.sk,mouth:first.mouth,face:{values:first.values,points:first.points,iris:first.iris}});
  if(others.length) meta.faces=structuredClone(others);
  if(state.looks.length) meta.looks=structuredClone(savedLooks());
  // Start all canvas snapshots before yielding to the picker or other edits.
  const entries={image:state.file,mask:encode(state.layers.hair,()=>maskPNG())};
  if(state.fieldBox){
    const {data,...box}=fieldPatch(state.fieldBox);
    meta.field=box;
    entries.field=new Blob([data]);
  }
  if(state.layers.skin?.modified) entries.skinMask=encode(state.layers.skin,()=>pngBlob(state.layers.skin.c));
  if(state.layers.lights?.modified) entries.lights=encode(state.layers.lights,()=>maskPNG(state.layers.lights.A));
  if(state.irisFix){
    meta.irisFix={x:state.irisFix.x,y:state.irisFix.y};
    entries.irisFix=pngBlob(state.irisFix.c);
  }
  const parts=await Promise.all(Object.values(entries));
  meta.parts=Object.keys(entries).map((name,i)=>[name,parts[i].size]);
  const js=new TextEncoder().encode(JSON.stringify(meta)), len=new Uint8Array(4);
  new DataView(len.buffer).setUint32(0,js.length,true);
  const [image,...tail]=parts;
  return {head:[PMAGIC,len,js],image,tail};
}
async function projectBlob(){
  const {head,image,tail}=await projectParts();
  return new Blob([...head,image,...tail],{type:'application/octet-stream'});
}
async function projectTarget(name,as){
  if(state.projHandle && !as){
    // The browser asks once before changing a file that was only opened.
    const h=state.projHandle, permission=await h.requestPermission?.({mode:'readwrite'});
    if(permission && permission!=='granted') throw new Error('Permission to change the project file denied. Use Save project as.');
    return h;
  }
  if(!window.showSaveFilePicker) return null;
  try{ return await showSaveFilePicker({suggestedName:name,types:[{description:'HairMask',accept:{'application/x-hairmask':['.hairmask']}}]}); }
  catch(e){ if(e.name==='AbortError') throw e; return null; }
}
async function saveProject(as=false){
  if(!state.layers.hair || state.busy) return;
  if(state.stroke || state.irisDrag) endStroke();
  const photo=state.img, savedRevision=revision, name=state.projHandle?.name||state.baseName+'.hairmask';
  setErr(''); setBusy(true);
  try{
    const [h,blob]=await Promise.all([projectTarget(name,as),projectBlob()]);
    if(h){
      const w=await h.createWritable();
      try{ await w.write(blob); }
      catch(e){ await w.abort?.().catch(()=>{}); throw e; }   // leaves the previous project intact
      await w.close();
      if(state.img===photo) state.projHandle=h;
    }else{
      const url=URL.createObjectURL(blob), l=document.createElement('a');
      l.href=url; l.download=name; l.click(); setTimeout(()=>URL.revokeObjectURL(url),5000);
    }
    if(state.img===photo && savedRevision===revision){ state.dirty=state.edited=false; dropDraft(); }
  }catch(e){
    if(e.name==='NotFoundError') setErr('The project file was moved or deleted. Use Save project as.');
    else if(e.name!=='AbortError') setErr(e.message||'Error');
  }finally{ if(state.img===photo) setBusy(false); }
}
// Checks shared by projects and presets. They throw before anything in the editor changes.
const valid={
  check(ok){ if(!ok) throw new Error('Invalid project data.'); },
  range:(lo,hi)=>v=>Number.isFinite(v) && v>=lo && v<=hi,
  bool:v=>typeof v==='boolean',
  record(obj){ valid.check(obj && typeof obj==='object' && !Array.isArray(obj)); },
  settings(obj,rules){
    valid.record(obj);
    for(const [key,value] of Object.entries(obj)) valid.check(Object.hasOwn(rules,key) && rules[key](value));
  },
  sliders(defs,suffix=''){
    const rules={};
    for(const [key,,lo=-100,hi=100] of defs) rules[key+suffix]=valid.range(lo,hi);
    return rules;
  },
  skin(skin,w,h){
    valid.settings(skin,{
      ...valid.sliders(SKIN_DEF),
      moles:list=>Array.isArray(list) && list.every(p=>Array.isArray(p) && p.length===3 &&
        p.every(Number.isFinite) && p[0]>=0 && p[0]<w && p[1]>=0 && p[1]<h && p[2]>0 && p[2]<=SMAX/2)
    });
  },
  hair(hair){
    const {range,bool,record,settings,sliders,check}=valid, percent=range(0,100);
    const reflex=v=>Number.isInteger(v) && v>=0 && v<HAIR_REFLEXES.length;
    const hairRules=s=>({
      ...sliders(hairControls.concat(HAIR_FINISH),s),
      // The colour picker can generate fractional hues above the slider's 359.
      ['hue'+s]:v=>Number.isFinite(v) && v>=0 && v<360,
      level:v=>HAIR_CHART.some(shade=>shade.level===v),primary:reflex,secondary:reflex,
      adaptive:bool,professional:bool,oldLift:range(-1,1)
    });
    record(hair);
    const {tips:ends,lights:streaks,...base}=hair;
    // Older colour pickers rounded some fully saturated colours just above 100.
    for(const [obj,key] of [[base,'sat'],[ends,'sat2']]){
      if(range(100,100+1e-10)(obj?.[key])) obj[key]=100;
    }
    settings(base,{...hairRules(''),lift:range(-1,1)});
    if(base.lift!==undefined && base.sat===undefined) check(range(0,1)(base.amt));
    if(ends!==undefined) settings(ends,{...hairRules('2'),enabled:bool,transition:percent,feather:percent});
    if(streaks!==undefined) settings(streaks,{...hairRules('3'),enabled:bool});
    return {...base,tips:ends,lights:streaks};
  },
  faceValues(values){
    const rules={protect:valid.bool,roundIris:valid.bool};
    for(const group of Object.values(FACE_DEF)){
      for(const def of group.ctl) for(const suffix of SIDED.has(def[0])?['L','R']:['']) Object.assign(rules,valid.sliders([def],suffix));
      Object.assign(rules,valid.sliders(group.ctl.filter(([k])=>PAIRED.includes(k))));
    }
    valid.settings(values,rules);
    valid.check(!PAIRED.some(k=>k in values && (k+'L' in values || k+'R' in values)));
  }
};
function validateProject(m,file,start){
  const {check,range,bool,record,settings,sliders}=valid;
  record(m);
  if(m.app!=='HairMask' || ![1,2].includes(m.v)) throw new Error('Unsupported project version.');
  check(typeof m.name==='string' && typeof m.type==='string' && [0,1,2].includes(m.precise));
  check([m.w,m.h].every(v=>Number.isSafeInteger(v) && v>0));
  if(m.hairModified!==undefined) check(bool(m.hairModified));
  valid.skin(m.skin,m.w,m.h);
  if(m.mouth!==undefined) settings(m.mouth,sliders(MOUTH_DEF));
  m.hair=valid.hair(m.hair);
  record(m.face);
  valid.faceValues(m.face.values);
  if(m.v===1) m.face.values=faceValuesV1(m.face.values);
  // Landmarks may extend beyond the photo when a face is partially cropped.
  const extent=2*Math.max(m.w,m.h);
  const point=p=>Array.isArray(p) && p.length===2 && p.every(range(-extent,extent));
  const geometry=({points,iris})=>{
    if(points!=null) check(Array.isArray(points) && points.length===478 && points.every(point));
    if(iris==null) return;
    record(iris);
    check(points && Object.keys(iris).every(k=>k==='L'||k==='R'));
    for(const g of Object.values(iris)){
      record(g);
      check(point(g.c) && point(g.pc) && [g.rx,g.ry,g.prx,g.pry].every(range(0,extent)));
    }
  };
  geometry(m.face);
  if(m.faces!==undefined){
    check(m.face.points && Array.isArray(m.faces) && m.faces.length<MAX_FACES);
    for(const f of m.faces){
      record(f); check(f.points); geometry(f);
      valid.faceValues(f.values); settings(f.mouth,sliders(MOUTH_DEF)); record(f.makeup);
    }
  }
  if(m.looks!==undefined){
    check(Array.isArray(m.looks) && m.looks.length<=MAX_LOOKS);
    for(const look of m.looks){
      record(look);
      check(typeof look.name==='string' && look.name && look.name.length<=60);
      check(typeof look.thumb==='string' && look.thumb.length<65536 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(look.thumb));
      look.hair=valid.hair(look.hair); valid.skin(look.skin,m.w,m.h);
      check(Array.isArray(look.faces) && look.faces.length>0 && look.faces.length<=MAX_FACES);
      for(const f of look.faces){
        record(f); valid.faceValues(f.values); settings(f.mouth,sliders(MOUTH_DEF)); record(f.makeup);
        geometry({points:m.face.points,iris:f.iris});
      }
    }
  }
  const parts=Object.create(null);
  check(Array.isArray(m.parts));
  for(const entry of m.parts){
    check(Array.isArray(entry) && entry.length===2);
    const [key,size]=entry;
    check(['image','mask','skinMask','lights','field','irisFix'].includes(key) && !parts[key]);
    check(Number.isSafeInteger(size) && size>0 && size<=file.size-start);
    parts[key]=file.slice(start,start+size);
    start+=size;
  }
  check(parts.image && parts.mask && start===file.size);
  check(!!parts.field===(m.field!=null) && !!parts.irisFix===(m.irisFix!=null));
  return parts;
}
async function openProject(f){
  const ticket=++state.opening;
  setErr('');
  try{
    const head=await f.slice(0,12).arrayBuffer();
    if(head.byteLength<12 || new TextDecoder().decode(head.slice(0,8))!==PMAGIC) throw new Error('Invalid project file.');
    const n=new DataView(head).getUint32(8,true);
    if(n>f.size-12) throw new Error('Incomplete project file.');
    const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await f.slice(12,12+n).arrayBuffer()));
    const part=validateProject(meta,f,12+n);
    const proj={meta,handle:fileHandles.get(f)};
    if(part.field){
      const {x0,y0,x1,y1}=meta.field||{};
      if(![x0,y0,x1,y1].every(Number.isInteger) || x0<0 || y0<0 || x1<=x0 || y1<=y0 ||
         x1>Math.ceil(meta.w/2) || y1>Math.ceil(meta.h/2) || part.field.size!==8*(x1-x0)*(y1-y0))
        throw new Error('Invalid liquify field.');
      const data=new Float32Array(await part.field.arrayBuffer());
      if(!data.every(Number.isFinite)) throw new Error('Invalid liquify offsets.');
      proj.field={x0,y0,x1,y1,data};
    }
    for(const key of ['mask','skinMask','lights','irisFix']){
      if(!part[key] && key!=='mask') continue;
      const bm=await createImageBitmap(part[key]);
      if(key==='irisFix'){
        const {x,y}=meta.irisFix||{};
        if(!meta.face?.points || !Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 ||
           x+bm.width>meta.w || y+bm.height>meta.h) throw new Error('Invalid iris adjustments.');
      }else if(bm.width!==meta.w || bm.height!==meta.h) throw new Error('Invalid mask dimensions.');
      proj[key]=bm;
    }
    if(ticket!==state.opening) return;
    // Read the photo now: saving over the project makes the file it was opened from unreadable.
    const photo=await part.image.arrayBuffer();
    if(ticket!==state.opening) return;
    await openFile(new File([photo],meta.name,{type:meta.type}),proj,ticket);
  }catch(e){ if(ticket===state.opening) setErr(e.message||'Invalid project file.'); }
}
