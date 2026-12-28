async function testBrush() {
  const check = (ok, name) => {
    if (!ok) throw Error(name + ' ' + $('err').textContent);
  };
  const key = k => dispatchEvent(new KeyboardEvent('keydown', { key: k }));
  const alpha = (name, x, y) => state.layers[name].ctx.getImageData(x, y, 1, 1).data[3];
  const snapshot = name => state.layers[name].c.toDataURL();
  const paint = (x, y, mode = 'add') => {
    setMode(mode);
    const [u, v] = warpFns().fwd([x, y]);
    const pos = { clientX: state.ox + state.s * u, clientY: state.oy + state.s * v, pointerId: 1, button: 0 };
    cv.dispatchEvent(new PointerEvent('pointerdown', pos));
    cv.dispatchEvent(new PointerEvent('pointermove', { ...pos, clientX: pos.clientX + state.s * 2 }));
    cv.dispatchEvent(new PointerEvent('pointerup', pos));
  };
  cv.setPointerCapture = () => {}; // synthetic pointer events
  const hair = snapshot('hair');
  const sample = (pressure, x = 24, pointerType = 'pen') => ({
    clientX: state.ox + state.s * x,
    clientY: state.oy + state.s * 24,
    pointerId: 7,
    button: 0,
    pointerType,
    pressure,
  });
  const send = (type, pos) => cv.dispatchEvent(new PointerEvent('pointer' + type, pos));
  const tap = pos => {
    send('down', pos);
    send('up', { ...pos, pressure: 0 });
  };
  const coverage = (x = 24) => state.sctx.getImageData(x, 24, 1, 1).data[0];
  const partial = v => Math.abs(v - 90) <= 1; // 255 * 0.5^1.5
  setSize(32);
  setHard(100);
  tap(sample(0.5, 24, 'mouse'));
  check(!$('penSize').offsetWidth && coverage(36) === 255, 'mouse ignores pressure');
  doUndo();
  const barWidth = $('bar').scrollWidth;
  send('down', sample(0.5));
  check($('bar').scrollWidth <= barWidth, 'pen toolbar width');
  check($('penSize').offsetWidth && $('penOpacity').offsetWidth, 'show pen controls');
  check(partial(coverage()) && !coverage(36), 'pressure size and opacity');
  const move = new PointerEvent('pointermove', sample(0.5));
  move.getCoalescedEvents = () => [sample(0.5, 52), sample(0.5), sample(0.5, 52), sample(0.5)];
  cv.dispatchEvent(move);
  check(partial(coverage(40)) && partial(coverage()), 'coalesced passes use maximum');
  send('move', sample(1));
  check(coverage(36) === 255, 'stationary pressure increase');
  send('up', sample(0));
  doUndo();
  send('down', sample(0.2));
  const ramp = new PointerEvent('pointermove', sample(0.2, 120));
  ramp.getCoalescedEvents = () => [sample(1, 72), sample(0.2, 120)];
  cv.dispatchEvent(ramp);
  check(
    coverage(72) === 255 && coverage(24) < coverage(48) && coverage(48) < coverage(72) && coverage(96) > coverage(120),
    'interpolated pen pressure',
  );
  send('up', sample(0, 120));
  doUndo();
  $('penSize').click();
  tap(sample(0.5));
  check(partial(coverage(36)) && localStorage.getItem('hairmask.penSize') === '0', 'opacity only');
  doUndo();
  $('penSize').click();
  $('penOpacity').click();
  tap(sample(0.5));
  check(coverage() === 255 && !coverage(36), 'size only');
  doUndo();
  $('penOpacity').click();
  tap(sample(0));
  check(!state.undo.length && snapshot('hair') === hair, 'zero pressure');
  setSize(14);
  setHard(60);
  paint(12, 12);
  check(alpha('hair', 12, 12) === 255 && state.undo.length === 1, 'hair');
  setView('color');
  setCTab('skin');
  paint(30, 30);
  check(alpha('skin', 30, 30) === 255 && state.undo.length === 2, 'skin');
  setMode('sub');
  tap({ ...sample(0.5, 30), clientY: state.oy + state.s * 30 });
  check(partial(255 - alpha('skin', 30, 30)), 'skin pen removal');
  doUndo();
  paint(30, 30, 'sub');
  check(!alpha('skin', 30, 30), 'remove skin');
  doUndo();
  doUndo();
  doUndo();
  check(!state.undo.length && snapshot('hair') === hair && !alpha('skin', 30, 30), 'undo both layers');

  setView('over');
  paint(12, 12);
  let project;
  state.projHandle = { createWritable: async () => ({ write: b => (project = b), close: async () => {} }) };
  await saveProject();
  let prompts = 0;
  window.confirm = () => {
    prompts++;
    return false;
  };
  const fast = document.querySelector('[data-p="0"]');
  fast.click();
  check(!state.dirty && prompts === 1 && state.precise === 1, 'protect saved retouch');
  await openProject(project);
  fast.click();
  check(prompts === 2 && state.precise === 1 && state.layers.hair.modified, 'protect reopened retouch');
  check(alpha('hair', 12, 12) === 255, 'saved brush stroke');
  paint(42, 42);
  const painted = snapshot('hair');
  window.confirm = () => true;
  fast.click();
  while (state.busy) await new Promise(resolve => setTimeout(resolve, 10));
  check(state.precise === 0 && state.edited && !state.layers.hair.modified && snapshot('hair') !== painted, 'replace');
  dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
  check(state.precise === 1 && state.layers.hair.modified && snapshot('hair') === painted, 'undo replacement');
  doUndo();
  check(!alpha('hair', 42, 42) && alpha('hair', 12, 12) === 255, 'older brush history');
}
