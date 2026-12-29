// Turns the captured frames of record-videos.mjs into an MP4. A second browser page draws each output
// frame on a canvas: title card, the app picture through an eased camera, click marks, the caption
// bubble beside its target, a list of further features, end card. It also draws the poster pictures.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { ANNOTATION } from './annotation-style.mjs';
import { FFMPEG } from './stage.mjs';

export const FPS = 30;
const TITLE_SEC = 1.5;
// The end card holds 3.5 s after it has faded in.
const END_SEC = 3.75;
// The list of further features: one item after the other, then a pause to read them.
const ITEM_SEC = 0.25;
const MORE_HOLD_SEC = 2;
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
function setup(annotation) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1920, 1080];
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const font = (weight, size) => `${weight} ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
  let loaded = { src: '', bitmap: null };

  function backdrop(alpha) {
    g.globalAlpha = alpha;
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, 1920, 1080);
  }

  /** Two columns of checked items, filled row by row. `shown` is the alpha of each item. */
  function list({ title, items, shown }, alpha) {
    backdrop(alpha);
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillStyle = '#f8fafc';
    g.font = font(800, 70);
    g.fillText(title, 960, 220);
    g.textAlign = 'left';
    g.font = font(600, 42);
    g.lineCap = g.lineJoin = 'round';
    items.forEach((item, i) => {
      const [x, y] = [i % 2 ? 1070 : 230, 380 + Math.floor(i / 2) * 110];
      g.globalAlpha = alpha * shown[i];
      g.strokeStyle = '#60a5fa';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 12, y + 12);
      g.lineTo(x + 34, y - 13);
      g.stroke();
      g.fillStyle = '#f8fafc';
      g.fillText(item, x + 66, y + 2);
    });
    g.globalAlpha = 1;
  }

  function card(content, alpha) {
    if (content.items) return list(content, alpha);
    const { kicker, title, names, lines } = content;
    backdrop(alpha);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#60a5fa';
    g.font = font(700, 30);
    g.fillText(kicker, 960, names ? 330 : 390);
    g.fillStyle = '#f8fafc';
    g.font = names ? font(400, 48) : font(800, 78);
    g.fillText(title, 960, names ? 430 : 480);
    if (names) {
      g.font = font(800, 72);
      g.fillText(names, 960, 540);
    }
    g.fillStyle = '#cbd5e1';
    g.font = font(400, 36);
    lines.forEach((line, i) => g.fillText(line, 960, (names ? 680 : 600) + i * 62));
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
    g.fillStyle = annotation.fill;
    g.strokeStyle = annotation.border;
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(x, y, width, HEIGHT, 16);
    g.fill();
    g.shadowColor = 'transparent';
    g.stroke();
    // The pointer toward the target.
    const tipX = clamp(box[0] + box[2] / 2, x + 24, x + width - 24);
    const tipY = clamp(box[1] + box[3] / 2, y + 18, y + HEIGHT - 18);
    const tip = {
      // The base lies a little inside the bubble, so it covers the border there.
      below: [[tipX - 14, y + 2], [tipX, y - 15], [tipX + 14, y + 2]],
      above: [[tipX - 14, y + HEIGHT - 2], [tipX, y + HEIGHT + 15], [tipX + 14, y + HEIGHT - 2]],
      right: [[x + 2, tipY - 14], [x - 15, tipY], [x + 2, tipY + 14]],
      left: [[x + width - 2, tipY - 14], [x + width + 15, tipY], [x + width - 2, tipY + 14]],
    }[where];
    g.beginPath();
    tip.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.fill();
    g.stroke();
    g.fillStyle = annotation.text;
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

  /** The poster: a real picture of the app, a play button and a short title, 1280x720. */
  window.poster = async ({ src, title }) => {
    const small = document.createElement('canvas');
    [small.width, small.height] = [1280, 720];
    const p = small.getContext('2d');
    p.imageSmoothingQuality = 'high';
    p.drawImage(await createImageBitmap(await (await fetch(src)).blob()), 0, 0, 1280, 720);
    p.fillStyle = 'rgba(15,23,42,.25)';
    p.fillRect(0, 0, 1280, 720);
    p.fillStyle = 'rgba(15,23,42,.92)';
    p.beginPath();
    p.arc(640, 340, 76, 0, Math.PI * 2);
    p.fill();
    p.font = font(700, 34);
    const width = p.measureText(title).width + 56;
    p.beginPath();
    p.roundRect(640 - width / 2, 450, width, 68, 16);
    p.fill();
    p.fillStyle = '#fff';
    p.beginPath();
    p.moveTo(616, 302);
    p.lineTo(680, 340);
    p.lineTo(616, 378);
    p.fill();
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    p.fillText(title, 640, 486);
    return small.toDataURL('image/png').split(',')[1];
  };

  window.draw = async ({ src, rect, marks, caption, captionAlpha, under, over, overAlpha }) => {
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
    if (under) card(under, 1);
    if (over) card(over, overAlpha);
    return { jpeg: canvas.toDataURL('image/jpeg', 0.95).split(',')[1], bubble: drawn };
  };
}

/** A browser page that can draw, and that loads the pictures that `file(name)` names. */
async function composer(browser, file) {
  const page = await browser.newPage();
  await page.route(`${ORIGIN}**`, (route) => {
    const name = route.request().url().slice(ORIGIN.length);
    return route.fulfill(name ? file(name) : { body: '<!doctype html>', contentType: 'text/html' });
  });
  await page.goto(ORIGIN);
  await page.evaluate(setup, ANNOTATION);
  return page;
}

export async function drawPoster(browser, shot, title, outFile) {
  const page = await composer(browser, () => ({ body: shot, contentType: 'image/jpeg' }));
  const png = await page.evaluate((job) => window.poster(job), { src: `${ORIGIN}shot`, title });
  await page.close();
  // 256 colours are enough for a picture of the app, and keep the file small.
  const small = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-i', '-', '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none', outFile], { input: Buffer.from(png, 'base64') });
  if (small.status !== 0) throw new Error(`ffmpeg failed with code ${small.status}: ${small.stderr}`);
  console.log(`${outFile}  ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);
}

/**
 * `take`: frames [{ file, t }], end, camera [{ t, dur, rect }],
 * captions [{ t, end?, text, side?, box, clear }] (boxes in fractions of the page),
 * clicks [{ t, x, y }] (in fractions of the page),
 * title and endCard { kicker, title, names?, lines }, more? { title, items }.
 * All times are the clock of the recording.
 */
export async function compose(browser, take, outFile) {
  const { frames, end, camera, captions, clicks, title, more, endCard } = take;
  const seen = [];
  const bubbles = [];
  const page = await composer(browser, (name) => ({ path: frames[Number(name)].file, contentType: 'image/jpeg' }));

  const video = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(video, 'close');

  const start = frames[0].t - TITLE_SEC;
  const moreSec = more ? more.items.length * ITEM_SEC + MORE_HOLD_SEC : 0;
  const total = Math.round((end + moreSec + END_SEC - start) * FPS);
  /** The list with the items that show `since` seconds after the recording ends. */
  const listAt = (since) => ({ ...more, shown: more.items.map((_, i) => Math.round(Math.max(0, Math.min(1, (since - FADE_SEC - i * ITEM_SEC) / IN_SEC)) * 20) / 20) });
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
      const after = t - end - moreSec;
      if (more && t > end && after <= 0) Object.assign(job, { over: listAt(t - end), overAlpha: Math.min(1, (t - end) / FADE_SEC) });
      // Over the plain dark background, so the texts of the two cards do not mix.
      if (after > 0) Object.assign(job, { under: more && { title: '', items: [], shown: [] }, over: endCard, overAlpha: Math.min(1, after / FADE_SEC) });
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
