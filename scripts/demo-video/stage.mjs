// What record-readme-clips.mjs and record-videos.mjs share: the tools, the demo server, and the
// drawn cursor, clicks and frame recorder of a scene.
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../..');

function tool(name) {
  for (const dir of [process.env.DEMO_VIDEO_TOOLS_DIR, __dirname]) {
    if (!dir) continue;
    try {
      return createRequire(path.join(dir, 'package.json'))(name);
    } catch {}
  }
  return null;
}
export const chromium = (tool('playwright-core') ?? tool('playwright'))?.chromium;
if (!chromium) throw new Error('playwright-core not found: install it or set DEMO_VIDEO_TOOLS_DIR');
export const FFMPEG = process.env.DEMO_FFMPEG_PATH || tool('ffmpeg-static') || 'ffmpeg';

export function serve(args, port) {
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), ...args], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      if (out.includes(String(port))) resolve(child);
    });
    child.stderr.on('data', (d) => (out += d));
    child.on('exit', (code) => reject(new Error(`Vite exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error(`Vite timeout: ${out}`)), 30000).unref();
  });
}

export function ffmpeg(args) {
  const res = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`ffmpeg failed: ${res.error ?? res.stderr}`);
}

/** The page plus what every scene needs: a drawn cursor, captions, and a frame recorder. */
export class Stage {
  constructor(page, name, workDir) {
    this.page = page;
    this.name = name;
    this.dir = path.join(workDir, name);
    this.x = 500;
    this.y = 300;
    this.frames = [];
    this.marks = {};
  }
  async wait(ms) {
    // The screencast keeps every third frame only. Repaint a still page, or its last change is lost.
    if (ms >= 200) {
      await this.page.evaluate(async () => {
        const el = document.getElementById('clip-cursor');
        for (let i = 0; el && i < 6; i++) {
          el.style.opacity = i % 2 ? '1' : '.99';
          await new Promise(requestAnimationFrame);
        }
      });
    }
    await this.page.waitForTimeout(ms);
  }
  async prepare() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    await this.page.evaluate(() => {
      const add = (tag, id, css, html = '') => {
        document.getElementById(id)?.remove();
        const el = document.createElement(tag);
        el.id = id;
        el.style.cssText = css;
        el.innerHTML = html;
        document.body.appendChild(el);
      };
      add('div', 'clip-ring', 'position:fixed;z-index:99998;width:34px;height:34px;margin:-17px 0 0 -17px;border:3px solid #f97316;border-radius:50%;opacity:0;pointer-events:none');
      add('div', 'clip-cursor', 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none', '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2.5V19.5L8.6 15.2L11.8 21.5L14.5 20.1L11.3 13.8H17.4Z" fill="#0f172a" stroke="#fff" stroke-width="1.6"/></svg>');
      add('div', 'clip-caption', 'position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:99997;padding:10px 20px;border-radius:12px;background:#ea580c;color:#fff;font:600 19px/1.3 Inter,system-ui,sans-serif;white-space:nowrap;box-shadow:0 8px 24px rgba(15,23,42,.28);opacity:0;pointer-events:none');
    });
    await this.move(this.x, this.y, 1);
  }
  async record() {
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = path.join(this.dir, `${String(this.frames.length).padStart(5, '0')}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      this.frames.push({ file, t: metadata.timestamp });
      this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await this.cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 3 });
    await this.wait(200);
  }
  async stop() {
    await this.wait(200);
    this.end = Date.now() / 1000;
    await this.cdp.send('Page.stopScreencast');
  }
  /** Marks the start of the part the teaser uses. */
  mark() {
    this.marks.teaser = Date.now() / 1000;
  }
  async say(text) {
    await this.page.evaluate((t) => {
      const el = document.getElementById('clip-caption');
      el.textContent = t;
      el.style.opacity = t ? '1' : '0';
    }, text);
  }
  async move(x, y, steps = 14) {
    const [sx, sy] = [this.x, this.y];
    for (let i = 1; i <= steps; i++) {
      const e = 1 - Math.pow(1 - i / steps, 3);
      const [cx, cy] = [sx + (x - sx) * e, sy + (y - sy) * e];
      await this.page.mouse.move(cx, cy);
      await this.page.evaluate(([a, b]) => (document.getElementById('clip-cursor').style.transform = `translate(${a - 4}px,${b - 2}px)`), [cx, cy]);
      if (steps > 1) await this.wait(22);
    }
    [this.x, this.y] = [x, y];
  }
  async spot(target) {
    const loc = typeof target === 'string' ? this.page.locator(target).first() : target.first();
    await loc.waitFor({ state: 'visible', timeout: 6000 });
    const b = await loc.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
  }
  async hover(target, after = 500) {
    const { x, y } = await this.spot(target);
    await this.move(x, y);
    await this.wait(after);
  }
  async click(target, after = 700, { button = 'left', left } = {}) {
    const { x, y, b } = await this.spot(target);
    await this.move(left === undefined ? x : b.x + left, y);
    await this.page.evaluate(([a, c]) => {
      const r = document.getElementById('clip-ring');
      r.style.left = `${a}px`;
      r.style.top = `${c}px`;
      r.animate([{ opacity: 1, transform: 'scale(.5)' }, { opacity: 0, transform: 'scale(1.4)' }], 450);
    }, [this.x, this.y]);
    await this.page.mouse.click(this.x, this.y, { button });
    await this.wait(after);
  }
  /** Draws a pulsing frame around each target, until the next call. No target clears them. */
  async ring(...targets) {
    const boxes = [];
    for (const target of targets) boxes.push((await this.spot(target)).b);
    await this.page.evaluate((list) => {
      document.querySelectorAll('.clip-frame').forEach((el) => el.remove());
      for (const b of list) {
        const el = document.createElement('div');
        el.className = 'clip-frame';
        el.style.cssText = `position:fixed;z-index:99996;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.width + 8}px;height:${b.height + 8}px;border:3px solid #f97316;border-radius:9px;pointer-events:none`;
        document.body.appendChild(el);
        el.animate([{ boxShadow: '0 0 0 0 rgba(249,115,22,.6)' }, { boxShadow: '0 0 0 12px rgba(249,115,22,0)' }], { duration: 1000, iterations: Infinity });
      }
    }, boxes);
  }
  /** Shows the VS Code window without the Spec Explorer file list, or brings the list back. */
  async sidebar(shown) {
    await this.page.evaluate((on) => {
      document.querySelector('.ide-shell').classList.toggle('clip-no-sidebar', !on);
      document.querySelector('.act-icon[title="Ultimate Spec Explorer"]').classList.toggle('is-active', on);
    }, shown);
  }
  /**
   * Shows plain VS Code in the editor area: the raw text of a file, or no open file (`null`).
   * `false` removes it, so that Spec Explorer is visible.
   */
  async plainEditor(relPath) {
    await this.page.evaluate(
      (n) => {
        document.getElementById('clip-plain')?.remove();
        const [tab, second] = document.querySelectorAll('.ide-tab');
        const plain = n !== false;
        second.style.display = 'none';
        tab.style.display = n === null ? 'none' : '';
        document.querySelector('.ide-tab-action').style.visibility = n === null ? 'hidden' : '';
        tab.querySelectorAll('img, .ide-tab-badge').forEach((el) => (el.style.display = plain ? 'none' : ''));
        if (!plain) return;
        if (n) document.getElementById('ide-active-tab-name').textContent = n.split('/').pop();
        const el = document.createElement('pre');
        el.id = 'clip-plain';
        el.style.cssText = 'position:absolute;inset:34px 0 0;z-index:9000;margin:0;overflow:hidden;background:#fff;color:#334155;font:13px/1.6 Consolas,monospace;' + (n ? 'padding:12px 24px;white-space:pre-wrap' : 'display:grid;place-items:center;color:#94a3b8;background:#f8fafc');
        el.textContent = n ? window.__DEMO__.rawSpec(n) : 'No file is open';
        document.querySelector('.ide-editor').appendChild(el);
      },
      relPath
    );
  }
  async drag(from, to) {
    await this.move(from.x, from.y);
    await this.page.mouse.down();
    await this.move(from.x + 8, from.y + 6, 4);
    await this.move(to.x, to.y, 26);
    await this.wait(400);
    await this.page.mouse.up();
  }
  async type(text, delay = 55) {
    await this.page.keyboard.type(text, { delay });
  }
  async heading(text, block = 'start', smooth = true) {
    await this.page.evaluate(
      ([t, b, s]) => {
        const el = [...document.querySelectorAll('#sb-doc h1, #sb-doc h2, #sb-doc h3')].find((h) => h.textContent.includes(t));
        el.style.scrollMarginTop = '60px'; // clear of the toolbar
        el.scrollIntoView({ behavior: s ? 'smooth' : 'instant', block: b });
      },
      [text, block, smooth]
    );
    await this.wait(smooth ? 800 : 400);
  }
  row(relPath) {
    return this.page.locator(`#spec-sidebar-host .sb-tree-item[data-open-path="${relPath}"]`);
  }
  async open(relPath) {
    await this.row(relPath).first().click();
    await this.page.evaluate((n) => (document.getElementById('ide-active-tab-name').textContent = n), relPath.split('/').pop());
    await this.wait(1300);
  }
}
