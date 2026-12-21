// Channel order is shared by the mask atlas and the colour pass.
// The lip mask already exists in the mouth texture.
const MAKEUP_ZONES=[
  ['base','Fondotinta','#c89877'], ['cheeks','Guance','#c65768'],
  ['high','Zigomi','#efbf9e'], ['temples','Tempie','#a96c50'],
  ['jaw','Mandibola','#89553e'], ['nose','Naso','#b98268'],
  ['lids','Palpebre','#855a74'], ['brows','Sopracciglia','#523931'],
  ['lips','Rossetto','#aa394e'],
  ['blush','Blush','#cf6771'], ['bronzer','Bronzer','#ac6238'],
  ['highlight','Illuminante','#ffe3bd'],
  ['contourCheeks','Ombra zigomi','#80574a'],
  ['contourJaw','Ombra mandibola','#795549'],
  ['contourNose','Ombra naso','#936958'],
  ['eyeshadow','Ombretto','#783e68'], ['eyeLight','Punto luce','#ffe5c7'],
  ['eyeliner','Eyeliner','#20191e'], ['pencil','Matita','#493336'],
  ['freckles','Lentiggini','#85482e'], ['mascara','Mascara','#21191b']
];
const CONTOURS=['contourCheeks','contourJaw','contourNose'];
const LINERS=['eyeliner','pencil'];
const EYE_PRODUCTS=['eyeshadow','eyeLight',...LINERS,'mascara'];
const LINE_CONTROLS={x:'Lunghezza',y:'Distanza',size:'Spessore'};

const SHAPE_CONTROLS={x:'Orizzontale',y:'Verticale',size:'Estensione',soft:'Sfumatura'};
const LIP_CONTROLS={coverage:'Coprenza',edge:'Bordo',finish:'Finitura'};
const BROW_CONTROLS={fill:'Riempimento',definition:'Definizione',thickness:'Spessore',soft:'Sfumatura',gradient:'Gradiente'};
const BASE_CONTROLS={coverage:'Coprenza',evenness:'Uniformità',finish:'Finitura'};
const FRECKLE_CONTROLS={density:'Densità',radius:'Dimensione',spread:'Estensione',balance:'Naso / Guance',soft:'Sfumatura'};
const MASCARA_CONTROLS={length:'Lunghezza',density:'Densità',thickness:'Spessore',curl:'Curvatura',lower:'Ciglia inferiori'};
const SPECIAL_CONTROLS={mascara:MASCARA_CONTROLS,freckles:FRECKLE_CONTROLS,base:BASE_CONTROLS,brows:BROW_CONTROLS,lips:LIP_CONTROLS};
const PRODUCTS=MAKEUP_ZONES.slice(9).map(([key])=>key).filter(key=>!SPECIAL_CONTROLS[key]);
const ZONE_CONTROLS={...MASCARA_CONTROLS,...BROW_CONTROLS,...FRECKLE_CONTROLS,...SHAPE_CONTROLS,...BASE_CONTROLS,...LIP_CONTROLS};
const controlMin=field=>['lower','coverage','evenness','fill','definition','gradient'].includes(field)?0:-100;

// On a turned head the far jaw projects inside the visible cheek.
// Enclose the projected mesh, then intersect with the actual skin and hair masks.
function visibleOutline(points){
  const ids=points.slice(0,468).map((_,i)=>i).sort((a,b)=>
    points[a][0]-points[b][0] || points[a][1]-points[b][1]);
  function half(order){
    const hull=[];
    for(const i of order){
      const [x,y]=points[i];
      while(hull.length>1){
        const [ax,ay]=points[hull.at(-2)], [bx,by]=points[hull.at(-1)];
        if((bx-ax)*(y-ay)>(by-ay)*(x-ax)) break;
        hull.pop();
      }
      hull.push(i);
    }
    hull.pop(); return hull;
  }
  return half(ids).concat(half(ids.reverse()));
}

function makeupSettings(source){
  const percent=(n,fallback)=>Number.isFinite(n)?Math.min(100,Math.max(0,n)):fallback;
  const result={total:percent(source?.total,100)};
  for(const [key,,fallback] of MAKEUP_ZONES){
    const zone=source?.[key], hex=zone?.hex;
    result[key]={hex:typeof hex==='string' && /^#[a-f0-9]{6}$/i.test(hex)?hex:fallback,
      amount:percent(zone?.amount,0)};
    const controls=SPECIAL_CONTROLS[key] || (PRODUCTS.includes(key)?SHAPE_CONTROLS:{});
    for(const field in controls){
      const n=zone?.[field];
      result[key][field]=Number.isFinite(n)?Math.max(controlMin(field),Math.min(100,n)):0;
    }
  }
  const f=source?.freckles;
  result.freckles.seed=Number.isInteger(f?.seed)?f.seed>>>0:1;
  result.freckles.points=Array.isArray(f?.points)?f.points.filter(pt=>Array.isArray(pt) &&
    pt.length===2 && pt.every(v=>Number.isFinite(v) && v>=0 && v<=1)).map(pt=>[...pt]):[];
  result.freckles.hidden=Array.isArray(f?.hidden)?f.hidden.filter(i=>Number.isInteger(i) && i>=0 && i<360):[];
  return result;
}
let makeup=makeupSettings(), makeupZone='cheeks', makeupShow=false, makeupBypass=false;
let texMakeup, makeupPoints=null, makeupBox=null, contours=null;
function inMakeup(){ return view==='color' && cTab==='makeup'; }

// A preset contains only transferable makeup. Manual dots are in photo
// coordinates, while hidden IDs refer to the seeded, face-relative pattern.
function portableMakeup(source){
  const settings=makeupSettings(source);
  delete settings.freckles.points;
  return settings;
}

function readMakeupPreset(text){
  const invalid=new Error('Preset trucco non valido.');
  let data;
  try{ data=JSON.parse(text); }catch{ throw invalid; }
  if(data?.format!=='HairMask.Makeup') throw invalid;
  if(data.version!==1) throw new Error('Versione del preset non supportata.');
  const raw=data.makeup;
  if(!raw || !Number.isFinite(raw.total) || raw.total<0 || raw.total>100) throw invalid;
  const settings=portableMakeup(raw);
  // Reject missing or out-of-range values before changing the current look.
  for(const [key] of MAKEUP_ZONES){
    const zone=raw[key];
    if(!zone || Array.isArray(zone) || Object.keys(zone).length!==Object.keys(settings[key]).length) throw invalid;
    for(const [field,value] of Object.entries(settings[key])){
      if(Array.isArray(value)){
        if(!Array.isArray(zone[field]) || value.length!==zone[field].length) throw invalid;
      }else if(zone[field]!==value) throw invalid;
    }
  }
  return settings;
}

async function saveMakeupPreset(){
  if(!img){ setErr('Apri prima una foto.'); return; }
  const data={format:'HairMask.Makeup',version:1,makeup:portableMakeup(makeup)};
  const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
  const name=baseName+'.hmlook';
  setErr('');
  try{
    if(window.showSaveFilePicker){
      const handle=await window.showSaveFilePicker({suggestedName:name,
        types:[{description:'Preset trucco HairMask',accept:{'application/json':['.hmlook']}}]});
      const stream=await handle.createWritable();
      await stream.write(blob); await stream.close();
    }else{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob); link.download=name; link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),5000);
    }
  }catch(e){
    if(e.name!=='AbortError') setErr('Salvataggio del preset non riuscito.');
  }
}

async function openMakeupPreset(f){
  const target=img;
  if(!target){ setErr('Apri prima una foto.'); return; }
  let settings;
  try{
    if(f.size>65536) throw new Error('Preset trucco troppo grande.');
    settings=readMakeupPreset(await f.text());
  }catch(e){
    if(img===target) setErr(e.message||'Lettura del preset non riuscita.');
    return;
  }
  if(img!==target) return;
  if(stroke || irisDrag) endStroke();
  const before=editState();
  settings.freckles.points=makeup.freckles.points;
  makeup=settings;
  makeupShow=makeupBypass=false;
  $('paintFreckles').setAttribute('aria-pressed',false);
  recordEdit(before);
  if(!inMakeup()){ setView('color'); setCTab('makeup'); }
  syncMakeup(); setErr(colorErr||faceErr||skinErr||'');
}

function syncMakeup(){
  const zone=makeup[makeupZone];
  $('makeupZone').value=makeupZone;
  $('makeupPick').value=zone.hex;
  for(const id of ['scatterFreckles','paintFreckles'])
    $(id).classList.toggle('hide',makeupZone!=='freckles');
  if(makeupZone!=='freckles') $('paintFreckles').setAttribute('aria-pressed',false);
  setCursor();
  $('matchSkin').classList.toggle('hide',makeupZone!=='base');
  $('shape_finish').parentElement.title=makeupZone==='base'
    ? 'Opaca / Luminosa · Doppio clic per azzerare'
    : 'Opaca / Lucida · Doppio clic per azzerare';
  $('browPalette').classList.toggle('hide',makeupZone!=='brows');
  for(const button of $('browPalette').children)
    button.setAttribute('aria-pressed',zone.hex.toLowerCase()===button.value);
  $('makeupHex').value=zone.hex.toUpperCase();
  for(const field in ZONE_CONTROLS){
    const el=$('shape_'+field);
    el.parentElement.firstChild.textContent=(LINERS.includes(makeupZone) && LINE_CONTROLS[field]) || ZONE_CONTROLS[field];
    el.parentElement.classList.toggle('hide',!(field in zone));
    el.value=zone[field]??0;
    el.nextElementSibling.textContent=el.value+'%';
  }
  for(const [id,value] of [['makeupAmount',zone.amount],['makeupTotal',makeup.total]]){
    $(id).value=value; $(id).nextElementSibling.textContent=value+'%';
  }
  for(const [id,on] of [['makeupShow',makeupShow],['makeupBypass',makeupBypass]]){
    $(id).classList.toggle('on',on); $(id).setAttribute('aria-pressed',on);
  }
  colorDirty=true; draw();
}
function initMakeupControls(){
  const select=$('makeupZone');
  $('presetOpen').onclick=()=>{ $('presetOpen').blur(); $('presetFile').click(); };
  $('presetFile').onchange=()=>{
    const f=$('presetFile').files[0]; $('presetFile').value='';
    if(f) return openMakeupPreset(f);
  };
  $('presetSave').onclick=()=>{ $('presetSave').blur(); return saveMakeupPreset(); };
  const contourGroup=document.createElement('optgroup');
  contourGroup.label='Contouring';
  const eyes=document.createElement('optgroup');
  eyes.label='Occhi';
  for(const [key,name] of MAKEUP_ZONES.slice(9)){
    const group=EYE_PRODUCTS.includes(key)?eyes:CONTOURS.includes(key)?contourGroup:select;
    group.append(new Option(name,key));
  }
  select.append(contourGroup,eyes);
  for(const [key,name] of MAKEUP_ZONES.slice(0,9)) select.add(new Option(name,key));
  for(const [name,hex] of [['Biondo scuro','#977954'],['Cenere','#786b60'],['Ramato','#854832'],
                           ['Castano','#523931'],['Bruno','#342520'],['Nero morbido','#231f20']]){
    const button=document.createElement('button');
    button.title=name; button.setAttribute('aria-label',name);
    button.style.background=button.value=hex;
    button.onclick=()=>{
      const before=editState();
      makeup.brows.hex=hex; makeupBypass=false;
      recordEdit(before); syncMakeup(); button.blur();
    };
    $('browPalette').append(button);
  }
  for(const [field,name] of Object.entries(ZONE_CONTROLS)){
    const row=$('makeupAmount').parentElement.cloneNode(true);
    row.firstChild.textContent=name;
    const el=row.querySelector('input');
    el.id='shape_'+field; el.min=controlMin(field);
    if(field==='edge') row.title='Sfumato / Definito · Doppio clic per azzerare';
    $('makeupTotal').parentElement.before(row);
    bindSlider(el,n=>{ makeup[makeupZone][field]=n; makeupBypass=false; syncMakeup(); });
  }
  $('paintFreckles').onclick=()=>{
    $('paintFreckles').setAttribute('aria-pressed',!editingFreckles());
    $('paintFreckles').blur(); setCursor();
  };
  $('scatterFreckles').onclick=()=>{
    const before=editState(), f=makeup.freckles;
    f.seed=(f.seed+1)>>>0; f.hidden=[];
    if(!f.amount) f.amount=55;
    makeupBypass=false; recordEdit(before); syncMakeup(); $('scatterFreckles').blur();
  };
  $('matchSkin').onclick=()=>{
    $('matchSkin').blur();
    const hex=skinStats();
    if(!hex){ setErr('Pelle insufficiente per campionare il colore.'); return; }
    setErr(faceErr||skinErr||'');
    const before=editState();
    makeup.base.hex=hex; makeupBypass=false;
    recordEdit(before); syncMakeup();
  };
  select.onchange=()=>{ makeupZone=select.value; select.blur(); syncMakeup(); };
  $('makeupShow').onclick=()=>{ makeupShow=!makeupShow; makeupBypass=false; syncMakeup(); };
  $('makeupBypass').onclick=()=>{ makeupBypass=!makeupBypass; makeupShow=false; syncMakeup(); };
  $('makeupReset').onclick=()=>{
    const before=editState();
    makeup=makeupSettings(); makeupShow=makeupBypass=false;
    recordEdit(before); syncMakeup();
  };
  bindSwatch($('makeupPick'),$('makeupHex'),hex=>{
    makeup[makeupZone].hex=hex.toLowerCase();
    makeupBypass=false; syncMakeup(); touch();
  },()=>makeup[makeupZone].hex);
  bindSlider($('makeupAmount'),n=>{ makeup[makeupZone].amount=n; makeupBypass=false; syncMakeup(); });
  bindSlider($('makeupTotal'),n=>{ makeup.total=n; makeupBypass=false; syncMakeup(); });
  syncMakeup();
}

// Two static face tiles and two independently updated masks for freckles and lashes.
// All geometry is in photo coordinates, upstream of both liquify tools.
function buildMakeupAtlas(){
  const outline=visibleOutline(face);
  contours=buildContourPaths(outline);
  const points=outline.map(i=>face[i]);
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=Math.max(0,Math.floor(Math.min(...xs))-2), y=Math.max(0,Math.floor(Math.min(...ys))-2);
  const width=Math.min(W,Math.ceil(Math.max(...xs))+2)-x;
  const height=Math.min(H,Math.ceil(Math.max(...ys))+2)-y;
  if(width<=0 || height<=0) return;
  const scale=Math.min(1,1024/Math.max(width,height),Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE)/4)/width);
  const w=Math.ceil(width*scale), h=Math.ceil(height*scale);
  const canvas=document.createElement('canvas');
  canvas.width=w; canvas.height=h;
  const g=canvas.getContext('2d',{willReadFrequently:true});
  const data=new Uint8Array(2*w*h*4);
  const point=i=>[(face[i][0]-x)*w/width,(face[i][1]-y)*h/height];
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const d=Math.max(1,distance(point(468),point(473)));
  const polygon=ids=>{
    const p=new Path2D();
    for(const id of ids) p.lineTo(...point(id));
    p.closePath(); return p;
  };
  const oval=polygon(outline);
  const fill=(ids,blur)=>{
    g.save(); g.filter='blur('+Math.max(.5,blur*d)+'px)';
    g.fill(polygon(ids)); g.restore();
  };
  // Soft elliptical footprint along a local anatomical axis.
  const patch=(from,to,rx,ry)=>{
    const a=point(from), b=point(to);
    g.save(); g.translate((a[0]+b[0])/2,(a[1]+b[1])/2);
    g.rotate(Math.atan2(b[1]-a[1],b[0]-a[0]));
    g.scale(rx*d,ry*d);
    const gradient=g.createRadialGradient(0,0,0,0,0,1);
    gradient.addColorStop(0,'#000'); gradient.addColorStop(.5,'#0009'); gradient.addColorStop(1,'#0000');
    g.fillStyle=gradient; g.fillRect(-1,-1,2,2); g.restore();
  };
  const channel=(index,paint)=>{
    g.clearRect(0,0,w,h);
    g.save(); g.clip(oval); paint(); g.restore();
    const pixels=g.getImageData(0,0,w,h).data;
    for(let j=0;j<h;j++){
      let dest=4*(j*2*w+(index>=4?w:0))+index%4;
      for(let i=0;i<w;i++,dest+=4) data[dest]=pixels[4*(j*w+i)+3];
    }
  };
  // Keep the eye openings protected even if the user paints over the skin mask.
  channel(0,()=>{
    fill(outline,.028);
    g.globalCompositeOperation='destination-out';
    for(const eye of Object.values(EYE)) g.fill(polygon(eye.ring));
  });
  channel(1,()=>{ patch(205,116,.42,.29); patch(425,345,.42,.29); });
  channel(2,()=>{ patch(50,123,.38,.14); patch(280,352,.38,.14); });
  channel(3,()=>{ patch(127,70,.34,.25); patch(356,300,.34,.25); });
  channel(4,()=>{ patch(172,150,.52,.21); patch(397,379,.52,.21); });
  channel(5,()=>fill(NOSE,.045));
  channel(6,()=>{
    fill([33,246,161,160,159,158,157,173,133,55,65,52,53,46],.025);
    fill([263,466,388,387,386,385,384,398,362,285,295,282,283,276],.025);
  });
  channel(7,()=>{ for(const brow of BROWS) fill(brow,.012); });
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,4*w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,2*w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
  detailTiles={x,y,width,height,canvas,g};
  makeupBox=[x/W,y/H,width/W,height/H];
}

let detailTiles=null;
function editingFreckles(){
  return inMakeup() && makeupZone==='freckles' && $('paintFreckles').getAttribute('aria-pressed')==='true';
}

// Generate in photo space. Each candidate always consumes the same random
// values so changing density, hiding a spot or resizing cannot shuffle others.
function freckleDots(f){
  let state=f.seed;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const dx=face[473][0]-face[468][0], dy=face[473][1]-face[468][1];
  const d=Math.max(1,Math.hypot(dx,dy)), angle=Math.atan2(dy,dx);
  const radius=Math.max(1,d*.011)*(1+f.radius*.007);
  const dots=[], hidden=new Set(f.hidden);
  const clusters=[[205,50,-1],[425,280,1],[6,5,0]];
  for(let i=0;i<360;i++){
    const [a,b,side]=clusters[i%3];
    const theta=random()*2*Math.PI, r=Math.sqrt(random());
    const size=.47+.92*random(), opacity=.42+.53*random(), tilt=random()*Math.PI;
    const density=(1+f.density/100)*.5*(side?1+Math.min(0,f.balance/100):1-Math.max(0,f.balance/100));
    if(random()>density || hidden.has(i)) continue;
    const extent=r*d*(1+f.spread*.005);
    const u=Math.cos(theta)*extent*(side?.40:.22), v=Math.sin(theta)*extent*(side?.19:.14);
    const t=angle-side*.24;
    const x=(face[a][0]+face[b][0])/2+u*Math.cos(t)-v*Math.sin(t);
    const y=(face[a][1]+face[b][1])/2+v*Math.cos(t)+u*Math.sin(t);
    dots.push({x,y,r:radius*size,alpha:opacity*(1-.5*r*r),tilt,id:i});
  }
  f.points.forEach(([x,y],index)=>dots.push({x:x*W,y:y*H,r:radius*1.22,alpha:.95,tilt:angle,index}));
  return dots;
}

function placeFreckle([x,y],remove){
  if(!face || !layers.skin || x<0 || y<0 || x>=W || y>=H) return;
  const before=editState(), f=makeup.freckles;
  if(remove){
    let best, nearest=Infinity;
    for(const dot of freckleDots(f)){
      const dist=Math.hypot(dot.x-x,dot.y-y);
      if(dist<nearest && dist<=dot.r+4/s){ best=dot; nearest=dist; }
    }
    if(!best) return;
    if(best.index!=null) f.points.splice(best.index,1);
    else f.hidden.push(best.id);
  }else{
    if(!layers.skin.ctx.getImageData(x,y,1,1).data[3] ||
       layers.hair?.ctx.getImageData(x,y,1,1).data[3]===255) return;
    f.points.push([x/W,y/H]);
    if(!f.amount) f.amount=55;
  }
  makeupBypass=false; recordEdit(before); syncMakeup();
}

function updateFreckles(){
  const f=makeup.freckles;
  const key=JSON.stringify([f.seed,f.points,f.hidden,...Object.keys(FRECKLE_CONTROLS).map(k=>f[k])]);
  if(detailTiles.freckleKey===key) return;
  const {x,y,width,height,canvas,g}=detailTiles;
  g.clearRect(0,0,canvas.width,canvas.height);
  g.save(); g.scale(canvas.width/width,canvas.height/height); g.translate(-x,-y);
  const stop=.42-.004*f.soft;
  for(const dot of freckleDots(f)){
    g.save(); g.translate(dot.x,dot.y); g.rotate(dot.tilt); g.scale(dot.r,dot.r*.82);
    const grad=g.createRadialGradient(0,0,0,0,0,1);
    grad.addColorStop(0,'#000'); grad.addColorStop(stop,'#000d'); grad.addColorStop(1,'#0000');
    g.globalAlpha=dot.alpha; g.fillStyle=grad; g.fillRect(-1,-1,2,2);
    g.restore();
  }
  g.restore();
  gl.texSubImage2D(gl.TEXTURE_2D,0,2*canvas.width,0,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  detailTiles.freckleKey=key;
}

// Read the visible silhouette in eye-aligned coordinates. On three-quarter
// portraits the far jaw landmarks can project over the mouth.
function buildContourPaths(outline){
  const [ox,oy]=face[468], dx=face[473][0]-ox, dy=face[473][1]-oy;
  const d2=Math.max(1,dx*dx+dy*dy);
  const local=face.map(([x,y])=>[((x-ox)*dx+(y-oy)*dy)/d2,((y-oy)*dx-(x-ox)*dy)/d2]);
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const paths=[], visibility=[];
  for(const side of [-1,1]){
    function rim(y,inset){
      let outer=-Infinity;
      for(let i=0;i<outline.length;i++){
        const [x0,y0]=local[outline[i]], [x1,y1]=local[outline[(i+1)%outline.length]];
        if((y0>y)===(y1>y)) continue;
        outer=Math.max(outer,side*(x0+(x1-x0)*(y-y0)/(y1-y0)));
      }
      return [Number.isFinite(outer)?side*(outer-inset):local[152][0],y];
    }
    const tip=local[1], lip=local[13], chin=local[152];
    const start=rim(lip[1]*.32,.06);
    const end=mix(rim(lip[1]*.70,.04),[tip[0],lip[1]*.70],.52);
    const visible=Math.min(1,Math.max(0,side*(start[0]-tip[0])/.85));
    const width=.48+.52*visible;
    paths.push(['contourCheeks',side,.26*width,[start,mix(start,end,.44),end]]);
    const jaw=t=>rim(lip[1]+t*(chin[1]-lip[1]),.065);
    paths.push(['contourJaw',side,.19*width,[jaw(-.25),jaw(.35),jaw(.79)]]);
    const [top,mid,base]=(side<0?[193,196,49]:[417,419,279]).map(i=>local[i]);
    paths.push(['contourNose',side,.105,[top,mix(mid,mix(top,base,.5),.67),base]]);
    visibility.push(visible);
  }
  const strokes=paths.map(([key,side,width,points])=>({key,side,width,
    points:points.map(([x,y])=>[ox+x*dx-y*dy,oy+x*dy+y*dx])}));
  return {strokes,visibility};
}

// Centres follow the landmarks. Mirror horizontal shifts around the nose
// and rotate both slider axes with the head, in source pixels before warp.
function bindProductShapes(){
  const dx=face[473][0]-face[468][0], dy=face[473][1]-face[468][1];
  const d=Math.max(1,Math.hypot(dx,dy)), shapes=[];
  function patch(zone,i,j,side,radius,tilt){
    const a=face[i], b=face[j];
    const x=side*zone.x*.0022, y=zone.y*.0022;
    const angle=Math.atan2(dy,dx)-side*tilt;
    const r=d*radius*(1+zone.size*.0065);
    shapes.push((a[0]+b[0])/2+x*dx-y*dy,(a[1]+b[1])/2+x*dy+y*dx,
      Math.cos(angle)/r,Math.sin(angle)/r);
  }
  const {blush,bronzer,highlight}=makeup;
  for(const side of [-1,1]){
    const left=side<0;
    patch(blush,left?205:425,left?50:280,side,.49,.32);
    patch(bronzer,left?205:425,left?234:454,side,.54,.43);
    patch(bronzer,left?127:356,left?70:300,side,.32,1.15);
    patch(highlight,left?50:280,left?116:345,side,.40,.37);
  }
  patch(highlight,6,5,0,.077,0);
  // Use each eye's own width and tilt. Positive X moves toward the temple.
  for(const [eye,side] of [[EYE.R,-1],[EYE.L,1]]){
    const [outer,inner]=eye.c.map(i=>face[i]);
    const u=outer[0]-inner[0], v=outer[1]-inner[1];
    function eyePatch(zone,anchor,x,y,radius){
      const along=x+zone.x*.0035, down=side*(y+zone.y*.0022);
      const scale=Math.max(1,u*u+v*v)*radius*(1+zone.size*.0065);
      shapes.push(anchor[0]+u*along-v*down,anchor[1]+v*along+u*down,u/scale,v/scale);
    }
    eyePatch(makeup.eyeshadow,face[eye.up],.065,-.095,.68);
    eyePatch(makeup.eyeLight,inner,-.028,-.02,.195);
  }
  gl.uniform2f(pColor.uEyeSoft,makeup.eyeshadow.soft/100,makeup.eyeLight.soft/100);
  gl.uniform2f(pColor.uPhotoSize,W,H);
  gl.uniform4fv(pColor['uShapes[0]'],shapes);
  gl.uniform3f(pColor.uSoft,blush.soft/100,bronzer.soft/100,highlight.soft/100);

  // Two connected segments per side. Store endpoints separately from the
  // bend, width and feather so each side follows the projected face.
  const paths=[];
  for(const {key,side,width,points} of contours.strokes){
    const zone=makeup[key], travel=key==='contourNose' ? .00085 : .0018;
    const x=side*zone.x*travel, y=zone.y*travel;
    const [start,bend,end]=points.map(([u,v])=>[
      u+x*dx-y*dy,v+x*dy+y*dx
    ]);
    paths.push(...start,...end,...bend,d*width*(1+zone.size*.0065),zone.soft/100);
  }
  gl.uniform4fv(pColor['uContours[0]'],paths);
  gl.uniform2fv(pColor.uVisibility,contours.visibility);
}

// Both liner and lashes follow the same nine landmarks from tear duct to temple.
function lidPath(eye,side,upper){
  const start=eye.ring.indexOf(eye.c[1]), step=side*(upper?-1:1);
  return Array.from({length:9},(_,i)=>face[eye.ring[(start+step*i+16)%16]]);
}

// Draw tapered lashes in local eye coordinates. The two dynamic tiles share
// one scratch canvas, but each has its own cache entry in the GPU texture.
function updateMascara(){
  const m=makeup.mascara;
  const key=Object.keys(MASCARA_CONTROLS).map(k=>m[k]).join(',');
  if(detailTiles.mascaraKey===key) return;
  const {x,y,width,height,canvas,g}=detailTiles;
  g.clearRect(0,0,canvas.width,canvas.height);
  g.save(); g.scale(canvas.width/width,canvas.height/height); g.translate(-x,-y);
  g.fillStyle='#000';
  for(const [eye,side] of [[EYE.R,-1],[EYE.L,1]]){
    const [outer,inner]=eye.c.map(i=>face[i]);
    const dx=outer[0]-inner[0], dy=outer[1]-inner[1], span=Math.hypot(dx,dy);
    if(span<2) continue;
    for(const upper of [true,false]){
      if(!upper && !m.lower) continue;
      const path=lidPath(eye,side,upper);
      const count=Math.round((upper?36:20)*(1+.006*m.density));
      const sign=side*(upper?-1:1);
      const base=span*(upper?.16:.085)*(1+.0065*m.length);
      const half=Math.max(.46,span*(upper?.009:.006))*(1+.006*m.thickness);
      for(let i=0;i<count;i++){
        // Keep the inner corner clear and vary length without flicker.
        const phase=17*i+side*2+(upper?0:5);
        const t=.1+.88*(i+.5+.22*Math.sin(phase))/count;
        const j=Math.floor(t*8), f=t*8-j, a=path[j], b=path[j+1];
        const rootX=a[0]+(b[0]-a[0])*f, rootY=a[1]+(b[1]-a[1])*f;
        const taper=.42+.58*Math.sin(Math.PI*(t-.1));
        const length=base*taper*(1+.18*Math.cos(phase*1.3));
        const fan=(t-.36)*1.12+.095*Math.sin(phase*.83);
        const curl=m.curl/100;
        const tipX=length*(fan+.23*curl), tipY=sign*length*(1+.26*curl);
        const bend=length*(fan*.31-.14*curl);
        const r=half*taper;
        g.save(); g.translate(rootX,rootY); g.rotate(Math.atan2(dy,dx));
        g.globalAlpha=(upper?1:.8*m.lower/100)*(.86+.13*Math.cos(phase));
        g.beginPath(); g.moveTo(-r,0);
        g.quadraticCurveTo(bend-r*.55,sign*length*.64,tipX,tipY);
        g.quadraticCurveTo(bend+r*.55,sign*length*.64,r,0);
        g.closePath(); g.fill(); g.restore();
      }
    }
  }
  g.restore();
  gl.texSubImage2D(gl.TEXTURE_2D,0,3*canvas.width,0,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  detailTiles.mascaraKey=key;
}

// Ten samples per lid, from tear duct to temple, including a tapered tail.
function bindLiners(){
  const samples=[];
  for(const key of LINERS){
    const upper=key==='eyeliner', zone=makeup[key];
    for(const [eye,side] of [[EYE.R,-1],[EYE.L,1]]){
      const [outer,inner]=eye.c.map(i=>face[i]);
      const dx=outer[0]-inner[0], dy=outer[1]-inner[1];
      const width=Math.hypot(dx,dy);
      const radius=width*(upper?.031:.025)*(1+zone.size*.007);
      const feather=(upper?.35:.68)+zone.soft*.003;
      const offset=side*(upper?-1:1)*(.72*radius+width*zone.y*.00065)/Math.max(width,1);
      const path=lidPath(eye,side,upper);
      for(let i=0;i<=8;i++){
        const t=i*(1+Math.min(zone.x,0)*.003);
        const j=Math.min(7,Math.floor(t)), f=t-j, a=path[j], b=path[j+1];
        const taper=Math.min(1,i*.26)*(i===8?.72:1);
        samples.push(a[0]+f*(b[0]-a[0])-dy*offset,a[1]+f*(b[1]-a[1])+dx*offset,
          radius*taper,feather);
      }
      const tail=Math.max(0,zone.x)*(upper?.003:.0015);
      samples.push(samples.at(-4)+tail*(dx+side*dy*.48),
                   samples.at(-3)+tail*(dy-side*dx*.48),0,feather);
    }
  }
  gl.uniform4fv(pColor['uLines[0]'],samples);
}

function bindMakeup(exporting){
  const preview=!exporting && inMakeup();
  const show=preview && makeupShow;
  const total=preview && makeupBypass ? 0 : makeup.total/100;
  const active=face && (show || (total && MAKEUP_ZONES.some(([key])=>makeup[key].amount)));
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D,texMakeup);
  gl.uniform1i(pColor.uMakeup,3);
  if(active && makeupPoints!==face){
    makeupPoints=face; makeupBox=null;
    buildMakeupAtlas();
  }
  gl.uniform4fv(pColor.uMakeupBox,active && makeupBox?makeupBox:[0,0,0,0]);
  if(!active || !makeupBox) return;
  if((show && makeupZone==='freckles') || total*makeup.freckles.amount) updateFreckles();
  if((show && makeupZone==='mascara') || total*makeup.mascara.amount) updateMascara();
  bindProductShapes();
  const base=makeup.base;
  gl.uniform3f(pColor.uFoundation,base.coverage/100,base.evenness/100,base.finish/100);
  const brow=makeup.brows;
  if((show && makeupZone==='brows') || total*brow.amount){
    // Project from the inner end to the tail independently on each side.
    const axes=BROWS.flatMap(ids=>{
      const mid=i=>[0,1].map(k=>(face[ids[i]][k]+face[ids[9-i]][k])/2);
      const [x,y]=mid(4), [tx,ty]=mid(0);
      return [x,y,tx-x,ty-y];
    });
    gl.uniform4fv(pColor['uBrowAxis[0]'],axes);
    gl.uniform4f(pColor.uBrowStyle,brow.fill/100,brow.definition/100,brow.thickness/100,brow.soft/100);
    gl.uniform1f(pColor.uBrowGradient,brow.gradient/100);
  }
  const {coverage,edge,finish}=makeup.lips;
  gl.uniform3f(pColor.uLipStyle,coverage/100,edge/100,finish/100);
  if(LINERS.some(key=>(show && makeupZone===key) || total*makeup[key].amount)) bindLiners();
  const pigments=[];
  for(const [key] of MAKEUP_ZONES){
    const {hex,amount}=makeup[key];
    const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16));
    pigments.push(...lab(...rgb),total*amount/100);
  }
  gl.uniform4fv(pColor['uPigments[0]'],pigments);
  gl.uniform1i(pColor.uPreviewZone,show?MAKEUP_ZONES.findIndex(([key])=>key===makeupZone):-1);
}

const MAKEUP_SHADER=`
uniform sampler2D uMakeup;
uniform vec4 uMakeupBox, uPigments[21], uShapes[13], uContours[12], uLines[40];
uniform vec3 uSoft, uLipStyle, uFoundation;
uniform vec2 uVisibility, uEyeSoft;
uniform int uPreviewZone;
uniform vec4 uBrowAxis[2], uBrowStyle;
uniform float uBrowGradient;
float browMask(float alpha){
  // Remap the feathered atlas boundary. Neutral controls preserve legacy tint.
  float shift=uBrowStyle.z;
  float m=mix(alpha,shift>0.0?1.0-pow(1.0-alpha,5.0):pow(alpha,5.0),abs(shift));
  float soft=uBrowStyle.w;
  m=mix(m,soft<0.0?smoothstep(.32,.68,m):sqrt(m)*.82,abs(soft));
  vec2 p=vUv*uPhotoSize;
  vec4 axis=distance(p,uBrowAxis[0].xy+.5*uBrowAxis[0].zw) <
            distance(p,uBrowAxis[1].xy+.5*uBrowAxis[1].zw)?uBrowAxis[0]:uBrowAxis[1];
  float t=dot(p-axis.xy,axis.zw)/max(1.0,dot(axis.zw,axis.zw));
  return m*(1.0-.85*uBrowGradient*(1.0-smoothstep(-.05,.78,t)));
}
float browDetail(){
  vec2 dx=vec2(1.0/uPhotoSize.x,0.0), dy=vec2(0.0,1.0/uPhotoSize.y);
  vec3 avg=.25*(texture2D(uImg,vUv+dx).rgb+texture2D(uImg,vUv-dx).rgb+
                texture2D(uImg,vUv+dy).rgb+texture2D(uImg,vUv-dy).rgb);
  return clamp(dot(texture2D(uImg,vUv).rgb-avg,vec3(.27,.65,.08)),-.09,.09);
}
float falloff(float radius,float soft){
  float feather=1.0-smoothstep(0.0,1.22+0.52*max(soft,0.0),radius);
  return mix(feather*feather,1.0-smoothstep(0.56,0.74,radius),max(-soft,0.0));
}
float footprint(vec4 shape,float aspect,float soft){
  vec2 p=vUv*uPhotoSize-shape.xy;
  vec2 q=vec2(dot(p,shape.zw),dot(p,vec2(-shape.w,shape.z))/aspect);
  return falloff(length(q),soft);
}
float lidShadow(vec4 shape,float side){
  vec2 p=vUv*uPhotoSize-shape.xy;
  float x=dot(p,shape.zw);
  float y=side*dot(p,vec2(-shape.w,shape.z));
  // Curve the pigment down toward the corners of the lash line.
  return falloff(length(vec2(x,(y-0.31*x*x)/0.42)),uEyeSoft.x);
}
float shadowArm(vec2 endPoint,vec4 bend){
  vec2 p=vUv*uPhotoSize-bend.xy, axis=endPoint-bend.xy;
  float t=clamp(dot(p,axis)/max(dot(axis,axis),0.001),0.0,1.0);
  float distanceToLine=length(p-t*axis);
  return falloff(distanceToLine/bend.z,bend.w)*(1.0-0.65*t*t);
}
float shadowPath(vec4 ends,vec4 bend){
  return max(shadowArm(ends.xy,bend),shadowArm(ends.zw,bend));
}
float strokeSegment(vec2 p,vec4 a,vec4 b){
  vec2 axis=b.xy-a.xy;
  float t=clamp(dot(p-a.xy,axis)/max(dot(axis,axis),0.0001),0.0,1.0);
  float r=mix(a.z,b.z,t);
  float blur=sqrt(.25+r*r*a.w*a.w);
  return min(1.0,2.0*r)*(1.0-smoothstep(r-blur,r+blur,length(p-a.xy-t*axis)));
}
vec3 applyMakeup(vec3 rgb,float skin,float hair){
  if(uMakeupBox.z<=0.0) return rgb;
  vec2 uv=(vUv-uMakeupBox.xy)/uMakeupBox.zw;
  if(any(lessThan(uv,vec2(0.0))) || any(greaterThanEqual(uv,vec2(1.0)))) return rgb;
  vec4 a=texture2D(uMakeup,vec2(uv.x/4.0,uv.y));
  float edge=smoothstep(0.5,1.0,a.r);
  a*=skin*edge;
  vec4 b=texture2D(uMakeup,vec2((uv.x+1.0)/4.0,uv.y));
  float browAlpha=b.a;
  b*=vec4(skin,skin,skin,1.0-hair)*edge;
  vec2 lipUV=(vUv-uMouthBox.xy)/uMouthBox.zw;
  vec3 mouthMask=vec3(0.0);
  if(all(greaterThanEqual(lipUV,vec2(0.0))) && all(lessThan(lipUV,vec2(1.0))))
    mouthMask=texture2D(uMouth,lipUV).rgb;
  float lips=mouthMask.r*(1.0-hair);
  // Feather inward so the soft edge cannot spill onto the skin or teeth.
  // Other products always use the original lip boundary.
  float border=uLipStyle.y;
  float shaped=mix(mouthMask.r,border<0.0 ? mouthMask.r*mouthMask.r :
                   smoothstep(.32,.68,mouthMask.r),abs(border));
  float coverage[12];
  coverage[0]=a.r; coverage[1]=a.g; coverage[2]=a.b; coverage[3]=a.a;
  coverage[4]=b.r; coverage[5]=b.g; coverage[6]=b.b; coverage[7]=b.a;
  if(b.a>0.0 && (uPigments[7].w>0.0 || uPreviewZone==7))
    coverage[7]=browMask(browAlpha)*edge*(1.0-hair);
  coverage[8]=shaped*(1.0-hair)*(1.0-mouthMask.g*abs(border));
  float area=a.r*(1.0-lips);
  coverage[9]=area*max(footprint(uShapes[0],0.65,uSoft.x),footprint(uShapes[4],0.65,uSoft.x));
  float cheeks=max(footprint(uShapes[1],0.45,uSoft.y),footprint(uShapes[5],0.45,uSoft.y));
  float temples=max(footprint(uShapes[2],0.65,uSoft.y),footprint(uShapes[6],0.65,uSoft.y));
  coverage[10]=area*max(cheeks,0.7*temples);
  float bones=max(footprint(uShapes[3],0.34,uSoft.z),footprint(uShapes[7],0.34,uSoft.z));
  coverage[11]=area*max(bones,0.55*footprint(uShapes[8],3.1,uSoft.z));
  vec3 o=toLab(rgb);
  float overlay=0.0;
  // Limit lightness changes to preserve local contrast and specular highlights.
  float light=1.0-smoothstep(0.78,0.98,o.x);
  // Keep the original Incarnato tint when all foundation controls are neutral.
  float baseMask=coverage[0];
  if(any(notEqual(uFoundation,vec3(0.0))))
    baseMask*=(1.0-browAlpha)*(1.0-mouthMask.r)*(1.0-mouthMask.g);
  if(uPreviewZone==0) overlay=baseMask;
  float base=baseMask*uPigments[0].w;
  if(base>0.0){
    float k=base*light;
    o.x+=clamp(uPigments[0].x-o.x,-.36,.36)*(.32+.28*uFoundation.x)*k;
    if(uFoundation.y>0.0 || uFoundation.z!=0.0){
      // Correct mid-scale variations only. Leave pores and broad shadows intact.
      vec4 bands=texture2D(uBands,vUv);
      float fine=bands.r/max(.01,bands.g), coarse=bands.b/max(.01,bands.a);
      float middle=fine-coarse;
      float weight=base*smoothstep(.15,.65,min(bands.g,bands.a));
      float even=weight*uFoundation.y*(1.0-smoothstep(.055,.16,abs(middle)));
      o.x-=.68*even*middle;
      o.yz=mix(o.yz,uSkMean,.36*even);
      // Reduce bright patches for matte, lift existing highlights for glow.
      float sheen=.65*smoothstep(.42,.93,fine)+.35*smoothstep(.0,.09,middle);
      float finish=weight*uFoundation.z*sheen;
      o.x+=finish*(finish<0.0?.105:.16*(1.0-o.x));
    }
    o.yz=mix(o.yz,uPigments[0].yz,(.78+.22*uFoundation.x)*k);
  }
  for(int i=1;i<9;i++){
    if(i==uPreviewZone) overlay=coverage[i];
    float k=coverage[i]*uPigments[i].w*light;
    o.x+=clamp(uPigments[i].x-o.x,-0.36,0.36)*0.32*k;
    o.yz=mix(o.yz,uPigments[i].yz,0.78*k);
  }
  float brow=coverage[7]*uPigments[7].w;
  if(brow>0.0){
    // Concentrate fill in lighter gaps and sharpen existing strands.
    float gap=smoothstep(.0,.32,o.x-uPigments[7].x);
    float fill=brow*uBrowStyle.x*gap;
    o.x+=max(-.36,uPigments[7].x-o.x)*.58*fill;
    o.yz=mix(o.yz,uPigments[7].yz,.45*fill);
    if(uBrowStyle.y>0.0) o.x+=1.6*brow*uBrowStyle.y*browDetail();
  }
  // Start with the legacy lip tint over the Mouth tab. A denser coat
  // picks up more of the pigment lightness while retaining local contrast.
  float coat=coverage[8]*uPigments[8].w;
  if(coat>0.0){
    float density=coat*uLipStyle.x*light;
    o.x+=clamp(uPigments[8].x-o.x,-.45,.45)*.62*density;
    o.yz=mix(o.yz,uPigments[8].yz,.82*density);
    // Share the original highlight map and reserve only the unused gloss.
    float finish=uLipStyle.z;
    float shine=mouthMask.b*coat;
    o.x+=shine*(max(finish,0.0)*.16*(1.0-uMouthAmt.y)
               +min(finish,0.0)*(.11+.16*uMouthAmt.y));
  }
  for(int i=9;i<12;i++){
    if(i==uPreviewZone) overlay=coverage[i];
  }
  float blush=coverage[9]*uPigments[9].w*light;
  o.yz=mix(o.yz,uPigments[9].yz,0.42*blush);
  float bronze=coverage[10]*uPigments[10].w*light;
  o.x*=1.0-0.11*bronze;
  o.yz=mix(o.yz,uPigments[10].yz,0.38*bronze);
  // Lift existing highlights more than shadows, with headroom near white.
  float glow=coverage[11]*uPigments[11].w*light;
  o.x+=glow*0.31*o.x*(1.0-o.x);
  o.yz=mix(o.yz,uPigments[11].yz,0.24*glow);
  for(int i=0;i<3;i++){
    vec4 pigment=uPigments[12+i];
    if(pigment.w>0.0 || uPreviewZone==12+i){
      float left=shadowPath(uContours[2*i],uContours[2*i+1]);
      float right=shadowPath(uContours[2*i+6],uContours[2*i+7]);
      float mask=area*(i==2?max(left,right):max(left*uVisibility.x,right*uVisibility.y));
      if(uPreviewZone==12+i) overlay=mask;
      float amount=mask*pigment.w*light;
      o.x*=1.0-(i==2?0.12:0.17)*amount;
      o.yz=mix(o.yz,pigment.yz,0.26*amount);
    }
  }
  if(uPigments[15].w>0.0 || uPreviewZone==15){
    float mask=b.b*(1.0-b.a)*max(lidShadow(uShapes[9],-1.0),lidShadow(uShapes[11],1.0));
    if(uPreviewZone==15) overlay=mask;
    float k=mask*uPigments[15].w*light;
    o.x+=clamp(uPigments[15].x-o.x,-0.38,0.38)*0.43*k;
    o.yz=mix(o.yz,uPigments[15].yz,0.76*k);
  }
  if(uPigments[16].w>0.0 || uPreviewZone==16){
    float mask=area*(1.0-b.a)*max(footprint(uShapes[10],.95,uEyeSoft.y),
                                 footprint(uShapes[12],.95,uEyeSoft.y));
    if(uPreviewZone==16) overlay=mask;
    float k=mask*uPigments[16].w*light;
    o.x+=0.48*k*(1.0-o.x);
    o.yz=mix(o.yz,uPigments[16].yz,0.5*k);
  }
  for(int i=0;i<2;i++){
    if(uPigments[17+i].w>0.0 || uPreviewZone==17+i){
      vec2 p=vUv*uPhotoSize;
      float mask=0.0;
      for(int j=0;j<2;j++){
        // WebGL 1 requires loop indices directly in uniform array expressions.
        if(distance(p,uLines[20*i+10*j+4].xy)>
           1.2*distance(uLines[20*i+10*j].xy,uLines[20*i+10*j+9].xy)+2.0) continue;
        for(int k=0;k<9;k++)
          mask=max(mask,strokeSegment(p,uLines[20*i+10*j+k],uLines[20*i+10*j+k+1]));
      }
      // The skin segmentation can exclude dark lashes. Use the face atlas
      // with its exact eye cutouts here, as for the brows.
      mask*=edge*(1.0-hair)*(1.0-b.a);
      if(uPreviewZone==17+i) overlay=mask;
      o=mix(o,uPigments[17+i].xyz,mask*uPigments[17+i].w*(i==0?.93:.74));
    }
  }
  if(uPigments[19].w>0.0 || uPreviewZone==19){
    float dots=texture2D(uMakeup,vec2((uv.x+2.0)/4.0,uv.y)).a;
    float mask=dots*area*(1.0-browAlpha)*(1.0-mouthMask.g);
    if(uPreviewZone==19) overlay=mask;
    float k=mask*uPigments[19].w;
    o.x+=clamp(uPigments[19].x-o.x,-.42,.25)*.72*k;
    o.yz=mix(o.yz,uPigments[19].yz,.76*k);
  }
  if(uPigments[20].w>0.0 || uPreviewZone==20){
    float lashes=texture2D(uMakeup,vec2((uv.x+3.0)/4.0,uv.y)).a;
    float mask=lashes*edge*(1.0-hair)*(1.0-browAlpha);
    if(uPreviewZone==20) overlay=mask;
    o=mix(o,uPigments[20].xyz,mask*uPigments[20].w);
  }
  return mix(clamp(fromLab(o),0.0,1.0),vec3(0.0,0.9,0.15),0.55*overlay);
}`;
