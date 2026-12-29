# Demo Video Generator

Automated Playwright + FFmpeg pipeline that records **Ultimate Spec Explorer** running in a realistic 3-pane IDE harness and exports the files below. The video walks through the README in order (get started, find, AI changes, history, Cite to AI, comments, moving a file with its links updated, linked specs, web links, tables, diagrams), on the same Sign-up and Login example as the screenshots (`demo-app/readmeFixtures.ts`).

1. `ultimate-spec-explorer-demo.mp4` — Full-frame 1080p desktop demo (< 10 MB for GitHub README inline playback).
2. `ultimate-spec-explorer-demo-mobile.mp4` — Mobile-friendly 720p zoom-follow version that smoothly zooms in and follows cursor actions.
3. `ultimate-spec-explorer-teaser.gif` — A teaser cut from the demo video. The README uses the teaser from `record-readme-clips.mjs` instead (see below), so do not copy this one.

## Product demo and getting-started videos

`record-videos.mjs` records two MP4 files (1920x1080, caption bubbles beside the action in the colours of `annotation-style.mjs`, eased zoom) on the BMAD sample of the web demo: `product-demo.mp4` and `getting-started.mp4`.

```bash
npm run build --workspace=packages/ui-core
node scripts/demo-video/record-videos.mjs          # both videos
node scripts/demo-video/record-videos.mjs product  # or: start
node scripts/demo-video/record-videos.mjs --posters # also the two *-poster.png in docs/media/
```

Outputs are written to `scripts/demo-video/.out/videos/` unless `DEMO_VIDEO_OUT` is set. The scenes are in `video-scenes.mjs`. `stage.mjs` holds what this script shares with `record-readme-clips.mjs`.

## Prerequisites

- Built UI core: `npm run build --workspace=packages/ui-core`
- `playwright-core` and `ffmpeg` (or `ffmpeg-static`) available either in `scripts/demo-video` or via `DEMO_VIDEO_TOOLS_DIR`
- Chromium / Edge / Chrome installed (auto-detected, or set `DEMO_BROWSER_PATH`)

## Regenerate in ~3 minutes

```bash
npm run build --workspace=packages/ui-core
node scripts/demo-video/record-demo.mjs
node scripts/demo-video/encode-media.mjs
```

Outputs are written to `scripts/demo-video/.out/` (git-ignored) unless `DEMO_VIDEO_OUT` is set. Copy the two MP4 files into `docs/media/` to publish them.

## README clips

`record-readme-clips.mjs` records the looping GIFs in `docs/media/readme/` and the teaser GIF at the top of the README. The root README, `README.vi.md` and the Marketplace page use them. The clips are GIFs because GitHub and the Marketplace do not play a video file that is kept in the repository.

```bash
npm run build --workspace=packages/ui-core
node scripts/demo-video/record-readme-clips.mjs               # all clips and the teaser
node scripts/demo-video/record-readme-clips.mjs history board # only these clips
node scripts/demo-video/record-readme-clips.mjs teaser        # only the teaser, from the last recording
```

The board clip uses the public web demo (`packages/web/demo`). All other clips use the demo app here.

## Old README screenshots

`capture-readme-shots.mjs` and the PNG files in `docs/media/readme/` are no longer used by the README. The Marketplace page of an already published version still loads these PNG files from `main`. Delete them after the next Marketplace release.
