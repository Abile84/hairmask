const HAIR_FINISH=[['shadows','Ombre'],['highlights','Luci'],['shine','Lucentezza'],['strand','Dettaglio']];
function hairFinishDefaults(s){
  return Object.fromEntries(HAIR_FINISH.map(([k])=>[k+s,0]));
}
function hairFinish(t,s){
  return HAIR_FINISH.map(([k])=>{
    const v=t[k+s];
    return Number.isFinite(v)?Math.max(-1,Math.min(1,v/100)):0;
  });
}

// Natural series. Illustrative sRGB anchors pending calibration on real swatches.
const HAIR_CHART=[
  ['Nero',                 '#09090c','#19181b','#514e51'],
  ['Bruno',                '#110e0e','#281f1e','#635551'],
  ['Castano scuro',        '#1c1411','#392923','#786259'],
  ['Castano',              '#291c16','#50372b','#917462'],
  ['Castano chiaro',       '#39261c','#694a36','#ac8b70'],
  ['Biondo scuro',         '#493326','#846348','#c6a485'],
  ['Biondo',               '#5c4430','#a5825d','#dbbd97'],
  ['Biondo chiaro',        '#735b48','#bfa486','#e9d4b8'],
  ['Biondo chiarissimo',   '#8b7560','#d7bf9f','#f5e6d2'],
  ['Biondo platino',       '#a18e78','#e9dac4','#fff8ef']
].map(([name,dark,mid,light],i)=>({level:i+1,name,dark,mid,light}));

function hairShade(t){
  return t.professional && HAIR_CHART.find(c=>c.level===t.level);
}

// Index = digit in the shade code. Offsets affect Oklab a/b only.
const HAIR_REFLEXES=[
  ['Nessuno',0,0], ['Cenere',-.018,-.055], ['Irisé',.024,-.065],
  ['Dorato',.002,.058], ['Rame',.065,.047], ['Mogano',.073,-.015],
  ['Rosso',.095,.015]
];
function reflexCode(t){
  const valid=n=>Number.isInteger(n) && n>0 && n<HAIR_REFLEXES.length;
  return valid(t.primary)?String(t.primary)+(valid(t.secondary)?t.secondary:''):'0';
}
function shadeAnchors(shade,code){
  const [,a,b]=HAIR_REFLEXES[code[0]], [,a2,b2]=HAIR_REFLEXES[code[1]||0];
  return [shade.dark,shade.mid,shade.light].map((hex,i)=>{
    const [l,u,v]=lab(...hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)));
    // Keep deep shadows and bright highlights closer to neutral.
    const weight=Math.min(1,l*3,(1-l)*4)*[.36,.58,.28][i];
    return [l,u+weight*(a+.5*a2),v+weight*(b+.5*b2)];
  });
}

function dyeCurve(profile,t,s){
  const shade=hairShade(t);
  if(!shade) return balanceHairCurve(hairCurve(profile,hairRGB(t,s)));
  const anchors=shadeAnchors(shade,reflexCode(t));
  const out=[0,0,0,0];
  // Place anchors at P5, P50 and P95. Preserve relative lightness in between.
  profile.forEach((x,i)=>{
    const j=i<2?0:1;
    const f=(x-profile[2*j])/(profile[2*j+2]-profile[2*j]);
    out.push(x,...anchors[j].map((v,k)=>v+f*(anchors[j+1][k]-v)));
  });
  return balanceHairCurve(out.concat(1,1,0,0));
}

// Preserve occlusion under overlapping locks when lifting, and retain some
// incident light when darkening. Work once per LUT, independent of resolution.
function balanceHairCurve(curve){
  const lift=[.48,.30,.15,.11,.08], deepen=[.04,.06,.09,.13,.18];
  for(let i=0;i<5;i++){
    const j=4*(i+1), source=curve[j], target=curve[j+1];
    const keep=(target>source?lift:deepen)[i];
    curve[j+1]=target+(source-target)*keep;
  }
  // A nearly clipped P95 leaves very little room for the last segment.
  // Limit its slope so sunlit blond strands do not turn white on a dark dye.
  curve[25]=Math.min(1,curve[21]+2.2*(1-curve[20]));
  return curve;
}

// Analyse the original photo once per mask, independently of the dye.
// Sample the centres of the same pixels in the image and the alpha array.
function hairProfile(layer){
  if(layer.profile) return layer.profile;
  const scale=Math.min(1,640/Math.max(W,H));
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.max(1,Math.round(W*scale));
  const h=canvas.height=Math.max(1,Math.round(H*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(img,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const bins=new Float64Array(256);
  let weight=0;
  for(let y=0;y<h;y++){
    const row=Math.floor((y+.5)*H/h)*W;
    for(let x=0;x<w;x++){
      const alpha=layer.A[row+Math.floor((x+.5)*W/w)]/255;
      if(alpha<.25) continue;
      const i=4*(y*w+x);
      const light=lab(pixels[i],pixels[i+1],pixels[i+2])[0];
      // Downweight translucent boundaries where the background shows through.
      bins[Math.round(light*255)]+=alpha*alpha;
      weight+=alpha*alpha;
    }
  }
  layer.profile=hairQuantiles(bins,weight);
  return layer.profile;
}

function hairQuantiles(bins,weight){
  const levels=[.05,.25,.5,.75,.95];
  if(weight<16) return levels;
  let i=0, sum=bins[0];
  return levels.map(q=>{
    while(sum<q*weight && i<255) sum+=bins[++i];
    // Pull coincident percentiles apart on low-contrast or clipped photos.
    return .82*i/255+.18*q;
  });
}

// Seven non-uniform LUT entries: source lightness, destination Oklab.
// Keep the two extremes distinct even for pure black and white swatches.
function hairCurve(profile,rgb){
  const [light,a,b]=lab(...rgb.map(c=>255*c));
  const mid=.14+.72*light;
  const [lo,,median,,hi]=profile;
  const contrast=Math.min(1.35,Math.max(.7,.44/(hi-lo)));
  const out=[0,0,0,0];
  for(const x of profile){
    const delta=(x-median)*contrast;
    const room=delta<0?mid:1-mid;
    const l=mid+room*Math.tanh(delta/room);
    const chroma=Math.min(1,l/mid,(1-l)/(1-mid));
    out.push(x,l,a*chroma,b*chroma);
  }
  out.push(1,1,0,0);
  return out;
}

function bindHairCurves(){
  const layer=layers.hair;
  const first=!!layer && roots.adaptive===true && roots.amt>0;
  const second=!!layer && tips.enabled && tips.adaptive===true && tips.amt2>0;
  gl.uniform2f(pColor.uAdaptive,+first,+second);
  if(!first && !second) return;
  const profile=hairProfile(layer);
  gl.uniform2f(pColor.uPhotoSize,W,H);
  gl.uniform4fv(pColor.uRootFinish,first?hairFinish(roots,''):[0,0,0,0]);
  gl.uniform4fv(pColor.uTipFinish,second?hairFinish(tips,'2'):[0,0,0,0]);
  const key=[first,second,roots.hue,roots.sat,roots.light,tips.hue2,tips.sat2,tips.light2,
    hairShade(roots)?.level,reflexCode(roots),hairShade(tips)?.level,reflexCode(tips)].join(',');
  if(layer.curveKey===key) return;
  if(first) gl.uniform4fv(pColor['uRootsCurve[0]'],dyeCurve(profile,roots,''));
  if(second) gl.uniform4fv(pColor['uEndsCurve[0]'],dyeCurve(profile,tips,'2'));
  layer.curveKey=key;
}

// Fixed loop bounds and direct uniform indexing keep this WebGL 1 compatible.
// Keep both dyes in Oklab through the transition and mask interpolation.
const HAIR_SHADER=`
uniform vec2 uAdaptive;
uniform vec4 uRootsCurve[7], uEndsCurve[7];
uniform vec4 uRootFinish, uTipFinish;

// Compare the source pixel only with neighbours covered by the hair mask.
// Sum lightness and weight separately to avoid outlines against skin or sky.
vec2 strandSample(vec2 uv){
  float w=texture2D(uMask,uv).a;
  return vec2(toLab(toLin(texture2D(uImg,uv).rgb)).x*w,w);
}

// Shared by both dyes. Return shadow, diffuse light, specular and fine detail.
vec4 hairFeatures(vec3 original,float alpha){
  vec4 enabled=max(abs(uRootFinish),abs(uTipFinish));

  float l=original.x;
  float low=uAdaptive.x>0.0?uRootsCurve[1].x:uEndsCurve[1].x;
  float mid=uAdaptive.x>0.0?uRootsCurve[3].x:uEndsCurve[3].x;
  float high=uAdaptive.x>0.0?uRootsCurve[5].x:uEndsCurve[5].x;
  float dark=1.0-smoothstep(low,mid,l);
  float bright=smoothstep(mid,high,l);
  float detail=0.0;
  // Diffuse highlights also use the peak estimate. Always compute it when
  // lights are active, even if only the other tone has a detail adjustment.
  if(bright>0.0 || enabled.w>0.0){
    vec2 stepUV=vec2(1.0)/uPhotoSize;
    vec2 dx=vec2(stepUV.x,0.0), dy=vec2(0.0,stepUV.y);
    vec2 local=strandSample(vUv-dx)+strandSample(vUv+dx)
              +strandSample(vUv-dy)+strandSample(vUv+dy);
    detail=(l*local.y-local.x)/(local.y+2.0);
    detail=clamp(detail,-.085,.085)*smoothstep(.15,.80,alpha);
  }
  // Stronger evidence for a reflection on bright, locally raised, neutral hair.
  float neutral=1.0-smoothstep(.02,.14,length(original.yz));
  float peak=smoothstep(.0,.06,detail);
  float gloss=bright*neutral*(.20+.40*peak+.40*smoothstep(.60,.95,l));
  return vec4(dark,bright*(1.0-gloss),gloss,detail);
}
// Reduce chroma along a constant-hue ray only for out-of-gamut pixels.
vec3 hairLinear(vec3 lab){
  lab.x=clamp(lab.x,0.0,1.0);
  vec3 rgb=fromLab(lab);
  if(all(greaterThanEqual(rgb,vec3(0.0))) && all(lessThanEqual(rgb,vec3(1.0)))) return rgb;
  float lo=0.0, hi=1.0;
  for(int i=0;i<5;i++){
    float m=.5*(lo+hi);
    vec3 trial=fromLab(vec3(lab.x,lab.yz*m));
    if(all(greaterThanEqual(trial,vec3(0.0))) && all(lessThanEqual(trial,vec3(1.0)))) lo=m;
    else hi=m;
  }
  return fromLab(vec3(lab.x,lab.yz*lo));
}
vec3 adaptiveHair(vec3 source,float light,float amount,bool ends,vec4 features){
  vec4 finish=ends?uTipFinish:uRootFinish;
  // Reduce texture before mapping so smoothing follows the local curve slope.
  light+=min(finish.w,0.0)*features.w;
  vec4 prev=ends?uEndsCurve[0]:uRootsCurve[0];
  vec3 colour=prev.yzw;
  for(int i=1;i<7;i++){
    vec4 next=ends?uEndsCurve[i]:uRootsCurve[i];
    float t=clamp((light-prev.x)/(next.x-prev.x),0.0,1.0);
    colour=mix(colour,next.yzw,t);
    prev=next;
  }
  float exposure=dot(finish.xy,features.xy);
  float shine=finish.z*features.z;
  // Roll off adjustments near black and white and keep the dye under the glint.
  float headroom=4.0*colour.x*(1.0-colour.x);
  float middle=ends?uEndsCurve[3].y:uRootsCurve[3].y;
  float range=min(1.0,3.0*abs(colour.x-middle));
  colour.x+=headroom*(range*(.14*exposure+.19*shine)+max(finish.w,0.0)*features.w);
  // Specular light comes from the scene. Keep neutral peaks bright even on
  // a dark dye, without turning every light strand into a white reflection.
  float glint=features.z*(1.0+min(finish.z,0.0));
  colour.x+=.24*glint*max(0.0,light-colour.x);
  colour.yz*=1.0-.46*glint-.45*max(shine,0.0);
  return mix(source,colour,amount);
}`;
