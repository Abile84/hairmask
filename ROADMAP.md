# HairMask roadmap

HairMask is a local portrait editor for hair, skin, facial features and makeup. Follow the two tracking issues for live progress and the [changelog](CHANGELOG.md) for released features. P1 is high priority, P2 is medium and P3 is low.

## [1. Reliability, performance and releases](https://github.com/Abile84/hairmask/issues/55)

The first priority is to prevent data loss and incomplete exports. The planned `.hairmask` v3 format may break compatibility with v1 and v2. Unsupported files must be reported before any work is replaced.

| Work area | Issues |
| --- | --- |
| Protect saved work | [Iris geometry](https://github.com/Abile84/hairmask/issues/57), [edits during opening](https://github.com/Abile84/hairmask/issues/59), [unconfirmed downloads](https://github.com/Abile84/hairmask/issues/60), [conflicting saves](https://github.com/Abile84/hairmask/issues/61), [crash recovery](https://github.com/Abile84/hairmask/issues/54), [project format v3](https://github.com/Abile84/hairmask/issues/63) |
| Deliver complete results | [Batch filenames](https://github.com/Abile84/hairmask/issues/58), [export readiness](https://github.com/Abile84/hairmask/issues/62), [failed hair detection](https://github.com/Abile84/hairmask/issues/66), [visible errors](https://github.com/Abile84/hairmask/issues/68), [small crops](https://github.com/Abile84/hairmask/issues/71) |
| Handle interruptions | [Graphics failures](https://github.com/Abile84/hairmask/issues/75), [stopping a batch](https://github.com/Abile84/hairmask/issues/76), [model startup](https://github.com/Abile84/hairmask/issues/77), [project validation](https://github.com/Abile84/hairmask/issues/82), [HEIC and metadata](https://github.com/Abile84/hairmask/issues/85) |
| Reduce memory use | [Worker lifetime](https://github.com/Abile84/hairmask/issues/67), [image limits](https://github.com/Abile84/hairmask/issues/72), [queued work](https://github.com/Abile84/hairmask/issues/73), [mask calculation](https://github.com/Abile84/hairmask/issues/74), [history and PNG encoding](https://github.com/Abile84/hairmask/issues/78), [bitmap lifetime](https://github.com/Abile84/hairmask/issues/79) |
| Ship reliable builds | [Build identification](https://github.com/Abile84/hairmask/issues/86), [installation and rollback](https://github.com/Abile84/hairmask/issues/87), [configuration and startup](https://github.com/Abile84/hairmask/issues/88), [release workflow](https://github.com/Abile84/hairmask/issues/89) |
| Maintain the codebase | [Per-face state](https://github.com/Abile84/hairmask/issues/90), [module boundaries](https://github.com/Abile84/hairmask/issues/91), [browser integration tests](https://github.com/Abile84/hairmask/issues/92), [dependencies](https://github.com/Abile84/hairmask/issues/93), [private files](https://github.com/Abile84/hairmask/issues/94) |

## [2. Portrait editing and workflow](https://github.com/Abile84/hairmask/issues/56)

Improve the accuracy of existing tools, then expand local retouching, group portraits and look comparison.

| Work area | Issues |
| --- | --- |
| Editing and export accuracy | [Brush strokes](https://github.com/Abile84/hairmask/issues/64), [skin colour](https://github.com/Abile84/hairmask/issues/65), [image dimensions](https://github.com/Abile84/hairmask/issues/69), [export preferences](https://github.com/Abile84/hairmask/issues/70), [face detection](https://github.com/Abile84/hairmask/issues/80), [colour profiles](https://github.com/Abile84/hairmask/issues/81), [look thumbnails](https://github.com/Abile84/hairmask/issues/83), [keyboard access](https://github.com/Abile84/hairmask/issues/84) |
| Masks and portraits | [Quality benchmarks](https://github.com/Abile84/hairmask/issues/95), [keep manual corrections](https://github.com/Abile84/hairmask/issues/97), [edge refinement](https://github.com/Abile84/hairmask/issues/98), [mask import and cutouts](https://github.com/Abile84/hairmask/issues/99), [compare looks](https://github.com/Abile84/hairmask/issues/100), [hair colour per person](https://github.com/Abile84/hairmask/issues/101) |
| Editing sessions | [Draft manager](https://github.com/Abile84/hairmask/issues/96), [resume a batch](https://github.com/Abile84/hairmask/issues/102), [project copies without camera metadata](https://github.com/Abile84/hairmask/issues/103), [local diagnostics](https://github.com/Abile84/hairmask/issues/104), [low-memory mode](https://github.com/Abile84/hairmask/issues/105) |
| Lower-priority additions | [Translated READMEs](https://github.com/Abile84/hairmask/issues/106), [light and dark themes](https://github.com/Abile84/hairmask/issues/107), [optional workspace grid](https://github.com/Abile84/hairmask/issues/108) |

JavaScript changes and tests must pass the project's [Prettier check](.github/workflows/tests.yml) using the [shared configuration](.prettierrc.json).
