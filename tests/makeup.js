// Exercise the real face and skin masks on all three local makeup portraits.
async function testMakeup(count=3){
  const wait=()=>new Promise(resolve=>setTimeout(resolve,50));
  while(starting) await wait();
  precise=0;
  let previousPreset;
  for(let i=0;i<count;i++){
    const check=(ok,name)=>{ if(!ok) throw Error('Photo '+(i+1)+' '+name+' '+$('err').textContent); };
    const response=await fetch('/makeup-photo/'+i);
    check(response.ok,'missing fixture');
    let blob=await response.blob();
    // Bound SwiftShader memory during repeated readbacks and project reloads.
    const source=await createImageBitmap(blob);
    const scale=1280/Math.max(source.width,source.height);
    if(scale<1){
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(source.width*scale);
      canvas.height=Math.round(source.height*scale);
      canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
      blob=await new Promise(resolve=>canvas.toBlob(resolve,blob.type,.98));
    }
    source.close();
    await openFile(new File([blob],i===0?'portrait.png':'portrait.jpg',{type:blob.type}));
    for(let n=0;n<1000 && (busy||!face||!layers.skin);n++) await wait();
    check(face && layers.skin && layers.hair,'segmentation');
    setView('color'); setCTab('makeup');
    // Read just the eye region to keep comparisons cheap on large photos.
    const d=Math.hypot(face[468][0]-face[473][0],face[468][1]-face[473][1]);
    const x=Math.max(0,Math.floor((face[468][0]+face[473][0])/2-d));
    const y=Math.max(0,Math.floor(H-(face[468][1]+face[473][1])/2-.5*d));
    const w=Math.min(W-x,Math.ceil(2*d)), h=Math.min(H-y,Math.ceil(1.15*d));
    function render(exporting=false,box=[x,y,w,h]){
      colorDirty=true; check(renderColor(exporting),colorErr);
      const pixels=new Uint8Array(box[2]*box[3]*4);
      gl.readPixels(...box,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return pixels;
    }
    const same=(a,b)=>a.every((v,n)=>v===b[n]);
    const slide=(id,value)=>{
      $(id).value=value; $(id).dispatchEvent(new Event('input'));
    };
    const bare=render();
    if(previousPreset){
      await openAny(previousPreset);
      check(makeup.mascara.amount===85 && !same(render(),bare),'transfer to next portrait');
      doUndo(); check(same(render(),bare),'undo transfer');
    }
    check(mouthBox,'mouth detection');
    const [mx,my,mw,mh]=mouthBox.map((v,k)=>Math.round(v*(k%2?H:W)));
    const lips=(exporting=false)=>render(exporting,[mx,H-my-mh,mw,mh]);
    const bareMouth=lips(); // The crop includes skin around the lips.

    const oldBase=makeupSettings({base:{amount:45,hex:'#aa8866'}}).base;
    check(oldBase.amount===45 && oldBase.hex==='#aa8866' &&
      Object.keys(BASE_CONTROLS).every(k=>oldBase[k]===0),'legacy foundation');
    $('makeupZone').value='base';
    $('makeupZone').dispatchEvent(new Event('change'));
    check($('matchSkin').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'foundation panel');
    $('makeupHex').value='#963822';
    $('makeupHex').dispatchEvent(new Event('change'));
    $('matchSkin').click();
    const shade=makeup.base.hex;
    check(shade!=='#963822' && shade===skinStats() && same(bare,render()),'sample skin');
    doUndo(); check(makeup.base.hex==='#963822','undo sample');
    $('matchSkin').click();
    slide('makeupAmount',80);
    const tintBase=render();
    check(!same(tintBase,bare),'foundation tint');
    slide('shape_coverage',75);
    const dense=render();
    check(!same(dense,tintBase),'foundation coverage');
    slide('shape_evenness',85);
    const even=render();
    check(!bandsDirty && !same(dense,even),'foundation smoothing');
    doUndo(); check(same(dense,render()),'undo foundation smoothing');
    slide('shape_evenness',85);
    const brightness=pixels=>pixels.reduce((sum,n)=>sum+n,0);
    slide('shape_finish',-90);
    const powder=render();
    slide('shape_finish',90);
    const glow=render();
    check(brightness(powder)<brightness(even) && brightness(even)<brightness(glow),'foundation finish');
    $('makeupShow').click();
    check(!same(glow,render()) && same(glow,render(true)),'foundation guide');
    $('makeupShow').click();
    slide('makeupTotal',0); check(same(bare,render()),'foundation total');
    doUndo(); check(same(glow,render()),'restore foundation');
    $('makeupZone').value='freckles';
    $('makeupZone').dispatchEvent(new Event('change'));
    check($('paintFreckles').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'freckle panel');
    slide('makeupAmount',90);
    const freckles=render();
    check(!same(freckles,glow) && same(freckles,render(true)),'freckle export');
    for(const field in FRECKLE_CONTROLS){
      slide('shape_'+field,75);
      check(!same(render(),freckles),'freckles '+field);
      doUndo(); check(same(render(),freckles),'undo freckles '+field);
    }
    slide('shape_density',-100);
    check(same(render(),glow),'manual only');
    $('paintFreckles').click();
    check(editingFreckles(),'manual tool');
    const spot=freckleDots({...makeup.freckles,density:100}).find(({x,y})=>
      x>0 && x<W && y>0 && y<H && layers.skin.ctx.getImageData(x,y,1,1).data[3]>200 &&
      layers.hair.ctx.getImageData(x,y,1,1).data[3]<50);
    check(spot,'skin for manual spot');
    const clickSpot=button=>{
      const [u,v]=warpFns().fwd([spot.x,spot.y]);
      const rect=cv.getBoundingClientRect();
      cv.dispatchEvent(new PointerEvent('pointerdown',{button,clientX:rect.left+ox+s*u,clientY:rect.top+oy+s*v}));
    };
    const full=()=>render(false,[0,0,W,H]);
    const noDots=full();
    clickSpot(0);
    check(!same(full(),noDots),'manual spot');
    clickSpot(2);
    check(same(full(),noDots),'remove spot');
    doUndo();
    slide('shape_density',35);
    const pattern=full();
    $('scatterFreckles').click();
    check(makeup.freckles.points.length===1 && !same(pattern,full()),'new pattern');
    doUndo(); check(same(pattern,full()),'restore pattern');
    $('scatterFreckles').click();
    const auto=freckleDots(makeup.freckles).find(dot=>dot.id!=null &&
      dot.x>=0 && dot.x<W && dot.y>=0 && dot.y<H);
    placeFreckle([auto.x,auto.y],true);
    check(makeup.freckles.hidden.includes(auto.id),'remove generated spot');
    for(const key of EYE_PRODUCTS){
      $('makeupZone').value=key;
      $('makeupZone').dispatchEvent(new Event('change'));
      const mascara=key==='mascara';
      const fields=mascara?MASCARA_CONTROLS:SHAPE_CONTROLS;
      check($(mascara?'shape_length':'shape_x').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'panel');
      const before=render();
      $('makeupShow').click();
      const guide=render();
      check(!same(before,guide) && same(before,render(true)),key+' guide');
      $('makeupShow').click();
      slide('makeupAmount',85);
      const applied=render();
      check(!same(before,applied) && same(applied,render(true)),key+' export');
      for(const eye of Object.values(EYE)){
        const [ix,iy]=face[eye.iris].map(Math.floor);
        const p=4*((H-1-iy-y)*w+ix-x);
        check(p>=0 && p<bare.length && same(applied.subarray(p,p+3),bare.subarray(p,p+3)),key+' iris');
        const anchor=key==='eyeLight'?eye.c[1]:key==='pencil'?eye.lo:eye.up;
        const [ax,ay]=face[anchor].map(Math.floor);
        const radius=Math.ceil(d*(LINERS.includes(key)?.09:.18));
        let changed=0;
        for(let row=H-1-ay-y-radius;row<=H-1-ay-y+radius;row++){
          for(let col=ax-x-radius;col<=ax-x+radius;col++){
            const j=4*(row*w+col);
            const delta=applied[j+1]-before[j+1];
            if(key==='eyeLight'?delta>3:Math.abs(delta)>3) changed++;
          }
        }
        check(changed>3,key+' coverage '+eye.iris+' pixels '+changed);
      }
      for(const field in fields){
        slide('shape_'+field,35);
        check(!same(render(),applied),key+' '+field);
        doUndo(); check(same(render(),applied),'undo '+field);
      }
      if(mascara){
        slide('shape_lower',100);
        const lower=render();
        for(const eye of Object.values(EYE)){
          const [cx,cy]=face[eye.lo].map(Math.floor);
          const r=Math.ceil(d*.12);
          let changed=0;
          for(let row=H-1-cy-y-r;row<=H-1-cy-y+r;row++){
            for(let col=cx-x-r;col<=cx-x+r;col++){
              const j=4*(row*w+col);
              if(Math.abs(lower[j]-applied[j])>2) changed++;
            }
          }
          check(changed>2,'lower lashes '+eye.iris);
        }
        slide('shape_length',45);
        slide('shape_curl',55);
        slide('shape_thickness',25);
        slide('shape_density',30);
        const styled=render();
        $('shape_curl').dispatchEvent(new MouseEvent('dblclick'));
        check(makeup.mascara.curl===0 && !same(render(),styled),'reset curl');
        doUndo(); check(same(render(),styled),'undo curl reset');
        check(same(styled,render(true)),'styled mascara export');
      }else slide('shape_soft',20);
    }
    const eyesOnly=render();
    $('makeupZone').value='brows';
    $('makeupZone').dispatchEvent(new Event('change'));
    check($('browPalette').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'brow panel');
    slide('makeupAmount',90);
    const tint=render();
    check(!same(tint,eyesOnly),'brow tint');
    $('browPalette').lastElementChild.click();
    check(!same(tint,render()),'brow palette');
    doUndo(); check(same(tint,render()),'undo palette');
    for(const field in BROW_CONTROLS){
      slide('shape_'+field,80);
      check(!same(tint,render()),'brow '+field);
      doUndo(); check(same(tint,render()),'undo brow '+field);
    }
    for(const field in BROW_CONTROLS) slide('shape_'+field,65);
    const combined=render();
    for(const ids of BROWS){
      const [cx,cy]=face[ids[2]].map(Math.floor);
      const r=Math.ceil(.13*d);
      let changes=0;
      for(let row=H-1-cy-y-r;row<=H-1-cy-y+r;row++){
        for(let col=cx-x-r;col<=cx-x+r;col++){
          const j=4*(row*w+col);
          if(Math.abs(combined[j]-eyesOnly[j])>3) changes++;
        }
      }
      check(changes>3,'brow coverage '+ids[2]);
    }
    $('makeupShow').click();
    check(!same(combined,render()) && same(combined,render(true)),'brow guide');
    $('makeupShow').click();
    const natural=lips();
    $('makeupZone').value='lips';
    $('makeupZone').dispatchEvent(new Event('change'));
    slide('makeupAmount',90);
    slide('shape_coverage',75);
    slide('shape_edge',45);
    slide('shape_finish',-90);
    const matte=lips();
    slide('shape_finish',90);
    const gloss=lips();
    check(!same(natural,matte) && brightness(gloss)>brightness(matte),'lip finish');
    check(same(combined,render()),'lip effect stays away from eyes');
    $('makeupShow').click();
    check(!same(lips(),gloss) && same(lips(true),gloss),'lip guide');
    $('makeupBypass').click();
    check(same(lips(),bareMouth) && same(lips(true),gloss),'lip comparison');
    check(same(render(),bare) && same(render(true),combined),'comparison');
    let project;
    await wait();
    projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
    await saveProject(); check(project,'save');
    await openProject(project);
    for(let n=0;n<400 && !layers.skin;n++) await wait();
    check(makeup.mascara.lower===100 && makeup.mascara.length===45 && makeup.mascara.curl===55 &&
      makeup.mascara.thickness===25 && makeup.mascara.density===30,'mascara reopen');
    check(makeup.freckles.seed===2 && makeup.freckles.points.length===1 &&
      makeup.freckles.hidden.includes(auto.id),'freckle reopen');
    check(makeup.base.hex===shade && makeup.base.finish===90 && makeup.base.evenness===85 &&
      makeup.base.coverage===75,'foundation reopen');
    check(same(render(),combined) && same(lips(),gloss),'reopen');
    const picker=window.showSaveFilePicker;
    const projectHandle=projHandle, prior=edited;
    try{
      window.showSaveFilePicker=async({suggestedName})=>({
        createWritable:async()=>({write:b=>previousPreset=new File([b],suggestedName),close:async()=>{}})
      });
      await $('presetSave').onclick();
    }finally{ window.showSaveFilePicker=picker; }
    check(previousPreset?.name.endsWith('.hmlook') && projHandle===projectHandle && edited===prior,'preset save');
    const data=JSON.parse(await previousPreset.text());
    check(Object.keys(data).sort().join(',')==='format,makeup,version' &&
      !('points' in data.makeup.freckles) && data.makeup.freckles.seed===2,'portable data');
    const previous=JSON.stringify(makeup), nUndo=undo.length;
    for(const bad of ['{',JSON.stringify({...data,version:99}),JSON.stringify({...data,makeup:{total:50}}),
      JSON.stringify({...data,makeup:{...data.makeup,mascara:{...data.makeup.mascara,curl:300}}})]){
      await openAny(new File([bad],'invalid.hmlook'));
      check($('err').textContent && previous===JSON.stringify(makeup) && undo.length===nUndo,'reject invalid preset');
    }
    $('makeupReset').click();
    check(same(render(),bare) && gl.getError()===gl.NO_ERROR,'reset');
    // The sample suite has one portrait. Change the framing and rerun the
    // detector so the target has different image dimensions and landmarks.
    if(count===1){
      const canvas=document.createElement('canvas');
      canvas.width=W+140; canvas.height=H+40;
      canvas.getContext('2d').drawImage(img,115,30);
      const target=await new Promise(resolve=>canvas.toBlob(resolve));
      await openFile(new File([target],'target.png',{type:'image/png'}));
      for(let n=0;n<1000 && (busy||!face||!layers.skin);n++) await wait();
      check(face && layers.skin && layers.hair,'second frame');
    }
    const targetFace=face, targetLayers=layers;
    const originalRed=sk.red, originalEye=fv.eyeSizeR;
    sk.red=12; fv.eyeSizeR=14;
    makeup.freckles.points=[[.35,.42]];
    const beforePreset=JSON.stringify(editState()), clean=full();
    setView('over');
    await openAny(previousPreset);
    const withPreset=full();
    check(inMakeup() && edited && face===targetFace && layers===targetLayers &&
      sk.red===12 && fv.eyeSizeR===14 && makeup.freckles.points[0][0]===.35,'target retained');
    check(JSON.stringify(portableMakeup(makeup))===JSON.stringify(data.makeup) &&
      !same(clean,withPreset) && same(withPreset,render(true,[0,0,W,H])),'preset render');
    doUndo();
    check(JSON.stringify(editState())===beforePreset && same(clean,full()),'single undo preset');
    sk.red=originalRed; fv.eyeSizeR=originalEye;
  }
  return 'PASS';
}
