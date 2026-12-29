// Turns the captured frames of record-videos.mjs into an MP4. A second browser page draws each output
// frame on a canvas: title card, the app picture through an eased camera, the caption strip, end card.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { FFMPEG } from './stage.mjs';

export const FPS = 30;
const TITLE_SEC = 2.8;
const END_SEC = 3;
const FADE_SEC = 0.35;
const CLICK_SEC = 0.5;
const ORIGIN = 'http://frames.local/';

const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const mix = (a, b, p) => a.map((v, i) => v + (b[i] - v) * p);

/** The visible part of the page at time `t`, as [x, y, width, height] in fractions of the page. */
function cameraAt(events, t) {
  let from = [0, 0, 1, 1];
  let now = from;
  for (const [i, e] of events.entries()) {
    if (e.t > t) break;
    const until = Math.min(t, events[i + 1]?.t ?? t);
    now = mix(from, e.rect, ease(Math.min(1, (until - e.t) / e.dur)));
    from = now;
  }
  return now;
}

/** Runs in the composer page. */
function setup() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1920, 1080];
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const font = (weight, size) => `${weight} ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
  let loaded = { src: '', bitmap: null };

  function card({ kicker, title, lines }, alpha) {
    g.globalAlpha = alpha;
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, 1920, 1080);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#60a5fa';
    g.font = font(700, 30);
    g.fillText(kicker, 960, 390);
    g.fillStyle = '#f8fafc';
    g.font = font(800, 78);
    g.fillText(title, 960, 480);
    g.fillStyle = '#cbd5e1';
    g.font = font(400, 36);
    lines.forEach((line, i) => g.fillText(line, 960, 600 + i * 62));
    g.globalAlpha = 1;
  }

  function strip(caption, alpha) {
    g.fillStyle = '#0f172a';
    g.fillRect(0, 972, 1920, 108);
    if (!caption) return;
    g.globalAlpha = alpha;
    g.font = font(600, 38);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const left = 960 - (g.measureText(caption.text).width + 80) / 2;
    g.fillStyle = '#ea580c';
    g.beginPath();
    g.arc(left + 28, 1026, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = font(700, 30);
    g.fillText(String(caption.step), left + 28, 1028);
    g.textAlign = 'left';
    g.font = font(600, 38);
    g.fillText(caption.text, left + 80, 1028);
    g.globalAlpha = 1;
  }

  /** A dot at the press and a ring that grows to 56 px, the same size at every zoom. */
  function clickMark({ x, y, p }) {
    g.save();
    g.beginPath();
    g.rect(0, 0, 1920, 972);
    g.clip();
    const circle = (radius) => {
      g.beginPath();
      g.arc(x, y, radius, 0, Math.PI * 2);
    };
    g.globalAlpha = 0.65 * (1 - p * p);
    g.fillStyle = '#f97316';
    circle(15);
    g.fill();
    g.globalAlpha = 1 - p * p * p;
    const radius = 16 + 14 * (1 - (1 - p) * (1 - p));
    for (const [color, width] of [['#fff', 8], ['#ea580c', 5]]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      circle(radius);
      g.stroke();
    }
    g.restore();
  }

  window.draw = async ({ src, rect, marks, caption, captionAlpha, over, overAlpha }) => {
    if (src) {
      if (loaded.src !== src) {
        loaded.bitmap?.close();
        loaded = { src, bitmap: await createImageBitmap(await (await fetch(src)).blob()) };
      }
      const { bitmap } = loaded;
      const [x, y, w, h] = rect;
      g.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, 0, 0, 1920, 972);
      marks.forEach(clickMark);
      strip(caption, captionAlpha);
    }
    if (over) card(over, overAlpha);
    return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
  };
}

/**
 * `take`: frames [{ file, t }], end, camera [{ t, dur, rect }], captions [{ t, step, text }],
 * clicks [{ t, x, y }] (in fractions of the page),
 * title and endCard { kicker, title, lines }. All times are the clock of the recording.
 */
export async function compose(browser, take, outFile) {
  const { frames, end, camera, captions, clicks, title, endCard } = take;
  const seen = [];
  const page = await browser.newPage();
  await page.route(`${ORIGIN}**`, (route) => {
    const name = route.request().url().slice(ORIGIN.length);
    return name ? route.fulfill({ path: frames[Number(name)].file, contentType: 'image/jpeg' }) : route.fulfill({ body: '<!doctype html>', contentType: 'text/html' });
  });
  await page.goto(ORIGIN);
  await page.evaluate(setup);

  const video = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(video, 'close');

  const start = frames[0].t - TITLE_SEC;
  const total = Math.round((end + END_SEC - start) * FPS);
  let index = 0;
  let last = { key: '', buffer: null };
  for (let n = 0; n < total; n++) {
    const t = start + n / FPS;
    while (frames[index + 1] && frames[index + 1].t <= t) index++;
    const caption = captions.findLast((c) => c.t <= t) ?? null;
    let job;
    if (t < frames[0].t) job = { over: title, overAlpha: 1 };
    else {
      const rect = cameraAt(camera, t).map((v) => Math.round(v * 1e5) / 1e5);
      const marks = clicks
        .filter((c) => t >= c.t && t < c.t + CLICK_SEC)
        .map((c) => ({ x: ((c.x - rect[0]) / rect[2]) * 1920, y: ((c.y - rect[1]) / rect[3]) * 972, p: (t - c.t) / CLICK_SEC }));
      for (const c of clicks) if (t >= c.t && !seen[clicks.indexOf(c)]) seen[clicks.indexOf(c)] = { n, ...marks.at(-1) };
      job = {
        src: `${ORIGIN}${index}`,
        rect,
        marks,
        caption,
        captionAlpha: caption ? Math.min(1, Math.round(((t - caption.t) / 0.25) * 20) / 20) : 0,
      };
      if (t < frames[0].t + FADE_SEC) Object.assign(job, { over: title, overAlpha: 1 - (t - frames[0].t) / FADE_SEC });
      if (t > end) Object.assign(job, { over: endCard, overAlpha: Math.min(1, (t - end) / FADE_SEC) });
    }
    const key = JSON.stringify(job);
    if (key !== last.key) last = { key, buffer: Buffer.from(await page.evaluate((j) => window.draw(j), job), 'base64') };
    if (!video.stdin.write(last.buffer)) await once(video.stdin, 'drain');
  }
  video.stdin.end();
  const [code] = await closed;
  await page.close();
  if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
  // Lets a check cut the frames around each click out of the video.
  if (process.env.DEMO_VIDEO_CHECK) fs.writeFileSync(`${outFile}.clicks.json`, JSON.stringify(seen));
  const seconds = total / FPS;
  console.log(`${outFile}  ${seconds.toFixed(1)}s  ${(fs.statSync(outFile).size / 1048576).toFixed(2)} MB`);
  return TITLE_SEC;
}
