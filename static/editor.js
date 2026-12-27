const $=id=>document.getElementById(id);
const cv=$('cv'), ctx=cv.getContext('2d');
const tmp=document.createElement('canvas'), tctx=tmp.getContext('2d');
const COLOR='rgb(255,40,90)';
const UNDO_BYTES=600e6;

let file=null, baseName='mask', img=null, W=0, H=0;
let layers={}, irisFix=null;
function makeLayer(name,c,A=null){
  return layers[name]={name,c,ctx:c.getContext('2d',{willReadFrequently:true}),A,modified:false};
}
function activeLayer(){
  if(!img || busy || showOrig) return null;
  if(view==='face' && fTab==='free' && gl && !colorErr) return freeLayer;
  if(view==='face') return fTab==='iris' && !irisHandlesOn ? layers.iris : null;
  if(inMakeup() || (view==='color' && cTab==='mouth')) return null;
  return layers[view==='color' && cTab==='skin' ? 'skin' : 'hair'];
}
let strokeC=null, sctx=null;             // current stroke coverage, grayscale, max of the dabs
const defaultRoots={...hairFinishDefaults(''),adaptive:false,professional:false,primary:0,secondary:0,level:5,hue:330,sat:75,light:0,amt:0};
const defaultTips={...hairFinishDefaults('2'),adaptive:false,professional:false,primary:0,secondary:0,level:7,enabled:false,hue2:35,sat2:75,light2:0,amt2:60,transition:50,feather:40};
let roots={...defaultRoots};
let tips={...defaultTips};
let s=1, ox=0, oy=0, dpr=1;
let size=80, hard=60, mode='add', opac=0.5, view='over', precise=1;
let busy=false, dirty=false, edited=false, undo=[], redo=[], undoBytes=0, job=0, tModel=null;
let ptr=null, stroke=null, pan=null, spaceDown=false;
let split=false, splitX=0.5, splitDrag=false, showOrig=false;   // before/after
let revision=0;
function touch(mask=false){   // changes since the last project save; mask: the hair mask, which can also be saved alone
  if(!img) return;
  if(mask) dirty=true; else edited=true;
  revision++; scheduleDraft();
}

/* ---------- view ---------- */
function resize(){
  dpr=devicePixelRatio||1;
  const r=cv.getBoundingClientRect();
  cv.width=tmp.width=Math.round(r.width*dpr);
  cv.height=tmp.height=Math.round(r.height*dpr);
  draw();
}
new ResizeObserver(resize).observe(cv);
function cssSize(){const r=cv.getBoundingClientRect(); return [r.width,r.height];}
function fit(){
  if(!img) return;
  zoomAnim++;
  const [cw,ch]=cssSize();
  s=Math.min(cw/W,ch/H)*0.96; ox=(cw-W*s)/2; oy=(ch-H*s)/2; draw();
}
/* frame the face (landmarks + margin) in the free area right of the face panel, animated */
let zoomAnim=0, preFaceView=null;
function fitFace(){
  if(!img || !face) return;
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const [x,y] of face){ x0=Math.min(x0,x); y0=Math.min(y0,y); x1=Math.max(x1,x); y1=Math.max(y1,y); }
  const mx=(x1-x0)*0.3, my=(y1-y0)*0.25; x0-=mx; x1+=mx; y0-=my*1.3; y1+=my;
  const [cw,ch]=cssSize(), pr=$('fpanel').getBoundingClientRect(), cr=cv.getBoundingClientRect();
  const left=$('fpanel').classList.contains('on') ? Math.min(cw*0.5,pr.right-cr.left+12) : 0;
  const aw=cw-left, ns=Math.min(32,Math.min(aw/(x1-x0),ch/(y1-y0)));
  animateView(ns,left+aw/2-(x0+x1)/2*ns,ch/2-(y0+y1)/2*ns);
}
function animateView(ns,tx,ty){
  const s0=s, ox0=ox, oy0=oy, t0=performance.now(), id=++zoomAnim;
  const step=now=>{
    if(id!==zoomAnim) return;
    const t=Math.min(1,(now-t0)/220), k=t*t*(3-2*t);
    // interpolate the scale geometrically, the offsets through the same image point
    s=s0*Math.pow(ns/s0,k); ox=ox0+(tx-ox0)*k; oy=oy0+(ty-oy0)*k; draw();
    if(t<1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function zoomAt(px,py,f){
  zoomAnim++;
  const ns=Math.min(32,Math.max(0.02,s*f));
  ox=px-(px-ox)*ns/s; oy=py-(py-oy)*ns/s; s=ns; draw();
}
let raf=0;
function draw(){ if(!raf) raf=requestAnimationFrame(render); }
function render(){
  raf=0;
  ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle='#141414'; ctx.fillRect(0,0,cv.width,cv.height);
  if(!img){ updInfo(); return; }
  setCursor();
  const smooth=s<2;
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.imageSmoothingEnabled=smooth;
  if(showOrig){
    ctx.drawImage(img,ox,oy,W*s,H*s);
  }else if(view==='over'){
    ctx.drawImage(img,ox,oy,W*s,H*s);
    if(layers.hair && opac>0){
      tctx.setTransform(1,0,0,1,0,0); tctx.globalCompositeOperation='source-over';
      tctx.clearRect(0,0,tmp.width,tmp.height);
      tctx.setTransform(dpr,0,0,dpr,0,0); tctx.imageSmoothingEnabled=smooth;
      tctx.drawImage(layers.hair.c,ox,oy,W*s,H*s);
      tctx.globalCompositeOperation='source-in'; tctx.fillStyle=COLOR; tctx.fillRect(ox,oy,W*s,H*s);
      tctx.globalCompositeOperation='source-over';
      ctx.setTransform(1,0,0,1,0,0); ctx.globalAlpha=opac; ctx.drawImage(tmp,0,0); ctx.globalAlpha=1;
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
  }else if(view==='color'||view==='face'){
    ctx.drawImage(renderColor()?glC:img,ox,oy,W*s,H*s);
    if(splitOn()) drawSplit();
  }else{
    ctx.fillStyle='#000'; ctx.fillRect(ox,oy,W*s,H*s);
    if(layers.hair) ctx.drawImage(layers.hair.c,ox,oy,W*s,H*s);
  }
  if(showIrisEdit()) drawIrisEdit();
  if(ptr && !pan && !spaceDown && activeLayer() && !nearSplit(ptr.x)){
    const r=Math.max(1,size/2*s), sub=activeLayer()===freeLayer ? freeTool==='deflate'||freeTool==='restore' : (stroke?stroke.mode:curMode(ptr.alt))==='sub';
    ctx.lineWidth=3; ctx.strokeStyle='#000a';
    ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r,0,7); ctx.stroke();
    ctx.lineWidth=1.2; ctx.strokeStyle='#fff';
    ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r,0,7); ctx.stroke();
    if(!moleTool && hard>0 && hard<100 && r>6){
      ctx.setLineDash([3,3]); ctx.strokeStyle='#fffa';
      ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r*hard/100,0,7); ctx.stroke(); ctx.setLineDash([]);
    }
    if(stroke?.pen && penSize()){
      ctx.lineWidth=1; ctx.strokeStyle='#8ab4f8';
      ctx.beginPath(); ctx.arc(ptr.x,ptr.y,r*brushScale(stroke.p),0,7); ctx.stroke();
    }
    ctx.strokeStyle='#fff'; ctx.lineWidth=1.5; ctx.beginPath();
    ctx.moveTo(ptr.x-4,ptr.y); ctx.lineTo(ptr.x+4,ptr.y);
    if(!sub){ ctx.moveTo(ptr.x,ptr.y-4); ctx.lineTo(ptr.x,ptr.y+4); }
    ctx.stroke();
  }
  updInfo();
}
/* before/after: original left of the divider, result right of it */
function splitOn(){ return split && !showOrig && (view==='color'||view==='face'); }
function nearSplit(px){ return splitOn() && Math.abs(px-splitX*cssSize()[0])<8; }
function drawSplit(){
  const [cw,ch]=cssSize(), x=Math.round(splitX*cw)+0.5;
  ctx.save(); ctx.beginPath(); ctx.rect(0,0,x,ch); ctx.clip();
  ctx.fillStyle='#141414'; ctx.fillRect(0,0,x,ch);   // hide the result behind transparent areas
  ctx.drawImage(img,ox,oy,W*s,H*s); ctx.restore();
  ctx.save();
  ctx.lineWidth=3; ctx.strokeStyle='#000a'; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,ch); ctx.stroke();
  ctx.lineWidth=1.5; ctx.strokeStyle='#fff'; ctx.stroke();
  const y=ch/2; ctx.beginPath(); ctx.arc(x,y,13,0,7); ctx.fillStyle='#1c1c1cd0'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x-3,y-5); ctx.lineTo(x-8,y); ctx.lineTo(x-3,y+5); ctx.moveTo(x+3,y-5); ctx.lineTo(x+8,y); ctx.lineTo(x+3,y+5); ctx.stroke();
  ctx.restore();
}
function toggleSplit(){
  split=!split;
  if(split && img){   // start in the middle of the visible part of the photo
    const cw=cssSize()[0], x0=Math.max(0,ox), x1=Math.min(cw,ox+W*s);
    if(x1>x0) splitX=(x0+x1)/2/cw;
  } $('vSplit').classList.toggle('on',split); cv.style.cursor=''; colorDirty=true; draw(); }
function updInfo(){
  if(!img){ $('info').textContent=''; return; }
  let t=`${W} × ${H} px · ${Math.round(s*100)}%`;
  if(tModel!=null) t+=` · ${tModel.toFixed(1)} s`;
  $('info').textContent=t; $('info').title=t;
}

/* ---------- hair color, iris color, face liquify (WebGL, full resolution) ----------
   Pass 1 (color): dye model in linear light. The hair keeps only its luminance (bleached
   base with all the strand texture), lifted on request, multiplied by the dye transmission
   like a pigment absorbing light; bright highlights stay partly white. Irises: change Oklab chroma with a gentle lift in deep shadows, inside a ring mask clipped to the eyelids (pupil kept).
   Pass 2 (warp): forward displacement D(p) = sum of local affine warps with smooth falloff,
   inverted per pixel by fixed-point iteration q = p - D(q), so large moves stay sharp. */
const DYE=`
vec3 toLin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c){ c=clamp(c,0.0,1.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
vec3 dye(vec3 x, vec3 T, float amt, float lift){
  float L=dot(x, vec3(0.2126,0.7152,0.0722));
  float Ll=pow(L, 1.0/(1.0+1.5*lift));
  vec3 orig=clamp(x*(Ll/max(L,1e-4)), 0.0, 1.0);
  vec3 d=(0.85*vec3(Ll)+0.15*orig)*T;
  float h=clamp((Ll-0.45)/0.55, 0.0, 1.0); h*=h;
  d=mix(d, vec3(Ll), 0.35*h);
  return mix(orig, d, amt);
}
// Anchor the chosen sRGB colour at middle grey. Leave room for texture
// even at the black and white endpoints, and return highlights towards white.
vec3 hairDye(vec3 x, vec3 target, float strength, float oldLift){
  if(oldLift>=0.0) return dye(x,target,strength,oldLift);
  if(strength<=0.0) return x;
  float l=dot(toSrgb(x),vec3(0.2126,0.7152,0.0722));
  vec3 mid=target*0.88+0.06;
  vec3 shade=mid*pow(max(0.0,2.0*l),0.72);
  float high=max(0.0,2.0*l-1.0);
  shade=mix(min(shade,vec3(1.0)),vec3(1.0),high*high*high);
  return mix(x,toLin(shade),strength);
}`;
/* Skin: in Oklab (perceptual lightness L, colour a/b), so the texture (L detail) stays and only
   the tone moves. Redness pulls down only the a (red) above the skin mean, Even pulls a/b
   towards the mean, then chroma scale and a/b shift; lightness by a power curve (keeps 0 and 1). */
// Two Gaussian scales in one half-size RGBA texture. Each pair stores
// lightness times coverage and coverage, so excluded pixels cannot bleed into skin.
function blurShader(horizontal){
  return `precision highp float;
varying vec2 vUv;
uniform sampler2D uSource, uSkin, uMask;
uniform vec2 uStep;
vec2 sampleBand(vec2 uv, bool fine){
  ${horizontal ? `
  float a=texture2D(uSkin,uv).a*(1.0-texture2D(uMask,uv).a);
  vec3 c=texture2D(uSource,uv).rgb;
  float l=dot(c,vec3(0.27,0.65,0.08));
  return vec2(l*a,a);` : `
  vec4 v=texture2D(uSource,uv);
  return fine?v.rg:v.ba;`}
}
vec2 blurBand(float stepSize, bool fine){
  vec2 total=vec2(0.0);
  float sum=0.0;
  for(int i=-5;i<=5;i++){
    float t=float(i)*0.5;
    float weight=exp(-0.5*t*t);
    vec2 offset=${horizontal?'vec2(t*stepSize,0.0)':'vec2(0.0,t*stepSize)'};
    total+=weight*sampleBand(vUv+offset,fine);
    sum+=weight;
  }
  return total/sum;
}
void main(){ gl_FragColor=vec4(blurBand(uStep.x,true),blurBand(uStep.y,false)); }`;
}
const FS_COLOR=`precision highp float;
uniform sampler2D uImg, uMask, uIris, uSkin; uniform vec3 uT; uniform vec2 uIT; uniform float uAmt, uIAmt; uniform vec2 uOldLift;
uniform vec3 uTipColor, uHairAxis;
uniform vec4 uTips;
uniform sampler2D uBands, uMoles; uniform vec4 uMoleBox;
uniform vec3 uRetouch;
uniform vec2 uPhotoSize;
uniform vec4 uRightEye, uLeftEye;
uniform sampler2D uMouth;
uniform vec4 uMouthBox; uniform vec2 uLipAB; uniform vec3 uMouthAmt;
uniform float uSkOn, uSkL, uSkC, uSkR, uSkU, uShow; uniform vec2 uSkAB, uSkMean;
varying vec2 vUv;`+DYE+`
float cbrt(float v){ return sign(v)*pow(abs(v), 1.0/3.0); }
vec3 toLab(vec3 c){
  float l=cbrt(0.4122214708*c.r+0.5363325363*c.g+0.0514459929*c.b);
  float m=cbrt(0.2119034982*c.r+0.6806995451*c.g+0.1073969566*c.b);
  float s=cbrt(0.0883024619*c.r+0.2817188376*c.g+0.6299787005*c.b);
  return vec3(0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s);
}
vec3 fromLab(vec3 o){
  float l=o.x+0.3963377774*o.y+0.2158037573*o.z, m=o.x-0.1055613458*o.y-0.0638541728*o.z, s=o.x-0.0894841775*o.y-1.2914855480*o.z;
  l=l*l*l; m=m*m*m; s=s*s*s;
  return vec3(4.0767416621*l-3.3077115913*m+0.2309699292*s, -1.2684380046*l+2.6097574011*m-0.3413193965*s, -0.0041960863*l-0.7034186147*m+1.7076147010*s);
}
${HAIR_SHADER}
${MAKEUP_SHADER}
// Origin on lower lid, axis along the eye, coordinates in eye widths.
float underEye(vec4 eye){
  vec2 p=vUv*uPhotoSize-eye.xy;
  float x=dot(p,eye.zw);
  float y=dot(p,vec2(-eye.w,eye.z))+0.44*x*x;
  return (1.0-smoothstep(0.18,0.62,abs(x)))*smoothstep(0.02,0.15,y)*(1.0-smoothstep(0.19,0.51,y));
}
void main(){
  vec4 photo=texture2D(uImg,vUv);
  vec3 src=photo.rgb;
  vec3 x=toLin(src);
  float ha=texture2D(uMask,vUv).a, sk=texture2D(uSkin,vUv).a*(1.0-ha);
  vec3 r=x;
  if(uSkOn>0.5 && sk>0.0){
    vec3 o=toLab(x); vec2 ab=o.yz;
    if(uRetouch.x>0.0 || uRetouch.y!=0.0){
      vec4 bands=texture2D(uBands,vUv);
      float fine=bands.r/max(0.01,bands.g), coarse=bands.b/max(0.01,bands.a);
      float detail=dot(src,vec3(0.27,0.65,0.08))-fine;
      float coverage=smoothstep(0.15,0.65,min(bands.g,bands.a));
      float middle=fine-coarse;
      float edge=1.0-smoothstep(0.06,0.18,abs(middle));
      o.x+=coverage*edge*(uRetouch.y*clamp(detail,-0.09,0.09)-uRetouch.x*middle);
    }
    if(uRetouch.z!=0.0){
      float k=uRetouch.z*max(underEye(uRightEye),underEye(uLeftEye));
      if(k>0.0){
        o.x+=k*0.18*(1.0-o.x);
        ab=mix(ab,uSkMean,0.55*k);
      }else{
        o.x*=1.0+0.19*k;
        ab+=vec2(-0.008,0.023)*k;
      }
    }
    float excess=max(0.0,ab.x-uSkMean.x);
    ab.x-=uSkR*(uSkR<0.0 ? 0.035+min(excess,0.045) : excess);
    ab=mix(ab, uSkMean, uSkU);
    ab=ab*uSkC+uSkAB;
    r=mix(x, clamp(fromLab(vec3(pow(max(o.x,0.0),uSkL), ab)),0.0,1.0), sk);
  }
  if(uMoleBox.z>0.0 && sk>0.0){
    vec2 uv=(vUv-uMoleBox.xy)/uMoleBox.zw;
    if(all(greaterThanEqual(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0))))
      r*=1.0-vec3(0.76,0.87,0.91)*texture2D(uMoles,uv).a*sk;
  }
  if(any(greaterThan(uMouthAmt,vec3(0.0)))){
    vec2 uv=(vUv-uMouthBox.xy)/uMouthBox.zw;
    if(all(greaterThanEqual(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0)))){
      vec3 mask=texture2D(uMouth,uv).rgb;
      vec3 o=toLab(r);
      o.yz=mix(o.yz,uLipAB,mask.r*uMouthAmt.x);
      o.x+=mask.b*0.16*uMouthAmt.y;
      float teeth=mask.g*uMouthAmt.z;
      o.z-=max(o.z,0.0)*0.85*teeth;
      o.x+=0.32*(1.0-o.x)*teeth;
      r=clamp(fromLab(o),0.0,1.0);
    }
  }
  r=applyMakeup(r,sk,ha);
  if(ha>0.0){
    float t=0.0;
    if(uTips.w>0.0){
      float g=dot(vec3(vUv,1.0),uHairAxis);
      t=uTips.z>0.0 ? smoothstep(uTips.y-uTips.z,uTips.y+uTips.z,g) : step(uTips.y,g);
    }
    bool first=uAdaptive.x>0.0 && t<1.0;
    bool second=uAdaptive.y>0.0 && t>0.0;
    if(first || second){
      vec3 original=toLab(x), base=toLab(r);
      vec4 features=hairFeatures(original,ha);
      vec3 hair=base;
      if(t<1.0) hair=first ? adaptiveHair(base,original.x,uAmt,false,features)
                           : toLab(hairDye(r,uT,uAmt,uOldLift.x));
      if(t>0.0){
        vec3 ends=second ? adaptiveHair(base,original.x,uTips.x,true,features)
                         : toLab(hairDye(r,uTipColor,uTips.x,uOldLift.y));
        hair=mix(hair,ends,t);
      }
      r=hairLinear(mix(base,hair,ha));
    }else{
      vec3 hair=hairDye(r,uT,uAmt,uOldLift.x);
      if(t>0.0) hair=mix(hair,hairDye(r,uTipColor,uTips.x,uOldLift.y),t);
      r=mix(r,hair,ha);
    }
  }
  float iris=texture2D(uIris,vUv).a*uIAmt;
  if(iris>0.0){
    vec3 o=toLab(r);
    // Keep fine variations in pigment. Fade on specular whites,
    // including pixels added manually outside the automatic iris mask.
    float weight=iris*(1.0-smoothstep(0.66,0.88,o.x));
    o.x+=weight*0.095*(1.0-smoothstep(0.11,0.45,o.x));
    float chroma=min(0.085,0.115*o.x+0.34*length(o.yz));
    o.yz=mix(o.yz,uIT*chroma,0.93*weight);
    r=clamp(fromLab(o),0.0,1.0);
  }
  if(uShow>0.5) r=mix(r, vec3(0.0,0.9,0.15), 0.5*(uShow>1.5 ? texture2D(uIris,vUv).a : sk));
  // Premultiplied, so the warp does not blend in colours hidden by transparency.
  gl_FragColor=vec4(toSrgb(r)*photo.a, photo.a);
}`;
const NW=64;
// Forward displacement in photo pixels, sampled at the centres of a half-size grid.
const freeLayer={name:'free'};
let freeTool='push', field=null, fieldBox=null, fieldDirty=null, fw=0, fh=0;
let texField, floatField, fieldAllocated=false;
function initField(patch){
  fw=Math.ceil(W/2); fh=Math.ceil(H/2);
  field=fieldBox=fieldDirty=null; fieldAllocated=false;
  if(patch) restoreField(patch);
}
function unionBox(a,b){
  if(!a) return {...b};
  grow(a,b.x0,b.y0,b.x1,b.y1);
  return a;
}
function copyRect(src,srcWidth,dst,x,y,w,h,write){
  for(let j=0;j<h;j++){
    const a=2*((y+j)*srcWidth+x), b=2*j*w;
    if(write) src.set(dst.subarray(b,b+2*w),a);
    else dst.set(src.subarray(a,a+2*w),b);
  }
}
function fieldPatch(box){
  const {x0,y0,x1,y1}=box, w=x1-x0, h=y1-y0;
  const data=new Float32Array(2*w*h);
  copyRect(field,fw,data,x0,y0,w,h,false);
  return {x0,y0,x1,y1,data};
}
function restoreField(patch){
  const {x0,y0,x1,y1,data}=patch;
  field??=new Float32Array(2*fw*fh);
  copyRect(field,fw,data,x0,y0,x1-x0,y1-y0,true);
  fieldBox=unionBox(fieldBox,{x0,y0,x1,y1});
  fieldDirty=unionBox(fieldDirty,{x0,y0,x1,y1});
}
function bindField(){
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,texField);
  gl.uniform1i(pWarp.uField,6);
  gl.uniform1i(pWarp.uFree,warpOn && fieldBox ? (floatField?1:2) : 0);
  if(!warpOn || !fieldBox) return;
  const b=fieldBox;
  gl.uniform4f(pWarp.uRegion,(b.x0-1)*W/fw,(b.y0-1)*H/fh,(b.x1+1)*W/fw,(b.y1+1)*H/fh);
  if(!fieldDirty) return;
  const {x0,y0,x1,y1}=fieldAllocated?fieldDirty:{x0:0,y0:0,x1:fw,y1:fh};
  let data=fieldAllocated?fieldPatch(fieldDirty).data:field;
  const fmt=floatField?gl.LUMINANCE_ALPHA:gl.RGBA, type=floatField?gl.FLOAT:gl.UNSIGNED_BYTE;
  if(!floatField){
    // Two signed fixed-point components. Linear decoding commutes with bilinear filtering.
    const bytes=new Uint8Array(data.length*2);
    for(let i=0;i<data.length;i++){
      const n=Math.max(0,Math.min(65535,Math.round(data[i]*16)+32768));
      bytes[i*2]=n>>8; bytes[i*2+1]=n&255;
    }
    data=bytes;
  }
  if(fieldAllocated) gl.texSubImage2D(gl.TEXTURE_2D,0,x0,y0,x1-x0,y1-y0,fmt,type,data);
  else gl.texImage2D(gl.TEXTURE_2D,0,fmt,fw,fh,0,fmt,type,data);
  fieldAllocated=true; fieldDirty=null;
}
function fieldAt([x,y]){
  const u=Math.max(0,Math.min(fw-1,x*fw/W-.5)), v=Math.max(0,Math.min(fh-1,y*fh/H-.5));
  const i=Math.floor(u), j=Math.floor(v), a=u-i, b=v-j;
  const at=(x,y,k)=>field[2*(Math.min(y,fh-1)*fw+Math.min(x,fw-1))+k];
  const row=(y,k)=>at(i,y,k)*(1-a)+at(i+1,y,k)*a;
  return [0,1].map(k=>row(j,k)*(1-b)+row(j+1,k)*b);
}
function freeDab(st,x,y,p){
  const dx=x-st.lastX, dy=y-st.lastY;
  st.lastX=x; st.lastY=y;
  const push=st.tool==='push', restore=st.tool==='restore';
  if(restore && !fieldBox) return;
  let strength=penOpacity()?p:1;
  if(!push){
    // A pressure ramp at rest counts as one tap, regardless of the pen's sample rate.
    const spacing=Math.max(.5,size*brushScale(p)*.08);
    const previous=Math.max(0,st.applied-Math.hypot(dx,dy)/spacing);
    st.applied=Math.max(previous,strength);
    strength=st.applied-previous;
  }
  if(!strength || (push && !dx && !dy)) return;
  const r=Math.max(2,size*brushScale(p)/2);
  const [cx,cy]=st.source([x-dx/2,y-dy/2]);
  const edge=restore?fieldBox:{x0:0,y0:0,x1:fw,y1:fh};
  const x0=Math.max(edge.x0,Math.floor((cx-r)*fw/W)), x1=Math.min(edge.x1,Math.ceil((cx+r)*fw/W));
  const y0=Math.max(edge.y0,Math.floor((cy-r)*fh/H)), y1=Math.min(edge.y1,Math.ceil((cy+r)*fh/H));
  if(x0>=x1 || y0>=y1) return;
  field??=new Float32Array(2*fw*fh);
  // Snapshot each touched tile only once, including on a looping stroke.
  for(let j=y0&~31;j<y1;j+=32) for(let i=x0&~31;i<x1;i+=32){
    const key=j*fw+i;
    if(!st.tiles.has(key)) st.tiles.set(key,fieldPatch({x0:i,y0:j,x1:Math.min(fw,i+32),y1:Math.min(fh,j+32)}));
  }
  const core=.65*hard/100, sign=st.tool==='inflate'?1:-1;
  const gain=strength*(push ? .26 : restore ? .15 : .075*sign);
  if(!restore) st.changed=true;
  for(let j=y0;j<y1;j++) for(let i=x0;i<x1;i++){
    const ex=(i+.5)*W/fw-cx, ey=(j+.5)*H/fh-cy;
    const d=Math.sqrt(ex*ex+ey*ey)/r;
    if(d>=1) continue;
    // Keep a soft rim even at full hardness to avoid tearing the image.
    const t=Math.max(0,(d-core)/(1-core)), w=gain*(1-t*t*(3-2*t)), n=2*(j*fw+i);
    if(restore){
      if(!field[n] && !field[n+1]) continue;
      // Fade towards the original. Drop what is too small to see, so the area gets there.
      for(const k of [n,n+1]){ field[k]*=1-w; if(Math.abs(field[k])<.03) field[k]=0; }
      st.changed=true; continue;
    }
    field[n]+=w*(push?dx:ex);
    field[n+1]+=w*(push?dy:ey);
  }
  fieldBox=unionBox(fieldBox,{x0,y0,x1,y1});
  fieldDirty=unionBox(fieldDirty,{x0,y0,x1,y1});
}

const ROUND_END='2.2';   // end of the blend around the iris, in iris radii
const FS_WARP=`precision highp float;
uniform highp sampler2D uField;
uniform sampler2D uGuard;
uniform vec3 uGuardMap;
uniform int uFree;
uniform vec4 uRegion;
uniform sampler2D uSrc; uniform vec2 uSize; uniform vec4 uBox; uniform int uN;
uniform vec4 uC[${NW}]; uniform vec4 uA[${NW}]; uniform vec2 uTr[${NW}];
uniform vec4 uRound[2]; uniform vec4 uRoundMove[2];
varying vec2 vUv;
// Scale the iris evenly, then blend into the stretch of the eye around it.
vec2 roundIris(vec2 q,vec2 stretch,vec4 iris,vec4 move){
  vec2 e=q-iris.xy;
  float t=length(e)*iris.z;
  return t<${ROUND_END} ? mix(move.xy+iris.w*e,stretch,smoothstep(1.0,${ROUND_END},t)) : stretch;
}
vec2 disp(vec2 q,bool local){
  vec2 d=vec2(0.0), right=vec2(0.0), left=vec2(0.0);
  vec4 weights=vec4(1.0);
  if(uGuardMap.z>0.0) weights=texture2D(uGuard,(q-uGuardMap.xy)*uGuardMap.z);
  for(int i=0;i<${NW};i++){
    if(i>=uN) break;
    vec2 e=q-uC[i].xy; float t=dot(e,e)*uC[i].z;   // z = 1/r^2
    if(t<1.0){
      float w=1.0-t; w*=w;
      float g=uC[i].w, eye=abs(g);   // 6, 7: stretch of the right, left eye
      if(g>0.0) w*=g==1.0||g>5.5?weights.r:g==2.0?weights.g:g==3.0?weights.b:g==4.0?weights.a:
        1.0-max(max(weights.r,weights.g),max(weights.b,weights.a));
      vec2 m=w*(mat2(uA[i].x,uA[i].z,uA[i].y,uA[i].w)*e+uTr[i]);
      if(eye==6.0) right+=m; else if(eye==7.0) left+=m; else d+=m;
    }
  }
  if(uN>0) d+=roundIris(q,right,uRound[0],uRoundMove[0])+roundIris(q,left,uRound[1],uRoundMove[1]);
  if(local){
    vec4 f=texture2D(uField,q/uSize);
    d+=uFree==1 ? f.ra : ((f.rb*256.0+f.ga)*255.0-32768.0)/16.0;
  }
  return d;
}
vec4 cubic(float f){
  return vec4(((2.0-f)*f-1.0)*f, (3.0*f-5.0)*f*f+2.0, ((4.0-3.0*f)*f+1.0)*f, (f-1.0)*f*f)*0.5;
}
// Catmull-Rom on premultiplied colours. Limiting it to the four nearest pixels prevents halos.
vec4 sharp(vec2 q){
  vec2 base=floor(q-0.5), f=q-0.5-base;
  vec4 wx=cubic(f.x), wy=cubic(f.y), sum=vec4(0.0), lo=vec4(1.0), hi=vec4(0.0);
  for(int j=0;j<4;j++) for(int i=0;i<4;i++){
    vec4 c=texture2D(uSrc,(base+vec2(float(i),float(j))-0.5)/uSize);
    float x=i==0?wx.x:i==1?wx.y:i==2?wx.z:wx.w, y=j==0?wy.x:j==1?wy.y:j==2?wy.z:wy.w;
    sum+=x*y*c;
    if(i>0 && i<3 && j>0 && j<3){ lo=min(lo,c); hi=max(hi,c); }
  }
  return clamp(sum,lo,hi);
}
void main(){
  vec2 p=vUv*uSize, q=p;
  bool local=uFree!=0 && p.x>uRegion.x && p.y>uRegion.y && p.x<uRegion.z && p.y<uRegion.w;
  if(local || (uN>0 && p.x>uBox.x && p.y>uBox.y && p.x<uBox.z && p.y<uBox.w)){
    for(int k=0;k<8;k++) q=mix(q,p-disp(q,local),local?0.8:1.0);
  }
  vec2 moved=abs(q-p);
  // Pixels that do not move keep their exact value.
  vec4 c=max(moved.x,moved.y)<0.002 ? texture2D(uSrc,q/uSize) : sharp(q);
  gl_FragColor=c.a>0.0 ? vec4(c.rgb/c.a, c.a) : vec4(0.0);
}`;
const VS=`attribute vec2 p; varying vec2 vUv; void main(){ vUv=vec2(p.x+1.0, 1.0-p.y)*0.5; gl_Position=vec4(p,0.0,1.0); }`;
const VS_FBO=`attribute vec2 p; varying vec2 vUv; void main(){ vUv=vec2(p.x+1.0, p.y+1.0)*0.5; gl_Position=vec4(p,0.0,1.0); }`;
let gl=null, glC=null, pColor=null, pWarp=null, texImg=null, texMask=null, texIris=null, texSkin=null, texMouth=null, skinTexDirty=true, texMid=null, fbo=null;
let blurX, blurY, blurFbo, texTmp, texBands, bandsDirty=true, bandsSize='';
let colorDirty=true, maskTexDirty=true, irisTexDirty=true, colorErr='';
const contextError='Graphics context lost. Save your project or wait for graphics to recover.';
let contextGeneration=0;
function loseGraphics(event){
  event.preventDefault();
  contextGeneration++;
  colorErr=contextError;
  setErr(colorErr); updButtons(); draw();
}
function restoreGraphics(){
  try{
    bandsSize='';
    if(layers.hair) delete layers.hair.curveKey;
    fieldAllocated=false; fieldDirty=fieldBox;
    guardCache=cachedMoles=makeupPoints=makeupBox=detailTiles=null;
    initColor(true);
    if(!colorErr){
      upload(5,texMouth,null);
      buildMouth();
      renderColor();
    }
  }catch{
    colorErr='Could not restore graphics. Save the project and reload the page.';
  }
  setErr(colorErr); updButtons(); draw();
}
function initColor(restoring=false){
  if(gl?.isContextLost()){ colorErr=contextError; setErr(colorErr); return; }
  colorErr=''; bandsDirty=colorDirty=maskTexDirty=irisTexDirty=skinTexDirty=true;
  if(!glC){
    glC=document.createElement('canvas');
    gl=glC.getContext('webgl',{preserveDrawingBuffer:true,antialias:false,premultipliedAlpha:false});
    glC.addEventListener('webglcontextlost',loseGraphics);
    glC.addEventListener('webglcontextrestored',restoreGraphics);
    restoring=true;
  }
  if(!gl){ colorErr='WebGL is unavailable. Update your browser or graphics driver.'; return; }
  if(restoring){
    const sh=(t,src)=>{ const o=gl.createShader(t); gl.shaderSource(o,src); gl.compileShader(o); if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const prog=(vs,fs,names)=>{ const pr=gl.createProgram();
      gl.attachShader(pr,sh(gl.VERTEX_SHADER,vs)); gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs)); gl.linkProgram(pr);
      if(!gl.getProgramParameter(pr,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      const u={pr}; for(const n of names) u[n]=gl.getUniformLocation(pr,n); u.loc=gl.getAttribLocation(pr,'p'); return u; };
    pColor=prog(VS_FBO,FS_COLOR,['uRootFinish','uTipFinish','uAdaptive','uRootsCurve[0]','uEndsCurve[0]','uMakeup','uMakeupBox','uFoundation','uBrowAxis[0]','uBrowStyle','uBrowGradient','uVisibility','uContours[0]','uEyeSoft','uLines[0]','uShapes[0]','uSoft','uPigments[0]','uPreviewZone','uMoles','uMoleBox','uTipColor','uHairAxis','uTips','uBands','uRetouch','uPhotoSize','uRightEye','uLeftEye','uImg','uMask','uIris','uSkin','uMouth','uMouthBox','uLipAB','uLipStyle','uMouthAmt','uT','uIT','uAmt','uOldLift','uIAmt','uSkOn','uSkL','uSkC','uSkR','uSkU','uShow','uSkAB','uSkMean']);
    pWarp=prog(VS,FS_WARP,['uGuard','uGuardMap','uField','uFree','uRegion','uSrc','uSize','uBox','uN','uC','uA','uTr','uRound','uRoundMove']);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const tex=filter=>{ const t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
      for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,filter],[gl.TEXTURE_MAG_FILTER,filter],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,k,v);
      return t; };
    floatField=!!(gl.getExtension('OES_texture_float') && gl.getExtension('OES_texture_float_linear'));
    texField=tex(gl.LINEAR); upload(6,texField,null);
    texGuard=tex(gl.LINEAR); upload(0,texGuard,null);
    texMakeup=tex(gl.LINEAR); upload(3,texMakeup,null);
    texMoles=tex(gl.NEAREST);
    texImg=tex(gl.NEAREST); texMask=tex(gl.NEAREST); texIris=tex(gl.NEAREST); texSkin=tex(gl.NEAREST); texMouth=tex(gl.NEAREST); texMid=tex(gl.LINEAR);
    blurX=prog(VS_FBO,blurShader(true),['uSource','uSkin','uMask','uStep']);
    blurY=prog(VS_FBO,blurShader(false),['uSource','uStep']);
    texTmp=tex(gl.LINEAR); texBands=tex(gl.LINEAR);
    blurFbo=gl.createFramebuffer();
    fbo=gl.createFramebuffer();
  }
  const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if(W>max || H>max){ colorErr=`Color and face tools require an image no larger than ${max} px per side.`; return; }
  glC.width=W; glC.height=H;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texImg);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D,texMid);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texMid,0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
function maskChanged(name='hair'){
  if(name==='skin') skinTexDirty=true;
  else if(name==='iris') irisTexDirty=true;
  else maskTexDirty=true;
  if(layers[name]) layers[name].png=null;   // encoded copy kept by autosave
  colorDirty=true;
}
function hsv(h,s){ const f=n=>{ const k=(n+h/60)%6; return 1-s*Math.max(0,Math.min(k,4-k,1)); }; return [f(5),f(3),f(1)]; }
// Project along the face vertical. Preserve the original bounds for free dye.
function hairAxis(layer,points,robust=false){
  if(layer.axis && layer.axisFace===points && layer.robustAxis===robust) return layer.axis;
  let vx=0, vy=1;
  if(points){
    const dx=points[473][0]-points[468][0], dy=points[473][1]-points[468][1];
    const d=Math.hypot(dx,dy);
    if(d>0){ vx=-dy/d; vy=dx/d; }
  }
  let lo=Infinity, hi=-Infinity;
  for(let y=0;y<H;y++){
    const row=y*W;
    let a=0, b=W-1;
    while(a<W && layer.A[row+a]<32) a++;
    if(a===W) continue;
    while(b>a && layer.A[row+b]<32) b--;
    const left=(a+0.5)*vx+(y+0.5)*vy, right=left+(b-a)*vx;
    lo=Math.min(lo,left,right); hi=Math.max(hi,left,right);
  }
  if(robust && hi>lo){
    // A few painted pixels on clothing must not relocate the whole gradient.
    const bins=new Float64Array(Math.ceil(hi-lo)+1);
    let total=0;
    for(let y=0;y<H;y++){
      const offset=(y+.5)*vy+.5*vx-lo;
      for(let x=0,i=y*W;x<W;x++,i++){
        const a=layer.A[i];
        if(a<32) continue;
        bins[Math.round(offset+x*vx)]+=a*a;
        total+=a*a;
      }
    }
    let i=0, j=bins.length-1, left=0, right=0;
    const tail=total*.004;
    while(left+bins[i]<tail) left+=bins[i++];
    while(right+bins[j]<tail) right+=bins[j--];
    if(j>i){ hi=Math.min(hi,lo+j); lo+=i; }
  }
  layer.robustAxis=robust;
  if(hi<=lo){ lo=0; hi=H; vx=0; vy=1; }
  // Keep the transition usable even when the haircut ends above the forehead.
  const forehead=points?points[10][0]*vx+points[10][1]*vy:lo;
  const root=forehead>lo && forehead<lo+0.7*(hi-lo)?forehead:lo;
  const span=Math.max(1,hi-root);
  layer.axisFace=points;
  layer.axis=[W*vx/span,H*vy/span,-root/span];
  return layer.axis;
}
function dyeColor(h,k){  // dye transmission (linear), brightest channel = 1
  const lin=c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);
  const dens=0.4+1.2*k, t=hsv(h,0.9).map(c=>Math.pow(Math.max(lin(c),0.02),dens)), m=Math.max(...t);
  return t.map(c=>c/m);
}
function upload(unit,t,src){
  gl.activeTexture(gl.TEXTURE0+unit); gl.bindTexture(gl.TEXTURE_2D,t);
  if(src) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
}
function bindQuad(u){ gl.useProgram(u.pr); gl.enableVertexAttribArray(u.loc); gl.vertexAttribPointer(u.loc,2,gl.FLOAT,false,0,0); }
let warpOn=false;   // liquify shown (face view and export)
function prepareBands(){
  const w=Math.ceil(W/2), h=Math.ceil(H/2);
  if(bandsSize!==w+'x'+h){
    for(const [unit,texture] of [[6,texTmp],[7,texBands]]){
      gl.activeTexture(gl.TEXTURE0+unit); gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    bandsSize=w+'x'+h;
  }
  const iod=face?Math.hypot(face[473][0]-face[468][0],face[473][1]-face[468][1]):Math.min(W,H)*0.22;
  const fine=Math.max(1.2,iod*0.006), coarse=Math.max(4,iod*0.028);
  gl.bindFramebuffer(gl.FRAMEBUFFER,blurFbo);
  gl.viewport(0,0,w,h);
  for(const [pass,target,source,length] of [[blurX,texTmp,0,W],[blurY,texBands,6,H]]){
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
    bindQuad(pass);
    gl.uniform1i(pass.uSource,source);
    if(pass===blurX){ gl.uniform1i(pass.uSkin,4); gl.uniform1i(pass.uMask,1); }
    gl.uniform2f(pass.uStep,fine/length,coarse/length);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  bandsDirty=false;
}
function renderColor(exporting=false){
  if(!gl || colorErr || gl.isContextLost()) return false;
  if(maskTexDirty || skinTexDirty) bandsDirty=true;
  if(maskTexDirty){ upload(1,texMask,layers.hair?.c); maskTexDirty=false; }
  if(irisTexDirty){ upload(2,texIris,layers.iris?.c); irisTexDirty=false; }
  if(skinTexDirty){ upload(4,texSkin,layers.skin?.c); skinTexDirty=false; }
  if(colorDirty){
    const base=makeup.base;
    const needsFoundationBands=face && makeup.total && base.amount && (base.evenness || base.finish);
    if(bandsDirty && layers.skin && (sk.smooth || sk.detail || needsFoundationBands)) prepareBands();
    gl.viewport(0,0,W,H);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    bindQuad(pColor);
    gl.uniform1i(pColor.uImg,0); gl.uniform1i(pColor.uMask,1); gl.uniform1i(pColor.uIris,2);
    bindHairCurves();
    const lift=roots.adaptive?null:roots.oldLift, endLift=tips.adaptive?null:tips.oldLift;
    gl.uniform2f(pColor.uOldLift,lift??-1,endLift??-1);
    gl.uniform3fv(pColor.uT,lift==null?hairRGB(roots):dyeColor(roots.hue,roots.amt/100));
    gl.uniform1f(pColor.uAmt,hairStrength(roots.amt,lift));
    if(tips.enabled && layers.hair){
      gl.uniform3fv(pColor.uHairAxis,hairAxis(layers.hair,face,roots.adaptive || tips.adaptive));
      gl.uniform3fv(pColor.uTipColor,endLift==null?hairRGB(tips,'2'):dyeColor(tips.hue2,tips.amt2/100));
      gl.uniform4f(pColor.uTips,hairStrength(tips.amt2,endLift),tips.transition/100,tips.feather/200,1);
    }else gl.uniform4f(pColor.uTips,0,0,0,0);
    gl.uniform1i(pColor.uSkin,4); skinUniforms(exporting);
    bindMakeup(exporting);
    gl.uniform1i(pColor.uMouth,5);
    gl.uniform4fv(pColor.uMouthBox,mouthBox || [0,0,1,1]);
    const [,a,b]=lab(...hsv(mouth.hue,0.85).map(v=>255*v));
    gl.uniform2f(pColor.uLipAB,a*0.75,b*0.75);
    if(mouthBox) gl.uniform3f(pColor.uMouthAmt,mouth.amount/100,mouth.gloss/100,mouth.teeth/100);
    else gl.uniform3f(pColor.uMouthAmt,0,0,0);
    const [,ia,ib]=lab(...hsv(fv.irisHue,0.85).map(v=>255*v));
    const magnitude=Math.max(1e-6,Math.hypot(ia,ib));
    gl.uniform2f(pColor.uIT,ia/magnitude,ib/magnitude);
    gl.uniform1f(pColor.uIAmt,layers.iris?fv.irisAmt/100:0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  if(colorDirty || (warpOn && fieldDirty)){
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    bindQuad(pWarp);
    bindField();
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D,texMid);
    gl.uniform1i(pWarp.uSrc,3); gl.uniform2f(pWarp.uSize,W,H);
    const w=warpOn&&face ? warpPrims() : null;
    // The source photo on unit 0 is only used in the colour pass.
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texGuard);
    gl.uniform1i(pWarp.uGuard,0);
    if(w?.guard){
      const g=w.guard;
      if(g.pending){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,GUARD_SIZE,GUARD_SIZE,0,gl.RGBA,gl.UNSIGNED_BYTE,g.data);
        g.pending=false;
      }
      gl.uniform3f(pWarp.uGuardMap,g.x,g.y,1/g.span);
    }else gl.uniform3f(pWarp.uGuardMap,0,0,0);
    if(w && w.n){
      gl.uniform1i(pWarp.uN,w.n); gl.uniform4fv(pWarp.uC,w.C); gl.uniform4fv(pWarp.uA,w.A); gl.uniform2fv(pWarp.uTr,w.T); gl.uniform4fv(pWarp.uRound,w.round); gl.uniform4fv(pWarp.uRoundMove,w.roundMove); gl.uniform4fv(pWarp.uBox,w.box);
    }else gl.uniform1i(pWarp.uN,0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    gl.bindTexture(gl.TEXTURE_2D,texImg);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,texTmp);
    colorDirty=false;
  }
  return !gl.isContextLost();
}
async function saveColor(){
  if(busy || (!layers.hair && !face)) return;
  if(gl?.isContextLost()){ setErr(contextError); return; }
  const generation=contextGeneration;
  setErr('');
  const prev=warpOn; warpOn=true; colorDirty=true;
  if(!renderColor(true)){ warpOn=prev; setErr(colorErr||contextError); return; }
  setBusy(true);
  try{
    const blob=await new Promise(r=>glC.toBlob(r,'image/png'));
    if(gl.isContextLost() || generation!==contextGeneration) throw new Error('Graphics reset during export. Try again.');
    if(!blob) throw new Error('Export failed. Try again.');
    const url=URL.createObjectURL(blob);
    const l=document.createElement('a'); l.href=url; l.download=baseName+'_edit.png'; l.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
  }catch(e){ setErr(e.message||'Error'); }
  finally{ warpOn=prev; colorDirty=true; setBusy(false); }
}

/* ---------- face ----------
   Landmarks from /face (MediaPipe Face Landmarker, 478 points). Every control becomes local
   affine warps in the face frame: u = right-eye -> left-eye axis, v = u turned 90° (down),
   d = distance between the iris centers. Side s = -1 image-left eye, +1 image-right. */
let face=null, faceErr='';
const FACE_DEF={
  eyes:{label:'Eyes',ctl:[['eyeSize','Size'],['eyeOpen','Opening'],['eyeWidth','Width'],['eyeInner','Inner corner'],['eyeOuter','Outer corner'],['eyeTilt','Tilt'],['eyeY','Height'],['eyeDist','Spacing'],['browY','Brows'],['browTilt','Brow arch']]},
  iris:{label:'Irises',ctl:[['irisSize','Size'],['irisHue','Hue',0,359],['irisAmt','Intensity',0,100]]},
  nose:{label:'Nose',ctl:[['noseSize','Size'],['noseWidth','Width'],['noseY','Height'],['noseLen','Length'],['noseTip','Tip'],['noseBridge','Bridge'],['nostril','Nostrils']]},
  mouth:{label:'Mouth',ctl:[['smile','Smile'],['mouthSize','Size'],['mouthWidth','Width'],['mouthH','Lip height'],['lipUp','Upper lip'],['lipLow','Lower lip'],['mouthY','Position'],['philtrum','Philtrum']]},
  shape:{label:'Shape',ctl:[['faceHeight','Face height'],['faceScaleX','Face width'],['faceWidth','Face sides'],['temples','Temples'],['jaw','Jaw'],['cheekbone','Cheekbones'],['cheekY','Cheek height'],['cheeks','Cheeks'],['chinY','Chin height'],['chinW','Chin width'],['forehead','Forehead'],['faceSize','Whole face']]},
  free:{label:'Liquify',ctl:[]},
};
// Controls with separate left and right values. Projects up to 0.1.1 store a single value for PAIRED.
const PAIRED=['nostril','smile','faceWidth','temples','jaw','cheekbone','cheekY','cheeks'];
const SIDED=new Set([...FACE_DEF.eyes.ctl.map(c=>c[0]),...PAIRED]);
/* effect of each liquify slider at ±100: scale factor - 1, rotation in radians, move in units of
   the iris distance. FACE_GAIN_V1: the first, much wider ranges (projects v1 are converted). */
const FACE_GAIN={eyeSize:0.25,eyeOpen:0.30,eyeWidth:0.20,eyeInner:0.035,eyeOuter:0.045,eyeTilt:0.15,eyeY:0.06,eyeDist:0.06,browY:0.08,browTilt:0.08,irisSize:0.20,
  noseSize:0.20,noseWidth:0.25,noseY:0.06,noseLen:0.05,noseTip:0.25,noseBridge:0.30,nostril:0.30,
  smile:0.05,mouthSize:0.20,mouthWidth:0.20,mouthH:0.30,lipUp:0.03,lipLow:0.03,mouthY:0.05,philtrum:0.03,
  faceHeight:0.12,faceScaleX:0.11,temples:0.055,faceWidth:0.07,jaw:0.07,cheekbone:0.05,cheekY:0.05,cheeks:0.15,chinY:0.08,chinW:0.25,forehead:0.08,faceSize:0.10};
const FACE_GAIN_V1={eyeSize:0.8,eyeOpen:1.0,eyeWidth:0.7,eyeTilt:0.6,eyeY:0.22,eyeDist:0.22,browY:0.25,browTilt:0.25,irisSize:0.6,
  noseSize:0.6,noseWidth:0.8,noseY:0.18,noseLen:0.16,noseTip:0.8,noseBridge:1.0,nostril:0.9,
  smile:0.16,mouthSize:0.6,mouthWidth:0.6,mouthH:0.9,lipUp:0.09,lipLow:0.09,mouthY:0.15,philtrum:0.08,
  faceWidth:0.22,jaw:0.2,cheekbone:0.16,cheekY:0.14,cheeks:0.5,chinY:0.25,chinW:0.8,forehead:0.25,faceSize:0.35};
function faceValuesV1(vals){  // v1 project slider values -> same deformation on the new scale (clipped at ±100)
  const out={};
  for(const [key,v] of Object.entries(vals)){
    const b=SIDED.has(key.slice(0,-1)) ? key.slice(0,-1) : key, g=FACE_GAIN_V1[b];
    out[key]=g ? Math.max(-100,Math.min(100,Math.round(v*g/FACE_GAIN[b]))) : v;
  }
  return out;
}
/* random face: slight changes of the liquify sliders (iris colour and ellipses untouched).
   Click: new face from zero; Shift: varies the current one. Sided controls share a base value
   plus a small natural asymmetry. */
const RAND_SIGMA=8, RAND_MAX=20, RAND_P=0.6, RAND_ASYM=0.25;
function gauss(){ let u=0; while(!u) u=Math.random(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*Math.random()); }
function randomFace(add){
  if(!face) return;
  const before=editState();
  const r=()=>Math.random()<RAND_P ? gauss()*RAND_SIGMA : 0;
  const lim=v=>Math.round(Math.max(-RAND_MAX,Math.min(RAND_MAX,v)));
  for(const g of Object.values(FACE_DEF)) for(const [k,,lo] of g.ctl){
    if(lo!==undefined) continue;
    if(SIDED.has(k)){ const b=r(); for(const S of ['L','R']) fv[k+S]=lim((add?fv[k+S]:0)+b+(b?gauss()*RAND_ASYM*RAND_SIGMA:0)); }
    else fv[k]=lim((add?fv[k]:0)+r());
  }
  recordEdit(before); buildFacePanel(); colorDirty=true; draw();
}
let fv={}, fTab='eyes', fSide='both';
const defaultIrisHue=200;
function resetFace(){ fv={irisHue:defaultIrisHue,irisAmt:0,protect:true,roundIris:true}; for(const g of Object.values(FACE_DEF)) for(const [k,,lo] of g.ctl) if(lo===undefined){ if(SIDED.has(k)){ fv[k+'L']=0; fv[k+'R']=0; } else fv[k]=0; } }
resetFace();
const EYE={ R:{c:[33,133],up:159,lo:145,iris:468,ring:[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],brow:[70,63,105,66,107]},
            L:{c:[263,362],up:386,lo:374,iris:473,ring:[362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398],brow:[300,293,334,296,336]} };
// RGBA = eyelids, brows, nose, lips. Compute once per landmark set in photo
// coordinates so the protection follows head tilt, perspective and face size.
const GUARD_SIZE=256;
const BROWS=[[70,63,105,66,107,55,65,52,53,46],[300,293,334,296,336,285,295,282,283,276]];
const NOSE=[168,193,122,196,3,49,129,64,98,97,2,326,327,294,358,279,248,419,351,417];
let guardCache=null,texGuard;
function faceGuard(P,d){
  if(guardCache?.points===P) return guardCache;
  const groups=[[EYE.R.ring,EYE.L.ring],BROWS,[NOSE],[LIPS]];
  const points=groups.flat(2).map(i=>P[i]);
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=Math.min(...xs)-.4*d, y=Math.min(...ys)-.4*d;
  const span=Math.max(Math.max(...xs)-x,Math.max(...ys)-y)+.4*d;
  const n=GUARD_SIZE, data=new Uint8Array(n*n*4);
  // Distance outside each contour, in units of the iris separation.
  const distances=groups.map(rings=>{
    const out=new Float32Array(n*n).fill(1);
    for(const ring of rings){
      const poly=ring.map(i=>[(P[i][0]-x)*n/span,(P[i][1]-y)*n/span]);
      const edges=poly.map(([ax,ay],i)=>{
        const [bx,by]=poly[(i+1)%poly.length], dx=bx-ax, dy=by-ay;
        return {ax,ay,by,dx,dy,inv:1/(dx*dx+dy*dy||1)};
      });
      const pad=.37*d*n/span, xx=poly.map(p=>p[0]), yy=poly.map(p=>p[1]);
      const left=Math.max(0,Math.floor(Math.min(...xx)-pad)), right=Math.min(n,Math.max(...xx)+pad);
      const top=Math.max(0,Math.floor(Math.min(...yy)-pad)), bottom=Math.min(n,Math.max(...yy)+pad);
      for(let j=top;j<bottom;j++) for(let i=left;i<right;i++){
        let inside=false, best=Infinity;
        for(const e of edges){
          const a=i+.5-e.ax, b=j+.5-e.ay;
          if((e.ay>j+.5)!==(e.by>j+.5) && a<b*e.dx/e.dy) inside=!inside;
          const t=Math.max(0,Math.min(1,(a*e.dx+b*e.dy)*e.inv));
          best=Math.min(best,(a-t*e.dx)**2+(b-t*e.dy)**2);
        }
        const k=j*n+i;
        out[k]=inside?0:Math.min(out[k],Math.sqrt(best)*span/(n*d));
      }
    }
    return out;
  });
  const reach=[.32,.29,.26,.35];
  for(let k=0;k<n*n;k++) for(let c=0;c<4;c++){
    const own=distances[c][k];
    if(own>=reach[c]) continue;
    let other=1;
    for(let b=0;b<4;b++) if(b!==c) other=Math.min(other,distances[b][k]);
    // Keep a narrow fixed rim on adjacent features. Blend across the gap
    // rather than clipping the warp at the edge of the selected feature.
    const gap=Math.min(.22,Math.max(.04,own+other-.04));
    const t=Math.max(0,Math.min(1,(reach[c]-own)/(reach[c]-.035),(other-.02)/gap));
    data[4*k+c]=Math.round(255*t*t*(3-2*t));
  }
  return guardCache={points:P,x,y,span,data,pending:true};
}
function guardWeights(g,q){
  const n=GUARD_SIZE, coord=a=>Math.max(0,Math.min(n-1,a*n/g.span-.5));
  const x=coord(q[0]-g.x), y=coord(q[1]-g.y), i=Math.floor(x), j=Math.floor(y);
  const at=(u,v,c)=>g.data[4*(Math.min(v,n-1)*n+Math.min(u,n-1))+c];
  const row=(v,c)=>at(i,v,c)*(1-x+i)+at(i+1,v,c)*(x-i);
  const w=[0,1,2,3].map(c=>(row(j,c)*(1-y+j)+row(j+1,c)*(y-j))/255);
  return [1,...w,1-Math.max(...w)];
}
function warpPrims(){
  const P=face, pt=i=>P[i], mid=(...ix)=>{ let x=0,y=0; for(const i of ix){ x+=P[i][0]; y+=P[i][1]; } return [x/ix.length,y/ix.length]; };
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const eR=pt(468), eL=pt(473), d=dist(eR,eL), u=[(eL[0]-eR[0])/d,(eL[1]-eR[1])/d], v=[-u[1],u[0]];
  const C=[], A=[], T=[];
  let group=0;
  let bx0=1e9, by0=1e9, bx1=-1e9, by1=-1e9;
  const add=(c,r,m,t)=>{ if(C.length/4>=NW) return;
    C.push(c[0],c[1],1/(r*r),fv.protect?group:group>5?-group:0); A.push(m[0],m[1],m[2],m[3]); T.push(t[0],t[1]);
    bx0=Math.min(bx0,c[0]-r); by0=Math.min(by0,c[1]-r); bx1=Math.max(bx1,c[0]+r); by1=Math.max(by1,c[1]+r); };
  // local frame helpers: scale (su, sv) along u/v, rotation, translation (du, dv) in units of d
  const scale=(c,r,su,sv)=>{ if(su===1&&sv===1) return; const a=su-1, b=sv-1;
    add(c,r,[a*u[0]*u[0]+b*v[0]*v[0], a*u[0]*u[1]+b*v[0]*v[1], a*u[1]*u[0]+b*v[1]*v[0], a*u[1]*u[1]+b*v[1]*v[1]],[0,0]); };
  const rot=(c,r,th)=>{ if(!th) return; const cs=Math.cos(th)-1, sn=Math.sin(th); add(c,r,[cs,-sn,sn,cs],[0,0]); };
  const move=(c,r,du,dv)=>{ if(!du&&!dv) return; add(c,r,[0,0,0,0],[(du*u[0]+dv*v[0])*d,(du*u[1]+dv*v[1])*d]); };
  // Several extreme adjustments can fold the narrow transition to a fixed
  // neighbour. Limit their combined magnitude per feature, never across sides.
  const limit=(controls,side='')=>fv.protect
    ? Math.max(100,Math.hypot(...controls.map(([k])=>!SIDED.has(k) ? fv[k]||0 : side ? fv[k+side]||0 :
      Math.max(Math.abs(fv[k+'L']||0),Math.abs(fv[k+'R']||0))))) : 100;
  let range=100;
  const x=(k,b=k)=>(fv[k]||0)/range*FACE_GAIN[b];
  for(const [S,s] of [['R',-1],['L',1]]){
    const E=EYE[S], ec=mid(...E.c,E.up,E.lo), ew=dist(pt(E.c[0]),pt(E.c[1])), k=n=>x(n+S,n);
    group=1;
    range=limit(FACE_DEF.eyes.ctl.filter(([key])=>key.startsWith('eye')),S);
    scale(ec,1.5*ew,1+k('eyeSize'),1+k('eyeSize'));
    if(fv.roundIris) group=s<0?6:7;
    scale(ec,1.4*ew,1,1+k('eyeOpen'));
    scale(ec,1.5*ew,1+k('eyeWidth'),1);
    group=1;
    move(pt(E.c[1]),0.44*ew,0,-k('eyeInner'));
    move(pt(E.c[0]),0.48*ew,0,-k('eyeOuter'));
    rot(ec,1.4*ew,-s*k('eyeTilt'));
    move(ec,1.8*ew,0,-k('eyeY'));
    move(ec,1.8*ew,s*k('eyeDist'),0);
    group=2;
    range=limit(FACE_DEF.eyes.ctl.filter(([key])=>key.startsWith('brow')),S);
    const bc=mid(...E.brow), bw=dist(pt(E.brow[0]),pt(E.brow[4]));
    move(bc,1.1*bw,0,-k('browY'));
    move(pt(E.brow[0]),0.6*bw,0,-k('browTilt'));
    group=1;
    range=100;
    const ir=P[E.iris], rr=dist(ir,P[E.iris+1]);
    scale(ir,2.2*rr,1+x('irisSize'),1+x('irisSize'));
  }
  // nose
  group=3;
  range=limit(FACE_DEF.nose.ctl);
  const nw=dist(pt(129),pt(358)), nb=mid(129,358), nc=mid(6,2), nl=dist(pt(6),pt(2));
  scale(nc,1.2*nl,1+x('noseSize'),1+x('noseSize'));
  scale(nb,1.1*nw,1+x('noseWidth'),1);
  move(nc,1.1*nl,0,-x('noseY'));
  move(mid(1,2),0.8*nw,0,x('noseLen'));
  scale(pt(1),0.55*nw,1+x('noseTip'),1+x('noseTip'));
  scale(mid(6,197),0.45*d,1+x('noseBridge'),1);
  for(const [S,i] of [['R',98],['L',327]]){
    range=limit(FACE_DEF.nose.ctl,S);
    const v=x('nostril'+S,'nostril');
    scale(pt(i),0.35*nw,1+v,1+v);
  }
  // mouth (smile: corners up, and out by 0.3 of that)
  group=4;
  const mw=dist(pt(61),pt(291)), mc=mid(13,14);
  for(const [S,s,i] of [['R',-1,61],['L',1,291]]){
    range=limit(FACE_DEF.mouth.ctl,S);
    const v=x('smile'+S,'smile');
    move(pt(i),0.5*mw,0.3*s*v,-v);
  }
  range=limit(FACE_DEF.mouth.ctl);
  scale(mc,1.0*mw,1+x('mouthSize'),1+x('mouthSize'));
  scale(mc,1.0*mw,1+x('mouthWidth'),1);
  scale(mc,0.9*mw,1,1+x('mouthH'));
  move(pt(0),0.45*mw,0,-x('lipUp'));
  move(pt(17),0.45*mw,0,x('lipLow'));
  move(mc,1.0*mw,0,-x('mouthY'));
  move(pt(164),0.3*d,0,x('philtrum'));
  // structure
  group=5;
  range=100;
  for(const [S,s,side,jaw,cb,ck] of [['R',-1,132,172,116,205],['L',1,361,397,345,425]]){
    const k=n=>x(n+S,n);
    move(pt(s<0?127:356),0.66*d,s*k('temples'),0);
    move(pt(side),0.85*d,s*k('faceWidth'),0);
    move(pt(jaw),0.6*d,s*k('jaw'),0);
    move(pt(cb),0.55*d,s*k('cheekbone'),0);
    move(pt(cb),0.55*d,0,-k('cheekY'));
    scale(pt(ck),0.5*d,1+k('cheeks'),1+k('cheeks'));
  }
  move(pt(152),0.75*d,0,x('chinY'));
  scale(pt(152),0.6*d,1+x('chinW'),1);
  move(pt(10),0.9*d,0,-x('forehead'));
  const fc=mid(10,152,234,454), fsz=dist(pt(10),pt(152));
  group=0; // whole-face scaling intentionally moves every feature
  scale(fc,1.1*fsz,1+x('faceSize')+x('faceScaleX'),1+x('faceSize')+x('faceHeight'));
  const n=C.length/4;
  const pad=0.15*d, guard=n && fv.protect ? faceGuard(P,d) : null;
  // Move and scale each iris as its centre would, keeping its proportions and area.
  const round=[], roundMove=[];
  for(const [S,id] of [['R',6],['L',7]]){
    const c=pt(EYE[S].iris), weight=guard?guardWeights(guard,c)[1]:1;
    let a=1, b=0, e=0, f=1, dx=0, dy=0;
    for(let i=0;i<n;i++) if(Math.abs(C[4*i+3])===id){
      const x=c[0]-C[4*i], y=c[1]-C[4*i+1], w=weight*Math.max(0,1-(x*x+y*y)*C[4*i+2])**2;
      a+=w*A[4*i]; b+=w*A[4*i+1]; e+=w*A[4*i+2]; f+=w*A[4*i+3];
      dx+=w*(A[4*i]*x+A[4*i+1]*y); dy+=w*(A[4*i+2]*x+A[4*i+3]*y);
    }
    round.push(c[0],c[1],1/Math.max(1,dist(c,pt(EYE[S].iris+1))),Math.sqrt(a*f-b*e)-1);
    roundMove.push(dx,dy,0,0);
  }
  return {n, guard, round:new Float32Array(round), roundMove:new Float32Array(roundMove), C:new Float32Array(C), A:new Float32Array(A), T:new Float32Array(T),
          box:new Float32Array([bx0-pad,by0-pad,bx1+pad,by1+pad])};
}
/* The landmark iris circle is only a start: it is often 10-20% too large and a little off
   centre, which on small irises spills the color onto the white of the eye. Measure the real
   limbus on the photo: along rays to the left and right (top and bottom are usually under the
   eyelids) take the strongest dark -> bright step, then use the median radius and the
   left/right asymmetry to correct centre. */
function measureIris(c,r0,ux){
  const R=Math.ceil(r0*2), x0=Math.max(0,Math.floor(c[0]-R)), y0=Math.max(0,Math.floor(c[1]-R));
  const w=Math.min(W,Math.ceil(c[0]+R))-x0, h=Math.min(H,Math.ceil(c[1]+R))-y0;
  if(w<4||h<4) return {c,r:r0*0.9};
  const t=document.createElement('canvas'); t.width=w; t.height=h;
  const g=t.getContext('2d',{willReadFrequently:true}); g.drawImage(img,x0,y0,w,h,0,0,w,h);
  const d=g.getImageData(0,0,w,h).data, L=new Float32Array(w*h);
  for(let i=0;i<w*h;i++) L[i]=0.299*d[4*i]+0.587*d[4*i+1]+0.114*d[4*i+2];
  const at=(x,y)=>{ x-=x0; y-=y0; if(x<0||y<0||x>=w-1||y>=h-1) return NaN;
    const ix=x|0, iy=y|0, fx=x-ix, fy=y-iy, i=iy*w+ix;
    return (L[i]*(1-fx)+L[i+1]*fx)*(1-fy)+(L[i+w]*(1-fx)+L[i+w+1]*fx)*fy; };
  const step=Math.max(0.2,r0/60), win=Math.max(1,0.12*r0);
  const radii={l:[],r:[]};
  for(const [side,base] of [['r',0],['l',Math.PI]]){
    for(let a=-50;a<=50;a+=5){
      const th=base+a*Math.PI/180+ux, dx=Math.cos(th), dy=Math.sin(th);
      let best=0, br=0;
      for(let rr=0.6*r0; rr<=1.35*r0; rr+=step){
        let inn=0, out=0, n=0;
        for(let k=0;k<=win;k+=step){ inn+=at(c[0]+dx*(rr-k),c[1]+dy*(rr-k)); out+=at(c[0]+dx*(rr+k),c[1]+dy*(rr+k)); n++; }
        const e=(out-inn)/n;
        if(e>best){ best=e; br=rr; }
      }
      if(best>12) radii[side].push(br);   // a real iris -> sclera step, not noise
    }
  }
  const med=a=>{ const s=[...a].sort((x,y)=>x-y); return s[s.length>>1]; };
  const all=[...radii.l,...radii.r];
  if(all.length<5) return {c,r:r0*0.9};
  let r=Math.min(1.2*r0,Math.max(0.65*r0,med(all)));
  let cc=c;
  if(radii.l.length>=3 && radii.r.length>=3){
    const sh=Math.max(-0.25*r0,Math.min(0.25*r0,(med(radii.r)-med(radii.l))/2));
    cc=[c[0]+Math.cos(ux)*sh, c[1]+Math.sin(ux)*sh];
    r=Math.min(1.2*r0,Math.max(0.65*r0,(med(radii.r)+med(radii.l))/2));
  }
  return {c:cc,r};
}
/* Iris geometry per eye: ellipse (centre c, radii rx along the eye axis, ry across it) and
   pupil ratio pr; measured automatically, then editable with handles on the canvas.
   The pixels and the eyelid opening are read once per eye (irisData); the mask is repainted
   from the geometry: inside the ellipse and the eyelids; near the rim the pixels clearly
   brighter than the iris (white of the eye) are left out; the pupil ellipse is left out. */
let irisData=null, irisGeom=null, irisAng=0;
const ssf=(e0,e1,x)=>{ const t=Math.max(0,Math.min(1,(x-e0)/(e1-e0))); return t*t*(3-2*t); };
function readEye(E,c,r){
  const R=Math.ceil(r*2.6)+2, x0=Math.max(0,Math.floor(c[0]-R)), y0=Math.max(0,Math.floor(c[1]-R));
  const w=Math.min(W,Math.ceil(c[0]+R))-x0, h=Math.min(H,Math.ceil(c[1]+R))-y0;
  if(w<2||h<2) return null;
  const t=document.createElement('canvas'); t.width=w; t.height=h;
  const tg=t.getContext('2d',{willReadFrequently:true});
  tg.drawImage(img,x0,y0,w,h,0,0,w,h);
  const px=tg.getImageData(0,0,w,h).data;
  tg.clearRect(0,0,w,h); tg.fillStyle=tg.strokeStyle='#fff'; tg.beginPath();
  E.ring.forEach((i,j)=>{ const x=face[i][0]-x0, y=face[i][1]-y0; j?tg.lineTo(x,y):tg.moveTo(x,y); }); tg.closePath(); tg.fill();
  tg.lineJoin='round'; tg.lineWidth=Math.max(1.5,0.4*r); tg.stroke();   // landmark lids sit a bit inside
  const ld=tg.getImageData(0,0,w,h).data, n=w*h, L=new Float32Array(n), lid=new Float32Array(n);
  for(let i=0;i<n;i++){ L[i]=0.299*px[4*i]+0.587*px[4*i+1]+0.114*px[4*i+2]; lid[i]=ld[4*i+3]/255; }
  return {x0,y0,w,h,L,lid};
}
const quant=(a,f)=>{ if(!a.length) return NaN; a.sort((x,y)=>x-y); return a[Math.min(a.length-1,Math.floor(a.length*f))]; };
function eyeDist(D,c,rx,ry){  // normalized elliptical distance of every pixel of the eye region
  const {x0,y0,w,h}=D, n=w*h, out=new Float32Array(n), cs=Math.cos(irisAng), sn=Math.sin(irisAng);
  for(let i=0;i<n;i++){
    const x=i%w+x0+0.5-c[0], y=(i/w|0)+y0+0.5-c[1];
    out[i]=Math.hypot((x*cs+y*sn)/rx,(-x*sn+y*cs)/ry);
  }
  return out;
}
function autoPupil(D,G,d){  // where luminance climbs halfway from the darkest to the iris level
  const iris=[], dark=[];
  for(let i=0;i<d.length;i++){ if(D.lid[i]<0.5) continue; if(d[i]>0.45&&d[i]<0.8) iris.push(D.L[i]); else if(d[i]<0.2) dark.push(D.L[i]); }
  const li=quant(iris,0.5), lp=quant(dark,0.3);
  // In very dark eyes the pupil boundary is often indistinguishable.
  // Start with an editable central disc so black sensor noise isn't dyed.
  if(!(li-lp>25)) return li<50 ? 0.39 : 0;
  const thr=lp+0.5*(li-lp), rs=[], r=Math.min(G.rx,G.ry);
  for(let a=0;a<360;a+=15){
    const dx=Math.cos(a*Math.PI/180), dy=Math.sin(a*Math.PI/180);
    for(let rr=0;rr<0.75*r;rr+=0.25){
      const X=Math.round(G.c[0]+dx*rr)-D.x0, Y=Math.round(G.c[1]+dy*rr)-D.y0;
      if(X<0||Y<0||X>=D.w||Y>=D.h) break;
      if(D.L[Y*D.w+X]>thr){ rs.push(rr); break; }
    }
  }
  return rs.length>8 ? quant(rs,0.5)/r : 0;
}
// Store the two brush weights in red and green, independently of the ellipses.
// Only the rectangle containing actual strokes is kept and saved.
function irisPatch(x,y,w,h){
  const c=document.createElement('canvas'); c.width=w; c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  if(irisFix) ctx.drawImage(irisFix.c,irisFix.x-x,irisFix.y-y);
  return {x,y,c,ctx};
}
function growIrisFix(x,y,w,h){
  const left=Math.min(x,irisFix?.x??x), top=Math.min(y,irisFix?.y??y);
  const right=Math.max(x+w,irisFix ? irisFix.x+irisFix.c.width : 0);
  const bottom=Math.max(y+h,irisFix ? irisFix.y+irisFix.c.height : 0);
  if(!irisFix || left!==irisFix.x || top!==irisFix.y || right-left!==irisFix.c.width || bottom-top!==irisFix.c.height)
    irisFix=irisPatch(left,top,right-left,bottom-top);
}
function commitIrisStroke(x,y,w,h,mode){
  growIrisFix(x,y,w,h);
  const {x:left,y:top,ctx:g}=irisFix, before=g.getImageData(x-left,y-top,w,h);
  const next=g.createImageData(w,h), coverage=sctx.getImageData(x,y,w,h).data;
  for(let i=0;i<coverage.length;i+=4){
    const v=coverage[i], keep=(255-v)/255;
    next.data[i]=before.data[i]*keep+(mode==='add'?v:0);
    next.data[i+1]=before.data[i+1]*keep+(mode==='sub'?v:0);
    next.data[i+3]=255;
  }
  g.putImageData(next,x-left,y-top);
  paintIris();
  return before;
}
function applyIrisFix(g){
  const {x,y,c,ctx}=irisFix;
  const weights=ctx.getImageData(0,0,c.width,c.height).data;
  const im=g.getImageData(x,y,c.width,c.height), p=im.data;
  for(let i=0;i<p.length;i+=4){
    const add=weights[i], sub=weights[i+1];
    if(!add && !sub) continue;
    p[i]=p[i+1]=p[i+2]=255;
    p[i+3]=add+p[i+3]*(255-add-sub)/255;
  }
  g.putImageData(im,x,y);
}
function paintIris(){
  const g=layers.iris.ctx;
  g.clearRect(0,0,W,H);
  for(const S of ['R','L']){
    const D=irisData[S], G=irisGeom[S]; if(!D) continue;
    const d=eyeDist(D,G.c,G.rx,G.ry), n=d.length, iris=[], scl=[];
    const hasP=G.prx>=1 && G.pry>=1, dp=hasP ? eyeDist(D,G.pc,G.prx,G.pry) : null;
    for(let i=0;i<n;i++){ if(D.lid[i]<0.5) continue; if(d[i]>0.45&&d[i]<0.8&&!(dp&&dp[i]<1.2)) iris.push(D.L[i]); else if(d[i]>1.15&&d[i]<2) scl.push(D.L[i]); }
    const li=quant(iris,0.5), ls=quant(scl,0.75), useScl=ls-li>15, lo=li+0.45*(ls-li), hi=li+0.8*(ls-li);
    const e=Math.max(1,0.1*Math.min(G.rx,G.ry))/Math.min(G.rx,G.ry);
    const ep=hasP ? Math.max(0.7,0.12*Math.min(G.prx,G.pry))/Math.min(G.prx,G.pry) : 0;
    const im=g.createImageData(D.w,D.h), o=im.data;
    for(let i=0;i<n;i++){
      const di=d[i]; if(di>1+e) continue;
      let m=D.lid[i]*(1-ssf(1-e,1+0.5*e,di));
      if(useScl && di>0.82) m*=1-ssf(lo,hi,D.L[i])*ssf(0.82,0.95,di);
      // Protect even dim catchlights relative to this eye's median brightness.
      if(Number.isFinite(li)){
        const delta=Math.max(14,Math.min(50,0.45*li));
        m*=1-ssf(li+delta,li+2.3*delta,D.L[i]);
      }
      m*=1-0.42*ssf(0.78,1,di);
      if(hasP) m*=ssf(1-ep,1+ep,dp[i]);
      o[4*i]=o[4*i+1]=o[4*i+2]=255; o[4*i+3]=Math.round(m*255);
    }
    const t=document.createElement('canvas'); t.width=D.w; t.height=D.h; t.getContext('2d').putImageData(im,0,0);
    g.drawImage(t,D.x0,D.y0);   // drawImage, not putImageData: the two eye regions may overlap
  }
  if(irisFix) applyIrisFix(g);
  // Only the two eye regions and the correction patch can contain nonzero alpha.
  if(layers.iris.A) readIrisAlpha();
  irisTexDirty=colorDirty=true;
}
function readIrisAlpha(){
  for(const eye of Object.values(irisData)){
    if(eye) readAlpha(layers.iris,eye.x0,eye.y0,eye.w,eye.h);
  }
  if(irisFix) readAlpha(layers.iris,irisFix.x,irisFix.y,irisFix.c.width,irisFix.c.height);
}
function buildIris(){
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  makeLayer('iris',c).modified=!!irisFix;
  irisAng=Math.atan2(face[473][1]-face[468][1],face[473][0]-face[468][0]);
  irisData={}; irisGeom={};
  for(const [S,E] of Object.entries(EYE)){
    const c0=face[E.iris];
    let r0=0; for(let i=1;i<=4;i++) r0+=Math.hypot(face[E.iris+i][0]-c0[0],face[E.iris+i][1]-c0[1]); r0/=4;
    const {c,r}=measureIris(c0,r0,irisAng);
    const D=readEye(E,c,r); irisData[S]=D;
    const pr=D ? autoPupil(D,{c,rx:r,ry:r},eyeDist(D,c,r,r)) : 0;
    const G={c,rx:r,ry:r,pc:[...c],prx:pr*r,pry:pr*r};
    irisGeom[S]={...G,auto:{...G,c:[...c],pc:[...c]}};
  }
  paintIris();
}
function resetIrisGeom(S){
  for(const k of S?[S]:['R','L']){ const a=irisGeom[k].auto; Object.assign(irisGeom[k],{c:[...a.c],rx:a.rx,ry:a.ry,pc:[...a.pc],prx:a.prx,pry:a.pry}); }
  paintIris();
}

/* handles: drawn and grabbed on the liquified image, so map with the same warp */
function warpFns(){
  const w=warpOn&&face ? warpPrims() : null;
  const free=warpOn && (fieldBox || fTab==='free');
  if(!free && !w?.n) return {fwd:p=>p, inv:p=>p};
  const disp=q=>{ let [dx,dy]=free && field?fieldAt(q):[0,0];
    const weights=w?.guard && guardWeights(w.guard,q), stretch=[[0,0],[0,0]];
    for(let i=0;i<(w?.n||0);i++){ const ex=q[0]-w.C[4*i], ey=q[1]-w.C[4*i+1], t=(ex*ex+ey*ey)*w.C[4*i+2];
      if(t<1){ const g=w.C[4*i+3], f=(1-t)*(1-t)*(weights?weights[g>5?1:g]:1), mx=f*(w.A[4*i]*ex+w.A[4*i+1]*ey+w.T[2*i]), my=f*(w.A[4*i+2]*ex+w.A[4*i+3]*ey+w.T[2*i+1]);
        if(Math.abs(g)>5){ const m=stretch[Math.abs(g)-6]; m[0]+=mx; m[1]+=my; } else{ dx+=mx; dy+=my; } } }
    if(w?.n) stretch.forEach((m,i)=>{
      const [cx,cy,inv,scale]=w.round.subarray(4*i,4*i+4), ex=q[0]-cx, ey=q[1]-cy, t=ssf(1,+ROUND_END,Math.hypot(ex,ey)*inv);
      dx+=m[0]*t+(1-t)*(w.roundMove[4*i]+scale*ex); dy+=m[1]*t+(1-t)*(w.roundMove[4*i+1]+scale*ey);
    });
    return [dx,dy]; };
  return { fwd:p=>{ const d=disp(p); return [p[0]+d[0],p[1]+d[1]]; },
           inv:p=>{ let q=p; for(let k=0;k<8;k++){ const d=disp(q); q=free?[.2*q[0]+.8*(p[0]-d[0]),.2*q[1]+.8*(p[1]-d[1])]:[p[0]-d[0],p[1]-d[1]]; } return q; } };
}
/* Iris: blue handles on its rim set width/height, dragging inside the ring moves it (and the pupil).
   Pupil: white handles on its rim, dragging inside it moves only the pupil. */
function irisHandles(){  // [{S,kind,p}] in original image coordinates
  const out=[], cs=Math.cos(irisAng), sn=Math.sin(irisAng), U=[cs,sn], V=[-sn,cs];
  for(const S of ['R','L']){
    const G=irisGeom[S], at=(c,a,b)=>[c[0]+U[0]*a+V[0]*b, c[1]+U[1]*a+V[1]*b];
    for(const sg of [1,-1]) out.push({S,kind:'u',p:at(G.c,sg*G.rx,0)},{S,kind:'v',p:at(G.c,0,sg*G.ry)});
    for(const sg of [1,-1]) out.push({S,kind:'pu',p:at(G.pc,sg*G.prx,0)},{S,kind:'pv',p:at(G.pc,0,sg*G.pry)});
  }
  return out;
}
function ellD(p,c,rx,ry){ const cs=Math.cos(irisAng), sn=Math.sin(irisAng), x=p[0]-c[0], y=p[1]-c[1];
  return Math.hypot((x*cs+y*sn)/Math.max(rx,1e-3),(-x*sn+y*cs)/Math.max(ry,1e-3)); }
let irisHandlesOn=true, irisShow=false;
function showIrisEdit(){ return view==='face' && fTab==='iris' && irisHandlesOn && irisGeom && !busy && !showOrig; }
function toggleIrisHandles(){ irisHandlesOn=!irisHandlesOn; const b=$('fHandles'); if(b) b.classList.toggle('on',irisHandlesOn); cv.style.cursor=''; colorDirty=true; draw(); }
function drawIrisEdit(){
  const {fwd}=warpFns(), cs=Math.cos(irisAng), sn=Math.sin(irisAng), sc=p=>{ const q=fwd(p); return [ox+q[0]*s, oy+q[1]*s]; };
  ctx.save();
  for(const S of ['R','L']){
    const G=irisGeom[S];
    for(const [c,rx,ry,dash] of [[G.c,G.rx,G.ry,[]],[G.pc,G.prx,G.pry,[4,3]]]){
      if(rx<1||ry<1) continue;
      ctx.beginPath();
      for(let a=0;a<=64;a++){ const t=a/64*2*Math.PI, x=Math.cos(t)*rx, y=Math.sin(t)*ry;
        const p=sc([c[0]+x*cs-y*sn, c[1]+x*sn+y*cs]); a?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]); }
      ctx.setLineDash(dash); ctx.lineWidth=3; ctx.strokeStyle='#000a'; ctx.stroke(); ctx.lineWidth=1.3; ctx.strokeStyle='#fff'; ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  for(const h of irisHandles()){
    const [x,y]=sc(h.p), pupil=h.kind[0]==='p'; ctx.beginPath();
    if(pupil) ctx.rect(x-3.5,y-3.5,7,7); else ctx.arc(x,y,4,0,7);
    ctx.fillStyle=pupil?'#fff':'#8ab4f8'; ctx.fill(); ctx.lineWidth=1.5; ctx.strokeStyle='#000'; ctx.stroke();
  }
  ctx.restore();
}
function hitIris(px,py){  // rim handles first, then inside the pupil, then inside the iris
  if(!showIrisEdit()) return null;
  const {fwd,inv}=warpFns(); let best=null, bd=10;
  for(const h of irisHandles()){ const q=fwd(h.p), d=Math.hypot(ox+q[0]*s-px, oy+q[1]*s-py); if(d<bd){ bd=d; best=h; } }
  if(best) return best;
  const m=inv([(px-ox)/s,(py-oy)/s]);
  for(const S of ['R','L']){ const G=irisGeom[S]; if(G.prx*s>=3 && G.pry*s>=3 && ellD(m,G.pc,G.prx,G.pry)<1) return {S,kind:'pmove'}; }
  for(const S of ['R','L']){ const G=irisGeom[S]; if(ellD(m,G.c,G.rx,G.ry)<1) return {S,kind:'move'}; }
  return null;
}
let irisDrag=null, lastCentre=null;
function dragIris(px,py,shift){
  const {inv}=warpFns(), m=inv([(px-ox)/s,(py-oy)/s]), G=irisGeom[irisDrag.S], k=irisDrag.kind;
  const cs=Math.cos(irisAng), sn=Math.sin(irisAng);
  const proj=c=>{ const dx=m[0]-c[0], dy=m[1]-c[1]; return [Math.abs(dx*cs+dy*sn), Math.abs(-dx*sn+dy*cs)]; };
  const dx=m[0]-irisDrag.m0[0], dy=m[1]-irisDrag.m0[1];
  if(k==='move'){ G.c=[irisDrag.c0[0]+dx,irisDrag.c0[1]+dy]; G.pc=[irisDrag.pc0[0]+dx,irisDrag.pc0[1]+dy]; }
  else if(k==='pmove') G.pc=[irisDrag.pc0[0]+dx,irisDrag.pc0[1]+dy];
  else if(k==='u'){ const r=Math.max(2,proj(G.c)[0]); if(shift) G.ry*=r/G.rx; G.rx=r; }
  else if(k==='v'){ const r=Math.max(2,proj(G.c)[1]); if(shift) G.rx*=r/G.ry; G.ry=r; }
  else if(k==='pu'){ const r=proj(G.pc)[0]; if(shift&&G.prx>0) G.pry*=r/G.prx; G.prx=r; }
  else if(k==='pv'){ const r=proj(G.pc)[1]; if(shift&&G.pry>0) G.prx*=r/G.pry; G.pry=r; }
  touch(); paintIris(); draw();
}
async function modelRequest(url,options){
  let r;
  try{ r=await fetch(url,options); }
  catch{ throw new Error('Cannot reach HairMask. Restart HairMask.bat.'); }
  if(!r.ok){
    const message=await r.text();
    throw new Error(!message || (r.status>=500 && message.trimStart().startsWith('<'))?'Processing failed. Check the HairMask console.':message);
  }
  return r;
}
async function runFace(){
  const f=file; face=null; delete layers.iris; irisGeom=null; irisData=null; faceErr=''; irisTexDirty=colorDirty=true; buildFacePanel();
  try{
    const r=await modelRequest('/face',{method:'POST',body:f});
    if(f!==file) return;
    const j=await r.json();
    if(f!==file) return;
    if(j.w!==W || j.h!==H) throw new Error('Face landmarks do not match the image.');
    face=j.points; buildIris(); buildMouth(); bandsDirty=colorDirty=true;
  }catch(e){ if(f===file) faceErr=e.message||'Error'; }
  if(f===file){ buildFacePanel(); buildSkin(); if((inMakeup()||view==='face'||(view==='color'&&cTab==='mouth'))&&faceErr) setErr(faceErr); if(view==='face'&&face) fitFace(); draw(); updButtons(); }
}
function sideKeys(k){ return !SIDED.has(k) ? [k] : fSide==='both' ? [k+'L',k+'R'] : [k+(fSide==='left'?'R':'L')]; }
const freeTools={
  push:['Push (P)','M3 12h18m-7-7 7 7-7 7'],
  inflate:['Bloat (G)','M4 10V4h6M4 4l6 6m10 4v6h-6m6 0-6-6M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6'],
  deflate:['Pucker (S)','M4 4l6 6m-6 0h6V4m10 16-6-6m6 0h-6v6M20 4l-6 6m6 0h-6V4M4 20l6-6m-6 0h6v6'],
  restore:['Restore (U)','M3 8q3-6 6 0t6 0 6 0M3 17h18']
};
function selectFree(tool){
  if(stroke) endStroke();
  freeTool=tool; fTab='free'; buildFacePanel(); colorDirty=true; draw();
}
function toggleProtection(){
  if(stroke || irisDrag || fTab==='free') return;
  const before=editState();
  fv.protect=!fv.protect;
  recordEdit(before); buildFacePanel(); colorDirty=true; draw();
}
function toggleRoundIris(){
  if(stroke || irisDrag) return;
  const before=editState();
  fv.roundIris=!fv.roundIris;
  recordEdit(before); buildFacePanel(); colorDirty=true; draw();
}
function buildFacePanel(){
  const p=$('fpanel'), g=FACE_DEF[fTab];
  let h='<div class="frow"><span class="seg">'+Object.entries(FACE_DEF).map(([k,t])=>`<button data-tab="${k}" class="${k===fTab?'sel':''}">${t.label}</button>`).join('')+
    '</span><span style="display:flex;gap:3px">'+
    (fTab==='free'?'':`<button class="ic${fv.protect?' on':''}" id="fProtect" title="Protect nearby features (D)"><svg viewBox="0 0 24 24"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M8 12l3 3 5-6"/></svg></button>`)+
    `<button class="ic" id="fRand" title="Random face (R) · Shift to vary current face"${face?'':' disabled'}><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="3"/></svg></button>`+
    '<button class="ic" id="fReset" title="Reset all"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H8"/><path d="M8 1v6h6" transform="translate(-2 0)"/></svg></button></span></div>';
  if(fTab==='free') h+='<div style="display:flex;gap:6px">'+Object.entries(freeTools).map(([k,[title,path]])=>
    `<button class="ic${freeTool===k?' on':''}" data-free="${k}" title="${title}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></button>`).join('')+'</div>';
  if(fTab==='iris') h+=`<div class="frow"><button class="ic${irisHandlesOn?' on':''}" id="fHandles" title="Iris handles / brush (H)"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>`;
  if(g.ctl.some(([k])=>SIDED.has(k))) h+='<div class="frow"><span class="seg">'+[['both','Both'],['left','Left'],['right','Right']].map(([k,t])=>`<button data-side="${k}" class="${k===fSide?'sel':''}">${t}</button>`).join('')+`</span>${fTab==='eyes'?`<button class="ic${fv.roundIris?' on':''}" id="fRound" title="Keep irises round" aria-pressed="${fv.roundIris}"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="4.5"/></svg></button>`:''}</div>`;
  for(const [k,t,lo,hi] of g.ctl){
    h+=`<label class="fctl" title="Double-click to reset">${t}<input type="range" data-k="${k}" min="${lo??-100}" max="${hi??100}"${k==='irisHue'?' id="ihue"':''}><span class="val"></span></label>`;
  }
  if(faceErr) h+='<div class="ferr"></div>';
  else if(!face) h+='<div class="ferr"><span class="mini"></span></div>';
  p.innerHTML=h;
  if(faceErr) p.querySelector('.ferr').textContent=faceErr;
  $('fProtect')?.setAttribute('aria-pressed',String(fv.protect));
  p.querySelectorAll('[data-free]').forEach(b=>b.onclick=()=>selectFree(b.dataset.free));
  p.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{ fTab=b.dataset.tab; buildFacePanel(); colorDirty=true; draw(); });
  p.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{ fSide=b.dataset.side; buildFacePanel(); });
  if($('fHandles')) $('fHandles').onclick=toggleIrisHandles;
  if($('fProtect')) $('fProtect').onclick=toggleProtection;
  if($('fRound')) $('fRound').onclick=toggleRoundIris;
  $('fRand').onclick=e=>{ randomFace(e.shiftKey); $('fRand')?.blur(); };
  $('fReset').title=fTab==='free'?'Reset liquify':'Reset face and iris adjustments';
  $('fReset').onclick=()=>{
    if(fTab==='free'){
      if(!fieldBox) return;
      pushUndo({kind:'free',box:fieldBox,patches:[fieldPatch(fieldBox)]});
      initField(); colorDirty=true; touch(); draw(); return;
    }
    const before=editState(); resetFace(); if(irisGeom) resetIrisGeom(); recordEdit(before); buildFacePanel(); colorDirty=true; draw(); };
  p.querySelectorAll('input[data-k]').forEach(el=>{
    const k=el.dataset.k, sv=el.nextElementSibling, unit=k==='irisHue'?'°':k==='irisAmt'?'%':'';
    el.value=fv[sideKeys(k)[0]];
    sv.textContent=el.value+unit;
    bindSlider(el,v=>{ for(const key of sideKeys(k)) fv[key]=v; sv.textContent=v+unit; colorDirty=true; draw(); if(k==='irisHue') tintHue(); },k==='irisHue'?defaultIrisHue:0);
  });
  syncFreeControls(); tintHue();
}
function syncFreeControls(){
  const free=view==='face' && fTab==='free';
  $('penOpacity').title=free?'Pressure controls strength':'Pressure controls opacity';
  $('mAdd').disabled=$('mSub').disabled=free;
}
function tintHue(){ const e=$('ihue'); if(!e) return; const [r,g,b]=hsv(fv.irisHue,0.9).map(c=>Math.round(c*255)); e.style.setProperty('--c',`rgb(${r},${g},${b})`); }

/* Mouth texture cropped to the lips. R = lip coverage, G = teeth, B = local highlights. */
const LIPS=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];
const INNER_LIPS=[78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191];
const MOUTH_DEF=[['hue','Hue',0,359],['amount','Intensity',0,100],['gloss','Gloss',0,100],['teeth','Teeth',0,100]];
const emptyMouth=()=>({hue:0,amount:0,gloss:0,teeth:0});
let mouth=emptyMouth(), mouthBox=null;
function buildMouth(){
  if(!face || !gl || colorErr) return;
  const distance=(i,j)=>Math.hypot(face[i][0]-face[j][0],face[i][1]-face[j][1]);
  const iod=distance(473,468), feather=Math.max(0.6,iod*0.009), pad=Math.ceil(4*feather);
  const xs=LIPS.map(i=>face[i][0]), ys=LIPS.map(i=>face[i][1]);
  const x=Math.max(0,Math.floor(Math.min(...xs))-pad), y=Math.max(0,Math.floor(Math.min(...ys))-pad);
  const w=Math.min(W,Math.ceil(Math.max(...xs))+pad)-x, h=Math.min(H,Math.ceil(Math.max(...ys))+pad)-y;
  if(w<=0 || h<=0) return;
  const canvas=()=>{
    const c=document.createElement('canvas'); c.width=w; c.height=h;
    return c.getContext('2d',{willReadFrequently:true});
  };
  const g=canvas(), mean=canvas();
  g.drawImage(img,-x,-y);
  const out=g.getImageData(0,0,w,h), pixels=out.data;
  const path=ring=>{
    const p=new Path2D();
    for(const i of ring) p.lineTo(face[i][0]-x,face[i][1]-y);
    p.closePath(); return p;
  };
  const inner=path(INNER_LIPS), lips=path(LIPS);
  lips.addPath(inner);
  g.fillStyle='black'; g.fillRect(0,0,w,h);
  g.filter=`blur(${feather}px)`;
  g.fillStyle='red'; g.fill(lips,'evenodd');
  if(distance(13,14)>Math.max(1,0.018*iod)){
    g.globalCompositeOperation='lighter'; g.fillStyle='lime'; g.fill(inner);
  }
  const mask=g.getImageData(0,0,w,h), m=mask.data;
  const light=new Float32Array(w*h);
  const ramp=(v,lo,hi)=>Math.max(0,Math.min(1,(v-lo)/(hi-lo)));
  for(let i=0;i<pixels.length;i+=4){
    const [l,a,b]=lab(pixels[i],pixels[i+1],pixels[i+2]);
    light[i/4]=l;
    pixels[i]=m[i];
    pixels[i+1]=m[i+1]*ramp(l,0.55,0.77)*(1-ramp(Math.hypot(a,b),0.045,0.115));
    m[i]=m[i+1]=m[i+2]=255*l; m[i+3]=pixels[i];
  }
  // Blur with lip coverage as alpha so skin and the dark mouth do not create false highlights.
  g.putImageData(mask,0,0);
  mean.filter=`blur(${Math.max(1,0.035*iod)}px)`; mean.drawImage(g.canvas,0,0);
  const local=mean.getImageData(0,0,w,h).data;
  for(let i=0;i<pixels.length;i+=4){
    pixels[i+2]=pixels[i]*ramp(light[i/4]-local[i]/255,0.015,0.18);
    pixels[i+3]=255;
  }
  upload(5,texMouth,out);
  mouthBox=[x/W,y/H,w/W,h/H]; colorDirty=true;
}

/* ---------- skin ----------
   Mask from /skin (Selfie Multiclass body + face skin); eyes, brows and lips cut out with the
   face landmarks; hair taken out in the shader with the edited hair mask. */
let skinBm=null, skinErr='', skinMean=[0.03,0.03], skinShow=false, cTab='hair';
const SKIN_DEF=[['lum','Brightness'],['temp','Temperature'],['tint','Tint'],['sat','Saturation'],['red','Redness'],['unif','Even tone',0,100],['tan','Tan'],
  ['smooth','Smooth',0,100],['detail','Detail'],['circles','Dark circles']];
// Immutable point lists are shared by undo snapshots. Cache only the occupied patch.
let texMoles, cachedMoles, moleBox, moleTool=false, savedBrushSize, savedBrushMode;
function toggleMoles(){
  moleTool=!moleTool;
  if(moleTool){
    savedBrushSize=size; savedBrushMode=mode; setMode('add');
    const d=face?Math.hypot(face[468][0]-face[473][0],face[468][1]-face[473][1]):W/5;
    setSize(Math.max(3,0.045*d));
  }else{ setSize(savedBrushSize); setMode(savedBrushMode); }
  $('moleTool').classList.toggle('on',moleTool);
  $('moleTool').setAttribute('aria-pressed',moleTool);
}
function placeMole(x,y,remove){
  const before=editState();
  if(remove){
    let best=-1, nearest=Infinity;
    sk.moles.forEach(([cx,cy,r],i)=>{
      const d=Math.hypot(x-cx,y-cy);
      if(d<nearest && d<=r+4/s){ best=i; nearest=d; }
    });
    if(best<0) return;
    sk.moles=sk.moles.filter((_,i)=>i!==best);
  }else{
    if(x<0||y<0||x>=W||y>=H||!layers.skin.ctx.getImageData(x,y,1,1).data[3] ||
       layers.hair?.ctx.getImageData(x,y,1,1).data[3]===255) return;
    sk.moles=[...sk.moles,[x,y,size/2]];
  }
  recordEdit(before); colorDirty=true; draw();
}
function bindMoles(){
  const points=sk.moles;
  if(points!==cachedMoles){
    cachedMoles=points;
    moleBox=[0,0,0,0];
    if(points.length){
      let left=W,top=H,right=0,bottom=0;
      for(const [x,y,r] of points){
        left=Math.min(left,Math.floor(x-r)); top=Math.min(top,Math.floor(y-r));
        right=Math.max(right,Math.ceil(x+r)); bottom=Math.max(bottom,Math.ceil(y+r));
      }
      left=Math.max(0,left); top=Math.max(0,top);
      right=Math.min(W,right); bottom=Math.min(H,bottom);
      const c=document.createElement('canvas');
      c.width=right-left; c.height=bottom-top;
      const g=c.getContext('2d');
      for(const [x,y,r] of points){
        g.setTransform(r,0,0,r*0.91,x-left,y-top);
        const gradient=g.createRadialGradient(-0.09,0.06,0,0,0,1);
        gradient.addColorStop(0,'#000'); gradient.addColorStop(0.55,'#000d');
        gradient.addColorStop(1,'#0000'); g.fillStyle=gradient; g.fillRect(-1,-1,2,2);
      }
      upload(6,texMoles,c);
      moleBox=[left/W,top/H,c.width/W,c.height/H];
    }else upload(6,texMoles,null);
  }
  // Unit 6 is available between the blur and warp passes.
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,texMoles);
  gl.uniform1i(pColor.uMoles,6); gl.uniform4fv(pColor.uMoleBox,moleBox);
}
let sk={}; function resetSkin(){ sk.moles=[]; for(const [k] of SKIN_DEF) sk[k]=0; } resetSkin();
async function runSkin(){
  const f=file; skinBm=null; delete layers.skin; skinErr=''; skinTexDirty=colorDirty=true;
  try{
    const r=await modelRequest('/skin',{method:'POST',body:f});
    if(f!==file) return;
    const bm=await createImageBitmap(await r.blob());
    if(f!==file) return;
    if(bm.width!==W || bm.height!==H) throw new Error('The skin mask does not match the image.');
    skinBm=bm; buildSkin();
  }catch(e){ if(f===file){ skinErr=e.message||'Error'; if(inMakeup()||(view==='color'&&cTab==='skin')) setErr(skinErr); } }
}
function buildSkin(){
  if(!skinBm || (!face && !faceErr)) return;
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(skinBm,0,0);
  const d=g.getImageData(0,0,W,H), p=d.data;
  for(let i=0;i<p.length;i+=4){ p[i+3]=p[i]; p[i]=p[i+1]=p[i+2]=255; }
  g.putImageData(d,0,0);
  if(face){   // eyes, brows, lips are not skin
    const iod=Math.hypot(face[473][0]-face[468][0],face[473][1]-face[468][1]);
    const polys=[EYE.R.ring,EYE.L.ring,...BROWS,LIPS];
    g.save(); g.globalCompositeOperation='destination-out'; g.filter=`blur(${Math.max(1,0.025*iod)}px)`;
    g.fillStyle=g.strokeStyle='#000'; g.lineJoin='round'; g.lineWidth=Math.max(2,0.05*iod);
    for(const P of polys){ g.beginPath(); P.forEach((i,j)=>j?g.lineTo(face[i][0],face[i][1]):g.moveTo(face[i][0],face[i][1])); g.closePath(); g.fill(); g.stroke(); }
    g.restore();
  }
  makeLayer('skin',c); skinBm=null; skinStats(); skinTexDirty=colorDirty=true; draw();
}
function lab(r,g,b){  // sRGB 0..255 -> Oklab
  const L=v=>{ v/=255; return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4); };
  r=L(r); g=L(g); b=L(b);
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b), m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b), s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
  return [0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s];
}
function skinStats(){  // mean skin colour (Oklab a, b), hair left out, on a 512 px copy
  if(!layers.skin || !img) return;
  const k=Math.min(1,512/Math.max(W,H)), w=Math.max(1,Math.round(W*k)), h=Math.max(1,Math.round(H*k));
  const t=document.createElement('canvas'); t.width=w; t.height=h; const g=t.getContext('2d',{willReadFrequently:true});
  g.drawImage(img,0,0,w,h); const pi=g.getImageData(0,0,w,h).data;
  g.clearRect(0,0,w,h); g.drawImage(layers.skin.c,0,0,w,h); const ps=g.getImageData(0,0,w,h).data;
  let ph=null; if(layers.hair){ g.clearRect(0,0,w,h); g.drawImage(layers.hair.c,0,0,w,h); ph=g.getImageData(0,0,w,h).data; }
  let sa=0, sb=0, sw=0, red=0, green=0, blue=0;
  for(let i=0;i<w*h;i++){
    const wt=ps[4*i+3]/255*(ph?1-ph[4*i+3]/255:1); if(wt<0.5) continue;
    const o=lab(pi[4*i],pi[4*i+1],pi[4*i+2]); if(o[0]<0.25||o[0]>0.95) continue;   // skip deep shadows and highlights
    sa+=o[1]*wt; sb+=o[2]*wt; sw+=wt;
    red+=pi[4*i]*wt; green+=pi[4*i+1]*wt; blue+=pi[4*i+2]*wt;
  }
  colorDirty=true;
  if(sw<=50) return;
  skinMean=[sa/sw, sb/sw];
  return '#'+[red,green,blue].map(sum=>Math.round(sum/sw).toString(16).padStart(2,'0')).join('');
}
function skinActive(){ return skinShow || SKIN_DEF.some(([k])=>sk[k]); }
function skinUniforms(exporting){
  bindMoles();
  const x=k=>sk[k]/100, t=x('tan');
  gl.uniform1i(pColor.uBands,bandsSize?7:0);
  gl.uniform3f(pColor.uRetouch,0.88*x('smooth'),0.65*x('detail'),face?x('circles'):0);
  if(face && sk.circles){
    gl.uniform2f(pColor.uPhotoSize,W,H);
    for(const [eye,loc] of [[EYE.R,pColor.uRightEye],[EYE.L,pColor.uLeftEye]]){
      const a=face[eye.ring[0]], b=face[eye.ring[8]], dx=b[0]-a[0], dy=b[1]-a[1];
      const width2=Math.max(1,dx*dx+dy*dy);
      gl.uniform4f(loc,face[eye.lo][0],face[eye.lo][1],dx/width2,dy/width2);
    }
  }
  gl.uniform1f(pColor.uSkOn, layers.skin && skinActive() ? 1 : 0);
  const showSkin=layers.skin && skinShow && view==='color' && cTab==='skin';
  const showIris=layers.iris && irisShow && view==='face' && fTab==='iris' && !irisHandlesOn;
  gl.uniform1f(pColor.uShow, exporting ? 0 : showIris ? 2 : showSkin ? 1 : 0);
  gl.uniform1f(pColor.uSkL, Math.exp(-0.35*x('lum')+0.3*t));
  gl.uniform1f(pColor.uSkC, (1+0.45*x('sat'))*(1+0.15*t));
  gl.uniform1f(pColor.uSkR, 0.85*x('red'));
  gl.uniform1f(pColor.uSkU, 0.8*x('unif'));
  gl.uniform2f(pColor.uSkAB, 0.014*x('tint')+0.003*x('temp')+0.006*t, 0.017*x('temp')+0.014*t);
  gl.uniform2f(pColor.uSkMean, skinMean[0], skinMean[1]);
}
function toggleSkinShow(){ skinShow=!skinShow; $('skinShow').classList.toggle('on',skinShow); colorDirty=true; draw(); }
function setCTab(t){
  if(moleTool && t!=='skin') toggleMoles();
  cTab=t; document.querySelectorAll('[data-ctab]').forEach(b=>b.classList.toggle('sel',b.dataset.ctab===t));
  $('twoTone').classList.toggle('hide',t!=='hair');
  $('chair').classList.toggle('hide',t!=='hair'); $('cskin').classList.toggle('hide',t!=='skin'); $('skinShow').classList.toggle('hide',t!=='skin');
  $('cmakeup').classList.toggle('hide',t!=='makeup');
  warpOn=view==='face'||inMakeup();
  $('cmouth').classList.toggle('hide',t!=='mouth'); setCursor();
  setErr(t==='skin'?skinErr:t==='mouth'?faceErr:t==='makeup'?faceErr||skinErr:''); colorDirty=true; draw();
}
function buildColorPanels(){
  buildColorPanel('cskin',SKIN_DEF,sk,'skReset',resetSkin);
  $('skReset').insertAdjacentHTML('beforebegin',`<button class="ic${moleTool?' on':''}" id="moleTool" aria-pressed="${moleTool}" title="Beauty marks (click to add, right-click to remove)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="14" cy="10" r="2.5" fill="currentColor"/></svg></button>`);
  $('moleTool').onclick=toggleMoles;
  buildColorPanel('cmouth',MOUTH_DEF,mouth,'mouthReset',()=>Object.assign(mouth,emptyMouth()));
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
    bindSlider(el,n=>{ values[k]=n; update(); colorDirty=true; draw(); });
  });
  $(resetId).onclick=()=>{ const before=editState(); reset(); recordEdit(before); buildColorPanels(); colorDirty=true; draw(); };
}
document.querySelectorAll('[data-ctab]').forEach(b=>b.onclick=()=>setCTab(b.dataset.ctab));
$('skinShow').onclick=toggleSkinShow;

/* ---------- brush ----------
   Dabs go into a grayscale stroke buffer with 'lighten' (max), not on top of each other:
   stacked semi-transparent dabs would add up to a hard edge whatever the hardness. */
function penToggle(id){
  const button=$(id), key='hairmask.'+id;
  let enabled=true;
  try{ enabled=localStorage.getItem(key)!=='0'; }catch{}
  function sync(){
    button.classList.toggle('on',enabled);
    button.setAttribute('aria-pressed',String(enabled));
  }
  sync();
  button.onclick=()=>{
    enabled=!enabled; sync();
    try{ localStorage.setItem(key,enabled?'1':'0'); }catch{}
    draw();
  };
  return ()=>enabled;
}
const penSize=penToggle('penSize'), penOpacity=penToggle('penOpacity');
document.addEventListener('pointerdown',function detectPen(e){
  if(e.pointerType!=='pen') return;
  $('bar').classList.add('hasPen');
  document.removeEventListener('pointerdown',detectPen,true);
},true);
const pressure=e=>e.pointerType==='pen'?e.pressure**1.5:1;
const brushScale=p=>penSize()?0.1+0.9*p:1;
let stamp=null, stampKey='';
const shade=document.createElement('canvas').getContext('2d',{alpha:false});
function getStamp(){
  const key=size+'|'+hard;
  if(key===stampKey) return stamp;
  const d=Math.ceil(size)+2, c=document.createElement('canvas'); c.width=c.height=d;
  const g=c.getContext('2d'), r=size/2, cx=d/2;
  g.fillStyle='#000'; g.fillRect(0,0,d,d);
  if(hard>=100 || r<1.5){ g.fillStyle='#fff'; g.beginPath(); g.arc(cx,cx,r,0,7); g.fill(); }
  else{
    const h=hard/100, gr=g.createRadialGradient(cx,cx,0,cx,cx,r), v=a=>{const n=Math.round(255*a); return `rgb(${n},${n},${n})`;};
    gr.addColorStop(0,'#fff');
    if(h>0) gr.addColorStop(h,'#fff');
    for(let i=1;i<=8;i++){ const t=i/8; gr.addColorStop(h+(1-h)*t,v(1-t*t*(3-2*t))); }
    g.fillStyle=gr; g.fillRect(0,0,d,d);
  }
  stamp=c; stampKey=key; return c;
}
function grow(b,x0,y0,x1,y1){ b.x0=Math.min(b.x0,x0); b.y0=Math.min(b.y0,y0); b.x1=Math.max(b.x1,x1); b.y1=Math.max(b.y1,y1); }
function dab(x,y,p){
  if(stroke.layer===freeLayer) return freeDab(stroke,x,y,p);
  const opacity=penOpacity()?Math.round(255*p):255;
  if(!opacity) return;
  const st=getStamp(), d=st.width*brushScale(p), o=d/2;
  if(opacity===255) sctx.drawImage(st,x-o,y-o,d,d);
  else{
    // Lighten needs opaque gray. Applying alpha directly would build up on repeated passes.
    const n=Math.ceil(d);
    if(shade.canvas.width<n || shade.canvas.height<n) shade.canvas.width=shade.canvas.height=st.width;
    shade.drawImage(st,0,0,n,n);
    shade.globalAlpha=1-opacity/255;
    shade.fillRect(0,0,n,n);
    shade.globalAlpha=1;
    sctx.drawImage(shade.canvas,0,0,n,n,x-o,y-o,d,d);
  }
  grow(stroke,x-o,y-o,x+o,y+o);
  if(!stroke.dirty) stroke.dirty={x0:1e9,y0:1e9,x1:-1e9,y1:-1e9};
  grow(stroke.dirty,x-o,y-o,x+o,y+o);
}
// mask = stroke-start mask combined with the stroke coverage, over the area touched since the last flush
function flush(){
  const b=stroke&&stroke.dirty; if(!b) return;
  stroke.dirty=null;
  const x0=Math.max(0,Math.floor(b.x0)), y0=Math.max(0,Math.floor(b.y0));
  const x1=Math.min(W,Math.ceil(b.x1)), y1=Math.min(H,Math.ceil(b.y1));
  if(x1<=x0 || y1<=y0) return;
  const {layer}=stroke;
  const w=x1-x0, h=y1-y0, sd=sctx.getImageData(x0,y0,w,h).data, out=layer.ctx.createImageData(w,h), o=out.data;
  const add=stroke.mode==='add';
  for(let j=0,p=0;j<h;j++){
    for(let i=0,bi=(y0+j)*W+x0;i<w;i++,bi++,p+=4){
      const sv=sd[p], bv=layer.A[bi];
      o[p]=o[p+1]=o[p+2]=255;
      o[p+3]=add ? bv+((sv*(255-bv)+127)/255|0) : ((bv*(255-sv)+127)/255|0);
    }
  }
  layer.ctx.putImageData(out,x0,y0);
  maskChanged(layer.name);
}
function readAlpha(layer,x,y,w,h){
  if(layer.name==='hair'){ layer.axis=layer.profile=layer.curveKey=null; colorDirty=true; }
  const d=layer.ctx.getImageData(x,y,w,h).data;
  for(let j=0,p=3;j<h;j++) for(let i=0,bi=(y+j)*W+x;i<w;i++,bi++,p+=4) layer.A[bi]=d[p];
}
// History keeps only the alpha of hair and skin: a quarter of the RGBA pixels.
function alphaCopy(layer,x,y,w,h){
  const d=new Uint8Array(w*h);
  for(let j=0;j<h;j++) d.set(layer.A.subarray((y+j)*W+x,(y+j)*W+x+w),j*w);
  return d;
}
function alphaImage(d,w,h){
  const im=new ImageData(w,h), o=im.data;
  for(let i=0,p=0;i<d.length;i++,p+=4){ o[p]=o[p+1]=o[p+2]=255; o[p+3]=d[i]; }
  return im;
}
function strokeTo(x,y,p){
  const st=stroke, dx=x-st.x, dy=y-st.y, dist=Math.hypot(dx,dy);
  const step=v=>Math.max(0.5,size*brushScale(v)*0.08);
  let t=-st.rem, sp=step(st.p);
  while(dist>0 && t+sp<=dist){
    t+=sp;
    const f=t/dist, v=st.p+(p-st.p)*f;
    dab(st.x+dx*f,st.y+dy*f,v);
    sp=step(v);
  }
  // A stationary pen can change pressure without travelling a full step.
  if(p!==st.p && t<dist){ dab(x,y,p); t=dist; }
  st.rem=dist-t; st.x=x; st.y=y; st.p=p;
}
function curMode(inv){ return inv ? (mode==='add'?'sub':'add') : mode; }
function toImg(e){ const r=cv.getBoundingClientRect(); const px=e.clientX-r.left, py=e.clientY-r.top; return [px,py,(px-ox)/s,(py-oy)/s]; }

cv.addEventListener('pointerdown',e=>{
  if(!img || stroke) return;
  const [px,py,ix,iy]=toImg(e);
  if(e.button===1 || spaceDown){ e.preventDefault(); zoomAnim++; pan={x:px,y:py,ox,oy}; cv.setPointerCapture(e.pointerId); cv.className='pan'; return; }
  if(e.button===0 && nearSplit(px)){ splitDrag=true; cv.setPointerCapture(e.pointerId); return; }
  const ih=e.button===0 && hitIris(px,py);
  if(ih){
    const {inv}=warpFns(), G=irisGeom[ih.S];
    irisDrag={before:editState(),S:ih.S,kind:ih.kind,m0:inv([ix,iy]),c0:[...G.c],pc0:[...G.pc],x:px,y:py,moved:false};
    cv.setPointerCapture(e.pointerId); return;
  }
  if(editingFreckles() && (e.button===0 || e.button===2)){
    placeFreckle(warpFns().inv([ix,iy]),e.button===2); return;
  }
  const layer=activeLayer();
  if(!layer || (e.button!==0 && e.button!==2)) return;
  if(moleTool && layer===layers.skin){
    placeMole(ix,iy,e.button===2||curMode(e.altKey)==='sub'); return;
  }
  if(layer===freeLayer){
    if(e.button!==0) return;
    cv.setPointerCapture(e.pointerId);
    ptr={x:px,y:py,alt:false};
    stroke={layer,tool:freeTool,applied:0,x:ix,y:iy,lastX:ix,lastY:iy,rem:0,p:pressure(e),
      pen:e.pointerType==='pen',id:e.pointerId,inv:p=>p,source:warpFns().inv,
      box:fieldBox && {...fieldBox},tiles:new Map()};
    dab(ix,iy,stroke.p); draw(); return;
  }
  if(!layer.A){
    layer.A=new Uint8Array(W*H);
    if(layer.name==='iris') readIrisAlpha(); else readAlpha(layer,0,0,W,H);
  }
  const inv=layer.name==='iris' ? warpFns().inv : p=>p;
  const [x,y]=inv([ix,iy]);
  cv.setPointerCapture(e.pointerId);
  sctx.globalCompositeOperation='source-over'; sctx.fillStyle='#000'; sctx.fillRect(0,0,W,H);
  sctx.globalCompositeOperation='lighten';
  ptr={x:px,y:py,alt:e.altKey};
  stroke={layer,inv,x,y,rem:0,p:pressure(e),pen:e.pointerType==='pen',id:e.pointerId,
    mode:curMode(e.button===2||e.altKey),x0:1e9,y0:1e9,x1:-1e9,y1:-1e9,dirty:null};
  dab(x,y,stroke.p); flush(); draw();
});
cv.addEventListener('pointermove',e=>{
  if(stroke && stroke.id!==e.pointerId) return;
  const [px,py]=toImg(e);
  ptr={x:px,y:py,alt:e.altKey};
  if(pan){ ox=pan.ox+px-pan.x; oy=pan.oy+py-pan.y; draw(); return; }
  if(splitDrag){ splitX=Math.max(0,Math.min(1,px/cssSize()[0])); draw(); return; }
  if(irisDrag){ if(Math.hypot(px-irisDrag.x,py-irisDrag.y)>3) irisDrag.moved=true; if(irisDrag.moved) dragIris(px,py,e.shiftKey); return; }
  if(view==='face'||view==='color'){
    const h=nearSplit(px)?{kind:'split'}:view==='face'?hitIris(px,py):null;
    cv.style.cursor=!h?'':h.kind==='split'?'ew-resize':(h.kind==='move'||h.kind==='pmove')?'move':'pointer';
  }
  if(stroke){
    const evs=e.getCoalescedEvents?.();
    for(const ev of (evs&&evs.length?evs:[e])){ const [,,ix,iy]=toImg(ev); strokeTo(...stroke.inv([ix,iy]),pressure(ev)); }
    flush();
  }
  draw();
});
function endStroke(e){
  if(e && stroke && stroke.id!==e.pointerId) return;
  if(pan){ pan=null; setCursor(); }
  splitDrag=false;
  if(irisDrag && !irisDrag.moved && (irisDrag.kind==='move'||irisDrag.kind==='pmove')){
    // two clicks (no drag) at the same spot inside an iris: back to the automatic iris
    const now=performance.now(), lc=lastCentre, d=irisDrag;
    lastCentre={S:d.S,t:now,x:d.x,y:d.y};
    if(lc && lc.S===d.S && now-lc.t<400 && Math.hypot(lc.x-d.x,lc.y-d.y)<6){ lastCentre=null; resetIrisGeom(d.S); touch(); draw(); }
  }else if(irisDrag) lastCentre=null;
  if(irisDrag) recordEdit(irisDrag.before);
  irisDrag=null;
  if(!stroke) return;
  flush();
  const b=stroke; stroke=null;
  if(b.layer===freeLayer){
    if(b.tool==='push' && (b.x!==b.lastX || b.y!==b.lastY)){
      freeDab(b,b.x,b.y,b.p);
    }
    if(b.changed){
      pushUndo({kind:'free',box:b.box,patches:[...b.tiles.values()]});
      touch();
    }
    draw(); return;
  }
  const x0=Math.max(0,Math.floor(b.x0)), y0=Math.max(0,Math.floor(b.y0));
  const x1=Math.min(W,Math.ceil(b.x1)), y1=Math.min(H,Math.ceil(b.y1));
  if(x1>x0 && y1>y0){
    const {layer}=b, w=x1-x0, h=y1-y0;
    let d;
    if(layer.name==='iris') d=commitIrisStroke(x0,y0,w,h,b.mode);
    else{
      d=alphaCopy(layer,x0,y0,w,h);
      readAlpha(layer,x0,y0,w,h);
      skinStats();
    }
    pushUndo({kind:'mask',layer:layer.name,x:x0,y:y0,w,h,d,modified:layer.modified});
    layer.modified=true;
    touch(layer.name==='hair');
  }
  updButtons(); draw();
}
cv.addEventListener('pointerup',endStroke);
cv.addEventListener('pointercancel',endStroke);
cv.addEventListener('pointerleave',()=>{ if(!stroke&&!pan){ ptr=null; draw(); } });
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('wheel',e=>{
  e.preventDefault(); if(!img) return;
  const d=Math.sign(e.deltaY||e.deltaX); if(!d) return;
  if(e.shiftKey) setSize(d<0?Math.max(size+1,size*1.1):Math.min(size-1,size/1.1));
  else if(e.ctrlKey) setHard(hard-d*5);
  else { const [px,py]=toImg(e); zoomAt(px,py,d<0?1.2:1/1.2); }
},{passive:false});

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
  return {kind:'state',makeup:makeupSettings(makeup),fv:{...fv},sk:{...sk},mouth:{...mouth},hair:{...roots,tips:{...tips}},iris:irisValues()};
}
function undoCost(entry){
  if(entry.kind==='free') return entry.patches.reduce((n,p)=>n+p.data.byteLength,0);
  return entry.kind==='mask' ? (entry.d.data??entry.d).byteLength : 4096;   // ImageData or alpha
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
  if(u.kind==='state'){
    fv=u.fv; sk=u.sk; mouth=u.mouth; makeup=u.makeup; syncMakeup();
    restoreHair(u.hair);
    if(u.iris && irisGeom && JSON.stringify(u.iris)!==JSON.stringify(irisValues())){
      for(const S of ['R','L']) Object.assign(irisGeom[S],u.iris[S]);
      paintIris();
    }
    buildFacePanel(); buildColorPanels(); touch(); return;
  }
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
  if(v==='face' && !wasFace){ preFaceView={s,ox,oy}; fitFace(); }      // entering: remember the view, frame the face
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
function restoreHair({tips:ends,...base}){
  roots={...defaultRoots,...base};
  tips={...defaultTips,...ends};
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
  for(const [t,s] of [[roots,''],[tips,'2']]){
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
    const t=el.closest('#tips')?tips:roots;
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
  const label=s?'Color 2':'Color';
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
    +hairControls.concat(HAIR_FINISH).map(([k,name,min=-100,max=100])=>`<label class="fctl" title="Double-click to reset">${name}${s?' 2':''}
      <input type="range" id="${k+s}" min="${min}" max="${max}"><span class="val"></span></label>`).join('');
  for(const button of $(id).querySelectorAll('button[data-mode],button[data-level]')){
    button.onclick=()=>{
      const before=editState(), t=s?tips:roots;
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
      const before=editState(), t=s?tips:roots;
      t[key]=+select.value;
      if(!t.primary) t.secondary=0;
      if(!t['amt'+s]) t['amt'+s]=100;
      select.blur(); syncHair(); recordEdit(before); draw();
    };
  }
  const picker=$('pick'+s), field=$('hex'+s);
  const apply=hex=>{ pickHair(s?tips:roots,s,hex); syncHair(); touch(); draw(); };
  bindSwatch(picker,field,apply,()=>hairHex(s?tips:roots,s));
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
buildHairControls('roots',''); buildHairControls('ends','2');
$('twoTone').onclick=()=>{
  const before=editState();
  tips.enabled=!tips.enabled; syncHair();
  recordEdit(before); draw();
};
for(const el of $('chair').querySelectorAll('input[type=range]')){
  bindSlider(el,v=>{
    const t=el.closest('#tips')?tips:roots;
    t[el.id]=v;
    if(hairControls.some(([key])=>el.id===key || el.id===key+'2')) delete t.oldLift;
    syncHair(); draw();
  },(el.closest('#tips')?defaultTips:defaultRoots)[el.id]);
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
  if(helpDialog.open || recoverDialog.open) return;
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
  else if((k==='i'||k==='o') && inMakeup() && !e.altKey && !e.repeat){
    e.preventDefault(); $(k==='i'?'presetOpen':'presetSave').click();
  }
  else if(k==='a' && inMakeup()) $('makeupShow').click();
  else if(k==='a' && view==='color' && cTab==='skin') toggleSkinShow();
  else if(k==='a' && view==='face' && fTab==='iris' && !irisHandlesOn){ irisShow=!irisShow; colorDirty=true; draw(); }
  else if(k==='h' && view==='face' && fTab==='iris') toggleIrisHandles();
  else if(view==='face' && ['p','g','s','u'].includes(k)) selectFree({p:'push',g:'inflate',s:'deflate',u:'restore'}[k]);
  else if(k==='d' && view==='face') toggleProtection();
  else if(k==='r' && view==='face') randomFace(e.shiftKey);
  else if(k==='y') toggleSplit();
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
  'image/*':['.jpg','.jpeg','.png','.webp','.avif','.bmp','.gif'],
  'application/x-hairmask':['.hairmask'],'application/x-hmlook':['.hmlook']}}];
async function pickFile(){
  if(!window.showOpenFilePicker){ $('file').click(); return; }
  try{
    const [h]=await showOpenFilePicker({types:PICK_TYPES}), f=await h.getFile();
    fileHandles.set(f,h); openAny(f);
  }catch(e){ if(e.name!=='AbortError') setErr(e.message||'Cannot open the file.'); }
}
$('file').onchange=()=>{ const f=$('file').files[0]; $('file').value=''; if(f) openAny(f); };
addEventListener('beforeunload',e=>{ if(dirty||edited){ e.preventDefault(); e.returnValue=''; } });

function confirmLoss(){ return !(dirty||edited) || confirm('Discard unsaved changes?'); }
let starting=true, pendingFile=null;
function finishStart(){
  starting=false;
  if(pendingFile){ const f=pendingFile; pendingFile=null; openAny(f); }
}
function openAny(f){
  if(starting){ pendingFile=f; return; }
  if(/\.hmlook$/i.test(f.name)) return openMakeupPreset(f);
  if(!confirmLoss()) return;
  if(/\.hairmask$/i.test(f.name)) openProject(f); else openFile(f);
}
function setErr(t){ $('err').textContent=t||''; $('err').title=t||''; }
function setBusy(b){
  busy=b; $('spin').classList.toggle('on',b); updButtons(); draw();
  if(!b && draftRevision!==revision) scheduleDraft();   // edits made while busy
}

const MAX_FILE=512*2**20;   // same limit as app.py
let opening=0;   // only the latest file requested may replace the editor contents
async function openFile(f,proj=null,ticket=++opening){
  setErr('');
  if(f.size>MAX_FILE){ setErr('The photo file is too large. The limit is 512 MB.'); return; }
  let bm;
  try{ bm=await createImageBitmap(f,{imageOrientation:'from-image',premultiplyAlpha:'none'}); }
  catch{ if(ticket===opening) setErr(proj?'Cannot read the project photo.':'Unsupported image format. Use JPG, PNG or WebP.'); return; }
  if(ticket!==opening){ bm.close(); return; }
  if(proj && (bm.width!==proj.meta.w || bm.height!==proj.meta.h)){ setErr('The photo dimensions do not match the project.'); return; }
  file=f; baseName=f.name.replace(/\.[^.]+$/,''); preFaceView=null; projHandle=proj?.handle||null;
  img=bm; W=bm.width; H=bm.height;
  layers={}; irisFix=null; skinBm=null; stroke=irisDrag=lastCentre=null; job++;
  strokeC=document.createElement('canvas'); strokeC.width=W; strokeC.height=H; sctx=strokeC.getContext('2d',{willReadFrequently:true});
  initField(proj?.field);
  initColor();
  mouthBox=null;
  if(gl && !colorErr) upload(5,texMouth,null);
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
  if(pf && pf.points) useFace(pf.points,pf.iris); else runFace();
  if(proj?.skinMask){
    const c=document.createElement('canvas'); c.width=W; c.height=H;
    const layer=makeLayer('skin',c);
    layer.ctx.drawImage(proj.skinMask,0,0); layer.modified=true;
    skinErr=''; maskChanged('skin');
  }else runSkin();
  undo=[]; redo=[]; undoBytes=0; dirty=false; edited=false; tModel=null; dropDraft();
  $('drop').classList.add('hidden'); setCursor(); fit(); updButtons();
  if(!proj){ runModel(); return; }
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
    const r=await modelRequest('/mask?precise='+precise,{method:'POST',body:file});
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

function applyMask(bm){  // grayscale mask bitmap -> alpha channel of a white layer
  if(bm.width!==W || bm.height!==H) throw new Error(`Mask size ${bm.width} × ${bm.height} does not match image size ${W} × ${H}.`);
  const c=document.createElement('canvas'); c.width=W; c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(bm,0,0);
  const d=g.getImageData(0,0,W,H), p=d.data;
  for(let i=0;i<p.length;i+=4){ p[i+3]=p[i]; p[i]=p[i+1]=p[i+2]=255; }
  g.putImageData(d,0,0);
  const maskA=new Uint8Array(W*H);
  for(let i=0,j=3;i<maskA.length;i++,j+=4) maskA[i]=p[j];
  makeLayer('hair',c,maskA); maskChanged(); skinStats();
}

/* ---------- project (.hairmask) ----------
   One file: "HMPROJ1\n", uint32 LE length of a JSON header, the JSON, then the parts it lists
   (original photo bytes, edited mask as grayscale PNG). The face points are stored too, so the
   liquify and the iris ellipses come back exactly even if the face model changes. */
const PMAGIC='HMPROJ1\n';
let projHandle=null;   // project file opened or last saved: Save project overwrites it
function useFace(points,iris){
  face=points; faceErr=''; buildIris(); buildMouth(); bandsDirty=colorDirty=true;
  if(iris) for(const S of ['R','L']) if(iris[S]){ const g=iris[S];
    Object.assign(irisGeom[S],{c:[...g.c],rx:g.rx,ry:g.ry,pc:[...g.pc],prx:g.prx,pry:g.pry}); }
  paintIris(); buildFacePanel(); buildSkin(); updButtons(); draw();
}
// Projects without roundIris keep the oval irises they were saved with.
const stretchedEyes=v=>['eyeOpenL','eyeOpenR','eyeWidthL','eyeWidthR'].some(k=>v[k]);
// Version 0.1.1 rejects roundIris and separate sides: store them only when they matter.
function faceValues(){
  const {roundIris,...values}=fv;
  for(const k of PAIRED) if(values[k+'L']===values[k+'R']){
    values[k]=values[k+'L']; delete values[k+'L']; delete values[k+'R'];
  }
  if(roundIris!==!stretchedEyes(values)) values.roundIris=roundIris;
  return values;
}
function applySettings(m={precise,hair:{},face:{}}){
  selectPrecision(m.precise===2 && !$('ultra').classList.contains('hide')?2:m.precise?1:0);
  restoreHair(m.hair);
  resetSkin(); Object.assign(sk,m.skin);
  mouth={...emptyMouth(),...m.mouth}; buildColorPanels();
  resetFace();
  // Older projects with existing warps must reopen with the original falloff.
  const values=m.face.values;
  if(values && values.protect===undefined && Object.keys(values).some(k=>k!=='irisHue' && k!=='irisAmt' && values[k])) fv.protect=false;
  fv.roundIris=!stretchedEyes(values||{});
  Object.assign(fv,values);
  for(const k of PAIRED) if(k in fv){ fv[k+'L']=fv[k+'R']=fv[k]; delete fv[k]; }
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
async function maskPNG(){
  const header=new Uint8Array(13), view=new DataView(header.buffer);
  view.setUint32(0,W); view.setUint32(4,H); header[8]=8;
  const rows=new Uint8Array((W+1)*H); // filter byte 0 before each scanline
  for(let y=0;y<H;y++) rows.set(layers.hair.A.subarray(y*W,(y+1)*W),y*(W+1)+1);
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
async function projectParts(reuse=false){
  const encode=(layer,run)=>{
    if(!reuse) return run();
    if(!layer.png){ const png=layer.png=run(); png.catch(()=>{ if(layer.png===png) layer.png=null; }); }
    return layer.png;
  };
  const meta=structuredClone({app:'HairMask',v:2,name:file.name,type:file.type,w:W,h:H,precise,
    hairModified:layers.hair.modified,makeup:makeupSettings(makeup),hair:{...roots,tips},
    skin:sk,mouth,face:{values:faceValues(),points:face,iris:irisValues()}});
  // Start all canvas snapshots before yielding to the picker or other edits.
  const entries={image:file,mask:encode(layers.hair,maskPNG)};
  if(fieldBox){
    const {data,...box}=fieldPatch(fieldBox);
    meta.field=box;
    entries.field=new Blob([data]);
  }
  if(layers.skin?.modified) entries.skinMask=encode(layers.skin,()=>pngBlob(layers.skin.c));
  if(irisFix){
    meta.irisFix={x:irisFix.x,y:irisFix.y};
    entries.irisFix=pngBlob(irisFix.c);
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
  if(projHandle && !as){
    // The browser asks once before changing a file that was only opened.
    const h=projHandle, state=await h.requestPermission?.({mode:'readwrite'});
    if(state && state!=='granted') throw new Error('Permission to change the project file denied. Use Save project as.');
    return h;
  }
  if(!window.showSaveFilePicker) return null;
  try{ return await showSaveFilePicker({suggestedName:name,types:[{description:'HairMask',accept:{'application/x-hairmask':['.hairmask']}}]}); }
  catch(e){ if(e.name==='AbortError') throw e; return null; }
}
async function saveProject(as=false){
  if(!layers.hair || busy) return;
  if(stroke || irisDrag) endStroke();
  const photo=img, savedRevision=revision, name=projHandle?.name||baseName+'.hairmask';
  setErr(''); setBusy(true);
  try{
    const [h,blob]=await Promise.all([projectTarget(name,as),projectBlob()]);
    if(h){
      const w=await h.createWritable();
      try{ await w.write(blob); }
      catch(e){ await w.abort?.().catch(()=>{}); throw e; }   // leaves the previous project intact
      await w.close();
      if(img===photo) projHandle=h;
    }else{
      const url=URL.createObjectURL(blob), l=document.createElement('a');
      l.href=url; l.download=name; l.click(); setTimeout(()=>URL.revokeObjectURL(url),5000);
    }
    if(img===photo && savedRevision===revision){ dirty=edited=false; dropDraft(); }
  }catch(e){
    if(e.name==='NotFoundError') setErr('The project file was moved or deleted. Use Save project as.');
    else if(e.name!=='AbortError') setErr(e.message||'Error');
  }finally{ if(img===photo) setBusy(false); }
}
// Validate the parsed JSON before any migration, object merge or editor mutation.
function validateProject(m,file,start){
  function check(ok){
    if(!ok) throw new Error('Invalid project data.');
  }
  const range=(lo,hi)=>v=>Number.isFinite(v) && v>=lo && v<=hi;
  const bool=v=>typeof v==='boolean';
  function record(obj){
    check(obj && typeof obj==='object' && !Array.isArray(obj));
  }
  function settings(obj,rules){
    record(obj);
    for(const [key,value] of Object.entries(obj)){
      check(Object.hasOwn(rules,key) && rules[key](value));
    }
  }
  function sliders(defs,suffix=''){
    const rules={};
    for(const [key,,lo=-100,hi=100] of defs) rules[key+suffix]=range(lo,hi);
    return rules;
  }
  record(m);
  if(m.app!=='HairMask' || ![1,2].includes(m.v)) throw new Error('Unsupported project version.');
  check(typeof m.name==='string' && typeof m.type==='string' && [0,1,2].includes(m.precise));
  check([m.w,m.h].every(v=>Number.isSafeInteger(v) && v>0));
  if(m.hairModified!==undefined) check(bool(m.hairModified));
  const percent=range(0,100);
  settings(m.skin,{
    ...sliders(SKIN_DEF),
    moles:list=>Array.isArray(list) && list.every(p=>Array.isArray(p) && p.length===3 &&
      p.every(Number.isFinite) && p[0]>=0 && p[0]<m.w && p[1]>=0 && p[1]<m.h && p[2]>0 && p[2]<=SMAX/2)
  });
  if(m.mouth!==undefined) settings(m.mouth,sliders(MOUTH_DEF));
  const reflex=v=>Number.isInteger(v) && v>=0 && v<HAIR_REFLEXES.length;
  const hairRules=s=>({
    ...sliders(hairControls.concat(HAIR_FINISH),s),
    // The colour picker can generate fractional hues above the slider's 359.
    ['hue'+s]:v=>Number.isFinite(v) && v>=0 && v<360,
    level:v=>HAIR_CHART.some(shade=>shade.level===v),primary:reflex,secondary:reflex,
    adaptive:bool,professional:bool,oldLift:range(-1,1)
  });
  record(m.hair);
  const {tips:ends,...base}=m.hair;
  // Older colour pickers rounded some fully saturated colours just above 100.
  for(const [obj,key] of [[base,'sat'],[ends,'sat2']]){
    if(range(100,100+1e-10)(obj?.[key])) obj[key]=100;
  }
  settings(base,{...hairRules(''),lift:range(-1,1)});
  if(base.lift!==undefined && base.sat===undefined) check(range(0,1)(base.amt));
  if(ends!==undefined) settings(ends,{...hairRules('2'),enabled:bool,transition:percent,feather:percent});
  m.hair={...base,tips:ends};

  record(m.face);
  const rules={protect:bool,roundIris:bool};
  for(const group of Object.values(FACE_DEF)){
    for(const def of group.ctl) for(const suffix of SIDED.has(def[0])?['L','R']:['']) Object.assign(rules,sliders([def],suffix));
    Object.assign(rules,sliders(group.ctl.filter(([k])=>PAIRED.includes(k))));
  }
  settings(m.face.values,rules);
  check(!PAIRED.some(k=>k in m.face.values && (k+'L' in m.face.values || k+'R' in m.face.values)));
  if(m.v===1) m.face.values=faceValuesV1(m.face.values);
  // Landmarks may extend beyond the photo when a face is partially cropped.
  const extent=2*Math.max(m.w,m.h);
  const point=p=>Array.isArray(p) && p.length===2 && p.every(range(-extent,extent));
  const {points,iris}=m.face;
  if(points!=null) check(Array.isArray(points) && points.length===478 && points.every(point));
  if(iris!=null){
    record(iris);
    check(points && Object.keys(iris).every(k=>k==='L'||k==='R'));
    for(const g of Object.values(iris)){
      record(g);
      check(point(g.c) && point(g.pc) && [g.rx,g.ry,g.prx,g.pry].every(range(0,extent)));
    }
  }
  const parts=Object.create(null);
  check(Array.isArray(m.parts));
  for(const entry of m.parts){
    check(Array.isArray(entry) && entry.length===2);
    const [key,size]=entry;
    check(['image','mask','skinMask','field','irisFix'].includes(key) && !parts[key]);
    check(Number.isSafeInteger(size) && size>0 && size<=file.size-start);
    parts[key]=file.slice(start,start+size);
    start+=size;
  }
  check(parts.image && parts.mask && start===file.size);
  check(!!parts.field===(m.field!=null) && !!parts.irisFix===(m.irisFix!=null));
  return parts;
}
async function openProject(f){
  const ticket=++opening;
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
    for(const key of ['mask','skinMask','irisFix']){
      if(!part[key] && key!=='mask') continue;
      const bm=await createImageBitmap(part[key]);
      if(key==='irisFix'){
        const {x,y}=meta.irisFix||{};
        if(!meta.face?.points || !Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 ||
           x+bm.width>meta.w || y+bm.height>meta.h) throw new Error('Invalid iris adjustments.');
      }else if(bm.width!==meta.w || bm.height!==meta.h) throw new Error('Invalid mask dimensions.');
      proj[key]=bm;
    }
    if(ticket!==opening) return;
    // Read the photo now: saving over the project makes the file it was opened from unreadable.
    const photo=await part.image.arrayBuffer();
    if(ticket!==opening) return;
    await openFile(new File([photo],meta.name,{type:meta.type}),proj,ticket);
  }catch(e){ if(ticket===opening) setErr(e.message||'Invalid project file.'); }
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
