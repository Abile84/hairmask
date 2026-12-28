# The .hairmask project format, version 2

[User guide](guide.md) · [Guida in italiano](guida.md)

A project includes the original photo bytes, potentially including camera metadata. Treat it as private. The file is a sequence of bytes with no padding between sections.

| Byte offset | Length in bytes | Contents |
| --- | --- | --- |
| 0 | 8 | ASCII `HMPROJ1` followed by LF (0x0A) |
| 8 | 4 | Unsigned little-endian integer N |
| 12 | N | UTF-8 JSON metadata |
| 12 + N | Rest of file | Binary parts in the order listed by `parts` |

The signature stays the same for versions 1 and 2. Read the JSON field `v` to determine the version. Count UTF-8 **bytes** when calculating N, especially for filenames containing accented characters.

## Metadata

- `app` is `"HairMask"` and `v` is `2`. The reader also accepts version 1 and migrates its face adjustments.
- `name` and `type` hold the original filename and MIME type. Positive integers `w` and `h` give the decoded image size in pixels after orientation.
- `precise` selects Fast (0), Precise (1) or Ultra (2). The editor falls back to Precise when Ultra is unavailable. A missing `hairModified` flag is treated as true to protect older masks.
- `hair` holds root settings and a nested `tips` object. `skin` includes beauty marks as `[x,y,radius]`. `mouth` and `makeup` store their respective adjustments.
- `face.values` holds slider values and protection settings. The boolean `roundIris` keeps irises round under the eye Opening and Width sliders. It is written only when it differs from its default: false if any of those sliders is nonzero, true otherwise. The sliders `nostril`, `smile`, `faceWidth`, `temples`, `jaw`, `cheekbone`, `cheekY` and `cheeks` are stored once when both sides match, otherwise as two keys ending in `L` and `R`. A file must not contain both forms of the same slider. HairMask 0.1.1 and earlier reject projects with `roundIris` or separate sides for these sliders. As in `face.iris`, `R` is the side of the face on the left of the photo. When available, `face.points` contains 478 pixel-coordinate pairs. Without points the editor requests face detection again. Each entry in `face.iris` uses side key `L` or `R`, iris center `c` and radii `rx,ry`, and pupil center `pc` and radii `prx,pry`.
- `hair.lights` holds the third shade with the same keys as the root settings. It is written only when the highlights were painted or their settings changed. HairMask 0.2.0 and earlier reject it.
- `face` describes the largest face. In group portraits `faces` lists the others, each with `values`, `points`, `iris`, `mouth` and `makeup`, up to 10 faces in total. It requires `face.points`.
- `looks` lists up to 24 saved looks. Each has a `name`, a JPEG data URL `thumb`, `hair`, `skin` and `faces` in the order used by the project, with `values`, `mouth`, `makeup` and `iris`. Masks, painted highlights and Liquify are shared.
- HairMask 0.2.0 and earlier ignore `faces` and `looks` and drop them when saving.
- `parts` is an ordered array of unique `[name, byteLength]` pairs. Each length is a positive integer. The lengths must add up to the exact number of remaining bytes.

## Binary parts

| Name | When written | Contents |
| --- | --- | --- |
| `image` | Always | Original file bytes |
| `mask` | Always | Full-size 8-bit grayscale hair PNG, from 0 (excluded) to 255 (selected) |
| `lights` | Painted highlights | Full-size 8-bit grayscale PNG, from 0 (none) to 255 (full third shade). Visible only inside the hair mask |
| `field` | Liquify edits | Displacement patch described below |
| `skinMask` | Retouched skin mask | Full-size canvas PNG with coverage in the alpha channel |
| `irisFix` | Manual iris mask corrections | Canvas PNG placed at integer pixel coordinates `irisFix.x` and `irisFix.y`. Requires face points and must fit inside the image. |

For example, with `"parts":[["image",12000],["mask",850]]`, the mask begins at byte `12 + N + 12000` and the file ends immediately after its 850 bytes.

In the iris correction patch, red stores added coverage and green stores removed coverage. For an existing iris alpha A and channel values R and G in the range 0–255, the corrected alpha is `R + A * (255 - R - G) / 255`. A pixel with both channels zero leaves the iris unchanged.

The Liquify grid is `ceil(w/2)` columns by `ceil(h/2)` rows. Metadata `field` gives a nonempty rectangle with inclusive `x0,y0` and exclusive `x1,y1` inside that grid. Each cell stores two finite Float32 offsets (x then y) in row-major order. The writer uses native Float32Array byte order, little-endian on supported Windows PCs. The part occupies exactly `8 * (x1 - x0) * (y1 - y0)` bytes.

The editor loads a project with an empty undo history. See `projectBlob` and `validateProject` in [project.js](../static/project.js), `openProject` in [files.js](../static/files.js) and the [project round-trip tests](../tests/project.test.cjs).
