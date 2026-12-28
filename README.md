# HairMask

Try a new hair color, blend dark roots into lighter ends, or adjust makeup on a portrait. HairMask runs on Windows and opens in your browser. Your photos are processed on your PC.

[User guide](docs/guide.md) · [Guida in italiano](docs/guida.md) · [Project format](docs/hairmask-v2.md) · [Roadmap](ROADMAP.md)

![Before and after applying a copper and gold shade with the Professional color panel](docs/screenshots/hair.jpg)

## Set up on Windows

1. [Download the latest HairMask.zip](https://github.com/Abile84/hairmask/releases/latest/download/HairMask.zip) and unzip it. Open the folder containing **setup.bat**.
2. Install [Python 3.14 or 3.15](https://www.python.org/downloads/windows/). If the installer offers **Add Python to PATH**, select it.
3. Update your NVIDIA driver if you have one. Close HairMask and double-click **setup.bat**. Keep the window open until **Setup complete** appears. Allow several GB of disk space and an internet connection.
4. Double-click **HairMask.bat** or the HairMask desktop shortcut. Keep the console window open while you edit.

Setup verifies the three MediaPipe models and ViTMatte Small in `models` with SHA256 and downloads missing or damaged files. It loads the models before activating the new environment. **Fast** and **Precise** work on CPU. After setup you can edit offline.

Keep the installation on a local NTFS drive. The `.venv` junction points to the active `.venv-build-*` directory. Leave that directory in place. Setup keeps the previous environment as `.venv-backup-*` and an interrupted installation may leave an unused build directory. Run setup again if you move the app.

### Recommended for NVIDIA GPUs

With CUDA, HairMask prefers [ViTMatte Base](https://huggingface.co/hustvl/vitmatte-base-composition-1k) for finer edges. It uses Small if Base is missing or incomplete. Hover over the device label to see the active model and resolution.

After setup, open PowerShell in the HairMask folder and run

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup-base.ps1
```

The script verifies the original configuration and PyTorch weights, converts them locally, and creates `models/vitmatte-base/config.json` and `models/vitmatte-base/model.safetensors`. Restart HairMask. You can remove the `models/base-source` download cache after conversion. Neither ViTMatte model needs `preprocessor_config.json`.

<details>
<summary>Environment variables</summary>

Set these before launching HairMask. For example, run `$env:HAIRMASK_DEVICE='cpu'` then `.\HairMask.bat` in PowerShell.

| Variable | Values and defaults |
| --- | --- |
| `HAIRMASK_DEVICE` | `cpu` or `cuda`. Automatically selects CUDA when available. |
| `HAIRMASK_MATTE_MODEL` | `small` or `base`. Defaults to Small on CPU and Base on CUDA when installed. |
| `HAIRMASK_MATTE_SIZE` | Long side of the hair crop in pixels. Defaults to 1024 on CPU. CUDA uses 1024, 1280, 1536 or 2048 depending on VRAM. Higher values use more memory. |
| `HAIRMASK_PORT` | Local HTTP port, default 5077. |
| `HAIRMASK_NO_BROWSER` | Any nonempty value suppresses browser launch. Open `http://127.0.0.1:5077/` manually with the selected port. |

</details>

<details>
<summary>Optional Ultra mode for NVIDIA GPUs with CUDA</summary>

**Ultra is restricted to non-commercial research and education.** The [face parsing model terms](https://huggingface.co/jonathandinu/face-parsing#license) apply. Use Fast or Precise for other purposes.

Open PowerShell in the HairMask folder, run this command once, then restart HairMask.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup-m3.ps1
```

Ultra uses an additional [face parsing model](https://huggingface.co/jonathandinu/face-parsing) to help separate hair from skin and accessories.

</details>

## Edit your first portrait

**1. Check the hair mask.** Drag a portrait into the window or press **Ctrl+O**. Press **M** to switch between the overlay and the mask. Paint missing strands with **B** and remove unwanted areas with **E**. Use **Ctrl+Z** to undo and **Ctrl+Y** to redo.

![Hair selection over the original portrait and brush controls](docs/screenshots/mask.jpg)

**2. Choose a color.** Press **C** and select **Hair**. Use **Free** for a custom color, **Adaptive** to follow the lighting in the photo, or **Professional** for numbered shades. To try the look at the top of this page, choose level **7**, **Copper** and **Gold**. Press **Y** and drag the divider to compare.

**3. Blend two shades.** Click the droplet to choose separate colors for roots and ends. **Transition** moves the blend up or down. **Feather** softens the boundary. Click **Highlights** to paint a third shade with the brush. The example uses brown roots and ash blonde ends.

![Two-tone hair with level 4 brown roots and level 9.1 ash blonde ends](docs/screenshots/tones.jpg)

Hair colors are visual previews. Actual dye results depend on the hair and products used.

## Retouch a portrait

| Skin and mouth | Makeup |
| --- | --- |
| ![Skin tone and smoothing controls](docs/screenshots/skin.jpg) | ![Lipstick and makeup controls](docs/screenshots/makeup.jpg) |
| In **Color**, choose **Skin** to adjust warmth, texture and dark circles. **Mouth** adjusts lip color, gloss and teeth. | Press **T** to try lipstick, blush, eye makeup or freckles. Save makeup as a `.hmlook` file to reuse it on another portrait. |

| Face and Liquify | Irises |
| --- | --- |
| ![Eye and face adjustments](docs/screenshots/face.jpg) | ![Iris and pupil handles](docs/screenshots/irises.jpg) |
| Press **V** to adjust facial features. In a group portrait, click a face to select it. Choose **Left** or **Right** to correct one side. Choose **Liquify** to push, expand or shrink an area with a brush, or **Restore** to fade those edits. | Choose **Irises**. Drag the blue handles around the iris and the white handles around the pupil, then adjust hue and intensity. |

Hold **\** to see the original. Double-click a slider to reset it. Press **F1** for all shortcuts.

## Save your work

| Action | Shortcut | Result |
| --- | --- | --- |
| Save project | Ctrl+Alt+S | An editable `.hairmask` file that includes the original photo |
| Save project as | Ctrl+Alt+Shift+S | A copy of the project in a new file |
| Save image | Ctrl+Shift+S | The edited portrait as PNG, JPEG or WebP |
| Save mask | Ctrl+S | A grayscale PNG of the hair selection |

In Chrome and Edge, **Save project** updates the open project. Other browsers download a new file each time. To keep editing later, open the project with **Ctrl+O**.

Press **L** to keep several looks for the same photo. In Chrome and Edge, **Edit a folder of photos** applies the current settings to every photo in a folder.

If the browser or PC crashes, HairMask offers your unsaved work at the next start.

Switching mask modes asks for confirmation if the mask was retouched. Press **Ctrl+Z** to restore the previous mask and mode.

## Versions and support

Press **F1** to find your version. See the [changelog](CHANGELOG.md) for fixes or [report a bug](https://github.com/Abile84/hairmask/issues/new?template=bug.yml). Avoid attaching projects with private photos.

## License

Copyright © 2026 Abile84. The HairMask source code is licensed under the [GNU General Public License, version 3](LICENSE) (`GPL-3.0-only`).

Third-party libraries and models have their own licenses. HEIC photos are read with [pillow-heif](https://github.com/bigcat88/pillow_heif) (BSD-3-Clause), whose Windows packages include LGPL and GPL libraries. Setup downloads the weights separately. The MediaPipe downloads match the SHA256 hashes in the linked LiteRT repositories.

| Model and source | License or usage restrictions |
| --- | --- |
| [MediaPipe Hair Segmenter](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Hair) | Apache 2.0 |
| [MediaPipe Selfie Multiclass](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Multiclass) | Apache 2.0 |
| [MediaPipe Face Landmarker](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker) | Apache 2.0 |
| [ViTMatte Small](https://huggingface.co/hustvl/vitmatte-small-composition-1k) | Apache 2.0 |
| [ViTMatte Base](https://huggingface.co/hustvl/vitmatte-base-composition-1k) | Apache 2.0 |
| [SegFormer face parsing](https://huggingface.co/jonathandinu/face-parsing) (Ultra only) | Non-commercial research and education only |

Precise uses MediaPipe and ViTMatte without the restricted parser. Selfie Multiclass lacks the separate accessory labels used by Ultra, so it cannot directly replace that parser.


