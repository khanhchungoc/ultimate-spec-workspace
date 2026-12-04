# Demo Video Generator

Automated Playwright + FFmpeg pipeline that records **Ultimate Spec Explorer** running in a realistic 3-pane IDE harness and exports:

1. `ultimate-spec-explorer-demo.mp4` — Full-frame 1080p desktop demo (< 10 MB for GitHub README inline playback).
2. `ultimate-spec-explorer-demo-mobile.mp4` — Mobile-friendly 720p zoom-follow version that smoothly zooms in and follows cursor actions.
3. `ultimate-spec-explorer-teaser.gif` — Looping < 3 MB teaser GIF for the VS Code Marketplace README.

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

Outputs are written to `scripts/demo-video/.out/` (git-ignored) unless `DEMO_VIDEO_OUT` is set.

## README screenshots

`capture-readme-shots.mjs` captures the still images in `docs/media/readme/` used by the root README (and, through it, the Marketplace page). It runs the same demo app in `?shots` mode, which adds bookmarks, a comment thread, version history and search results.

```bash
npm run build --workspace=packages/ui-core
node scripts/demo-video/capture-readme-shots.mjs            # all shots
node scripts/demo-video/capture-readme-shots.mjs history    # one shot (and its group)
```
