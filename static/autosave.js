/* ---------- autosave ----------
   Unsaved work is copied to IndexedDB after a pause. Each tab owns one draft and holds a Web Lock
   with its id: the browser frees the lock when the tab closes or crashes, so an unlocked draft is
   lost work that another tab can offer. The photo is stored apart to write it only once. */
import { $, batchPage, hooks, state } from './state.js';
import { setErr } from './ui.js';
import { projectParts } from './project.js';

const DRAFT_PAUSE = 2000,
  DRAFT_MAX_WAIT = 30000;
// The hidden page of a folder in progress has nothing to recover.
export const draftsOn = !batchPage && !!(window.indexedDB && navigator.locks && crypto.randomUUID);
let draftId = draftsOn ? crypto.randomUUID() : '',
  draftUnlock = null,
  draftDb = null;
export let draftPhoto = null; // image whose photo is already stored under draftId
export let draftRevision = 0; // last revision stored, or that needs no copy
let draftToken = 0; // bumped when the copy is removed, to drop a write in progress
export let draftTimer = 0,
  draftSince = 0,
  draftWriting = false,
  draftFailed = false;

export function openDrafts() {
  return (draftDb ??= new Promise((resolve, reject) => {
    const forget = () => {
      draftDb = draftPhoto = null;
    };
    const r = indexedDB.open('hairmask', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('drafts', { keyPath: 'id' });
      r.result.createObjectStore('photos');
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onclose = forget; // site data cleared while the tab is open
      db.onversionchange = () => {
        db.close();
        forget();
      };
      resolve(db);
    };
    r.onerror = () => {
      forget();
      reject(r.error);
    };
  }));
}
// Runs one transaction. The caller must not await between opening the database and this call.
export function draftTx(db, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['drafts', 'photos'], mode, { durability: 'strict' });
    const r = run(tx.objectStore('drafts'), tx.objectStore('photos'));
    tx.oncomplete = () => resolve(r?.result);
    tx.onabort = () => reject(tx.error || new Error('Autosave interrupted.'));
  });
}
// Resolves to a release function, or null when another tab holds the draft.
export function lockDraft(id) {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request('hairmask-draft-' + id, { ifAvailable: true }, lock => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise(release => resolve(release));
      })
      .catch(reject);
  });
}

function scheduleDraft(wait = DRAFT_PAUSE) {
  if (!draftsOn) return;
  const now = performance.now();
  draftSince ||= now;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(writeDraft, Math.max(0, Math.min(wait, draftSince + DRAFT_MAX_WAIT - now)));
}
hooks.changed = () => scheduleDraft();
hooks.idle = () => {
  if (draftRevision !== state.revision) scheduleDraft();
}; // edits made while busy
export async function writeDraft() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  draftSince = 0;
  if (draftRevision === state.revision || !state.img) return;
  // setBusy(false) schedules again once the hair mask is ready.
  if (state.busy || !state.layers.hair) return;
  if (draftWriting || state.stroke || state.irisDrag) {
    scheduleDraft();
    return;
  }
  draftWriting = true;
  const photo = state.img,
    saved = state.revision,
    token = draftToken,
    image = state.file,
    name = state.file.name;
  // After a recovery, Save project still updates the same file.
  const handle =
    window.FileSystemFileHandle && state.projHandle instanceof FileSystemFileHandle ? state.projHandle : null;
  try {
    const [{ head, tail }, db] = await Promise.all([projectParts(true), openDrafts()]);
    draftUnlock ??= await lockDraft(draftId);
    if (token !== draftToken) return;
    await draftTx(db, 'readwrite', (drafts, photos) => {
      if (draftPhoto !== photo) photos.put(image, draftId);
      drafts.put({ id: draftId, name, handle, time: Date.now(), head: new Blob(head), tail: new Blob(tail) });
    });
    if (token !== draftToken) return;
    draftPhoto = photo;
    draftRevision = saved;
    if (draftFailed) {
      draftFailed = false;
      if ($('err').textContent.startsWith('Autosave')) setErr('');
    }
  } catch (e) {
    if (token !== draftToken) return;
    if (!draftFailed)
      setErr(
        e.name === 'QuotaExceededError'
          ? 'Autosave failed: the browser storage is full. Save the project.'
          : 'Autosave failed. Save the project.',
      );
    draftFailed = true;
  } finally {
    draftWriting = false;
  }
}
// Recovered work goes on in the draft it came from.
export function adoptDraft(id, unlock) {
  draftId = id;
  draftUnlock = unlock;
  draftPhoto = state.img;
  draftRevision = state.revision;
  state.edited = true;
}
export async function deleteDraft(id) {
  await draftTx(await openDrafts(), 'readwrite', (drafts, photos) => {
    drafts.delete(id);
    photos.delete(id);
  });
}
// The work is saved in a project, or the user replaced it.
export function dropDraft() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  draftSince = 0;
  draftRevision = state.revision;
  draftToken++;
  draftPhoto = null;
  if (draftUnlock) deleteDraft(draftId).catch(e => console.warn('Could not delete the autosave copy', e));
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && draftTimer) writeDraft();
});
