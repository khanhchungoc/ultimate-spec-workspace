import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const WORK_DIR = path.resolve(
  process.env.DEMO_VIDEO_OUT || path.join(REPO_ROOT, 'scripts', 'demo-video', '.out')
);
const RAW_DIR = path.join(WORK_DIR, 'raw-video');
const TRACK_PATH = path.join(WORK_DIR, 'camera-track.json');

function resolveFfmpeg() {
  if (process.env.DEMO_FFMPEG_PATH && fs.existsSync(process.env.DEMO_FFMPEG_PATH)) {
    return process.env.DEMO_FFMPEG_PATH;
  }
  const toolsDir = process.env.DEMO_VIDEO_TOOLS_DIR || __dirname;
  try {
    const req = createRequire(path.join(toolsDir, 'package.json'));
    const p = req('ffmpeg-static');
    if (p && fs.existsSync(p)) return p;
  } catch {
    // Fall back to ffmpeg on PATH
  }
  return 'ffmpeg';
}

const FFMPEG = resolveFfmpeg();

const webms = fs
  .readdirSync(RAW_DIR)
  .filter((f) => f.endsWith('.webm'))
  .map((f) => ({ name: f, mtime: fs.statSync(path.join(RAW_DIR, f)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);

if (!webms.length) throw new Error('No raw .webm found in ' + RAW_DIR);
const inputPath = path.join(RAW_DIR, webms[0].name);
const trackData = JSON.parse(fs.readFileSync(TRACK_PATH, 'utf8'));

function runFF(args, label) {
  const t0 = Date.now();
  console.log(`Running ${label}...`);
  const res = spawnSync(FFMPEG, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) {
    console.error((res.stderr || '').slice(-2500));
    throw new Error(`${label} failed (code ${res.status})`);
  }
  console.log(`  done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return res;
}

// Probe raw duration
const probe = spawnSync(FFMPEG, ['-i', inputPath], { encoding: 'utf8' });
const durMatch = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(probe.stderr || '');
const rawDur = durMatch
  ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
  : 95;

const introStart = Math.max(0, (trackData.beatTimes.beat0_intro ?? 2.5) - 0.15);
const trimmedDur = Math.max(10, rawDur - introStart);
// Keep README hero short enough to watch, while preserving each major feature beat.
const TARGET_SEC = 60;
const speedFactor = trimmedDur / TARGET_SEC;
const finalDur = trimmedDur / speedFactor;
console.log(
  `Raw: ${rawDur.toFixed(1)}s | Trim start: ${introStart.toFixed(2)}s | Final: ${finalDur.toFixed(1)}s | Speedup: ${speedFactor.toFixed(3)}x`
);

// -----------------------------------------------------------------------------
// 1. DESKTOP FULL-FRAME 1080p MP4 (< 10 MB for GitHub README)
// -----------------------------------------------------------------------------
const desktopMp4 = path.join(WORK_DIR, 'ultimate-spec-explorer-demo.mp4');
const desktopVf = `setpts=PTS/${speedFactor.toFixed(4)},fps=30,scale=1920:1080:flags=lanczos`;

runFF(
  [
    '-y',
    '-ss', introStart.toFixed(3),
    '-i', inputPath,
    '-vf', desktopVf,
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '21',
    '-maxrate', '1600k',
    '-bufsize', '3200k',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an',
    desktopMp4,
  ],
  'Desktop 1080p MP4'
);
const desktopMb = (fs.statSync(desktopMp4).size / (1024 * 1024)).toFixed(2);
console.log(`Desktop MP4: ${desktopMp4} (${desktopMb} MB)`);

// -----------------------------------------------------------------------------
// 2. MOBILE-FRIENDLY ZOOM-FOLLOW 720p MP4
//    Smoothly zooms in (1.35x-1.85x) and follows cursor/action focus via FFmpeg zoompan.
//    Piecewise-linear spline sampled every 0.75s -> ~120 segments -> encodes in ~18s!
// -----------------------------------------------------------------------------
const mobileMp4 = path.join(WORK_DIR, 'ultimate-spec-explorer-demo-mobile.mp4');
const fcScriptPath = path.join(WORK_DIR, 'mobile-zoompan.filter');

const rawTrack = (trackData.cameraTrack || []).map((p) => ({
  t: Math.max(0, (p.t - introStart) / speedFactor),
  x: p.x,
  y: p.y,
  zoom: p.zoom,
}));

const endCardT = ((trackData.beatTimes.beat8_end_card ?? rawDur - 4) - introStart) / speedFactor;
const introEndT = ((trackData.beatTimes.beat1_ai_activity ?? introStart + 3) - introStart) / speedFactor;

// Sample damped camera at 0.25s, then decimate to 0.75s keyframes for zoompan piecewise-linear expressions
const dense = [];
let curX = 960;
let curY = 540;
let curZ = 1.0;
let idx = 0;

for (let t = 0; t <= finalDur + 0.5; t += 0.25) {
  while (idx + 1 < rawTrack.length && rawTrack[idx + 1].t <= t) idx++;
  const p0 = rawTrack[idx] || { t: 0, x: 960, y: 540, zoom: 1.0 };
  const p1 = rawTrack[idx + 1];
  let tx = p0.x;
  let ty = p0.y;
  let tz = p0.zoom;
  if (p1 && p1.t > p0.t) {
    const u = Math.max(0, Math.min(1, (t - p0.t) / (p1.t - p0.t)));
    const s = u * u * (3 - 2 * u);
    tx = p0.x + (p1.x - p0.x) * s;
    ty = p0.y + (p1.y - p0.y) * s;
    tz = p0.zoom + (p1.zoom - p0.zoom) * s;
  }
  if (t < introEndT - 0.1 || t > endCardT - 0.2) {
    tx = 960;
    ty = 540;
    tz = 1.0;
  }
  curX += (tx - curX) * 0.45;
  curY += (ty - curY) * 0.45;
  curZ += (tz - curZ) * 0.35;

  const z = Math.max(1.0, Math.min(1.85, curZ));
  const vw = 1920 / z;
  const vh = 1080 / z;
  // Bias vertical crop slightly upward so bottom-docked captions stay out of the zoomed frame when possible
  const topLeftX = Math.max(0, Math.min(1920 - vw, curX - vw / 2));
  const topLeftY = Math.max(0, Math.min(Math.max(0, 1020 - vh), curY - vh / 2));
  dense.push({ t, z, x: topLeftX, y: topLeftY });
}

// Keep every 3rd sample (0.75s intervals) plus first and last -> ~115 smooth segments
const keys = dense.filter((_, i) => i % 3 === 0 || i === dense.length - 1);

function buildPiecewiseExpr(points, prop) {
  const terms = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const t0 = a.t.toFixed(2);
    const t1 = b.t.toFixed(2);
    const dt = (b.t - a.t).toFixed(3);
    const v0 = a[prop].toFixed(3);
    const dv = (b[prop] - a[prop]).toFixed(3);
    const cond = i === points.length - 2 ? `gte(it,${t0})` : `between(it,${t0},${t1})`;
    const val = Math.abs(b[prop] - a[prop]) < 0.002 ? v0 : `(${v0}+(${dv})*(it-${t0})/${dt})`;
    terms.push(`${cond}*${val}`);
  }
  return terms.join('+');
}

const zExpr = `max(1,${buildPiecewiseExpr(keys, 'z')})`;
const xExpr = `max(0,min(iw-iw/zoom,${buildPiecewiseExpr(keys, 'x')}))`;
const yExpr = `max(0,min(ih-ih/zoom,${buildPiecewiseExpr(keys, 'y')}))`;

const filterComplex = `[0:v]zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=1:s=1280x720:fps=30[v]`;
fs.writeFileSync(fcScriptPath, filterComplex, 'utf8');

runFF(
  [
    '-y',
    '-i', desktopMp4,
    '-filter_complex_script', fcScriptPath,
    '-map', '[v]',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '23',
    '-maxrate', '860k',
    '-bufsize', '1720k',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an',
    mobileMp4,
  ],
  'Mobile Zoom-Follow 720p MP4'
);
const mobileMb = (fs.statSync(mobileMp4).size / (1024 * 1024)).toFixed(2);
console.log(`Mobile Zoom-Follow MP4: ${mobileMp4} (${mobileMb} MB)`);

// Extract 5 inspection frames from the Mobile Zoom-Follow MP4
const mobileShotsDir = path.join(WORK_DIR, 'mobile-frames');
fs.mkdirSync(mobileShotsDir, { recursive: true });
const sampleBeats = [
  ['m1-ai', (trackData.beatTimes.beat1_ai_activity ?? 7) + 2.5],
  ['m2-diff', (trackData.beatTimes.beat3_visual_diffs ?? 16) + 5.0],
  ['m3-cite', (trackData.beatTimes.beat4_cite_for_chat ?? 25) + 14.0],
  ['m4-mermaid', (trackData.beatTimes.beat5_mermaid_interactive ?? 48) + 8.5],
  ['m5-spotlight', (trackData.beatTimes.beat7_editing_spotlight ?? 73) + 5.5],
];
for (const [name, rawSec] of sampleBeats) {
  const outSec = Math.max(0.5, Math.min(finalDur - 0.5, (rawSec - introStart) / speedFactor));
  runFF(
    ['-y', '-ss', outSec.toFixed(2), '-i', mobileMp4, '-frames:v', '1', path.join(mobileShotsDir, `${name}.png`)],
    `Mobile frame ${name}`
  );
}

// -----------------------------------------------------------------------------
// 3. MARKETPLACE TEASER GIF (< 3 MB)
//    Built from the static-frame desktop MP4 (cropped slightly to center/app area)
//    so inter-frame GIF delta compression keeps the file compact (< 3 MB).
// -----------------------------------------------------------------------------
const gifPath = path.join(WORK_DIR, 'ultimate-spec-explorer-teaser.gif');
const palettePath = path.join(WORK_DIR, 'teaser-palette.png');

const toOut = (rawSec) => Math.max(0, Math.min(finalDur - 3.0, (rawSec - introStart) / speedFactor));
const g1 = toOut((trackData.beatTimes.beat3_visual_diffs ?? 16) + 3.8);
const g2 = toOut((trackData.beatTimes.beat4_cite_for_chat ?? 25) + 18.0);
const g3 = toOut((trackData.beatTimes.beat5_mermaid_interactive ?? 48) + 8.5);
const g4 = toOut((trackData.beatTimes.beat7_editing_spotlight ?? 73) + 5.0);

const concatFilter = [
  `[0:v]trim=start=${g1.toFixed(2)}:duration=2.5,setpts=PTS-STARTPTS[v0]`,
  `[0:v]trim=start=${g2.toFixed(2)}:duration=2.5,setpts=PTS-STARTPTS[v1]`,
  `[0:v]trim=start=${g3.toFixed(2)}:duration=2.8,setpts=PTS-STARTPTS[v2]`,
  `[0:v]trim=start=${g4.toFixed(2)}:duration=2.4,setpts=PTS-STARTPTS[v3]`,
  `[v0][v1][v2][v3]concat=n=4:v=1:a=0,fps=8,scale=720:-1:flags=lanczos[outv]`,
].join(';');

runFF(
  ['-y', '-i', desktopMp4, '-filter_complex', `${concatFilter};[outv]palettegen=max_colors=80:stats_mode=diff[p]`, '-map', '[p]', palettePath],
  'Teaser GIF palette'
);
runFF(
  [
    '-y',
    '-i', desktopMp4,
    '-i', palettePath,
    '-filter_complex',
    `${concatFilter};[outv][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    '-loop', '0',
    gifPath,
  ],
  'Teaser GIF encode'
);
const gifMb = (fs.statSync(gifPath).size / (1024 * 1024)).toFixed(2);
console.log(`Teaser GIF: ${gifPath} (${gifMb} MB)`);
