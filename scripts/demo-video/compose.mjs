// Turns the captured frames of record-videos.mjs into an MP4. A second browser page draws each output
// frame on a canvas: title card, the app picture through an eased camera, click marks, the caption
// bubble beside its target, end card.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { FFMPEG } from './stage.mjs';

export const FPS = 30;
const TITLE_SEC = 1.5;
const END_SEC = 2.5;
const FADE_SEC = 0.25;
const CLICK_SEC = 0.45;
const IN_SEC = 0.15;
const OUT_SEC = 0.2;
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

/** A box in fractions of the page, as pixels of the frame that `rect` shows. */
const onFrame = ([x, y, w, h], rect) => [((x - rect[0]) / rect[2]) * 1920, ((y - rect[1]) / rect[3]) * 1080, (w / rect[2]) * 1920, (h / rect[3]) * 1080];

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

  const GAP = 34; // between the target and the bubble, room for the pointer and the click mark
  const HEIGHT = 64;
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

  /** The bubble on one side of its target, kept inside the frame. */
  function placed(side, [x, y, w, h], width) {
    const [cx, cy] = [x + w / 2, y + h / 2];
    const at = {
      below: [cx - width / 2, y + h + GAP],
      above: [cx - width / 2, y - GAP - HEIGHT],
      right: [x + w + GAP, cy - HEIGHT / 2],
      left: [x - GAP - width, cy - HEIGHT / 2],
    }[side];
    return [clamp(at[0], 12, 1908 - width), clamp(at[1], 12, 1068 - HEIGHT), width, HEIGHT];
  }
  const overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  /** The first side that covers the target and the boxes to keep clear the least. */
  function bestSide(boxes, width) {
    const cost = (side) => boxes.reduce((sum, box, i) => sum + overlap(placed(side, boxes[0], width), box) * (i ? 1 : 10), 0);
    return ['below', 'right', 'above', 'left'].reduce((best, side) => (cost(side) < cost(best) ? side : best));
  }
  const sides = new Map(); // one side for each bubble, so it does not jump

  function bubble({ id, text, side, box, settled }, alpha) {
    g.font = font(600, 33);
    const width = Math.ceil(g.measureText(text).width) + 48;
    if (!sides.has(id)) sides.set(id, side ?? bestSide(settled, width));
    const where = sides.get(id);
    const [x, y] = placed(where, box, width);
    g.save();
    g.globalAlpha = alpha;
    g.shadowColor = 'rgba(15,23,42,.35)';
    g.shadowBlur = 24;
    g.shadowOffsetY = 8;
    g.fillStyle = '#0f172a';
    g.beginPath();
    g.roundRect(x, y, width, HEIGHT, 16);
    g.fill();
    g.shadowColor = 'transparent';
    // The pointer toward the target.
    const tipX = clamp(box[0] + box[2] / 2, x + 24, x + width - 24);
    const tipY = clamp(box[1] + box[3] / 2, y + 18, y + HEIGHT - 18);
    const tip = {
      below: [[tipX - 13, y + 1], [tipX, y - 15], [tipX + 13, y + 1]],
      above: [[tipX - 13, y + HEIGHT - 1], [tipX, y + HEIGHT + 15], [tipX + 13, y + HEIGHT - 1]],
      right: [[x + 1, tipY - 13], [x - 15, tipY], [x + 1, tipY + 13]],
      left: [[x + width - 1, tipY - 13], [x + width + 15, tipY], [x + width - 1, tipY + 13]],
    }[where];
    g.beginPath();
    tip.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(text, x + 24, y + HEIGHT / 2 + 2);
    g.restore();
    return [x, y, width, HEIGHT];
  }

  /** A dot at the press and a ring that grows to 56 px, the same size at every zoom. */
  function clickMark({ x, y, p }) {
    g.save();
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
    let drawn = null;
    if (src) {
      if (loaded.src !== src) {
        loaded.bitmap?.close();
        loaded = { src, bitmap: await createImageBitmap(await (await fetch(src)).blob()) };
      }
      const { bitmap } = loaded;
      const [x, y, w, h] = rect;
      g.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, 0, 0, 1920, 1080);
      if (caption) drawn = bubble(caption, captionAlpha);
      // Last, so a bubble never hides a click.
      marks.forEach(clickMark);
    }
    if (over) card(over, overAlpha);
    return { jpeg: canvas.toDataURL('image/jpeg', 0.95).split(',')[1], bubble: drawn };
  };
}

/**
 * `take`: frames [{ file, t }], end, camera [{ t, dur, rect }],
 * captions [{ t, end?, text, side?, box, clear }] (boxes in fractions of the page),
 * clicks [{ t, x, y }] (in fractions of the page),
 * title and endCard { kicker, title, lines }. All times are the clock of the recording.
 */
export async function compose(browser, take, outFile) {
  const { frames, end, camera, captions, clicks, title, endCard } = take;
  const seen = [];
  const bubbles = [];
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
    const id = captions.findLastIndex((c) => c.t <= t);
    const said = captions[id];
    const until = Math.min(said?.end ?? end, captions[id + 1]?.t ?? end);
    const alpha = said ? Math.round(Math.max(0, Math.min(1, (t - said.t) / IN_SEC, (until - t) / OUT_SEC)) * 20) / 20 : 0;
    let job;
    if (t < frames[0].t) job = { over: title, overAlpha: 1 };
    else {
      const rect = cameraAt(camera, t).map((v) => Math.round(v * 1e5) / 1e5);
      const marks = clicks
        .filter((c) => t >= c.t && t < c.t + CLICK_SEC)
        .map((c) => ({ x: ((c.x - rect[0]) / rect[2]) * 1920, y: ((c.y - rect[1]) / rect[3]) * 1080, p: (t - c.t) / CLICK_SEC }));
      // The side is chosen for where the camera comes to rest.
      const rest = said && cameraAt(camera, said.t + 0.8);
      const caption = alpha ? { id, text: said.text, side: said.side, box: onFrame(said.box, rect), settled: [said.box, ...said.clear].map((b) => onFrame(b, rest)) } : null;
      for (const c of clicks) if (t >= c.t && !seen[clicks.indexOf(c)]) seen[clicks.indexOf(c)] = { n, ...marks.at(-1) };
      job = {
        src: `${ORIGIN}${index}`,
        rect,
        marks,
        caption,
        captionAlpha: alpha,
      };
      if (t < frames[0].t + FADE_SEC) Object.assign(job, { over: title, overAlpha: 1 - (t - frames[0].t) / FADE_SEC });
      if (t > end) Object.assign(job, { over: endCard, overAlpha: Math.min(1, (t - end) / FADE_SEC) });
    }
    const key = JSON.stringify(job);
    if (key !== last.key) {
      const out = await page.evaluate((j) => window.draw(j), job);
      last = { key, buffer: Buffer.from(out.jpeg, 'base64'), bubble: out.bubble };
    }
    if (job.caption && alpha === 1 && !bubbles[id]) bubbles[id] = { n, text: job.caption.text, bubble: last.bubble, target: job.caption.box };
    if (!video.stdin.write(last.buffer)) await once(video.stdin, 'drain');
  }
  video.stdin.end();
  const [code] = await closed;
  await page.close();
  if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
  // Lets a check cut the frames around each click out of the video.
  if (process.env.DEMO_VIDEO_CHECK) {
    fs.writeFileSync(`${outFile}.clicks.json`, JSON.stringify(seen));
    fs.writeFileSync(`${outFile}.bubbles.json`, JSON.stringify(bubbles));
  }
  const seconds = total / FPS;
  console.log(`${outFile}  ${seconds.toFixed(1)}s  ${(fs.statSync(outFile).size / 1048576).toFixed(2)} MB`);
  return TITLE_SEC;
}
