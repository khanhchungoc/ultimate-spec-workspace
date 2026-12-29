// Records the two MP4 videos: a product demo and a getting-started guide, on the BMAD sample of the web demo.
//
//   npm run build --workspace=packages/ui-core
//   node scripts/demo-video/record-videos.mjs                 # both videos
//   node scripts/demo-video/record-videos.mjs product         # only product-demo.mp4
//   node scripts/demo-video/record-videos.mjs start           # only getting-started.mp4
//   node scripts/demo-video/record-videos.mjs --posters       # also writes the poster pictures to docs/media/
//
// Needs playwright-core and ffmpeg (see README.md here). Writes to scripts/demo-video/.out/videos/
// (override with DEMO_VIDEO_OUT).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compose, drawPoster } from './compose.mjs';
import { chromium, serve } from './stage.mjs';
import { VIEW, VideoStage } from './video-stage.mjs';
import { VIDEOS } from './video-scenes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.DEMO_VIDEO_OUT || path.join(__dirname, '.out', 'videos'));
const POSTERS = path.resolve(__dirname, '../../docs/media');
const URL = 'http://localhost:4179/?project=bmad';
// The mock window stays still, the file list is a bit wider, and it can be closed beside the chat.
const CSS = `.ide-shell,.ide-body,.ide-editor{overflow:clip!important}.sb-root.sb-review-mode::after{display:none!important}
.ide-body{grid-template-columns:44px 250px minmax(0,1fr) 345px!important}
.clip-no-sidebar .ide-sidebar{display:none!important}.clip-no-sidebar .ide-body{grid-template-columns:44px minmax(0,1fr) 345px!important}
.clip-no-sidebar #spec-editor-host .sb-link-modal-backdrop{left:44px!important}
/* The app keeps the place of a page that it redraws, but only where the window scrolls, as in VS Code and
   in the browser. Here an inner box scrolls, and the browser's own anchoring would move the page. */
#spec-editor-host,#spec-editor-host *{overflow-anchor:none!important}
/* The app lets a drag that pans a diagram also select its labels. */
.sb-diagram-viewport{user-select:none!important}`;

async function recordVideo(browser, name) {
  const video = VIDEOS[name];
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: 'light' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`${name}: page error: ${e.message}`));
  const stage = new VideoStage(page, name, OUT);
  // Real full screen resizes the headless window, which breaks the frames. Without it, the app fills
  // the window itself, as in VS Code.
  await page.addInitScript(() => delete Element.prototype.requestFullscreen);
  try {
    await page.goto(URL);
    await page.locator('.sb-home-map').waitFor({ timeout: 40000 });
    await page.addStyleTag({ content: CSS });
    await page.waitForTimeout(2500);
    await stage.prepare();
    await video.setup?.(stage);
    await page.waitForTimeout(800);
    await stage.record();
    await video.play(stage);
    await stage.stop();
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, `${name}-failed.png`) }).catch(() => {});
    throw new Error(`${name}: ${e.message}`);
  } finally {
    await ctx.close();
  }
  const offset = await compose(browser, { ...stage, title: video.title, more: video.more, endCard: video.endCard }, path.join(OUT, video.file));
  if (posters) await drawPoster(browser, stage.posterShot, video.poster.title, path.join(POSTERS, video.poster.file));
  for (const [i, c] of stage.captions.entries()) console.log(`  bubble ${i + 1}: ${(Math.min(c.end ?? stage.end, stage.captions[i + 1]?.t ?? stage.end) - c.t).toFixed(1)}s  ${c.text}`);
  for (const scene of stage.scenes) console.log(`  ${(scene.t - stage.frames[0].t + offset).toFixed(1).padStart(6)}s  ${scene.name}`);
  fs.rmSync(stage.dir, { recursive: true, force: true });
}

const posters = process.argv.includes('--posters');
const only = process.argv.slice(2).filter((n) => n !== '--posters');
const unknown = only.filter((n) => !VIDEOS[n]);
if (unknown.length) throw new Error(`Unknown video: ${unknown.join(', ')}. Videos: ${Object.keys(VIDEOS).join(', ')}`);
fs.mkdirSync(OUT, { recursive: true });

let server;
let browser;
try {
  server = await serve(['--config', path.join(__dirname, 'vite.demo.config.mjs')], 4179);
  // The flag makes the screencast frames as sharp as the 2x screen.
  browser = await chromium.launch({ args: ['--force-device-scale-factor=2'], ...(process.env.DEMO_BROWSER_PATH && { executablePath: process.env.DEMO_BROWSER_PATH }) });
  for (const name of only.length ? only : Object.keys(VIDEOS)) await recordVideo(browser, name);
} finally {
  await browser?.close();
  server?.kill();
}
