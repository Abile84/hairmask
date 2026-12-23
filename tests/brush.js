async function testBrush(ultraOnly=false){
  const check=(ok,name)=>{ if(!ok) throw Error(name+' '+$('err').textContent); };
  const key=k=>dispatchEvent(new KeyboardEvent('keydown',{key:k}));
  const alpha=(name,x,y)=>layers[name].ctx.getImageData(x,y,1,1).data[3];
  const snapshot=name=>layers[name].c.toDataURL();
  const paint=(x,y,mode='add')=>{
    setMode(mode);
    const [u,v]=warpFns().fwd([x,y]);
    const pos={clientX:ox+s*u,clientY:oy+s*v,pointerId:1,button:0};
    cv.dispatchEvent(new PointerEvent('pointerdown',pos));
    cv.dispatchEvent(new PointerEvent('pointermove',{...pos,clientX:pos.clientX+s*2}));
    cv.dispatchEvent(new PointerEvent('pointerup',pos));
  };
  cv.setPointerCapture=()=>{}; // synthetic pointer events
  const splashImage=splash.querySelector('img');
  check(!splash.classList.contains('visible'),'no immediate splash');
  const portrait=await (await fetch('/portrait')).blob();
  const photo=new File([portrait],'portrait.jpg',{type:'image/jpeg'});
  const queued=starting;
  openAny(photo);
  if(queued) check(pendingFile===photo && !img,'queue during startup');
  await splashImage.decode();
  check(splashImage.naturalWidth===1200 && splashImage.naturalHeight===800,'splash asset');
  await new Promise(r=>setTimeout(r,350));
  if(starting){
    check(getComputedStyle(splash).opacity==='1','slow startup splash');
    check(getComputedStyle(splash).pointerEvents==='none','nonblocking splash');
  }
  // Cold model startup can exceed a minute on memory-constrained machines.
  for(let i=0;i<1800 && (busy||!layers.skin||!layers.iris);i++) await new Promise(r=>setTimeout(r,100));
  check(layers.hair&&layers.skin&&layers.iris,'models');
  check(!starting && !pendingFile && file===photo && !splash.isConnected,'startup complete');
  check(renderColor(),colorErr);
  let project;
  if(ultraOnly){
    check(!$('ultra').classList.contains('hide'),'Ultra unavailable');
    await testUltra();
    return 'PASS';
  }
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  const legacy=project;
  setSize(14); setHard(60);
  const hair=snapshot('hair'), skin=snapshot('skin'), iris=snapshot('iris');
  const sample=(pressure,x=24,pointerType='pen')=>({
    clientX:ox+s*x,clientY:oy+s*24,pointerId:7,button:0,pointerType,pressure
  });
  const send=(type,pos)=>cv.dispatchEvent(new PointerEvent('pointer'+type,pos));
  const tap=pos=>{ send('down',pos); send('up',{...pos,pressure:0}); };
  const coverage=(x=24)=>sctx.getImageData(x,24,1,1).data[0];
  const partial=v=>Math.abs(v-90)<=1; // 255 * 0.5^1.5
  setSize(32); setHard(100);
  tap(sample(.5,24,'mouse'));
  check(!$('penSize').offsetWidth && coverage(36)===255,'mouse ignores pressure');
  doUndo();
  const barWidth=$('bar').scrollWidth;
  send('down',sample(.5));
  check($('bar').scrollWidth<=barWidth,'pen toolbar width');
  check($('penSize').offsetWidth && $('penOpacity').offsetWidth,'show pen controls');
  check(partial(coverage()) && !coverage(36),'pressure size and opacity');
  const move=new PointerEvent('pointermove',sample(.5));
  move.getCoalescedEvents=()=>[sample(.5,52),sample(.5),sample(.5,52),sample(.5)];
  cv.dispatchEvent(move);
  check(partial(coverage(40)) && partial(coverage()),'coalesced passes use maximum');
  send('move',sample(1));
  check(coverage(36)===255,'stationary pressure increase');
  send('up',sample(0)); doUndo();
  send('down',sample(.2));
  const ramp=new PointerEvent('pointermove',sample(.2,120));
  ramp.getCoalescedEvents=()=>[sample(1,72),sample(.2,120)];
  cv.dispatchEvent(ramp);
  check(coverage(72)===255 && coverage(24)<coverage(48) && coverage(48)<coverage(72)
    && coverage(96)>coverage(120),'interpolated pen pressure');
  send('up',sample(0,120)); doUndo();
  $('penSize').click(); tap(sample(.5));
  check(partial(coverage(36)) && localStorage.getItem('hairmask.penSize')==='0','opacity only');
  doUndo(); $('penSize').click(); $('penOpacity').click();
  tap(sample(.5));
  check(coverage()===255 && !coverage(36),'size only');
  doUndo(); $('penOpacity').click();
  tap(sample(0)); check(!undo.length && snapshot('hair')===hair,'zero pressure');
  setSize(14); setHard(60);
  paint(12,12);
  check(alpha('hair',12,12)===255 && undo.length===1,'hair');
  setView('color'); setCTab('skin'); paint(30,30);
  check(alpha('skin',30,30)===255 && undo.length===2,'skin');
  setMode('sub'); tap({...sample(.5,30),clientY:oy+s*30});
  check(partial(255-alpha('skin',30,30)),'skin pen removal'); doUndo();
  paint(30,30,'sub'); check(!alpha('skin',30,30),'remove skin'); doUndo();
  setView('face'); document.querySelector('[data-tab=nose]').click();
  check(fv.protect && $('fProtect').classList.contains('on'),'guard default');
  check($('fpanel').scrollWidth<=$('fpanel').clientWidth,'shield fits panel');
  const moved=ids=>{
    const {fwd}=warpFns();
    return Math.max(...ids.map(i=>{
      const p=face[i], q=fwd(p);
      return Math.hypot(q[0]-p[0],q[1]-p[1]);
    }));
  };
  const eyes=[...EYE.R.ring,...EYE.L.ring], adjacent=[...eyes,...LIPS,205,425];
  const pixels=()=>{
    colorDirty=true; check(renderColor(),colorErr);
    const data=new Uint8Array(W*H*4);
    gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,data);
    return data;
  };
  const originalFace=pixels();
  for(const [key,target,fixed] of [['eyeInnerR',133,33],['eyeOuterR',33,133],['eyeOuterL',263,362],['eyeInnerL',362,263]]){
    fv[key]=100;
    check(moved([target])>1 && moved([fixed,468,473])<.1,'corner '+key);
    fv[key]=0;
  }
  for(const [key,target] of [['faceHeight',152],['faceScaleX',234],['temples',127]]){
    fv[key]=100;
    check(moved([target])>1,'structure '+key);
    fv[key]=0;
  }
  fv.irisAmt=100;
  const tinted=pixels();
  let pigment=0;
  for(let i=0;i<tinted.length;i+=4){
    const change=Math.max(...[0,1,2].map(c=>Math.abs(tinted[i+c]-originalFace[i+c])));
    if(change>4) pigment++;
    if(Math.min(...originalFace.subarray(i,i+3))>225) check(change<=1,'iris highlight');
  }
  check(pigment>10,'iris pigmentation');
  fv.irisAmt=0;
  const pixelDiff=(data,ids)=>Math.max(...ids.map(i=>{
    const [x,y]=face[i].map(Math.floor), index=4*((H-1-y)*W+x);
    return Math.max(...[0,1,2].map(c=>Math.abs(data[index+c]-originalFace[index+c])));
  }));
  for(const [k] of FACE_DEF.nose.ctl){
    for(const v of [-100,100]){
      fv[k]=v;
      check(moved(adjacent)<.01,'protect neighbours '+k);
    }
    fv[k]=0;
  }
  fv.mouthSize=100; check(moved(NOSE)<.01 && moved(LIPS)>1,'mouth guard'); fv.mouthSize=0;
  fv.eyeSizeR=100; check(moved([...NOSE,...BROWS.flat()])<.01 && moved(eyes)>1,'eye guard'); fv.eyeSizeR=0;
  fv.noseSize=100;
  const guarded=pixels(), noseMove=moved(NOSE);
  check(pixelDiff(guarded,adjacent)<=1 && pixelDiff(guarded,NOSE)>1,'protected pixels');
  key('d');
  check(!fv.protect && moved(adjacent)>1 && Math.abs(moved(NOSE)-noseMove)<.1,'guard comparison');
  check(pixelDiff(pixels(),adjacent)>1,'legacy pixels');
  doUndo(); check(fv.protect && moved(adjacent)<.01,'undo guard');
  Object.assign(fv,{noseWidth:100,noseY:-100,noseLen:100});
  const extreme=warpFns();
  for(let j=face[6][1];j<face[0][1];j+=2) for(let i=face[129][0];i<face[358][0];i+=2){
    const q=extreme.inv(extreme.fwd([i,j]));
    check(Math.hypot(q[0]-i,q[1]-j)<.25,'combined nose inverse');
  }
  const combined=pixels();
  check(pixelDiff(combined,adjacent)<=1,'combined guard');
  colorDirty=true; renderColor(true);
  const exported=new Uint8Array(combined.length);
  gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,exported);
  check(exported.every((v,i)=>v===combined[i]),'protected export');
  resetFace();
  document.querySelector('[data-tab=iris]').click();
  check(!activeLayer(),'handles');
  key('h'); check(activeLayer()===layers.iris,'iris brush');
  setMode('add'); tap(sample(.5));
  check(partial(alpha('iris',24,24)),'iris pen'); doUndo();
  paint(40,40);
  check(alpha('iris',40,40)===255 && undo.length===3,'iris');
  paint(40,40,'sub'); check(!alpha('iris',40,40),'remove');
  paint(20,20); doUndo(); doUndo();
  check(alpha('iris',40,40)===255 && !alpha('iris',20,20),'undo expanded patch');
  irisGeom.L.c[0]+=5; paintIris();
  check(alpha('iris',40,40)===255,'ellipse moved');
  resetIrisGeom(); check(alpha('iris',40,40)===255,'ellipse reset');
  setView('over'); doUndo(); doUndo(); doUndo();
  check(!undoBytes && !irisFix && snapshot('iris')===iris && snapshot('skin')===skin && snapshot('hair')===hair,'undo all layers');
  setView('color'); setCTab('skin'); paint(24,24);
  setView('face'); fv.eyeSizeL=80; fv.irisAmt=90;
  const [x,y]=irisGeom.L.c;
  paint(x,y,'add'); check(alpha('iris',x,y)===255,'add over pupil');
  paint(x,y,'sub'); paint(36,36);
  check(!alpha('iris',x,y) && alpha('iris',36,36)===255,'warped iris');
  key('a'); colorDirty=true; renderColor(); const overlay=glC.toDataURL();
  colorDirty=true; renderColor(true); const output=glC.toDataURL();
  check(overlay!==output,'preview overlay');
  key('a'); renderColor(); check(output===glC.toDataURL(),'export');
  const editedSkin=snapshot('skin'), editedIris=snapshot('iris');
  await runModel();
  check(snapshot('skin')===editedSkin && snapshot('iris')===editedIris && undo.length===4,'recompute hair');
  await saveProject();
  check(project!==legacy,'project save');
  fv.protect=false;
  await openProject(project);
  check(fv.protect,'guard project');
  check(!undo.length && !undoBytes && layers.skin?.modified && irisFix,'project load');
  check(snapshot('skin')===editedSkin && snapshot('iris')===editedIris && snapshot('hair')===hair,'roundtrip');
  paint(36,36,'sub'); doUndo(); check(snapshot('iris')===editedIris,'undo after reopen');
  await openProject(legacy);
  check(!irisFix && snapshot('iris')===iris,'old project');
  setView('color'); document.querySelector('[data-ctab=mouth]').click();
  check(mouthBox && !activeLayer() && $('cpanel').offsetWidth<=400,'mouth panel');
  const adjust=(k,v)=>{
    const slider=document.querySelector('#cpanel [data-sk='+k+']');
    slider.value=v; slider.dispatchEvent(new Event('input'));
  };
  const rendered=(exporting=false)=>{
    colorDirty=true; check(renderColor(exporting),colorErr);
    return glC.toDataURL();
  };
  const original=rendered();
  adjust('hue',330); adjust('amount',70);
  const lipstick=rendered();
  check(lipstick!==original,'lip colour');
  setCTab('makeup');
  $('makeupZone').value='lips';
  $('makeupZone').dispatchEvent(new Event('change'));
  const slide=(id,value)=>{
    $(id).value=value; $(id).dispatchEvent(new Event('input'));
  };
  check($('shape_finish').offsetHeight && !$('shape_x').offsetHeight &&
    $('cpanel').scrollWidth<=$('cpanel').clientWidth && $('cpanel').offsetWidth<=400,'lip controls');
  slide('makeupAmount',90);
  const tint=rendered();
  check(tint!==lipstick,'lip overlay');
  for(const field of Object.keys(LIP_CONTROLS)){
    for(const n of field==='coverage'?[80]:[-80,80]){
      slide('shape_'+field,n);
      check(rendered()!==tint && rendered()===rendered(true),'lip '+field+' '+n);
      doUndo(); check(rendered()===tint,'undo lip '+field);
    }
  }
  slide('shape_finish',100);
  adjust('gloss',100);
  const glossy=rendered();
  slide('shape_finish',0);
  check(rendered()===glossy,'no double gloss');
  slide('shape_finish',-100);
  check(rendered()!==glossy,'matte over gloss');
  $('makeupReset').click();
  adjust('gloss',0);
  check(rendered()===lipstick,'preserve mouth tint');
  setCTab('mouth');
  adjust('gloss',100); check(rendered()!==lipstick,'gloss');
  doUndo(); check(rendered()===lipstick,'undo gloss');
  adjust('teeth',100);
  const smile=rendered();
  check(smile===lipstick && rendered(true)===smile,'closed lips and export');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  $('mouthReset').click(); check(rendered()===original,'mouth reset');
  await openProject(project);
  check(mouth.amount===70 && mouth.teeth===100 && rendered()===smile,'mouth project');
  setCTab('skin');
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(layers.skin,'skin ready');
  const base=rendered();
  adjust('smooth',85);
  const smooth=rendered();
  check(smooth!==base && !bandsDirty,'skin smoothing');
  adjust('detail',-60); const soft=rendered();
  adjust('detail',60); const sharp=rendered();
  check(soft!==sharp && sharp!==smooth,'fine detail');
  adjust('circles',100);
  const skinResult=rendered();
  check(skinResult!==sharp && rendered(true)===skinResult,'under eyes and export');
  doUndo(); check(rendered()===sharp,'undo under eyes');
  adjust('circles',100);
  const [ex,ey]=face[EYE.R.lo];
  setSize(60); paint(ex,ey+12,'sub');
  check(rendered()!==skinResult,'skin brush');
  doUndo(); check(rendered()===skinResult,'restore skin bands');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  $('skReset').click(); check(rendered()===base,'skin reset');
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(sk.smooth===85 && sk.detail===60 && sk.circles===100 && rendered()===skinResult,'skin project');
  adjust('circles',-100);
  const circles=rendered();
  check(sk.circles===-100 && circles!==sharp && circles!==skinResult,'add circles');
  adjust('red',-80);
  const red=rendered();
  check(sk.red===-80 && red!==circles,'add redness');
  $('moleTool').click(); setSize(9);
  paint(...face[205]);
  const spot=rendered();
  check(sk.moles.length===1 && spot!==red && rendered(true)===spot,'mole and export');
  paint(...face[205],'sub');
  check(!sk.moles.length && rendered()===red,'remove mole');
  doUndo(); check(rendered()===spot,'undo mole removal');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(!moleTool && sk.moles.length===1 && rendered()===spot,'mole project');
  $('skReset').click(); adjust('smooth',85); adjust('detail',60); adjust('circles',100);
  check(rendered()===skinResult,'clear moles');
  check($('twoTone').classList.contains('hide'),'hair only');
  setCTab('hair');
  setSize(30); paint(35,H-45);
  const single=rendered();
  $('twoTone').click();
  check($('tips').offsetHeight && $('cpanel').offsetWidth<=400,'two-tone controls');
  slide('hue2',205); slide('amt2',85); slide('transition',42);
  slide('feather',0); const hardEdge=rendered();
  slide('feather',80); const gradient=rendered();
  check(hardEdge!==single && gradient!==hardEdge && rendered(true)===gradient,'hair gradient');
  doUndo(); check(rendered()===hardEdge,'undo feather');
  $('twoTone').click(); check(!$('tips').offsetHeight && rendered()===single,'single tone');
  doUndo(); check(rendered()===hardEdge,'undo toggle');
  const axis=layers.hair.axis;
  paint(35,H-12); rendered();
  check(layers.hair.axis!==axis,'update hair bounds');
  doUndo(); check(rendered()===hardEdge,'undo hair bounds');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  $('twoTone').click();
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(tips.enabled && tips.hue2===205 && tips.amt2===85 && tips.transition===42 &&
    tips.feather===0 && rendered()===hardEdge,'two-tone project');
  const hexInput=(s,value)=>{
    const el=$('hex'+s);
    el.value=value; el.dispatchEvent(new Event('change'));
  };
  setCTab('hair');
  hexInput('','543526');
  check($('pick').value==='#543526' && roots.amt===100 && roots.light<0,'brown HEX');
  const brown=rendered();
  hexInput('','wrong'); check($('hex').value==='#543526','invalid HEX');
  slide('pick','#111111'); slide('pick','#000000');
  $('pick').dispatchEvent(new Event('change'));
  check($('light').value==='-100' && $('sat').value==='0' && rendered()!==brown,'black');
  doUndo(); check(rendered()===brown,'one picker undo');
  slide('sat',0); check(rendered()!==brown,'desaturate');
  slide('light',100); check($('hex').value==='#FFFFFF','white');
  slide('amt',0); check(rendered()===hardEdge,'zero strength');
  hexInput('','#543526'); hexInput('2','#101820');
  const blend=rendered();
  check(rendered(true)===blend && blend!==brown,'independent colours');
  const engine=(suffix,mode)=>document.querySelector('#hairMode'+suffix+' [data-mode='+mode+']').click();
  check(!roots.adaptive && !tips.adaptive,'default free colour');
  engine('','adaptive');
  const adaptiveRoots=rendered(), profile=layers.hair.profile;
  check(adaptiveRoots!==blend && !tips.adaptive && profile.every((x,i)=>!i || x>profile[i-1]),'adaptive roots');
  doUndo(); check(rendered()===blend,'undo adaptive roots');
  engine('','adaptive'); engine('2','adaptive');
  const adaptive=rendered();
  check($('shadows').offsetHeight && $('strand2').offsetHeight &&
    $('cpanel').scrollWidth<=$('cpanel').clientWidth,'hair finish controls');
  slide('shadows',55); slide('highlights',25); slide('shine',80); slide('strand',50);
  slide('shadows2',-45); slide('highlights2',-35); slide('shine2',-60); slide('strand2',-30);
  const finished=rendered();
  check(finished!==adaptive && rendered(true)===finished,'hair finish export');
  $('strand').dispatchEvent(new MouseEvent('dblclick'));
  check(roots.strand===0 && tips.strand2===-30,'reset root detail');
  doUndo(); check(rendered()===finished,'undo hair detail');
  engine('','free');
  check(!$('shadows').offsetHeight && $('shine2').offsetHeight,'independent controls');
  doUndo();
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(roots.shadows===55 && tips.shine2===-60 && rendered()===finished,'hair finish project');
  for(const [key] of HAIR_FINISH){ slide(key,0); slide(key+'2',0); }
  check(rendered()===adaptive,'neutral hair finish');
  const currentProfile=layers.hair.profile;
  check(adaptive!==adaptiveRoots && rendered(true)===adaptive,'adaptive tips and export');
  slide('amt',0); slide('amt2',0);
  check(rendered()===single,'adaptive neutral');
  doUndo(); doUndo();
  hexInput('','#ebce95'); check(rendered()!==adaptive && currentProfile===layers.hair.profile,'reuse hair histogram');
  doUndo(); check(rendered()===adaptive,'undo adaptive colour');
  paint(35,H-12); rendered();
  check(currentProfile!==layers.hair.profile,'refresh hair histogram');
  doUndo(); check(rendered()===adaptive,'undo adaptive mask');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  engine('','free'); engine('2','free');
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(roots.adaptive && tips.adaptive && rendered()===adaptive,'adaptive project');
  setCTab('hair');
  engine('','professional');
  const natural=rendered();
  check(natural!==adaptive && $('chart').offsetHeight && !$('hex').offsetHeight &&
    $('hex2').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'natural chart');
  $('levels').lastElementChild.click();
  check(rendered()!==natural && roots.level===10,'change level');
  doUndo(); check(rendered()===natural,'undo level');
  engine('2','professional');
  $('levels2').firstElementChild.click();
  const naturalPair=rendered();
  function reflect(id,n){
    $(id).value=n;
    $(id).dispatchEvent(new Event('change'));
  }
  check($('secondary').disabled,'secondary needs primary');
  reflect('primary',4);
  const copper=rendered();
  check(copper!==naturalPair && !$('secondary').disabled,'primary copper');
  reflect('secondary',3);
  const goldenCopper=rendered();
  check(goldenCopper!==copper && $('shadeName').textContent.startsWith('5.43'),'secondary gold');
  reflect('primary',0);
  check(rendered()===naturalPair && $('secondary').disabled,'reset reflections');
  doUndo();
  check(rendered()===goldenCopper && $('secondary').value==='3','undo reflections');
  reflect('primary2',1);
  const chartResult=rendered();
  check(chartResult!==goldenCopper && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'independent tip reflection');
  check(chartResult!==natural && rendered(true)===chartResult,'natural tips and export');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  engine('','free'); engine('2','free');
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(roots.level===5 && tips.level===1 && roots.secondary===3 && tips.primary===1 && rendered()===chartResult,'reflections project');
  engine('','adaptive'); engine('2','adaptive');
  check(rendered()===adaptive,'restore custom shades');
  engine('','free'); engine('2','free');
  check(rendered()===blend,'return to free colour');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  restoreHair({hue:30,amt:0.6,lift:0.3,tips:{enabled:true,amt2:80,hue2:12}});
  check(roots.amt===60 && roots.oldLift===0.3 && tips.oldLift===0.3,'legacy lift');
  slide('light',-50); check(roots.oldLift==null && tips.oldLift===0.3,'legacy isolation');
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check($('hex').value==='#543526' && $('hex2').value==='#101820' && rendered()===blend,'HEX project');
  setView('face'); key('p'); setSize(90); setHard(60);
  check(activeLayer()===freeLayer && $('fpanel').scrollWidth<=$('fpanel').clientWidth,'free panel');
  const baseFace=rendered();
  const freePoint=(x,p=1)=>({...sample(p,x),clientY:oy+s*220});
  const push=p=>{
    send('down',freePoint(200,p)); send('move',freePoint(220,p)); send('up',freePoint(220,0));
    return fieldAt([210,220])[0];
  };
  const gentle=push(.5);
  doUndo(); check(!field && rendered()===baseFace,'undo push');
  check(gentle>0 && push(1)>gentle*2,'pressure on push');
  check(renderColor(),'incremental preview');
  const preview=glC.toDataURL(), pushed=rendered();
  check(preview===pushed,'incremental push');
  toggleSplit(); check(split && rendered()===pushed,'before/after'); toggleSplit();
  check(pushed!==baseFace && rendered(true)===pushed,'free export');
  const point=[210,220], map=warpFns(), back=map.inv(map.fwd(point));
  check(Math.hypot(back[0]-210,back[1]-220)<.1,'free inverse');
  key('g'); tap(freePoint(210));
  check(renderColor() && fieldAt([210,235])[1]>0 && glC.toDataURL()!==pushed,'inflate');
  const inflated=glC.toDataURL();
  check(rendered()===inflated,'incremental inflate');
  doUndo();
  send('down',freePoint(210));
  for(let n=9;n>0;n--) send('move',freePoint(210,n/10));
  send('up',freePoint(210,0));
  check(rendered()===inflated,'pressure release at rest');
  doUndo(); check(rendered()===pushed,'undo inflate');
  key('s'); tap(freePoint(210));
  check(fieldAt([210,235])[1]<0 && rendered()!==pushed,'deflate');
  doUndo(); check(rendered()===pushed,'undo deflate');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject();
  $('fReset').click(); check(rendered()===baseFace,'clear free');
  doUndo(); check(rendered()===pushed,'undo clear');
  await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(rendered()===pushed,'free project');
  key('t');
  check(inMakeup() && warpOn && !activeLayer() && rendered()===pushed,'neutral makeup');
  check($('cpanel').scrollWidth<=$('cpanel').clientWidth,'makeup fits panel');
  const zone=k=>{
    $('makeupZone').value=k;
    $('makeupZone').dispatchEvent(new Event('change'));
  };
  key('a');
  const masks=new Set();
  for(const [k] of MAKEUP_ZONES){
    zone(k);
    const overlay=rendered();
    check(overlay!==pushed && !masks.has(overlay),'distinct makeup mask '+k);
    masks.add(overlay);
  }
  check(rendered(true)===pushed,'exclude makeup guides');
  zone('cheeks');
  const maskPixels=pixels();
  key('a');
  const barePixels=pixels();
  for(const [a,b] of [[205,116],[425,345]]){
    const [x,y]=warpFns().fwd(face[a].map((v,i)=>(v+face[b][i])/2)).map(Math.floor);
    const offset=4*((H-1-y)*W+x);
    check(Math.abs(barePixels[offset]-maskPixels[offset])>5,'cheek coverage '+a);
  }
  $('makeupHex').value='#AF3053'; $('makeupHex').dispatchEvent(new Event('change'));
  slide('makeupAmount',80);
  const cheeks=rendered();
  check(cheeks!==pushed && makeup.cheeks.hex==='#af3053','cheek pigment');
  zone('lids'); slide('makeupAmount',60);
  let both=rendered();
  check(both!==cheeks && both===rendered(true),'combined makeup export');
  check(!$('shape_x').offsetHeight,'hide shape on lids');
  zone('lips');
  slide('makeupAmount',75);
  slide('shape_coverage',65);
  slide('shape_edge',-40);
  slide('shape_finish',50);
  both=rendered();
  for(const product of PRODUCTS){
    zone(product);
    const beforeShadow=CONTOURS.includes(product)?pixels():null;
    check($('shape_x').offsetHeight && $('cpanel').offsetWidth<=400 &&
      $('cpanel').scrollWidth<=$('cpanel').clientWidth,'product controls '+product);
    slide('makeupAmount',75);
    check(rendered()!==both,'apply '+product);
    if(beforeShadow){
      const after=pixels();
      let darkened=0;
      for(let i=0;i<after.length;i+=4){
        const change=beforeShadow[i]+beforeShadow[i+1]+beforeShadow[i+2]
          -after[i]-after[i+1]-after[i+2];
        if(change>9) darkened++;
      }
      check(darkened>20,'visible shadow '+product);
      key('a');
      check(rendered()!==rendered(true),'exclude contour preview '+product);
      key('a');
    }
    for(const field in SHAPE_CONTROLS){
      const before=rendered();
      slide('shape_'+field,35);
      check(rendered()!==before,'adjust '+product+' '+field);
      doUndo(); check(rendered()===before,'undo '+field);
      slide('shape_'+field,-25);
    }
    both=rendered();
    check(both===rendered(true),'export '+product);
    $('shape_size').dispatchEvent(new MouseEvent('dblclick'));
    check(makeup[product].size===0 && makeup[product].soft===-25,'reset size '+product);
    doUndo(); check(rendered()===both,'undo size reset '+product);
  }
  zone('mascara'); slide('makeupAmount',90);
  const lashes=rendered();
  check(lashes!==both && lashes===rendered(true),'warped mascara');
  doUndo(); check(rendered()===both,'undo warped mascara');
  zone('freckles'); slide('makeupAmount',85);
  const dotted=rendered();
  check(dotted!==both && dotted===rendered(true),'warped freckles');
  doUndo(); check(rendered()===both,'undo warped freckles');
  slide('makeupTotal',0); check(rendered()===pushed,'total zero');
  doUndo(); check(rendered()===both,'undo total');
  $('makeupBypass').click();
  check(rendered()===pushed && rendered(true)===both,'compare without makeup');
  projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
  await saveProject(); await openProject(project);
  for(let i=0;i<200 && !layers.skin;i++) await new Promise(r=>setTimeout(r,50));
  check(!makeupBypass && rendered()===both,'makeup roundtrip');
  check(makeup.lips.coverage===65 && makeup.lips.edge===-40 && makeup.lips.finish===50,'lip settings');
  const oldLips=makeupSettings({lips:{hex:'#aa3366',amount:45}}).lips;
  check(oldLips.amount===45 && oldLips.hex==='#aa3366' &&
    Object.keys(LIP_CONTROLS).every(k=>oldLips[k]===0),'legacy lips');
  $('makeupReset').click(); check(rendered()===pushed,'reset makeup');
  doUndo(); check(rendered()===both,'undo makeup reset');
  $('makeupReset').click(); setView('face');
  floatField=false; fieldAllocated=false; fieldDirty={...fieldBox};
  check(rendered()!==baseFace,'packed free');
  await openProject(legacy); check(!fieldBox,'no free in legacy');
  check(PRODUCTS.every(k=>makeup[k].amount===0 && makeup[k].size===0),'legacy makeup');
  check(makeup.mascara.amount===0 && Object.keys(MASCARA_CONTROLS).every(k=>makeup.mascara[k]===0),'legacy mascara');
  check(gl.getError()===gl.NO_ERROR,'WebGL');
  if(!$('ultra').classList.contains('hide')) await testUltra();
  return 'PASS';

  async function testUltra(){
    $('ultra').click();
    for(let i=0;i<600 && busy;i++) await new Promise(r=>setTimeout(r,50));
    check(!busy && precise===2 && !$('err').textContent,'ultra segmentation');
    const ultraMask=snapshot('hair');
    projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
    await saveProject();
    await openProject(project);
    check(precise===2 && snapshot('hair')===ultraMask,'ultra roundtrip');
    $('ultra').classList.add('hide');
    await openProject(project);
    check(precise===1 && snapshot('hair')===ultraMask,'ultra project without parser');
  }
}
