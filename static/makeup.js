// Channel order is shared by the mask atlas and the colour pass.
// The lip mask already exists in the mouth texture.
const MAKEUP_ZONES=[
  ['base','Incarnato','#c89877'], ['cheeks','Guance','#c65768'],
  ['high','Zigomi','#efbf9e'], ['temples','Tempie','#a96c50'],
  ['jaw','Mandibola','#89553e'], ['nose','Naso','#b98268'],
  ['lids','Palpebre','#855a74'], ['brows','Sopracciglia','#523931'],
  ['lips','Labbra','#aa394e']
];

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
  }
  return result;
}
let makeup=makeupSettings(), makeupZone='cheeks', makeupShow=false, makeupBypass=false;
let texMakeup, makeupPoints=null, makeupBox=null;
function inMakeup(){ return view==='color' && cTab==='makeup'; }

function syncMakeup(){
  const zone=makeup[makeupZone];
  $('makeupZone').value=makeupZone;
  $('makeupPick').value=zone.hex;
  $('makeupHex').value=zone.hex.toUpperCase();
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
  for(const [key,name] of MAKEUP_ZONES) select.add(new Option(name,key));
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

// Two adjacent RGBA tiles. Only the face crop is rasterized, once per portrait.
// All geometry is in photo coordinates, upstream of both liquify tools.
function buildMakeupAtlas(){
  const outline=visibleOutline(face);
  const points=outline.map(i=>face[i]);
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const x=Math.max(0,Math.floor(Math.min(...xs))-2), y=Math.max(0,Math.floor(Math.min(...ys))-2);
  const width=Math.min(W,Math.ceil(Math.max(...xs))+2)-x;
  const height=Math.min(H,Math.ceil(Math.max(...ys))+2)-y;
  if(width<=0 || height<=0) return;
  const scale=Math.min(1,1024/Math.max(width,height),gl.getParameter(gl.MAX_TEXTURE_SIZE)/(2*width));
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
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,2*w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
  makeupBox=[x/W,y/H,width/W,height/H];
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
uniform vec4 uMakeupBox, uPigments[9];
uniform int uPreviewZone;
vec3 applyMakeup(vec3 rgb,float skin,float hair){
  if(uMakeupBox.z<=0.0) return rgb;
  vec2 uv=(vUv-uMakeupBox.xy)/uMakeupBox.zw;
  if(any(lessThan(uv,vec2(0.0))) || any(greaterThanEqual(uv,vec2(1.0)))) return rgb;
  vec4 a=texture2D(uMakeup,vec2(uv.x*0.5,uv.y));
  float edge=smoothstep(0.5,1.0,a.r);
  a*=skin*edge;
  vec4 b=texture2D(uMakeup,vec2(uv.x*0.5+0.5,uv.y));
  b*=vec4(skin,skin,skin,1.0-hair)*edge;
  vec2 lipUV=(vUv-uMouthBox.xy)/uMouthBox.zw;
  float lips=0.0;
  if(all(greaterThanEqual(lipUV,vec2(0.0))) && all(lessThan(lipUV,vec2(1.0))))
    lips=texture2D(uMouth,lipUV).r*(1.0-hair);
  float coverage[9];
  coverage[0]=a.r; coverage[1]=a.g; coverage[2]=a.b; coverage[3]=a.a;
  coverage[4]=b.r; coverage[5]=b.g; coverage[6]=b.b; coverage[7]=b.a; coverage[8]=lips;
  vec3 o=toLab(rgb);
  float overlay=0.0;
  // Limit lightness changes to preserve local contrast and specular highlights.
  float light=1.0-smoothstep(0.78,0.98,o.x);
  for(int i=0;i<9;i++){
    if(i==uPreviewZone) overlay=coverage[i];
    float k=coverage[i]*uPigments[i].w*light;
    o.x+=clamp(uPigments[i].x-o.x,-0.36,0.36)*0.32*k;
    o.yz=mix(o.yz,uPigments[i].yz,0.78*k);
  }
  return mix(clamp(fromLab(o),0.0,1.0),vec3(0.0,0.9,0.15),0.55*overlay);
}`;
