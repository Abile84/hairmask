/* ---------- face ----------
   Landmarks from /face (MediaPipe Face Landmarker, 478 points). Every control becomes local
   affine warps in the face frame: u = right-eye -> left-eye axis, v = u turned 90° (down),
   d = distance between the iris centers. Side s = -1 image-left eye, +1 image-right. */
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
  if(!state.face) return;
  const before=editState();
  const r=()=>Math.random()<RAND_P ? gauss()*RAND_SIGMA : 0;
  const lim=v=>Math.round(Math.max(-RAND_MAX,Math.min(RAND_MAX,v)));
  for(const g of Object.values(FACE_DEF)) for(const [k,,lo] of g.ctl){
    if(lo!==undefined) continue;
    if(SIDED.has(k)){ const b=r(); for(const S of ['L','R']) state.fv[k+S]=lim((add?state.fv[k+S]:0)+b+(b?gauss()*RAND_ASYM*RAND_SIGMA:0)); }
    else state.fv[k]=lim((add?state.fv[k]:0)+r());
  }
  recordEdit(before); buildFacePanel(); state.colorDirty=true; draw();
}
let fTab='eyes', fSide='both';
const defaultIrisHue=200;
function faceDefaults(){ const fv={irisHue:defaultIrisHue,irisAmt:0,protect:true,roundIris:true}; for(const g of Object.values(FACE_DEF)) for(const [k,,lo] of g.ctl) if(lo===undefined){ if(SIDED.has(k)){ fv[k+'L']=0; fv[k+'R']=0; } else fv[k]=0; } return fv; }
function resetFace(){ state.fv=faceDefaults(); }
resetFace();
const EYE={ R:{c:[33,133],up:159,lo:145,iris:468,ring:[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],brow:[70,63,105,66,107]},
            L:{c:[263,362],up:386,lo:374,iris:473,ring:[362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398],brow:[300,293,334,296,336]} };
// RGBA = eyelids, brows, nose, lips. Compute once per landmark set in photo
// coordinates so the protection follows head tilt, perspective and face size.
const GUARD_SIZE=256;
const BROWS=[[70,63,105,66,107,55,65,52,53,46],[300,293,334,296,336,285,295,282,283,276]];
const NOSE=[168,193,122,196,3,49,129,64,98,97,2,326,327,294,358,279,248,419,351,417];
function faceGuard(P,d){
  if(state.guardCache?.points===P) return state.guardCache;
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
  return state.guardCache={points:P,x,y,span,data,pending:true};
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
  const P=state.face, pt=i=>P[i], mid=(...ix)=>{ let x=0,y=0; for(const i of ix){ x+=P[i][0]; y+=P[i][1]; } return [x/ix.length,y/ix.length]; };
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const eR=pt(468), eL=pt(473), d=dist(eR,eL), u=[(eL[0]-eR[0])/d,(eL[1]-eR[1])/d], v=[-u[1],u[0]];
  const C=[], A=[], T=[];
  let group=0;
  let bx0=1e9, by0=1e9, bx1=-1e9, by1=-1e9;
  const add=(c,r,m,t)=>{ if(C.length/4>=NW) return;
    C.push(c[0],c[1],1/(r*r),state.fv.protect?group:group>5?-group:0); A.push(m[0],m[1],m[2],m[3]); T.push(t[0],t[1]);
    bx0=Math.min(bx0,c[0]-r); by0=Math.min(by0,c[1]-r); bx1=Math.max(bx1,c[0]+r); by1=Math.max(by1,c[1]+r); };
  // local frame helpers: scale (su, sv) along u/v, rotation, translation (du, dv) in units of d
  const scale=(c,r,su,sv)=>{ if(su===1&&sv===1) return; const a=su-1, b=sv-1;
    add(c,r,[a*u[0]*u[0]+b*v[0]*v[0], a*u[0]*u[1]+b*v[0]*v[1], a*u[1]*u[0]+b*v[1]*v[0], a*u[1]*u[1]+b*v[1]*v[1]],[0,0]); };
  const rot=(c,r,th)=>{ if(!th) return; const cs=Math.cos(th)-1, sn=Math.sin(th); add(c,r,[cs,-sn,sn,cs],[0,0]); };
  const move=(c,r,du,dv)=>{ if(!du&&!dv) return; add(c,r,[0,0,0,0],[(du*u[0]+dv*v[0])*d,(du*u[1]+dv*v[1])*d]); };
  // Several extreme adjustments can fold the narrow transition to a fixed
  // neighbour. Limit their combined magnitude per feature, never across sides.
  const limit=(controls,side='')=>state.fv.protect
    ? Math.max(100,Math.hypot(...controls.map(([k])=>!SIDED.has(k) ? state.fv[k]||0 : side ? state.fv[k+side]||0 :
      Math.max(Math.abs(state.fv[k+'L']||0),Math.abs(state.fv[k+'R']||0))))) : 100;
  let range=100;
  const x=(k,b=k)=>(state.fv[k]||0)/range*FACE_GAIN[b];
  for(const [S,s] of [['R',-1],['L',1]]){
    const E=EYE[S], ec=mid(...E.c,E.up,E.lo), ew=dist(pt(E.c[0]),pt(E.c[1])), k=n=>x(n+S,n);
    group=1;
    range=limit(FACE_DEF.eyes.ctl.filter(([key])=>key.startsWith('eye')),S);
    scale(ec,1.5*ew,1+k('eyeSize'),1+k('eyeSize'));
    if(state.fv.roundIris) group=s<0?6:7;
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
  const pad=0.15*d, guard=n && state.fv.protect ? faceGuard(P,d) : null;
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
  return {n, guard, texture:state.texGuard, round:new Float32Array(round), roundMove:new Float32Array(roundMove), C:new Float32Array(C), A:new Float32Array(A), T:new Float32Array(T),
          box:new Float32Array([bx0-pad,by0-pad,bx1+pad,by1+pad])};
}
// One warp for each adjusted face, in a fixed order. The last also applies Liquify.
function warpPasses(){
  if(!state.warpOn || !state.face) return [null];
  const list=[];
  eachFace(i=>{ list[i]=warpPrims(); });
  return [...list.slice(1).filter(w=>w.n),list[0]];
}
/* The landmark iris circle is only a start: it is often 10-20% too large and a little off
   centre, which on small irises spills the color onto the white of the eye. Measure the real
   limbus on the photo: along rays to the left and right (top and bottom are usually under the
   eyelids) take the strongest dark -> bright step, then use the median radius and the
   left/right asymmetry to correct centre. */
function measureIris(c,r0,ux){
  const R=Math.ceil(r0*2), x0=Math.max(0,Math.floor(c[0]-R)), y0=Math.max(0,Math.floor(c[1]-R));
  const w=Math.min(state.W,Math.ceil(c[0]+R))-x0, h=Math.min(state.H,Math.ceil(c[1]+R))-y0;
  if(w<4||h<4) return {c,r:r0*0.9};
  const t=document.createElement('canvas'); t.width=w; t.height=h;
  const g=t.getContext('2d',{willReadFrequently:true}); g.drawImage(state.img,x0,y0,w,h,0,0,w,h);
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
const ssf=(e0,e1,x)=>{ const t=Math.max(0,Math.min(1,(x-e0)/(e1-e0))); return t*t*(3-2*t); };
function readEye(E,c,r){
  const R=Math.ceil(r*2.6)+2, x0=Math.max(0,Math.floor(c[0]-R)), y0=Math.max(0,Math.floor(c[1]-R));
  const w=Math.min(state.W,Math.ceil(c[0]+R))-x0, h=Math.min(state.H,Math.ceil(c[1]+R))-y0;
  if(w<2||h<2) return null;
  const t=document.createElement('canvas'); t.width=w; t.height=h;
  const tg=t.getContext('2d',{willReadFrequently:true});
  tg.drawImage(state.img,x0,y0,w,h,0,0,w,h);
  const px=tg.getImageData(0,0,w,h).data;
  tg.clearRect(0,0,w,h); tg.fillStyle=tg.strokeStyle='#fff'; tg.beginPath();
  E.ring.forEach((i,j)=>{ const x=state.face[i][0]-x0, y=state.face[i][1]-y0; j?tg.lineTo(x,y):tg.moveTo(x,y); }); tg.closePath(); tg.fill();
  tg.lineJoin='round'; tg.lineWidth=Math.max(1.5,0.4*r); tg.stroke();   // landmark lids sit a bit inside
  const ld=tg.getImageData(0,0,w,h).data, n=w*h, L=new Float32Array(n), lid=new Float32Array(n);
  for(let i=0;i<n;i++){ L[i]=0.299*px[4*i]+0.587*px[4*i+1]+0.114*px[4*i+2]; lid[i]=ld[4*i+3]/255; }
  return {x0,y0,w,h,L,lid};
}
const quant=(a,f)=>{ if(!a.length) return NaN; a.sort((x,y)=>x-y); return a[Math.min(a.length-1,Math.floor(a.length*f))]; };
function eyeDist(D,c,rx,ry,angle=state.irisAng){  // normalized elliptical distance of every pixel of the eye region
  const {x0,y0,w,h}=D, n=w*h, out=new Float32Array(n), cs=Math.cos(angle), sn=Math.sin(angle);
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
  if(state.irisFix) ctx.drawImage(state.irisFix.c,state.irisFix.x-x,state.irisFix.y-y);
  return {x,y,c,ctx};
}
function growIrisFix(x,y,w,h){
  const left=Math.min(x,state.irisFix?.x??x), top=Math.min(y,state.irisFix?.y??y);
  const right=Math.max(x+w,state.irisFix ? state.irisFix.x+state.irisFix.c.width : 0);
  const bottom=Math.max(y+h,state.irisFix ? state.irisFix.y+state.irisFix.c.height : 0);
  if(!state.irisFix || left!==state.irisFix.x || top!==state.irisFix.y || right-left!==state.irisFix.c.width || bottom-top!==state.irisFix.c.height)
    state.irisFix=irisPatch(left,top,right-left,bottom-top);
}
function commitIrisStroke(x,y,w,h,mode){
  growIrisFix(x,y,w,h);
  const {x:left,y:top,ctx:g}=state.irisFix, before=g.getImageData(x-left,y-top,w,h);
  const next=g.createImageData(w,h), coverage=state.sctx.getImageData(x,y,w,h).data;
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
  const {x,y,c,ctx}=state.irisFix;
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
// Eyes of all the faces: they share the layer.
function allEyes(){
  return faces.flatMap((f,i)=>{
    const {irisData:data,irisGeom:geom,irisAng:angle}=i===faceIndex?{irisData:state.irisData,irisGeom:state.irisGeom,irisAng:state.irisAng}:f;
    return data ? ['R','L'].filter(S=>data[S]).map(S=>({D:data[S],G:geom[S],angle})) : [];
  });
}
function paintIris(){
  const g=state.layers.iris.ctx;
  g.clearRect(0,0,state.W,state.H);
  for(const {D,G,angle} of allEyes()){
    const d=eyeDist(D,G.c,G.rx,G.ry,angle), n=d.length, iris=[], scl=[];
    const hasP=G.prx>=1 && G.pry>=1, dp=hasP ? eyeDist(D,G.pc,G.prx,G.pry,angle) : null;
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
  if(state.irisFix) applyIrisFix(g);
  // Only the two eye regions and the correction patch can contain nonzero alpha.
  if(state.layers.iris.A) readIrisAlpha();
  state.irisTexDirty=state.colorDirty=true;
}
function readIrisAlpha(){
  for(const {D} of allEyes()) readAlpha(state.layers.iris,D.x0,D.y0,D.w,D.h);
  if(state.irisFix) readAlpha(state.layers.iris,state.irisFix.x,state.irisFix.y,state.irisFix.c.width,state.irisFix.c.height);
}
function measureEyes(){
  state.irisAng=Math.atan2(state.face[473][1]-state.face[468][1],state.face[473][0]-state.face[468][0]);
  state.irisData={}; state.irisGeom={};
  for(const [S,E] of Object.entries(EYE)){
    const c0=state.face[E.iris];
    let r0=0; for(let i=1;i<=4;i++) r0+=Math.hypot(state.face[E.iris+i][0]-c0[0],state.face[E.iris+i][1]-c0[1]); r0/=4;
    const {c,r}=measureIris(c0,r0,state.irisAng);
    const D=readEye(E,c,r); state.irisData[S]=D;
    const pr=D ? autoPupil(D,{c,rx:r,ry:r},eyeDist(D,c,r,r)) : 0;
    const G={c,rx:r,ry:r,pc:[...c],prx:pr*r,pry:pr*r};
    state.irisGeom[S]={...G,auto:{...G,c:[...c],pc:[...c]}};
  }
}
function setIrisGeom(iris){
  if(iris) for(const S of ['R','L']) if(iris[S]){ const g=iris[S];
    Object.assign(state.irisGeom[S],{c:[...g.c],rx:g.rx,ry:g.ry,pc:[...g.pc],prx:g.prx,pry:g.pry}); }
}
function resetIrisGeom(S){
  for(const k of S?[S]:['R','L']){ const a=state.irisGeom[k].auto; Object.assign(state.irisGeom[k],{c:[...a.c],rx:a.rx,ry:a.ry,pc:[...a.pc],prx:a.prx,pry:a.pry}); }
  paintIris();
}

/* handles: drawn and grabbed on the liquified image, so map with the same warp */
function warpFns(){
  const passes=warpPasses(), free=state.warpOn && (state.fieldBox || fTab==='free');
  const steps=passes.map((w,i)=>warpStep(w,free && i===passes.length-1));
  return {fwd:p=>steps.reduce((q,step)=>step.fwd(q),p), inv:p=>steps.reduceRight((q,step)=>step.inv(q),p),
    last:steps.at(-1)};   // Liquify offsets are stored between the other warps and the last one
}
function warpStep(w,free){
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
  const out=[], cs=Math.cos(state.irisAng), sn=Math.sin(state.irisAng), U=[cs,sn], V=[-sn,cs];
  for(const S of ['R','L']){
    const G=state.irisGeom[S], at=(c,a,b)=>[c[0]+U[0]*a+V[0]*b, c[1]+U[1]*a+V[1]*b];
    for(const sg of [1,-1]) out.push({S,kind:'u',p:at(G.c,sg*G.rx,0)},{S,kind:'v',p:at(G.c,0,sg*G.ry)});
    for(const sg of [1,-1]) out.push({S,kind:'pu',p:at(G.pc,sg*G.prx,0)},{S,kind:'pv',p:at(G.pc,0,sg*G.pry)});
  }
  return out;
}
function ellD(p,c,rx,ry){ const cs=Math.cos(state.irisAng), sn=Math.sin(state.irisAng), x=p[0]-c[0], y=p[1]-c[1];
  return Math.hypot((x*cs+y*sn)/Math.max(rx,1e-3),(-x*sn+y*cs)/Math.max(ry,1e-3)); }
let irisHandlesOn=true;
function showIrisEdit(){ return state.view==='face' && fTab==='iris' && irisHandlesOn && state.irisGeom && !state.busy && !state.showOrig; }
function toggleIrisHandles(){ irisHandlesOn=!irisHandlesOn; const b=$('fHandles'); if(b) b.classList.toggle('on',irisHandlesOn); cv.style.cursor=''; state.colorDirty=true; draw(); }
function drawIrisEdit(){
  const {fwd}=warpFns(), cs=Math.cos(state.irisAng), sn=Math.sin(state.irisAng), sc=p=>{ const q=fwd(p); return [state.ox+q[0]*state.s, state.oy+q[1]*state.s]; };
  ctx.save();
  for(const S of ['R','L']){
    const G=state.irisGeom[S];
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
  for(const h of irisHandles()){ const q=fwd(h.p), d=Math.hypot(state.ox+q[0]*state.s-px, state.oy+q[1]*state.s-py); if(d<bd){ bd=d; best=h; } }
  if(best) return best;
  const m=inv([(px-state.ox)/state.s,(py-state.oy)/state.s]);
  for(const S of ['R','L']){ const G=state.irisGeom[S]; if(G.prx*state.s>=3 && G.pry*state.s>=3 && ellD(m,G.pc,G.prx,G.pry)<1) return {S,kind:'pmove'}; }
  for(const S of ['R','L']){ const G=state.irisGeom[S]; if(ellD(m,G.c,G.rx,G.ry)<1) return {S,kind:'move'}; }
  return null;
}
function dragIris(px,py,shift){
  const {inv}=warpFns(), m=inv([(px-state.ox)/state.s,(py-state.oy)/state.s]), G=state.irisGeom[state.irisDrag.S], k=state.irisDrag.kind;
  const cs=Math.cos(state.irisAng), sn=Math.sin(state.irisAng);
  const proj=c=>{ const dx=m[0]-c[0], dy=m[1]-c[1]; return [Math.abs(dx*cs+dy*sn), Math.abs(-dx*sn+dy*cs)]; };
  const dx=m[0]-state.irisDrag.m0[0], dy=m[1]-state.irisDrag.m0[1];
  if(k==='move'){ G.c=[state.irisDrag.c0[0]+dx,state.irisDrag.c0[1]+dy]; G.pc=[state.irisDrag.pc0[0]+dx,state.irisDrag.pc0[1]+dy]; }
  else if(k==='pmove') G.pc=[state.irisDrag.pc0[0]+dx,state.irisDrag.pc0[1]+dy];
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
  const f=state.file; clearFaces(); state.face=null; delete state.layers.iris; state.irisGeom=null; state.irisData=null; state.faceErr=''; state.irisTexDirty=state.colorDirty=true; buildFacePanel();
  try{
    const r=await modelRequest('/face',{method:'POST',body:f,signal:photoRequests.signal});
    if(f!==state.file) return;
    const j=await r.json();
    if(f!==state.file) return;
    if(j.w!==state.W || j.h!==state.H) throw new Error('Face landmarks do not match the image.');
    useFaces(j.faces.map(points=>({points})));
  }catch(e){ if(f===state.file) state.faceErr=e.message||'Error'; }
  if(f===state.file){ buildFacePanel(); buildSkin(); if((inMakeup()||state.view==='face'||(state.view==='color'&&cTab==='mouth'))&&state.faceErr) setErr(state.faceErr); if(state.view==='face'&&state.face&&faces.length<2) fitFace(); draw(); updButtons(); }
}
function sideKeys(k){ return !SIDED.has(k) ? [k] : fSide==='both' ? [k+'L',k+'R'] : [k+(fSide==='left'?'R':'L')]; }
const freeTools={
  push:['Push (P)','M3 12h18m-7-7 7 7-7 7'],
  inflate:['Bloat (G)','M4 10V4h6M4 4l6 6m10 4v6h-6m6 0-6-6M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6'],
  deflate:['Pucker (S)','M4 4l6 6m-6 0h6V4m10 16-6-6m6 0h-6v6M20 4l-6 6m6 0h-6V4M4 20l6-6m-6 0h6v6'],
  restore:['Restore (U)','M3 8q3-6 6 0t6 0 6 0M3 17h18']
};
function selectFree(tool){
  if(state.stroke) endStroke();
  state.freeTool=tool; fTab='free'; buildFacePanel(); state.colorDirty=true; draw();
}
function toggleProtection(){
  if(state.stroke || state.irisDrag || fTab==='free') return;
  const before=editState();
  state.fv.protect=!state.fv.protect;
  recordEdit(before); buildFacePanel(); state.colorDirty=true; draw();
}
function toggleRoundIris(){
  if(state.stroke || state.irisDrag) return;
  const before=editState();
  state.fv.roundIris=!state.fv.roundIris;
  recordEdit(before); buildFacePanel(); state.colorDirty=true; draw();
}
function buildFacePanel(){
  const p=$('fpanel'), g=FACE_DEF[fTab];
  let h='<div class="frow"><span class="seg">'+Object.entries(FACE_DEF).map(([k,t])=>`<button data-tab="${k}" class="${k===fTab?'sel':''}">${t.label}</button>`).join('')+
    '</span><span style="display:flex;gap:3px">'+
    (fTab==='free'?'':`<button class="ic${state.fv.protect?' on':''}" id="fProtect" title="Protect nearby features (D)"><svg viewBox="0 0 24 24"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M8 12l3 3 5-6"/></svg></button>`)+
    `<button class="ic" id="fRand" title="Random face (R) · Shift to vary current face"${state.face?'':' disabled'}><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="3"/></svg></button>`+
    '<button class="ic" id="fReset" title="Reset all"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 108-8H8"/><path d="M8 1v6h6" transform="translate(-2 0)"/></svg></button></span></div>';
  if(fTab==='free') h+='<div style="display:flex;gap:6px">'+Object.entries(freeTools).map(([k,[title,path]])=>
    `<button class="ic${state.freeTool===k?' on':''}" data-free="${k}" title="${title}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></button>`).join('')+'</div>';
  if(fTab==='iris') h+=`<div class="frow"><button class="ic${irisHandlesOn?' on':''}" id="fHandles" title="Iris handles / brush (H)"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>`;
  if(g.ctl.some(([k])=>SIDED.has(k))) h+='<div class="frow"><span class="seg">'+[['both','Both'],['left','Left'],['right','Right']].map(([k,t])=>`<button data-side="${k}" class="${k===fSide?'sel':''}">${t}</button>`).join('')+`</span>${fTab==='eyes'?`<button class="ic${state.fv.roundIris?' on':''}" id="fRound" title="Keep irises round" aria-pressed="${state.fv.roundIris}"><svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="4.5"/></svg></button>`:''}</div>`;
  for(const [k,t,lo,hi] of g.ctl){
    h+=`<label class="fctl" title="Double-click to reset">${t}<input type="range" data-k="${k}" min="${lo??-100}" max="${hi??100}"${k==='irisHue'?' id="ihue"':''}><span class="val"></span></label>`;
  }
  if(state.faceErr) h+='<div class="ferr"></div>';
  else if(!state.face) h+='<div class="ferr"><span class="mini"></span></div>';
  p.innerHTML=h;
  if(state.faceErr) p.querySelector('.ferr').textContent=state.faceErr;
  $('fProtect')?.setAttribute('aria-pressed',String(state.fv.protect));
  p.querySelectorAll('[data-free]').forEach(b=>b.onclick=()=>selectFree(b.dataset.free));
  p.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{ fTab=b.dataset.tab; buildFacePanel(); state.colorDirty=true; draw(); });
  p.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{ fSide=b.dataset.side; buildFacePanel(); });
  if($('fHandles')) $('fHandles').onclick=toggleIrisHandles;
  if($('fProtect')) $('fProtect').onclick=toggleProtection;
  if($('fRound')) $('fRound').onclick=toggleRoundIris;
  $('fRand').onclick=e=>{ randomFace(e.shiftKey); $('fRand')?.blur(); };
  $('fReset').title=fTab==='free'?'Reset liquify':'Reset face and iris adjustments';
  $('fReset').onclick=()=>{
    if(fTab==='free'){
      if(!state.fieldBox) return;
      pushUndo({kind:'free',box:state.fieldBox,patches:[fieldPatch(state.fieldBox)]});
      initField(); state.colorDirty=true; touch(); draw(); return;
    }
    const before=editState(); resetFace(); if(state.irisGeom) resetIrisGeom(); recordEdit(before); buildFacePanel(); state.colorDirty=true; draw(); };
  p.querySelectorAll('input[data-k]').forEach(el=>{
    const k=el.dataset.k, sv=el.nextElementSibling, unit=k==='irisHue'?'°':k==='irisAmt'?'%':'';
    el.value=state.fv[sideKeys(k)[0]];
    sv.textContent=el.value+unit;
    bindSlider(el,v=>{ for(const key of sideKeys(k)) state.fv[key]=v; sv.textContent=v+unit; state.colorDirty=true; draw(); if(k==='irisHue') tintHue(); },k==='irisHue'?defaultIrisHue:0);
  });
  syncFreeControls(); tintHue();
}
function syncFreeControls(){
  const free=state.view==='face' && fTab==='free';
  $('penOpacity').title=free?'Pressure controls strength':'Pressure controls opacity';
  $('mAdd').disabled=$('mSub').disabled=free;
}
function tintHue(){ const e=$('ihue'); if(!e) return; const [r,g,b]=hsv(state.fv.irisHue,0.9).map(c=>Math.round(c*255)); e.style.setProperty('--c',`rgb(${r},${g},${b})`); }

/* Mouth texture cropped to the lips. R = lip coverage, G = teeth, B = local highlights. */
const LIPS=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];
const INNER_LIPS=[78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191];
const MOUTH_DEF=[['hue','Hue',0,359],['amount','Intensity',0,100],['gloss','Gloss',0,100],['teeth','Teeth',0,100]];
const emptyMouth=()=>({hue:0,amount:0,gloss:0,teeth:0});
state.mouth=emptyMouth();
function buildMouth(){
  state.mouthBox=null;
  if(!state.face || !gl || colorErr) return;
  const distance=(i,j)=>Math.hypot(state.face[i][0]-state.face[j][0],state.face[i][1]-state.face[j][1]);
  const iod=distance(473,468), feather=Math.max(0.6,iod*0.009), pad=Math.ceil(4*feather);
  const xs=LIPS.map(i=>state.face[i][0]), ys=LIPS.map(i=>state.face[i][1]);
  const x=Math.max(0,Math.floor(Math.min(...xs))-pad), y=Math.max(0,Math.floor(Math.min(...ys))-pad);
  const w=Math.min(state.W,Math.ceil(Math.max(...xs))+pad)-x, h=Math.min(state.H,Math.ceil(Math.max(...ys))+pad)-y;
  if(w<=0 || h<=0) return;
  const canvas=()=>{
    const c=document.createElement('canvas'); c.width=w; c.height=h;
    return c.getContext('2d',{willReadFrequently:true});
  };
  const g=canvas(), mean=canvas();
  g.drawImage(state.img,-x,-y);
  const out=g.getImageData(0,0,w,h), pixels=out.data;
  const path=ring=>{
    const p=new Path2D();
    for(const i of ring) p.lineTo(state.face[i][0]-x,state.face[i][1]-y);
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
  upload(5,state.texMouth,out);
  state.mouthBox=[x/state.W,y/state.H,w/state.W,h/state.H]; state.colorDirty=true;
}
