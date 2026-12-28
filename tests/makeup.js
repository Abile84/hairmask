async function testMakeup() {
  const check = (ok, name) => {
    if (!ok) throw Error(name);
  };
  let previousPreset;
  setView('color');
  setCTab('makeup');
  state.makeup.freckles.seed = 2;
  state.makeup.freckles.points = [[0.5, 0.5]];
  const oldBase = makeupSettings({ base: { amount: 45, hex: '#aa8866' } }).base;
  check(
    oldBase.amount === 45 && oldBase.hex === '#aa8866' && Object.keys(BASE_CONTROLS).every(k => oldBase[k] === 0),
    'legacy foundation',
  );
  $('makeupZone').value = 'base';
  $('makeupZone').dispatchEvent(new Event('change'));
  check($('matchSkin').offsetHeight && $('cpanel').scrollWidth <= $('cpanel').clientWidth, 'foundation panel');
  const picker = window.showSaveFilePicker;
  const projectHandle = state.projHandle,
    prior = state.edited;
  try {
    window.showSaveFilePicker = async ({ suggestedName }) => ({
      createWritable: async () => ({
        write: b => (previousPreset = new File([b], suggestedName)),
        close: async () => {},
      }),
    });
    await $('presetSave').onclick();
  } finally {
    window.showSaveFilePicker = picker;
  }
  check(
    previousPreset?.name.endsWith('.hmlook') && state.projHandle === projectHandle && state.edited === prior,
    'preset save',
  );
  const data = JSON.parse(await previousPreset.text());
  check(
    Object.keys(data).sort().join(',') === 'format,makeup,version' &&
      !('points' in data.makeup.freckles) &&
      data.makeup.freckles.seed === 2,
    'portable data',
  );
  const previous = JSON.stringify(state.makeup),
    nUndo = state.undo.length;
  for (const bad of [
    '{',
    JSON.stringify({ ...data, version: 99 }),
    JSON.stringify({ ...data, makeup: { total: 50 } }),
    JSON.stringify({ ...data, makeup: { ...data.makeup, mascara: { ...data.makeup.mascara, curl: 300 } } }),
  ]) {
    await openAny(new File([bad], 'invalid.hmlook'));
    check(
      $('err').textContent && previous === JSON.stringify(state.makeup) && state.undo.length === nUndo,
      'reject invalid preset',
    );
  }
  state.makeup.freckles.seed = 3;
  await openMakeupPreset(previousPreset);
  check(state.makeup.freckles.points.length === 1 && state.makeup.freckles.seed === 2, 'keep manual freckles');
}
