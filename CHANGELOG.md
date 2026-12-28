# Changelog

## Unreleased

Group portraits, folders of photos, painted highlights, looks and more file formats. To update, extract the new **HairMask.zip** and run **setup.bat** in its folder. Setup installs the library that opens HEIC photos.

**Before you update**

- Existing projects open with the same settings. A group portrait saved with an earlier version keeps only the face it was saved with. Open the original photo to edit the others.
- HairMask 0.2.0 and earlier cannot open projects that use **Highlights**. They open projects with several faces or looks, but show only the largest face and lose the others and the looks when you save.

**Photos and export**

- Open HEIC and HEIF photos (#38).
- Edit a folder of photos with the current settings in Chrome and Edge. Images and masks go to a new folder and the originals do not change (#26).
- Save images as PNG, JPEG or WebP, limit their size, or place the original beside the result (#36).
- Stop processing the previous photo when you open another (#16).

**Color**

- Paint highlights and balayage with a third shade (#37).
- Save hair settings as a `.hmhair` preset and apply them to other portraits (#27).
- Keep several looks for the same photo and switch between them (#35).

**Face**

- Edit up to 10 faces in the same photo, each with its own shape, irises, mouth and makeup (#25).

**Maintenance**

- Split the editor code into smaller files (#20).

## 0.2.0

Recovery after a crash, redo, direct project saving and more precise face adjustments. To update, extract the new **HairMask.zip** and run **setup.bat** in its folder.

**Before you update**

- Existing projects open with the same settings. Areas reshaped with Face or Liquify look slightly sharper.
- HairMask 0.1.1 and earlier cannot open some projects saved with 0.2.0: those using **Opening** or **Width** with round irises, those where **Keep irises round** was turned off without using these sliders, and those with different values on the two sides of the nose, mouth or face shape.

**Saving and history**

- Recover the photo, masks and adjustments after a browser or PC crash. A copy of unsaved work, including the photo, stays in the browser until you save the project, open another photo or discard it (#34). On a slow disk the work is offered as soon as the copy can be read.
- Save directly to the open project in Chrome and Edge, also after a recovery. Use **Save project as** (Ctrl+Alt+Shift+S) for a copy (#39).
- Redo undone edits with Ctrl+Y or Ctrl+Shift+Z. The history of hair and skin masks uses a quarter of the memory (#15).

**Face and Liquify**

- Keep skin, eyelashes and hair sharper in reshaped areas. The other pixels do not change (#41).
- Keep irises round when you change **Opening** or **Width** in Eyes. Existing projects that use these sliders keep their look: select **Keep irises round** to update them (#42).
- Fade Liquify edits in a single area with the new **Restore** brush (**U**) (#43).
- Adjust the left and right sides separately for face sides, temples, jaw, cheekbones, cheeks, nostrils and smile (#44).

## 0.1.1

Bug fixes for opening, editing and saving photos. To update, extract the new **HairMask.zip** and run **setup.bat** in its folder. Existing projects open as before.

**Photos**

- Keep the last file requested when two photos or projects are opened in quick succession (#30).
- Keep transparent areas in exported images instead of turning them black (#31).
- Read 16-bit grayscale photos correctly when detecting hair, skin and faces (#31).
- Start each new photo with fresh adjustments in every panel (#14).

**Saving**

- Save projects and masks even if the HairMask console was closed (#8).
- Keep edits made during a save marked as unsaved (#9).

**Controls and errors**

- Restore each slider to its own default on double-click (#10).
- Let Space activate the focused button and keep shortcuts from interfering with menus (#17).
- Report missing models at startup and show readable processing errors (#11).

**Setup and security**

- Reject requests from other websites. Limit photos to 512 MB and 268 megapixels (#32).
- Install the tested PyTorch version instead of the latest available (#33).

The English and Italian user guides and the project format documentation are now included in `docs`.

## 0.1.0

First versioned Windows release of HairMask. Download **HairMask.zip**, extract it and run **setup.bat**. Python 3.14 or 3.15 and an internet connection are required for installation. Model weights are downloaded separately.

- Create and retouch hair masks, recolor roots and ends, edit makeup and save editable projects locally.
- Validate project data before replacing an open photo and limit the editor to local connections.
- Confirm before replacing a retouched mask. Ctrl+Z restores the previous mask and mode.
- Block image export during a graphics reset and rebuild the preview when WebGL recovers.
- Verify required downloads and load the models before activating the new environment.
- Install optional ViTMatte Base for NVIDIA GPUs with setup-base.ps1.
- Press F1 to see the installed version.
- Show an animated logo while models load. The logo respects reduced motion and skips fast startups.

**Ultra is restricted to non-commercial research and education.** Use Fast or Precise for other purposes.
