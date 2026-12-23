async function contactSheets(numbers){
  const load=async path=>createImageBitmap(await (await fetch(path)).blob());
  for(const n of numbers){
    const source=await load('/source/'+n), alpha=await load('/alpha/'+n);
    if(source.width!==alpha.width || source.height!==alpha.height) throw Error('size '+n);
    const scale=Math.min(1,640/Math.max(source.width,source.height));
    W=Math.round(source.width*scale); H=Math.round(source.height*scale);
    img=await createImageBitmap(source,{resizeWidth:W,resizeHeight:H,resizeQuality:'high'});
    const mask=document.createElement('canvas'), sheet=document.createElement('canvas');
    mask.width=W; mask.height=H;
    const layer=makeLayer('hair',mask,new Uint8Array(W*H)), ctx=layer.ctx;
    ctx.drawImage(alpha,0,0,W,H);
    const pixels=ctx.getImageData(0,0,W,H);
    for(let i=0;i<W*H;i++) pixels.data[i*4+3]=pixels.data[i*4];
    ctx.putImageData(pixels,0,0);
    readAlpha(layer,0,0,W,H); maskChanged(); initColor();
    sheet.width=4*W; sheet.height=H;
    const g=sheet.getContext('2d');
    g.drawImage(img,0,0);
    for(const [index,level] of [2,9,4].entries()){
      roots={...defaultRoots,adaptive:true,professional:true,amt:100,level};
      tips={...defaultTips,enabled:index===2,adaptive:true,professional:true,amt2:100,level:8,primary:4,secondary:3,feather:85};
      colorDirty=true;
      if(!renderColor(true)) throw Error(colorErr);
      g.drawImage(glC,W*(index+1),0);
    }
    const response=await fetch('/sheet/'+n,{method:'POST',body:await new Promise(r=>sheet.toBlob(r))});
    if(!response.ok) throw Error('sheet '+n);
    source.close(); alpha.close(); img.close();
  }
  return 'PASS';
}
