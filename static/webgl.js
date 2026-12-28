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
uniform vec4 uFaces[10], uOwnFace; uniform int uFaceCount;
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
float faceDistance(vec4 f){ vec2 p=vUv*uPhotoSize-f.xy; return dot(p,p)*f.z; }
void main(){
  if(uFaceCount>0){
    float own=0.9999*faceDistance(uOwnFace);
    for(int i=0;i<10;i++) if(i<uFaceCount && faceDistance(uFaces[i])<own) discard;
  }
  vec4 photo=texture2D(uImg,vUv);
  vec3 src=photo.rgb;
  vec3 x=toLin(src);
  vec4 hairMask=texture2D(uMask,vUv);   // r: painted highlights
  float ha=hairMask.a, sk=texture2D(uSkin,vUv).a*(1.0-ha);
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
    float light=uLight.x*hairMask.r;
    bool first=uAdaptive.x>0.0 && t<1.0;
    bool second=uAdaptive.y>0.0 && t>0.0;
    if(first || second){
      vec3 original=toLab(x), base=toLab(r);
      vec4 features=hairFeatures(original,ha);
      vec3 hair=base;
      if(t<1.0) hair=first ? adaptiveHair(base,original.x,uAmt,0,features)
                           : toLab(hairDye(r,uT,uAmt,uOldLift.x));
      if(t>0.0){
        vec3 ends=second ? adaptiveHair(base,original.x,uTips.x,1,features)
                         : toLab(hairDye(r,uTipColor,uTips.x,uOldLift.y));
        hair=mix(hair,ends,t);
      }
      if(light>0.0) hair=mix(hair,toLab(lightHair(r,original,features)),light);
      r=hairLinear(mix(base,hair,ha));
    }else{
      vec3 hair=hairDye(r,uT,uAmt,uOldLift.x);
      if(t>0.0) hair=mix(hair,hairDye(r,uTipColor,uTips.x,uOldLift.y),t);
      if(light>0.0){
        vec3 original=toLab(x);
        hair=mix(hair,lightHair(r,original,uLight.y>0.0?hairFeatures(original,ha):vec4(0.0)),light);
      }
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
let field=null, fieldDirty=null, fw=0, fh=0;
let texField, floatField, fieldAllocated=false;
function initField(patch){
  fw=Math.ceil(state.W/2); fh=Math.ceil(state.H/2);
  field=state.fieldBox=fieldDirty=null; fieldAllocated=false;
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
  state.fieldBox=unionBox(state.fieldBox,{x0,y0,x1,y1});
  fieldDirty=unionBox(fieldDirty,{x0,y0,x1,y1});
}
function bindField(){
  gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,texField);
  gl.uniform1i(pWarp.uField,6);
  gl.uniform1i(pWarp.uFree,state.warpOn && state.fieldBox ? (floatField?1:2) : 0);
  if(!state.warpOn || !state.fieldBox) return;
  const b=state.fieldBox;
  gl.uniform4f(pWarp.uRegion,(b.x0-1)*state.W/fw,(b.y0-1)*state.H/fh,(b.x1+1)*state.W/fw,(b.y1+1)*state.H/fh);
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
  const u=Math.max(0,Math.min(fw-1,x*fw/state.W-.5)), v=Math.max(0,Math.min(fh-1,y*fh/state.H-.5));
  const i=Math.floor(u), j=Math.floor(v), a=u-i, b=v-j;
  const at=(x,y,k)=>field[2*(Math.min(y,fh-1)*fw+Math.min(x,fw-1))+k];
  const row=(y,k)=>at(i,y,k)*(1-a)+at(i+1,y,k)*a;
  return [0,1].map(k=>row(j,k)*(1-b)+row(j+1,k)*b);
}
function freeDab(st,x,y,p){
  const dx=x-st.lastX, dy=y-st.lastY;
  st.lastX=x; st.lastY=y;
  const push=st.tool==='push', restore=st.tool==='restore';
  if(restore && !state.fieldBox) return;
  let strength=penOpacity()?p:1;
  if(!push){
    // A pressure ramp at rest counts as one tap, regardless of the pen's sample rate.
    const spacing=Math.max(.5,state.size*brushScale(p)*.08);
    const previous=Math.max(0,st.applied-Math.hypot(dx,dy)/spacing);
    st.applied=Math.max(previous,strength);
    strength=st.applied-previous;
  }
  if(!strength || (push && !dx && !dy)) return;
  const r=Math.max(2,state.size*brushScale(p)/2);
  const [cx,cy]=st.source([x-dx/2,y-dy/2]);
  const edge=restore?state.fieldBox:{x0:0,y0:0,x1:fw,y1:fh};
  const x0=Math.max(edge.x0,Math.floor((cx-r)*fw/state.W)), x1=Math.min(edge.x1,Math.ceil((cx+r)*fw/state.W));
  const y0=Math.max(edge.y0,Math.floor((cy-r)*fh/state.H)), y1=Math.min(edge.y1,Math.ceil((cy+r)*fh/state.H));
  if(x0>=x1 || y0>=y1) return;
  field??=new Float32Array(2*fw*fh);
  // Snapshot each touched tile only once, including on a looping stroke.
  for(let j=y0&~31;j<y1;j+=32) for(let i=x0&~31;i<x1;i+=32){
    const key=j*fw+i;
    if(!st.tiles.has(key)) st.tiles.set(key,fieldPatch({x0:i,y0:j,x1:Math.min(fw,i+32),y1:Math.min(fh,j+32)}));
  }
  const core=.65*state.hard/100, sign=st.tool==='inflate'?1:-1;
  const gain=strength*(push ? .26 : restore ? .15 : .075*sign);
  if(!restore) st.changed=true;
  for(let j=y0;j<y1;j++) for(let i=x0;i<x1;i++){
    const ex=(i+.5)*state.W/fw-cx, ey=(j+.5)*state.H/fh-cy;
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
  state.fieldBox=unionBox(state.fieldBox,{x0,y0,x1,y1});
  fieldDirty=unionBox(fieldDirty,{x0,y0,x1,y1});
}

const ROUND_END='2.2';   // end of the blend around the iris, in iris radii
const FS_WARP=`precision highp float;
uniform highp sampler2D uField;
uniform sampler2D uGuard;
uniform vec3 uGuardMap;
uniform int uFree;
uniform float uStep;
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
  gl_FragColor=uStep>0.0 ? c : c.a>0.0 ? vec4(c.rgb/c.a, c.a) : vec4(0.0);
}`;
// uStep: 1 while warping into a texture, whose first row is the top of the photo; -1 on the canvas.
const VS=`attribute vec2 p; uniform float uStep; varying vec2 vUv; void main(){ vUv=vec2(p.x+1.0, 1.0+uStep*p.y)*0.5; gl_Position=vec4(p,0.0,1.0); }`;
const VS_FBO=`attribute vec2 p; varying vec2 vUv; void main(){ vUv=vec2(p.x+1.0, p.y+1.0)*0.5; gl_Position=vec4(p,0.0,1.0); }`;
let gl=null, glC=null, pColor=null, pWarp=null, texImg=null, texMask=null, texIris=null, texSkin=null, texMid=null, fbo=null;
let texSteps=null, stepFbo=null, stepSize='';   // photo between the warps of two faces
let blurX, blurY, blurFbo, texTmp, texBands, bandsSize='';
let maskTexDirty=true, colorErr='';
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
    bandsSize=''; texSteps=pPack=null;
    if(state.layers.hair) delete state.layers.hair.curveKey;
    fieldAllocated=false; fieldDirty=state.fieldBox;
    state.cachedMoles=null;
    faces[faceIndex]=faceEntry();
    for(const f of faces) f.guardCache=f.makeupPoints=f.makeupBox=f.detailTiles=f.texGuard=f.texMouth=f.texMakeup=null;
    state.guardCache=state.makeupPoints=state.makeupBox=state.detailTiles=null;
    initColor(true);
    if(!colorErr){
      eachFace(buildMouth);
      renderColor();
    }
  }catch{
    colorErr='Could not restore graphics. Save the project and reload the page.';
  }
  setErr(colorErr); updButtons(); draw();
}
function newProgram(vs,fs,names){
  const pr=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
    const o=gl.createShader(type); gl.shaderSource(o,src); gl.compileShader(o);
    if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
    gl.attachShader(pr,o);
  }
  gl.linkProgram(pr);
  if(!gl.getProgramParameter(pr,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const u={pr}; for(const n of names) u[n]=gl.getUniformLocation(pr,n);
  u.loc=gl.getAttribLocation(pr,'p'); return u;
}
// All eight units are taken: painted highlights travel in the red channel of the hair mask.
let pPack=null, packFbo, texPack;
function packMask(){
  if(!pPack){
    pPack=newProgram(VS_FBO,`precision mediump float; varying vec2 vUv; uniform sampler2D uHair, uLights;
void main(){ gl_FragColor=vec4(texture2D(uLights,vUv).a,0.0,0.0,texture2D(uHair,vUv).a); }`,['uHair','uLights']);
    gl.activeTexture(gl.TEXTURE6); texPack=[newTexture(gl.NEAREST),newTexture(gl.NEAREST)];
    packFbo=gl.createFramebuffer();
  }
  upload(6,texPack[0],state.layers.hair?.c); upload(3,texPack[1],state.layers.lights.c);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,texMask);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,state.W,state.H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,packFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texMask,0);
  gl.viewport(0,0,state.W,state.H); bindQuad(pPack);
  gl.uniform1i(pPack.uHair,6); gl.uniform1i(pPack.uLights,3);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
}
function newTexture(filter){
  const t=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t);
  for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,filter],[gl.TEXTURE_MAG_FILTER,filter],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,k,v);
  return t;
}
function faceTextures(){
  gl.activeTexture(gl.TEXTURE6);   // free between passes
  state.texGuard=newTexture(gl.LINEAR); upload(6,state.texGuard,null);
  state.texMakeup=newTexture(gl.LINEAR); upload(6,state.texMakeup,null);
  state.texMouth=newTexture(gl.NEAREST); upload(6,state.texMouth,null);
}
function initColor(restoring=false){
  if(gl?.isContextLost()){ colorErr=contextError; setErr(colorErr); return; }
  colorErr=''; state.bandsDirty=state.colorDirty=maskTexDirty=state.irisTexDirty=state.skinTexDirty=true;
  if(!glC){
    glC=document.createElement('canvas');
    gl=glC.getContext('webgl',{preserveDrawingBuffer:true,antialias:false,premultipliedAlpha:false});
    glC.addEventListener('webglcontextlost',loseGraphics);
    glC.addEventListener('webglcontextrestored',restoreGraphics);
    restoring=true;
  }
  if(!gl){ colorErr='WebGL is unavailable. Update your browser or graphics driver.'; return; }
  if(restoring){
    const prog=newProgram;
    pColor=prog(VS_FBO,FS_COLOR,['uLight','uLightColor','uLightCurve[0]','uLightFinish','uRootFinish','uTipFinish','uAdaptive','uRootsCurve[0]','uEndsCurve[0]','uMakeup','uMakeupBox','uFoundation','uBrowAxis[0]','uBrowStyle','uBrowGradient','uVisibility','uContours[0]','uEyeSoft','uLines[0]','uShapes[0]','uSoft','uPigments[0]','uPreviewZone','uMoles','uMoleBox','uTipColor','uHairAxis','uTips','uBands','uRetouch','uPhotoSize','uRightEye','uLeftEye','uImg','uMask','uIris','uSkin','uMouth','uMouthBox','uLipAB','uLipStyle','uMouthAmt','uT','uIT','uAmt','uOldLift','uIAmt','uSkOn','uSkL','uSkC','uSkR','uSkU','uShow','uSkAB','uSkMean','uFaces[0]','uOwnFace','uFaceCount']);
    pWarp=prog(VS,FS_WARP,['uGuard','uGuardMap','uField','uFree','uRegion','uSrc','uSize','uBox','uN','uC','uA','uTr','uRound','uRoundMove','uStep']);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const tex=newTexture;
    floatField=!!(gl.getExtension('OES_texture_float') && gl.getExtension('OES_texture_float_linear'));
    texField=tex(gl.LINEAR); upload(6,texField,null);
    faceTextures();
    state.texMoles=tex(gl.NEAREST);
    texImg=tex(gl.NEAREST); texMask=tex(gl.NEAREST); texIris=tex(gl.NEAREST); texSkin=tex(gl.NEAREST); texMid=tex(gl.LINEAR);
    blurX=prog(VS_FBO,blurShader(true),['uSource','uSkin','uMask','uStep']);
    blurY=prog(VS_FBO,blurShader(false),['uSource','uStep']);
    texTmp=tex(gl.LINEAR); texBands=tex(gl.LINEAR);
    blurFbo=gl.createFramebuffer();
    fbo=gl.createFramebuffer();
  }
  const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if(state.W>max || state.H>max){ colorErr=`Color and face tools require an image no larger than ${max} px per side.`; return; }
  glC.width=state.W; glC.height=state.H;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texImg);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,state.img);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D,texMid);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,state.W,state.H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texMid,0);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
function maskChanged(name='hair'){
  if(name==='skin') state.skinTexDirty=true;
  else if(name==='iris') state.irisTexDirty=true;
  else maskTexDirty=true;
  if(state.layers[name]) state.layers[name].png=null;   // encoded copy kept by autosave
  state.colorDirty=true;
}
function hsv(h,s){ const f=n=>{ const k=(n+h/60)%6; return 1-s*Math.max(0,Math.min(k,4-k,1)); }; return [f(5),f(3),f(1)]; }
// Project along the face vertical. Preserve the original bounds for free dye.
function hairAxis(layer,points,robust=false){
  const {W,H}=state;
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
  if(hi<=lo){ lo=0; hi=state.H; vx=0; vy=1; }
  // Keep the transition usable even when the haircut ends above the forehead.
  const forehead=points?points[10][0]*vx+points[10][1]*vy:lo;
  const root=forehead>lo && forehead<lo+0.7*(hi-lo)?forehead:lo;
  const span=Math.max(1,hi-root);
  layer.axisFace=points;
  layer.axis=[state.W*vx/span,state.H*vy/span,-root/span];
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
function prepareBands(){
  const w=Math.ceil(state.W/2), h=Math.ceil(state.H/2);
  if(bandsSize!==w+'x'+h){
    for(const [unit,texture] of [[6,texTmp],[7,texBands]]){
      gl.activeTexture(gl.TEXTURE0+unit); gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    bandsSize=w+'x'+h;
  }
  const iod=state.face?Math.hypot(state.face[473][0]-state.face[468][0],state.face[473][1]-state.face[468][1]):Math.min(state.W,state.H)*0.22;
  const fine=Math.max(1.2,iod*0.006), coarse=Math.max(4,iod*0.028);
  gl.bindFramebuffer(gl.FRAMEBUFFER,blurFbo);
  gl.viewport(0,0,w,h);
  for(const [pass,target,source,length] of [[blurX,texTmp,0,state.W],[blurY,texBands,6,state.H]]){
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
    bindQuad(pass);
    gl.uniform1i(pass.uSource,source);
    if(pass===blurX){ gl.uniform1i(pass.uSkin,4); gl.uniform1i(pass.uMask,1); }
    gl.uniform2f(pass.uStep,fine/length,coarse/length);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  state.bandsDirty=false;
}
// Everything in the colour pass that depends on the current face.
function faceUniforms(exporting){
  skinUniforms(exporting);
  bindMakeup(exporting);
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D,state.texMouth);
  gl.uniform4fv(pColor.uMouthBox,state.mouthBox || [0,0,1,1]);
  const [,a,b]=lab(...hsv(state.mouth.hue,0.85).map(v=>255*v));
  gl.uniform2f(pColor.uLipAB,a*0.75,b*0.75);
  if(state.mouthBox) gl.uniform3f(pColor.uMouthAmt,state.mouth.amount/100,state.mouth.gloss/100,state.mouth.teeth/100);
  else gl.uniform3f(pColor.uMouthAmt,0,0,0);
  const [,ia,ib]=lab(...hsv(state.fv.irisHue,0.85).map(v=>255*v));
  const magnitude=Math.max(1e-6,Math.hypot(ia,ib));
  gl.uniform2f(pColor.uIT,ia/magnitude,ib/magnitude);
  gl.uniform1f(pColor.uIAmt,state.layers.iris?state.fv.irisAmt/100:0);
}
// The first pass covers the photo with the colours of faces[0]. Repeat it around each other face.
function drawOtherFaces(exporting){
  if(faces.length<2 || !hasFaceColour()) return;
  gl.uniform1i(pColor.uFaceCount,faces.length);
  gl.uniform4fv(pColor['uFaces[0]'],faces.flatMap((_,i)=>faceCircle(i)));
  gl.enable(gl.SCISSOR_TEST);
  for(let i=1;i<faces.length;i++){
    switchFace(i);
    const [x0,y0,x1,y1]=faceBounds(state.face), m=.3*Math.max(x1-x0,y1-y0);
    const x=Math.max(0,Math.floor(x0-m)), y=Math.max(0,Math.floor(y0-m));
    gl.scissor(x,y,Math.max(0,Math.min(state.W,Math.ceil(x1+m))-x),Math.max(0,Math.min(state.H,Math.ceil(y1+m))-y));
    gl.uniform4fv(pColor.uOwnFace,faceCircle(i));
    faceUniforms(exporting);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  gl.disable(gl.SCISSOR_TEST);
}
function foundationBands(){
  let used=false;
  eachFace(()=>{ used||=!!(state.face && state.makeup.total && state.makeup.base.amount && (state.makeup.base.evenness || state.makeup.base.finish)); });
  return used;
}
function renderColor(exporting=false){
  if(!gl || colorErr || gl.isContextLost()) return false;
  if(maskTexDirty || state.skinTexDirty) state.bandsDirty=true;
  if(maskTexDirty){ if(state.layers.lights) packMask(); else upload(1,texMask,state.layers.hair?.c); maskTexDirty=false; }
  if(state.irisTexDirty){ upload(2,texIris,state.layers.iris?.c); state.irisTexDirty=false; }
  if(state.skinTexDirty){ upload(4,texSkin,state.layers.skin?.c); state.skinTexDirty=false; }
  if(state.colorDirty){
    const selected=state.shownFace=faceIndex;
    switchFace(0);
    if(state.bandsDirty && state.layers.skin && (state.sk.smooth || state.sk.detail || foundationBands())) prepareBands();
    gl.viewport(0,0,state.W,state.H);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    bindQuad(pColor);
    gl.uniform1i(pColor.uImg,0); gl.uniform1i(pColor.uMask,1); gl.uniform1i(pColor.uIris,2);
    gl.uniform2f(pColor.uPhotoSize,state.W,state.H); gl.uniform1i(pColor.uFaceCount,0);
    bindHairCurves();
    const lift=state.roots.adaptive?null:state.roots.oldLift, endLift=state.tips.adaptive?null:state.tips.oldLift;
    gl.uniform2f(pColor.uOldLift,lift??-1,endLift??-1);
    gl.uniform3fv(pColor.uT,lift==null?hairRGB(state.roots):dyeColor(state.roots.hue,state.roots.amt/100));
    gl.uniform1f(pColor.uAmt,hairStrength(state.roots.amt,lift));
    if(state.tips.enabled && state.layers.hair){
      gl.uniform3fv(pColor.uHairAxis,hairAxis(state.layers.hair,state.face,state.roots.adaptive || state.tips.adaptive));
      gl.uniform3fv(pColor.uTipColor,endLift==null?hairRGB(state.tips,'2'):dyeColor(state.tips.hue2,state.tips.amt2/100));
      gl.uniform4f(pColor.uTips,hairStrength(state.tips.amt2,endLift),state.tips.transition/100,state.tips.feather/200,1);
    }else gl.uniform4f(pColor.uTips,0,0,0,0);
    gl.uniform1i(pColor.uSkin,4); gl.uniform1i(pColor.uMouth,5);
    faceUniforms(exporting);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    drawOtherFaces(exporting);
    switchFace(selected);
  }
  if(state.colorDirty || (state.warpOn && fieldDirty)){
    bindQuad(pWarp);
    bindField();
    const free=state.warpOn && state.fieldBox ? (floatField?1:2) : 0;
    gl.uniform1i(pWarp.uSrc,3); gl.uniform2f(pWarp.uSize,state.W,state.H);
    // The source photo on unit 0 is only used in the colour pass.
    gl.uniform1i(pWarp.uGuard,0);
    const passes=warpPasses();
    let source=texMid;
    passes.forEach((w,i)=>{
    const last=i===passes.length-1;
    gl.activeTexture(gl.TEXTURE3);
    if(last) gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    else{
      if(!texSteps){ texSteps=[newTexture(gl.LINEAR),newTexture(gl.LINEAR)]; stepFbo=gl.createFramebuffer(); stepSize=''; }
      if(stepSize!==state.W+'x'+state.H){
        for(const t of texSteps){ gl.bindTexture(gl.TEXTURE_2D,t); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,state.W,state.H,0,gl.RGBA,gl.UNSIGNED_BYTE,null); }
        stepSize=state.W+'x'+state.H;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,stepFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texSteps[i%2],0);
    }
    gl.bindTexture(gl.TEXTURE_2D,source);
    gl.uniform1f(pWarp.uStep,last?-1:1);
    gl.uniform1i(pWarp.uFree,last?free:0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,w?.texture||state.texGuard);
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
    source=texSteps?.[i%2];
    });
    gl.bindTexture(gl.TEXTURE_2D,texImg);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,texTmp);
    state.colorDirty=false;
  }
  return !gl.isContextLost();
}
