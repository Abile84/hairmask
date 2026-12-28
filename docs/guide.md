# Editing portraits in HairMask

[Italiano](guida.md) · [Windows setup and optional models](../README.md) · [Project format](hairmask-v2.md)

## Open a photo

After setup, launch **HairMask.bat** and leave the console open. Drop a JPG, PNG, WebP or HEIC into the browser, or press **Ctrl+O**. A new photo starts with fresh adjustments and keeps the selected mask mode. To resume an edit, open the saved `.hairmask` project instead.

Press **F1** for the version and shortcuts. **Esc** closes help. If a menu has keyboard focus, click the toolbar background before using letter shortcuts.

## Check the selection

**Precise** combines MediaPipe with ViTMatte for fine edges. Try **Fast** for a quicker preview. Both work on CPU. **Ultra** requires CUDA and the optional face parser and is restricted to non-commercial research and education. See [installation and model terms](../README.md#license).

1. Press **M** to alternate between **Overlay** and **Mask**. White selects hair, black excludes it and gray partially selects fine strands. **Opacity** changes the overlay display.
2. Zoom with the wheel. Hold **Space** and drag to pan. **Ctrl+1** shows 100% and **F** fits the photo.
3. Press **B** for **Add** or **E** for **Remove**. Right-click or hold **Alt** to reverse the brush temporarily. Use **Shift+wheel** for **Size** and **Ctrl+wheel** for **Hardness**.
4. Check the hairline, ears and gaps between strands. **Ctrl+Z** undoes a stroke. Changing modes regenerates the selection. Confirm replacement of a retouched mask only if intended. Undo restores the previous mask and mode. **Ctrl+Y** or **Ctrl+Shift+Z** repeats an undone edit. A new edit clears the edits left to redo.

With a pen, touch the canvas to reveal pressure controls beside **Hardness**. The circles control size and the drop controls opacity. **Size** sets the maximum diameter. The browser remembers both switches. If a Wacom pen ignores pressure, check Windows Ink in its driver.

![Hair selection and brush toolbar](screenshots/mask.jpg)

## Try a hair color

Press **C**, choose **Hair** and increase **Intensity**. Double-click an adjustment slider to restore its default. Press **Y** and drag the divider to compare, or hold the backslash key (`\`) to see the original.

- **Free** lets you pick a color or change **Hue**, **Saturation** and **Brightness**.
- **Adaptive** follows the lighting in the photo. Adjust **Shadows** and **Highlights** first, then **Shine** and **Detail**. Inspect the result at 100%.
- **Professional** uses numbered shades. Try **Level** 7, **Primary** Copper and **Secondary** Gold. Select **None** for the primary reflection to return to a natural shade. The preview is an estimate. Dye results depend on the starting hair and products.

For darker roots and lighter ends, click **Two tones** (the droplet). Try level 4 at the roots and 9.1 at the ends. **Transition** moves the boundary and **Feather** softens it. Double-click to restore 50 and 40 respectively.

![Brown roots fading into lighter ends](screenshots/tones.jpg)

### Paint highlights

Click **Highlights** (the three strands) in **Hair**, choose the third shade below the others and paint over the hair. **Add** and **Remove**, **Size** and **Hardness** work as they do on the mask. The highlights stay inside the hair selection. Use a small, soft brush and follow the strands. For balayage, use a larger brush on the ends. Turn off **Paint highlights** to go back to correcting the hair mask.

### Reuse a hair color

In **Hair**, press **O** to save a `.hmhair` preset. On the next photo, press **C** then **I**, or drop the file onto the portrait. The preset carries every setting in the panel, including **Two tones** and the highlight shade. The hair mask and painted highlights stay with the photo. **Ctrl+Z** undoes the import.

## Compare looks

Press **L** and click **+** to keep the current adjustments as a look. Change color, makeup or face and add another. Click a look to apply it, or its name to rename it. Applying a look replaces adjustments you have not added, and **Ctrl+Z** brings them back. Masks, painted highlights and Liquify are the same in every look. The project stores up to 24 looks.

## Retouch skin and mouth

Under **Color → Skin**, press **A** to inspect the skin area. Correct it with the brush. Adjust **Temperature**, **Even tone**, **Smooth** and **Detail** in small steps. Move **Dark circles** and **Redness** right to soften them or left to emphasize them.

Turn on **Beauty marks**, choose a diameter with **Size**, then click to add or right-click to remove a mark. Turn the tool off to resume brushing. In **Mouth**, adjust **Hue** and **Intensity** for lips, **Gloss** for shine and **Teeth** for whitening.

## Apply and reuse makeup

Press **T**, select an area and raise **Area intensity**. Press **A** to check placement. **Overall makeup** scales every area together and defaults to 100. Use **Compare without makeup** to isolate the effect.

| Area | What to try |
| --- | --- |
| Foundation | Use **Sample average skin color**, then adjust **Coverage**, **Evenness** and **Finish**. |
| Blush, Bronzer, Highlighter and contours | Move the effect with **Horizontal** and **Vertical**. Adjust **Spread** and **Feather** near the edges. |
| Eyeshadow and Inner highlight | Zoom in and check the position against both eyelids. |
| Eyeliner and Eye pencil | Adjust **Length**, **Spacing** and **Thickness**. |
| Mascara | Set **Length**, **Density** and **Curl**, then check **Lower lashes**. |
| Brows and Lipstick | Try **Fill** and **Definition** for brows and **Coverage**, **Edge** and **Finish** for lips. |
| Freckles | Start at 55% intensity. Adjust **Density** and **Nose / Cheeks**. **Shuffle freckles** changes the automatic pattern. With **Manual freckles**, click to add or right-click to remove. |

In **Makeup**, press **O** to save a `.hmlook`. On the next photo, press **T** then **I**, or drop the preset onto the portrait. **Ctrl+Z** undoes the import. Resample foundation for the new skin tone.

A preset carries colors, intensities, area settings and the automatic freckle pattern with its exclusions. Manual points stay with each photo. The preset omits the image, masks and distortions and leaves **Hair**, **Skin**, **Mouth** and **Face** unchanged.

## Adjust the face and irises

In a group portrait, move the pointer over the photo in **Face**, **Mouth** or **Makeup** to see the outlines, then click a face to select it. Each face keeps its own shape, irises, mouth and makeup. **Hair**, **Skin** and **Liquify** apply to the whole photo. HairMask finds up to 10 faces.

Press **V**. In **Eyes**, try a small change on both sides before adjusting one eye. **Keep irises round** compensates for **Opening** and **Width**. It is on for new photos and off in older projects that already use those sliders. In **Shape**, **Face width** scales the features too, while **Face sides** adjusts the outline. **Left** and **Right** follow the photo and apply to controls with two sides, such as **Jaw**, **Nostrils** and **Smile**. Central controls always affect the whole feature. **D** toggles **Protect nearby features** for local adjustments.

In **Irises**, zoom in and fit the blue handles to the iris and the white handles to the pupil. Drag inside to move, hold **Shift** while dragging a handle to preserve proportions, or double-click inside to restore the estimate. **H** switches between handles and brush. In brush mode **A** shows the area. Adjust **Hue** and **Intensity** after checking the outline.

In **Liquify**, drag with **Push** (**P**), expand with **Bloat** (**G**) or shrink with **Pucker** (**S**). **Restore** (**U**) gradually brings the area under the brush back to its shape before Liquify and leaves the Face sliders alone. Adjust **Size** and **Hardness** first. **Ctrl+Z** undoes one gesture. **Reset liquify** clears freehand distortions only.

## Save and reopen

| Action | Shortcut | Result |
| --- | --- | --- |
| Save project | Ctrl+Alt+S | Editable `.hairmask` including the original photo |
| Save project as | Ctrl+Alt+Shift+S | Copy of the project in another file, used by later saves |
| Save image | Ctrl+Shift+S | Edited portrait, `_edit.png` unless you choose another format |
| Save mask | Ctrl+S | Grayscale hair selection, `_mask.png` |

Save the project before switching photos. In Chrome and Edge, **Save project** updates the open project or the last file you chose. The first time you save a reopened project, the browser may ask for permission to change it. Other browsers download a new file at each save. Save again if you edit during a save. Reopening restores adjustments with an empty undo history. Keep projects private if the photo is private.

### Choose the image format

Click **Image format** beside **Save image**. Choose PNG, JPEG or WebP and set **Quality** for the last two. **Max side** limits the long side of the file in pixels and never enlarges the photo. Leave it empty for full size. **Before / after** places the original to the left of the result in a `_before-after` file. JPEG fills transparent areas with white. The browser remembers these choices.

### Edit a folder of photos

In Chrome and Edge, adjust one photo, then click **Edit a folder of photos** and choose the folder. HairMask applies the current settings to each photo and saves the image and mask in a new **HairMask** folder inside it. It never overwrites files. Subfolders are skipped. **Stop** ends the process and keeps the finished files.

Images use the selected format, quality and size, without **Before / after**. Brush strokes, painted highlights, Liquify, beauty marks, manual freckles and iris outlines stay with the original photo. Face, mouth and makeup settings come from the selected face and apply to the largest face in each photo. Check the masks before using the images.

### Recover unsaved work

After a short pause in editing, HairMask keeps a copy of your work in the browser. If the browser or PC crashes, **Unsaved work** appears at the next start with the photo name and time. **Restore** brings back the photo, masks and adjustments. **Discard** deletes the copy. **Esc** keeps it for the next start. If the disk is slow and you have already opened another photo, `Unsaved work found. Reload the page to recover it.` appears: save the current work and reload the page. The undo and redo history starts empty and the last few seconds of edits may be missing.

The copy includes the original photo and stays on your PC, in the browser profile. HairMask deletes it when you save the project, open another photo or choose **Discard**. To remove every copy, clear the site data for `127.0.0.1` in the browser settings. A copy is available only in the same browser at the same address and does not replace **Save project**. In a private window it is lost on closing.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `Cannot reach HairMask. Restart HairMask.bat.` | Keep the tab open. If the hair mask is loaded, save the project or mask locally before restarting. |
| `Autosave failed: the browser storage is full. Save the project.` | Save the project now, then free some disk space. The previous automatic copy is still available. |
| `Permission to change the project file denied. Use Save project as.` | Save again and allow the change, or use **Save project as**. |
| `The project file was moved or deleted. Use Save project as.` | Use **Save project as** to choose another file. |
| `Missing models` | Note the filenames, close HairMask and rerun **setup.bat**. |
| `Model startup failed. Check the HairMask console.` | Check the console for details and verify the installation. |
| `HEIC support is not installed. Run setup.bat.` | Close HairMask, run **setup.bat** and restart. |
| `Unsupported image format. Use JPG, PNG, WebP or HEIC.` | The file is damaged or in another format. Convert it and try again. |
| `Export failed. Set a smaller maximum side.` | Reduce **Max side** in **Image format**. |
| `No face detected.` | Try a clearer portrait with the face visible. |
| `Port 5077 is in use. Close the other program and restart HairMask.bat.` | Free the port or set `$env:HAIRMASK_PORT='5078'` in PowerShell and run `.\HairMask.bat` in the same window. |

For GPU settings, optional models and other environment variables, see the [README](../README.md#recommended-for-nvidia-gpus).
