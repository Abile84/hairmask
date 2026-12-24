// Run with node --test tests/project.test.cjs with Playwright and Chromium installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { editor } = require('./browser.cjs');

test('project import validates before replacing the current edit', async t => {
  const {page,png,errors} = await editor(t);
  const results = await page.evaluate(async bytes => {
    const photo = new Uint8Array(bytes);
    function project(meta, body) {
      const header = new TextEncoder().encode(JSON.stringify(meta));
      const size = new DataView(new ArrayBuffer(4));
      size.setUint32(0, header.length, true);
      return new File(['HMPROJ1\n', size.buffer, header, body], 'test.hairmask');
    }
    const legacy = { app:'HairMask', v:1, name:'old.png', type:'image/png', w:160, h:160,
      precise:1, hair:{ hue:330, amt:0.5, lift:0.2 }, skin:{ lum:22 },
      face:{ values:{ eyeSizeL:10 }, points:null, iris:null },
      parts:[['image',photo.length],['mask',photo.length]] };
    await openProject(project(legacy, new Blob([photo,photo])));
    const migrated = [fv.eyeSizeL, roots.amt, sk.lum];
    let saved;
    window.showSaveFilePicker = async () => ({createWritable:async()=>({
      write:async blob=>{ saved=blob; }, close:async()=>{}
    })});
    layers.hair.A.forEach((_,i,a)=>a[i]=i%256);
    await saveProject();
    if (!saved) throw Error($('err').textContent || 'Failed to save');
    const end = 12 + new DataView(await saved.slice(8,12).arrayBuffer()).getUint32(0,true);
    const meta = JSON.parse(await saved.slice(12,end).text());
    await openProject(saved);
    if(!layers.hair.A.every((v,i)=>v===i%256)) throw Error('Mask values changed');
    const reopened = [$('err').textContent, document.querySelector('[data-sk="lum"]').value, fv.eyeSizeL];
    meta.hair.sat = 100.00000000000036;
    await openProject(project(meta, saved.slice(end)));
    reopened.push($('err').textContent, roots.sat);
    const before = editState();
    sk.lum = 42;
    recordEdit(before);
    const original = {file,img,layers,undo,edited};
    const rejected = [];
    for (const change of [
      m => m.skin.lum = '"><b>foreign markup</b>',
      m => m.face.values.eyeSizeL = '12',
      m => m.face.values.protect = 'false',
      m => m.mouth.hue = 360,
      m => m.hair.tips.amt2 = [],
      m => m.face.points = [[1,2]],
      m => m.skin.constructor = 1,
      m => m.parts[1][0] = 'image',
      m => m.w++
    ]) {
      const modified = structuredClone(meta);
      change(modified);
      await openProject(project(modified, saved.slice(end)));
      rejected.push(!!$('err').textContent && file===original.file && img===original.img &&
        layers===original.layers && undo===original.undo && edited===original.edited && sk.lum===42);
    }
    const blocked = await fetch('https://example.invalid/').then(()=>false,()=>true);
    return { migrated, reopened, rejected, blocked };
  }, [...png]);
  assert.deepEqual(errors, []);
  assert.deepEqual(results.migrated, [32,50,22]);
  assert.deepEqual(results.reopened, ['', '22', 32, '', 100]);
  assert.deepEqual(results.rejected, Array(9).fill(true));
  assert.equal(results.blocked, true);
  // Face detection finishes independently of project import.
  await page.waitForFunction(() => faceErr !== '');
  assert.equal(await page.locator('#fpanel .ferr').textContent(), '<b>No face</b>');
});

test('edits during the picker stay unsaved and outside the project', async t=>{
  const {page,png}=await editor(t);
  await page.evaluate(bytes=>openFile(new File([new Uint8Array(bytes)],'first.png')), [...png]);
  await page.waitForFunction(()=>!busy && layers.hair);
  assert.deepEqual(await page.evaluate(async ()=>{
    let release, saved;
    window.showSaveFilePicker=()=>new Promise(resolve=>release=resolve);
    const pending=saveProject();
    sk.moles.push({x:1,y:2}); touch();
    release({createWritable:async()=>({write:b=>saved=b,close:()=>{}})});
    await pending;
    const size=new DataView(await saved.slice(8,12).arrayBuffer()).getUint32(0,true);
    return [edited,JSON.parse(await saved.slice(12,12+size).text()).skin.moles];
  }),[true,[]]);
});

test('a new photo starts with fresh adjustments',async t=>{
  const {page,png,errors}=await editor(t);
  const open=name=>page.evaluate(([bytes,name])=>openFile(new File([new Uint8Array(bytes)],name)),[[...png],name]);
  await open('one.png');
  await page.waitForFunction(()=>!busy && layers.hair);
  await page.evaluate(()=>{
    roots.amt=80; tips.enabled=true; sk.lum=30; mouth.amount=20;
    fv.eyeSizeL=50; makeup.cheeks.amount=60; touch();
  });
  await open('two.png');
  await page.waitForFunction(()=>!busy && layers.hair);
  assert.deepEqual(await page.evaluate(()=>[roots.amt,tips.enabled,sk.lum,mouth.amount,
    fv.eyeSizeL,makeup.cheeks.amount,edited,dirty,$('amt').value]),[0,false,0,0,0,0,false,false,'0']);
  assert.deepEqual(errors,[]);
});
