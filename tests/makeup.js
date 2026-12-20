// Exercise the real face and skin masks on all three local makeup portraits.
async function testMakeup(){
  const wait=()=>new Promise(resolve=>setTimeout(resolve,50));
  while(starting) await wait();
  precise=0;
  for(let i=0;i<3;i++){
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
    for(const key of EYE_PRODUCTS){
      $('makeupZone').value=key;
      $('makeupZone').dispatchEvent(new Event('change'));
      check($('shape_x').offsetHeight && $('cpanel').scrollWidth<=$('cpanel').clientWidth,'panel');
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
      for(const field in SHAPE_CONTROLS){
        slide('shape_'+field,35);
        check(!same(render(),applied),key+' '+field);
        doUndo(); check(same(render(),applied),'undo '+field);
      }
      slide('shape_soft',20);
    }
    const combined=render();
    check(mouthBox,'mouth detection');
    const [mx,my,mw,mh]=mouthBox.map((v,k)=>Math.round(v*(k%2?H:W)));
    const lips=(exporting=false)=>render(exporting,[mx,H-my-mh,mw,mh]);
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
    const brightness=pixels=>pixels.reduce((sum,n)=>sum+n,0);
    check(!same(natural,matte) && brightness(gloss)>brightness(matte),'lip finish');
    check(same(combined,render()),'lip effect stays away from eyes');
    $('makeupShow').click();
    check(!same(lips(),gloss) && same(lips(true),gloss),'lip guide');
    $('makeupBypass').click();
    check(same(lips(),natural) && same(lips(true),gloss),'lip comparison');
    check(same(render(),bare) && same(render(true),combined),'comparison');
    let project;
    await wait();
    projHandle={createWritable:async()=>({write:b=>project=b,close:async()=>{}})};
    await saveProject(); check(project,'save');
    await openProject(project);
    for(let n=0;n<400 && !layers.skin;n++) await wait();
    check(same(render(),combined) && same(lips(),gloss),'reopen');
    $('makeupReset').click();
    check(same(render(),bare) && gl.getError()===gl.NO_ERROR,'reset');
  }
  return 'PASS';
}
