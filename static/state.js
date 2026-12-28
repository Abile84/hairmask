/* ---------- state shared by the editor ---------- */
const HAIR_FINISH=[['shadows','Shadows'],['highlights','Highlights'],['shine','Shine'],['strand','Detail']];
function hairFinishDefaults(s){
  return Object.fromEntries(HAIR_FINISH.map(([k])=>[k+s,0]));
}
const $=id=>document.getElementById(id);
const cv=$('cv'), ctx=cv.getContext('2d');
const tmp=document.createElement('canvas'), tctx=tmp.getContext('2d');
const COLOR='rgb(255,40,90)';
const UNDO_BYTES=600e6;
const defaultRoots={...hairFinishDefaults(''),adaptive:false,professional:false,primary:0,secondary:0,level:5,hue:330,sat:75,light:0,amt:0};
const defaultTips={...hairFinishDefaults('2'),adaptive:false,professional:false,primary:0,secondary:0,level:7,enabled:false,hue2:35,sat2:75,light2:0,amt2:60,transition:50,feather:40};
const defaultLights={...hairFinishDefaults('3'),adaptive:true,professional:false,primary:0,secondary:0,level:9,enabled:false,hue3:38,sat3:60,light3:35,amt3:80};

/* Everything that more than one file changes, and the selections that lower files read.
   The fields are all listed here: sealed, so a misspelled name does not add one. */
const state=Object.seal({
  // photo and files
  file:null, baseName:'mask', img:null, W:0, H:0, precise:1,
  projHandle:null,        // project file opened or last saved: Save project overwrites it
  starting:true, busy:false, job:0, tModel:null,
  opening:0,              // only the latest file requested may replace the editor contents
  photoRequests:new AbortController(),   // model requests for the open photo
  dirty:false, edited:false,   // unsaved mask, unsaved project
  revision:0,
  undo:[], redo:[], undoBytes:0, looks:[],

  // masks and brush
  layers:{}, irisFix:null,
  size:80, hard:60, mode:'add', freeTool:'push',
  strokeC:null, sctx:null,     // current stroke coverage, grayscale, max of the dabs
  ptr:null, stroke:null, pan:null, spaceDown:false,

  // view
  s:1, ox:0, oy:0, dpr:1, zoomAnim:0, preFaceView:null,
  opac:0.5, view:'over', cTab:'hair', fTab:'eyes', makeupZone:'cheeks',
  split:false, splitX:0.5, splitDrag:false, showOrig:false,   // before/after

  // hair and skin
  roots:{...defaultRoots}, tips:{...defaultTips},
  lights:{...defaultLights}, lightsBrush:true,   // third shade, painted on the layer of the same name
  sk:{}, skinBm:null, skinErr:'', moleTool:false,

  // faces[0] is the largest
  faces:[{}], faceIndex:0,
  // selected face: faces.js swaps these fields when another face is selected
  face:null, fv:{}, irisData:null, irisGeom:null, irisAng:0,
  mouth:null, mouthBox:null,
  makeup:null, makeupPoints:null, makeupBox:null, detailTiles:null, contours:null,
  guardCache:null, texGuard:null, texMouth:null, texMakeup:null,

  // face tools
  faceErr:'', irisHandlesOn:true, irisShow:false, irisDrag:null, lastCentre:null,
  makeupShow:false, makeupBypass:false,
  shownFace:0, hoverFace:-1,   // face selected by the user while each one is drawn; face under the pointer

  // renderer
  colorErr:'',
  colorDirty:true, maskTexDirty:true, irisTexDirty:true, skinTexDirty:true, bandsDirty:true,
  texMoles:null, cachedMoles:null,
  fieldBox:null,
  warpOn:false,           // liquify shown (face view and export)
});
function activeLayer(){
  if(!state.img || state.busy || state.showOrig) return null;
  if(state.view==='face' && state.fTab==='free' && !state.colorErr) return freeLayer;
  if(state.view==='face') return state.fTab==='iris' && !state.irisHandlesOn ? state.layers.iris : null;
  if(inMakeup() || (state.view==='color' && state.cTab==='mouth')) return null;
  if(state.view==='color' && state.cTab==='hair' && state.lights.enabled && state.lightsBrush) return state.layers.lights;
  return state.layers[state.view==='color' && state.cTab==='skin' ? 'skin' : 'hair'];
}
function touch(mask=false){   // changes since the last project save; mask: the hair mask, which can also be saved alone
  if(!state.img) return;
  if(mask) state.dirty=true; else state.edited=true;
  state.revision++; hooks.changed();
}
// Calls towards files loaded later, which set their function here.
const hooks={
  render(){},    // canvas.js: paint the canvas
  changed(){},   // autosave.js: there is work to save
  idle(){},      // autosave.js: the editor is no longer busy
};
let raf=0;
function draw(){ raf||=requestAnimationFrame(()=>{ raf=0; hooks.render(); }); }
function inMakeup(){ return state.view==='color' && state.cTab==='makeup'; }

function editingFreckles(){
  return inMakeup() && state.makeupZone==='freckles' && $('paintFreckles').getAttribute('aria-pressed')==='true';
}
// Stands for the Liquify field where a brush expects a layer.
const freeLayer={name:'free'};
