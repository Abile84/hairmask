/* ---------- skin ----------
   Mask from /skin (Selfie Multiclass body + face skin); eyes, brows and lips cut out with the
   face landmarks; hair taken out in the shader with the edited hair mask. */
let skinMean=[0.03,0.03], skinShow=false, cTab='hair';
const SKIN_DEF=[['lum','Brightness'],['temp','Temperature'],['tint','Tint'],['sat','Saturation'],['red','Redness'],['unif','Even tone',0,100],['tan','Tan'],
  ['smooth','Smooth',0,100],['detail','Detail'],['circles','Dark circles']];
// Immutable point lists are shared by undo snapshots. Cache only the occupied patch.
let moleBox, moleTool=false, savedBrushSize, savedBrushMode;
function toggleMoles(){
  moleTool=!moleTool;
  if(moleTool){
    savedBrushSize=state.size; savedBrushMode=state.mode; setMode('add');
    const d=state.face?Math.hypot(state.face[468][0]-state.face[473][0],state.face[468][1]-state.face[473][1]):state.W/5;
    setSize(Math.max(3,0.045*d));
  }else{ setSize(savedBrushSize); setMode(savedBrushMode); }
  $('moleTool').classList.toggle('on',moleTool);
  $('moleTool').setAttribute('aria-pressed',moleTool);
}
function placeMole(x,y,remove){
  const before=editState();
  if(remove){
    let best=-1, nearest=Infinity;
    state.sk.moles.forEach(([cx,cy,r],i)=>{
      const d=Math.hypot(x-cx,y-cy);
      if(d<nearest && d<=r+4/state.s){ best=i; nearest=d; }
    });
    if(best<0) return;
    state.sk.moles=state.sk.moles.filter((_,i)=>i!==best);
  }else{
    if(x<0||y<0||x>=state.W||y>=state.H||!state.layers.skin.ctx.getImageData(x,y,1,1).data[3] ||
       state.layers.hair?.ctx.getImageData(x,y,1,1).data[3]===255) return;
    state.sk.moles=[...state.sk.moles,[x,y,state.size/2]];
  }
  recordEdit(before); state.colorDirty=true; draw();
}
function bindMoles(){
  const points=state.sk.moles;
  if(points!==state.cachedMoles){
    state.cachedMoles=points;
    moleBox=[0,0,0,0];
    if(points.length){
      let left=state.W,top=state.H,right=0,bottom=0;
      for(const [x,y,r] of points){
        left=Math.min(left,Math.floor(x-r)); top=Math.min(top,Math.floor(y-r));
        right=Math.max(right,Math.ceil(x+r)); bottom=Math.max(bottom,Math.ceil(y+r));
      }
      left=Math.max(0,left); top=Math.max(0,top);
      right=Math.min(state.W,right); bottom=Math.min(state.H,bottom);
      const c=document.createElement('canvas');
      c.width=right-left; c.height=bottom-top;
      const g=c.getContext('2d');
      for(const [x,y,r] of points){
        g.setTransform(r,0,0,r*0.91,x-left,y-top);
        const gradient=g.createRadialGradient(-0.09,0.06,0,0,0,1);
        gradient.addColorStop(0,'#000'); gradient.addColorStop(0.55,'#000d');
        gradient.addColorStop(1,'#0000'); g.fillStyle=gradient; g.fillRect(-1,-1,2,2);
      }
      upload(6,state.texMoles,c);
      moleBox=[left/state.W,top/state.H,c.width/state.W,c.height/state.H];
    }else upload(6,state.texMoles,null);
  }
  // Unit 6 is available between the blur and warp passes.
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,state.texMoles);
  gl.uniform1i(pColor.uMoles,6); gl.uniform4fv(pColor.uMoleBox,moleBox);
}
function skinDefaults(){ return {moles:[],...Object.fromEntries(SKIN_DEF.map(([k])=>[k,0]))}; }
function resetSkin(){ Object.assign(state.sk,skinDefaults()); } resetSkin();
async function runSkin(){
  const f=state.file; state.skinBm=null; delete state.layers.skin; state.skinErr=''; state.skinTexDirty=state.colorDirty=true;
  try{
    const r=await modelRequest('/skin',{method:'POST',body:f,signal:photoRequests.signal});
    if(f!==state.file) return;
    const bm=await createImageBitmap(await r.blob());
    if(f!==state.file) return;
    if(bm.width!==state.W || bm.height!==state.H) throw new Error('The skin mask does not match the image.');
    state.skinBm=bm; buildSkin();
  }catch(e){ if(f===state.file){ state.skinErr=e.message||'Error'; if(inMakeup()||(state.view==='color'&&cTab==='skin')) setErr(state.skinErr); } }
}
function buildSkin(){
  if(!state.skinBm || (!state.face && !state.faceErr)) return;
  const c=document.createElement('canvas'); c.width=state.W; c.height=state.H;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(state.skinBm,0,0);
  const d=g.getImageData(0,0,state.W,state.H), p=d.data;
  for(let i=0;i<p.length;i+=4){ p[i+3]=p[i]; p[i]=p[i+1]=p[i+2]=255; }
  g.putImageData(d,0,0);
  if(state.face){   // eyes, brows, lips are not skin
   eachFace(()=>{
    const iod=Math.hypot(state.face[473][0]-state.face[468][0],state.face[473][1]-state.face[468][1]);
    const polys=[EYE.R.ring,EYE.L.ring,...BROWS,LIPS];
    g.save(); g.globalCompositeOperation='destination-out'; g.filter=`blur(${Math.max(1,0.025*iod)}px)`;
    g.fillStyle=g.strokeStyle='#000'; g.lineJoin='round'; g.lineWidth=Math.max(2,0.05*iod);
    for(const P of polys){ g.beginPath(); P.forEach((i,j)=>j?g.lineTo(state.face[i][0],state.face[i][1]):g.moveTo(state.face[i][0],state.face[i][1])); g.closePath(); g.fill(); g.stroke(); }
    g.restore();
   });
  }
  makeLayer('skin',c); state.skinBm=null; skinStats(); state.skinTexDirty=state.colorDirty=true; draw();
}
function lab(r,g,b){  // sRGB 0..255 -> Oklab
  const L=v=>{ v/=255; return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4); };
  r=L(r); g=L(g); b=L(b);
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b), m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b), s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  return [0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s];
}
function skinStats(){  // mean skin colour (Oklab a, b), hair left out, on a 512 px copy
  if(!state.layers.skin || !state.img) return;
  const k=Math.min(1,512/Math.max(state.W,state.H)), w=Math.max(1,Math.round(state.W*k)), h=Math.max(1,Math.round(state.H*k));
  const t=document.createElement('canvas'); t.width=w; t.height=h; const g=t.getContext('2d',{willReadFrequently:true});
  g.drawImage(state.img,0,0,w,h); const pi=g.getImageData(0,0,w,h).data;
  g.clearRect(0,0,w,h); g.drawImage(state.layers.skin.c,0,0,w,h); const ps=g.getImageData(0,0,w,h).data;
  let ph=null; if(state.layers.hair){ g.clearRect(0,0,w,h); g.drawImage(state.layers.hair.c,0,0,w,h); ph=g.getImageData(0,0,w,h).data; }
  let sa=0, sb=0, sw=0, red=0, green=0, blue=0;
  for(let i=0;i<w*h;i++){
    const wt=ps[4*i+3]/255*(ph?1-ph[4*i+3]/255:1); if(wt<0.5) continue;
    const o=lab(pi[4*i],pi[4*i+1],pi[4*i+2]); if(o[0]<0.25||o[0]>0.95) continue;   // skip deep shadows and highlights
    sa+=o[1]*wt; sb+=o[2]*wt; sw+=wt;
    red+=pi[4*i]*wt; green+=pi[4*i+1]*wt; blue+=pi[4*i+2]*wt;
  }
  state.colorDirty=true;
  if(sw<=50) return;
  skinMean=[sa/sw, sb/sw];
  return '#'+[red,green,blue].map(sum=>Math.round(sum/sw).toString(16).padStart(2,'0')).join('');
}
function skinActive(){ return skinShow || SKIN_DEF.some(([k])=>state.sk[k]); }
function skinUniforms(exporting){
  bindMoles();
  const x=k=>state.sk[k]/100, t=x('tan');
  gl.uniform1i(pColor.uBands,bandsSize?7:0);
  gl.uniform3f(pColor.uRetouch,0.88*x('smooth'),0.65*x('detail'),state.face?x('circles'):0);
  if(state.face && state.sk.circles){
    for(const [eye,loc] of [[EYE.R,pColor.uRightEye],[EYE.L,pColor.uLeftEye]]){
      const a=state.face[eye.ring[0]], b=state.face[eye.ring[8]], dx=b[0]-a[0], dy=b[1]-a[1];
      const width2=Math.max(1,dx*dx+dy*dy);
      gl.uniform4f(loc,state.face[eye.lo][0],state.face[eye.lo][1],dx/width2,dy/width2);
    }
  }
  gl.uniform1f(pColor.uSkOn, state.layers.skin && skinActive() ? 1 : 0);
  const showSkin=state.layers.skin && skinShow && state.view==='color' && cTab==='skin';
  const showIris=state.layers.iris && state.irisShow && state.view==='face' && fTab==='iris' && !irisHandlesOn;
  gl.uniform1f(pColor.uShow, exporting ? 0 : showIris ? 2 : showSkin ? 1 : 0);
  gl.uniform1f(pColor.uSkL, Math.exp(-0.35*x('lum')+0.3*t));
  gl.uniform1f(pColor.uSkC, (1+0.45*x('sat'))*(1+0.15*t));
  gl.uniform1f(pColor.uSkR, 0.85*x('red'));
  gl.uniform1f(pColor.uSkU, 0.8*x('unif'));
  gl.uniform2f(pColor.uSkAB, 0.014*x('tint')+0.003*x('temp')+0.006*t, 0.017*x('temp')+0.014*t);
  gl.uniform2f(pColor.uSkMean, skinMean[0], skinMean[1]);
}
function toggleSkinShow(){ skinShow=!skinShow; $('skinShow').classList.toggle('on',skinShow); state.colorDirty=true; draw(); }
function setCTab(t){
  if(moleTool && t!=='skin') toggleMoles();
  cTab=t; document.querySelectorAll('[data-ctab]').forEach(b=>b.classList.toggle('sel',b.dataset.ctab===t));
  for(const id of ['twoTone','lightsB','hairOpen','hairSave']) $(id).classList.toggle('hide',t!=='hair');
  $('chair').classList.toggle('hide',t!=='hair'); $('cskin').classList.toggle('hide',t!=='skin'); $('skinShow').classList.toggle('hide',t!=='skin');
  $('cmakeup').classList.toggle('hide',t!=='makeup');
  state.warpOn=state.view==='face'||inMakeup();
  $('cmouth').classList.toggle('hide',t!=='mouth'); setCursor();
  setErr(t==='skin'?state.skinErr:t==='mouth'?state.faceErr:t==='makeup'?state.faceErr||state.skinErr:''); state.colorDirty=true; draw();
}
function buildColorPanels(){
  buildColorPanel('cskin',SKIN_DEF,state.sk,'skReset',resetSkin);
  $('skReset').insertAdjacentHTML('beforebegin',`<button class="ic${moleTool?' on':''}" id="moleTool" aria-pressed="${moleTool}" title="Beauty marks (click to add, right-click to remove)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="14" cy="10" r="2.5" fill="currentColor"/></svg></button>`);
  $('moleTool').onclick=toggleMoles;
  buildColorPanel('cmouth',MOUTH_DEF,state.mouth,'mouthReset',()=>Object.assign(state.mouth,emptyMouth()));
}
function buildColorPanel(id,defs,values,resetId,reset){
  const p=$(id);
  p.innerHTML=defs.map(([k,t,lo,hi])=>`<label class="fctl" title="Double-click to reset">${t}<input type="range" data-sk="${k}"${k==='hue'?' id="mhue"':''} min="${lo??-100}" max="${hi??100}"><span class="val"></span></label>`).join('')
    +'<div class="frow" style="justify-content:flex-end"><button class="ic" id="'+resetId+'" title="Reset"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H8"/><path d="M8 1v6h6" transform="translate(-2 0)"/></svg></button></div>';
  p.querySelectorAll('input[data-sk]').forEach(el=>{
    const k=el.dataset.sk, v=el.nextElementSibling;
    el.value=values[k];
    if(k==='red'||k==='circles') el.parentElement.title='Left to enhance, right to soften, double-click to reset';
    const update=()=>{
      v.textContent=values[k]+(k==='hue'?'°':id==='cmouth'?'%':'');
      if(k==='hue') el.style.setProperty('--c',`rgb(${hsv(values[k],0.9).map(c=>Math.round(c*255))})`);
    };
    update();
    bindSlider(el,n=>{ values[k]=n; update(); state.colorDirty=true; draw(); });
  });
  $(resetId).onclick=()=>{ const before=editState(); reset(); recordEdit(before); buildColorPanels(); state.colorDirty=true; draw(); };
}
document.querySelectorAll('[data-ctab]').forEach(b=>b.onclick=()=>setCTab(b.dataset.ctab));
$('skinShow').onclick=toggleSkinShow;
