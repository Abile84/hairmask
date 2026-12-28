import { $, state } from './state.js';
import { setErr } from './ui.js';
import { adoptDraft, deleteDraft, draftTx, draftsOn, lockDraft, openDrafts } from './autosave.js';
import { fileHandles, finishStart, openProject } from './files.js';

/* ---------- recovery of the drafts left by closed tabs ---------- */
export const recoverDialog = $('recover');
function askRecover(draft) {
  $('recoverName').textContent = draft.name;
  $('recoverTime').textContent = new Date(draft.time).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return new Promise(resolve => {
    let choice = '';
    $('recoverYes').onclick = () => {
      choice = 'restore';
      recoverDialog.close();
    };
    $('recoverNo').onclick = () => {
      choice = 'discard';
      recoverDialog.close();
    };
    recoverDialog.onclose = () => resolve(choice);
    recoverDialog.showModal();
  });
}
export async function recoverDrafts() {
  if (!draftsOn) return;
  const list = openDrafts().then(db => draftTx(db, 'readonly', drafts => drafts.getAll()));
  try {
    // A slow or blocked database must not stop the editor from starting.
    const drafts = await Promise.race([list, new Promise(resolve => setTimeout(resolve, 3000))]);
    if (drafts) return await offerDrafts(drafts);
    const ticket = state.opening;
    // The timer lets the editor finish starting first.
    list.then(late => setTimeout(offerLate, 0, late, ticket), draftError);
  } catch (e) {
    draftError(e);
  }
}
function draftError(e) {
  if (!$('err').textContent) setErr(e.message || 'Could not read the autosave copy.');
}
// The database answered after the editor had started. Never interrupt a photo opened meanwhile.
async function offerLate(drafts, ticket) {
  try {
    if (!state.img && state.opening === ticket) {
      state.starting = true; // files opened during the choice wait, as at startup
      try {
        await offerDrafts(drafts);
      } finally {
        finishStart();
      }
      return;
    }
    for (const { id } of drafts) {
      const unlock = await lockDraft(id);
      if (!unlock) continue; // in use in this or another tab
      unlock();
      setErr([$('err').textContent, 'Unsaved work found. Reload the page to recover it.'].filter(Boolean).join(' '));
      return;
    }
  } catch (e) {
    draftError(e);
  }
}
// Offers the drafts left by closed tabs, latest first. Esc keeps a draft for the next start.
async function offerDrafts(drafts) {
  for (const { id } of drafts.sort((a, b) => b.time - a.time)) {
    const unlock = await lockDraft(id);
    if (!unlock) continue;
    let kept = false;
    try {
      // Read it again: its tab may have changed or removed it before closing.
      let photo;
      const draft = await draftTx(await openDrafts(), 'readonly', (drafts, photos) => {
        photo = photos.get(id);
        return drafts.get(id);
      });
      if (!draft) continue;
      const choice = await askRecover(draft);
      if (choice === 'discard') await deleteDraft(id);
      if (choice !== 'restore') continue;
      if (!photo.result) throw new Error('The autosave copy is incomplete.');
      const before = state.img;
      const work = new Blob([draft.head, photo.result, draft.tail]);
      if (draft.handle) fileHandles.set(work, draft.handle);
      await openProject(work);
      if (state.img === before) return; // openProject has shown the error
      adoptDraft(id, unlock);
      kept = true;
      return;
    } finally {
      if (!kept) unlock();
    }
  }
}
