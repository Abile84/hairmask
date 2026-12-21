// Run the actual colour pass on strips with known lightness and mask edges.
async function testHair(){
  const check=(ok,label)=>{ if(!ok) throw Error(label+' '+colorErr); };
  while(starting) await new Promise(resolve=>setTimeout(resolve,50));
  W=128; H=64;
  const photo=document.createElement('canvas'), mask=document.createElement('canvas');
  photo.width=mask.width=W; photo.height=mask.height=H;
  const g=photo.getContext('2d'), m=mask.getContext('2d',{willReadFrequently:true});
  for(let col=0;col<W;col++){
    const v=col<16?255:col<44?42:col<84?(col%2?122:102):col<112?170:215;
    g.fillStyle='rgb('+v+','+v+','+v+')'; g.fillRect(col,0,1,H);
  }
  g.fillStyle='#eee'; g.fillRect(102,0,1,H);
  m.fillStyle='#fff'; m.fillRect(16,0,W-16,H);
  img=await createImageBitmap(photo);
  const layer=makeLayer('hair',mask,new Uint8Array(W*H));
  readAlpha(layer,0,0,W,H);
  initColor();
  roots={...defaultRoots,adaptive:true};
  pickHair(roots,'','#865636');
  function row(changes={}){
    Object.assign(roots,hairFinishDefaults(''),changes);
    colorDirty=true;
    check(renderColor(),'render');
    const data=new Uint8Array(4*W);
    gl.readPixels(0,H/2,W,1,gl.RGBA,gl.UNSIGNED_BYTE,data);
    check(gl.getError()===gl.NO_ERROR,'WebGL');
    return x=>data[x*4+1];
  }
  const base=row(), shadows=row({shadows:80}), lights=row({highlights:80});
  check(shadows(30)>base(30) && shadows(120)===base(120),'shadow range');
  check(lights(120)>base(120) && lights(30)===base(30),'highlight range');
  const matte=row({shine:-90}), gloss=row({shine:90});
  check(matte(102)<base(102) && base(102)<gloss(102) && gloss(30)===base(30),'specular');
  const soft=row({strand:-90}), sharp=row({strand:90});
  const contrast=v=>v(61)-v(60);
  check(contrast(soft)<contrast(base) && contrast(base)<contrast(sharp),'strand contrast');
  check(sharp(16)===base(16) && soft(16)===base(16) && sharp(15)===255,'no background bleed');
  tips={...defaultTips,enabled:true,adaptive:true,amt2:100,transition:100,feather:0};
  const onlyRoots=row({highlights:100});
  tips.strand2=80;
  check(row({highlights:100})(102)===onlyRoots(102),'root lights independent of tip detail');
  tips.strand2=0; tips.transition=0;
  const tipsBase=row();
  tips.shadows2=80;
  check(row()(30)>tipsBase(30),'tips alone');
  roots.adaptive=false;
  check(row()(30)>tipsBase(30),'adaptive tips with free roots');
  tips.enabled=false;
  const free=row();
  check(row({shadows:90,shine:80,strand:85})(30)===free(30),'free colour unchanged');
  let previous=-1;
  for(let level=1;level<=10;level++){
    const tone=row({adaptive:true,professional:true,level});
    check(tone(15)===255 && tone(30)<tone(61) && tone(61)<tone(120),'natural range '+level);
    check(tone(61)>previous,'level progression '+level);
    previous=tone(61);
  }
  return 'PASS';
}
