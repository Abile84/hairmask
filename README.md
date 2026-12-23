# HairMask

Try a new hair color, blend dark roots into lighter ends, or adjust makeup on a portrait. HairMask runs on Windows and opens in your browser. Your photos are processed on your PC.

![Before and after applying a copper and gold shade with the Professional color panel](docs/screenshots/hair.jpg)

## Set up on Windows

1. [Download HairMask](https://github.com/Abile84/hairmask/archive/refs/heads/main.zip) and unzip it. Open the folder containing **setup.bat**.
2. Install [Python 3.14 or 3.15](https://www.python.org/downloads/windows/). If the installer offers **Add Python to PATH**, select it.
3. Copy the **models** folder from an existing HairMask installation, or use the downloads below. Put it next to **setup.bat**.
4. Double-click **setup.bat**. Keep the window open until you see **Setup complete**. The first setup needs an internet connection and can download several gigabytes.
5. Double-click **HairMask.bat** or the HairMask desktop shortcut. Keep the console window open while you edit.

### Get the models for a first installation

The GitHub download contains the app code. Create a folder named `models` and a folder named `vitmatte-small` inside it. Save each download under the exact name shown below.

| Download | Save as |
| --- | --- |
| [Hair segmentation](https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite) | `models/hair_segmenter.tflite` |
| [Selfie segmentation](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite) | `models/selfie_multiclass.tflite` |
| [ViTMatte settings](https://huggingface.co/hustvl/vitmatte-small-composition-1k/resolve/main/config.json?download=true) | `models/vitmatte-small/config.json` |
| [ViTMatte image settings](https://huggingface.co/hustvl/vitmatte-small-composition-1k/resolve/main/preprocessor_config.json?download=true) | `models/vitmatte-small/preprocessor_config.json` |
| [ViTMatte Small](https://huggingface.co/hustvl/vitmatte-small-composition-1k/resolve/main/model.safetensors?download=true) | `models/vitmatte-small/model.safetensors` |

Setup downloads the face landmarks automatically. **Fast** and **Precise** work on CPU. If you have an NVIDIA GPU, update its driver before setup.

<details>
<summary>Optional Ultra mode for NVIDIA GPUs with CUDA</summary>

> **License notice:** Ultra uses an optional third-party [face parsing model](https://huggingface.co/jonathandinu/face-parsing) that is restricted to non-commercial research and educational use. Do not use Ultra for commercial work. **Fast** and **Precise** do not use this model.

Open PowerShell in the HairMask folder, run this command once, then restart HairMask.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup-m3.ps1
```

Ultra uses this additional model to help separate hair from skin and accessories.

</details>

## Edit your first portrait

**1. Check the hair mask.** Drag a portrait into the window or press **Ctrl+O**. Press **M** to switch between the overlay and the mask. Paint missing strands with **B** and remove unwanted areas with **E**. Use **Ctrl+Z** to undo.

![Hair selection over the original portrait and brush controls](docs/screenshots/mask.jpg)

**2. Choose a color.** Press **C** and select **Hair**. Use **Free** for a custom color, **Adaptive** to follow the lighting in the photo, or **Professional** for numbered shades. To try the look at the top of this page, choose level **7**, **Copper** and **Gold**. Press **Y** and drag the divider to compare.

**3. Blend two shades.** Click the droplet to choose separate colors for roots and ends. **Transition** moves the blend up or down. **Feather** softens the boundary. The example uses brown roots and ash blonde ends.

![Two-tone hair with level 4 brown roots and level 9.1 ash blonde ends](docs/screenshots/tones.jpg)

Hair colors are visual previews. Actual dye results depend on the hair and products used.

## Retouch a portrait

| Skin and mouth | Makeup |
| --- | --- |
| ![Skin tone and smoothing controls](docs/screenshots/skin.jpg) | ![Lipstick and makeup controls](docs/screenshots/makeup.jpg) |
| In **Color**, choose **Skin** to adjust warmth, texture and dark circles. **Mouth** adjusts lip color, gloss and teeth. | Press **T** to try lipstick, blush, eye makeup or freckles. Save a look as a `.hmlook` file to reuse it on another portrait. |

| Face and Liquify | Irises |
| --- | --- |
| ![Eye and face adjustments](docs/screenshots/face.jpg) | ![Iris and pupil handles](docs/screenshots/irises.jpg) |
| Press **V** to adjust facial features. Choose **Liquify** to push, expand or shrink an area with a brush. | Choose **Irises**. Drag the blue handles around the iris and the white handles around the pupil, then adjust hue and intensity. |

Hold **\** to see the original. Double-click a slider to reset it. Press **F1** for all shortcuts.

## Save your work

| Action | Shortcut | Result |
| --- | --- | --- |
| Save project | Ctrl+Alt+S | An editable `.hairmask` file that includes the original photo |
| Save image | Ctrl+Shift+S | A full-size PNG of the edited portrait |
| Save mask | Ctrl+S | A grayscale PNG of the hair selection |

To keep editing later, open the project with **Ctrl+O**. Save your project before switching mask modes, as recalculating the mask can discard brush edits.

## License

Copyright © 2026 Abile84. The HairMask source code is licensed under the [GNU General Public License, version 3](LICENSE) (`GPL-3.0-only`).

Third-party models and libraries have their own licenses. The sample portrait shown in the screenshots is excluded from the software license.
