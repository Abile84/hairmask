async function testBrush(){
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
  const hair=snapshot('hair');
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
  doUndo(); doUndo();
  check(!undo.length && snapshot('hair')===hair && !alpha('skin',30,30),'undo both layers');
}
