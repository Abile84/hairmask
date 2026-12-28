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
  if(view==='color' && cTab==='hair' && lights.enabled && lightsBrush) return layers.lights;
  return layers[view==='color' && cTab==='skin' ? 'skin' : 'hair'];
}
let strokeC=null, sctx=null;             // current stroke coverage, grayscale, max of the dabs
const defaultRoots={...hairFinishDefaults(''),adaptive:false,professional:false,primary:0,secondary:0,level:5,hue:330,sat:75,light:0,amt:0};
const defaultTips={...hairFinishDefaults('2'),adaptive:false,professional:false,primary:0,secondary:0,level:7,enabled:false,hue2:35,sat2:75,light2:0,amt2:60,transition:50,feather:40};
const defaultLights={...hairFinishDefaults('3'),adaptive:true,professional:false,primary:0,secondary:0,level:9,enabled:false,hue3:38,sat3:60,light3:35,amt3:80};
let roots={...defaultRoots};
let tips={...defaultTips};
let lights={...defaultLights}, lightsBrush=true;   // third shade, painted on the layer of the same name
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
