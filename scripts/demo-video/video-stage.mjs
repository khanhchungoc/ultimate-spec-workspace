// The scene tools of the MP4 videos: human-paced cursor, and caption bubbles and camera moves that are
// only written down here (compose.mjs draws them), and a sharp 2x screencast.
import fs from 'node:fs';
import path from 'node:path';
import { Stage } from './stage.mjs';

// 16:9, so the app fills the 1920x1080 video.
export const VIEW = { width: 1440, height: 810 };
// The bubble is on screen this long before the mouse starts.
const LEAD_MS = 350;
const STILL_MS = 800;
export const READ_MS = 1500;
const ZOOM_SEC = 0.5;
// The first click waits until the bubble has been up this long, so it is read before the page changes.
const READ_BUBBLE_SEC = 1.2;
const MAX_ZOOM = 1.8;

const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const now = () => Date.now() / 1000;

export class VideoStage extends Stage {
  constructor(page, name, workDir) {
    super(page, name, workDir);
    this.camera = [];
    this.captions = [];
    this.clicks = [];
    this.scenes = [];
  }
  /** Every frame is recorded here, so a still page needs no forced repaint. */
  async wait(ms) {
    await this.page.waitForTimeout(ms);
  }
  async record() {
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = path.join(this.dir, `${String(this.frames.length).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      this.frames.push({ file, t: metadata.timestamp });
      this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93 });
    await this.wait(300);
  }
  /** Puts the drawn cursor above dialogs, which the browser draws over everything else. */
  async raise() {
    await this.page.evaluate(() => {
      for (const id of ['clip-ring', 'clip-cursor']) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (!el.popover) {
          el.popover = 'manual';
          Object.assign(el.style, { inset: 'auto', margin: '0', border: '0', padding: '0', background: 'transparent', overflow: 'visible' });
          if (id === 'clip-cursor') Object.assign(el.style, { left: '0', top: '0' });
          else Object.assign(el.style, { border: '3px solid #f97316', margin: '-17px 0 0 -17px' });
        } else el.hidePopover();
        el.showPopover();
      }
    });
  }
  async move(x, y, steps, duration) {
    await this.raise();
    const [sx, sy] = [this.x, this.y];
    const ms = steps === 1 ? 0 : (duration ?? Math.min(400, 250 + Math.hypot(x - sx, y - sy) / 6));
    const from = Date.now();
    for (let p = 0; p < 1; ) {
      p = ms ? Math.min(1, (Date.now() - from) / ms) : 1;
      const [cx, cy] = [sx + (x - sx) * ease(p), sy + (y - sy) * ease(p)];
      await this.page.mouse.move(cx, cy);
      await this.page.evaluate(([a, b]) => (document.getElementById('clip-cursor').style.transform = `translate(${a - 4}px,${b - 2}px)`), [cx, cy]);
      if (p < 1) await this.page.waitForTimeout(16);
    }
    [this.x, this.y] = [x, y];
  }
  /** Notes a press for the click mark that compose.mjs draws, and pushes the drawn cursor down. */
  async pressed() {
    // The screencast runs behind the page: wait, or the mark shows before the cursor has arrived.
    await this.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await this.wait(120);
    this.clicks.push({ t: now(), x: this.x / VIEW.width, y: this.y / VIEW.height });
    await this.page.evaluate(() => {
      const svg = document.querySelector('#clip-cursor svg');
      svg.style.transformOrigin = '4px 3px';
      svg.animate([{ transform: 'scale(1)' }, { transform: 'scale(.72)', offset: 0.35 }, { transform: 'scale(1)' }], 320);
    });
  }
  async click(target, after = 250) {
    const { x, y } = await this.spot(target);
    await this.move(x, y);
    const bubble = this.captions.at(-1);
    if (bubble && !bubble.end) await this.wait(Math.max(0, (bubble.t + READ_BUBBLE_SEC - now()) * 1000));
    await this.pressed();
    await this.page.mouse.click(x, y);
    // Less the time that `pressed` already waited.
    await this.wait(Math.max(0, after - 150));
  }
  /** Drags with the button down, from one point of the window to another. */
  async dragFrom(from, to, duration) {
    await this.move(from.x, from.y);
    await this.pressed();
    await this.page.mouse.down();
    await this.move(to.x, to.y, undefined, duration);
    await this.page.mouse.up();
  }
  async type(text, delay = 30) {
    // The editor redraws on the first key over a selection, and loses a key that comes too soon.
    await super.type(text[0], delay);
    await this.wait(150);
    await super.type(text.slice(1), delay);
  }
  async heading(text, block = 'start') {
    await this.page.evaluate(
      ([t, b]) => {
        const el = [...document.querySelectorAll('#sb-doc h1, #sb-doc h2, #sb-doc h3')].find((h) => h.textContent.includes(t));
        el.style.scrollMarginTop = '60px'; // clear of the toolbar
        el.scrollIntoView({ behavior: 'smooth', block: b });
      },
      [text, block]
    );
    await this.wait(500);
  }
  /** Keeps the app picture of this moment for the poster of the video. */
  poster() {
    this.posterShot = fs.readFileSync(this.frames.at(-1).file);
  }
  /** Notes where a scene starts, for the report. */
  scene(name) {
    this.scenes.push({ name, t: now() });
  }
  /**
   * A caption bubble beside `target`, where the viewer looks next. `side` (below, right, above, left)
   * overrides the automatic choice; `clear` lists what else the bubble must not cover. A target is a
   * locator, a selector, or a rectangle of the page.
   */
  async say(text, target, { side, clear = [] } = {}) {
    const fraction = async (of) => {
      const b = of.width === undefined ? (await this.spot(of)).b : of;
      return [b.x / VIEW.width, b.y / VIEW.height, b.width / VIEW.width, b.height / VIEW.height];
    };
    const boxes = [];
    for (const of of [target, ...clear]) boxes.push(await fraction(of));
    this.captions.push({ t: now(), text, side, box: boxes[0], clear: boxes.slice(1) });
    await this.wait(LEAD_MS);
  }
  /** Fades the bubble out now, for when the result of a click shows elsewhere. */
  hush() {
    this.captions.at(-1).end ??= now() + 0.2;
  }
  async still(ms = STILL_MS) {
    await this.wait(ms);
  }
  /**
   * Eases the camera to the area around the targets. No target shows the whole window again. It returns
   * shortly before the camera stops, so the mouse starts while the move ends.
   */
  async zoom(...targets) {
    const boxes = [];
    for (const target of targets) boxes.push((await this.spot(target)).b);
    let rect = [0, 0, 1, 1];
    if (boxes.length) {
      const left = Math.max(0, Math.min(...boxes.map((b) => b.x)));
      const top = Math.max(0, Math.min(...boxes.map((b) => b.y)));
      const right = Math.min(VIEW.width, Math.max(...boxes.map((b) => b.x + b.width)));
      const bottom = Math.min(VIEW.height, Math.max(...boxes.map((b) => b.y + b.height)));
      const z = Math.max(1, Math.min(MAX_ZOOM, VIEW.width / (right - left + 60), VIEW.height / (bottom - top + 60)));
      const size = 1 / z;
      const place = (mid, full) => Math.min(1 - size, Math.max(0, mid / full - size / 2));
      rect = [place((left + right) / 2, VIEW.width), place((top + bottom) / 2, VIEW.height), size, size];
    }
    this.camera.push({ t: now(), dur: ZOOM_SEC, rect });
    await this.wait(ZOOM_SEC * 1000 - 150);
  }
  /** Stops the scene if what it should end on is not on screen. */
  async expect(target) {
    const loc = typeof target === 'string' ? this.page.locator(target) : target;
    await loc.first().waitFor({ state: 'visible', timeout: 6000 });
  }
}
