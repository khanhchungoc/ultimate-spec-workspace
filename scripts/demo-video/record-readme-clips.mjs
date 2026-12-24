// Records the short looping clips used in README.md, README.vi.md and packages/ide-ext/README.md.
//
//   npm run build --workspace=packages/ui-core
//   node scripts/demo-video/record-readme-clips.mjs               # all clips and the teaser
//   node scripts/demo-video/record-readme-clips.mjs history board # only these clips
//   node scripts/demo-video/record-readme-clips.mjs teaser        # only the teaser, from the last recording
//
// Needs playwright-core and ffmpeg (see README.md here). Writes GIFs to docs/media/readme/ (override
// with README_CLIPS_OUT). GIF, because GitHub and the Marketplace show no player for a video file
// kept in the repository. Frames come from the browser's screencast as PNG, so text stays sharp.
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const MEDIA = path.join(REPO_ROOT, 'docs', 'media');
const OUT = path.resolve(process.env.README_CLIPS_OUT || path.join(MEDIA, 'readme'));
const TEASER = process.env.README_CLIPS_OUT ? path.join(OUT, 'teaser.gif') : path.join(MEDIA, 'ultimate-spec-explorer-teaser.gif');
const WORK = path.join(__dirname, '.out', 'clips');
const IDE = 'http://localhost:4179/';
const WEB_DEMO = 'http://localhost:4181/demo/';
const FPS = 10;
const PARALLEL = 4;

const NARROW = { width: 1040, height: 608 };
const WIDE = { width: 1300, height: 760 };

function tool(name) {
  for (const dir of [process.env.DEMO_VIDEO_TOOLS_DIR, __dirname]) {
    if (!dir) continue;
    try {
      return createRequire(path.join(dir, 'package.json'))(name);
    } catch {}
  }
  return null;
}
const chromium = (tool('playwright-core') ?? tool('playwright'))?.chromium;
if (!chromium) throw new Error('playwright-core not found: install it or set DEMO_VIDEO_TOOLS_DIR');
const FFMPEG = process.env.DEMO_FFMPEG_PATH || tool('ffmpeg-static') || 'ffmpeg';

function serve(args, port) {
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

function ffmpeg(args) {
  const res = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`ffmpeg failed: ${res.error ?? res.stderr}`);
}

const PALETTE = 'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';

/** The page plus what every scene needs: a drawn cursor, captions, and a frame recorder. */
class Stage {
  constructor(page, name) {
    this.page = page;
    this.name = name;
    this.dir = path.join(WORK, name);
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
  encode() {
    const list = path.join(this.dir, 'frames.txt');
    const lines = this.frames.map(({ file, t }, i) => {
      const next = this.frames[i + 1]?.t ?? Math.max(this.end, t + 0.1);
      return `file '${file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, next - t).toFixed(4)}`;
    });
    lines.push(`file '${this.frames.at(-1).file.replace(/\\/g, '/')}'`);
    fs.writeFileSync(list, lines.join('\n'));
    const gif = path.join(OUT, `${CLIPS[this.name].file}.gif`);
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-filter_complex', `fps=${FPS},${PALETTE}`, '-loop', '0', gif]);
    if (this.marks.teaser) {
      // The teaser is cut later from the frames themselves, not from the 128-color GIF.
      fs.writeFileSync(path.join(this.dir, 'teaser.json'), JSON.stringify({ start: this.marks.teaser - this.frames[0].t }));
    }
    const sec = this.end - this.frames[0].t;
    console.log(`${path.basename(gif)}  ${sec.toFixed(1)}s  ${(fs.statSync(gif).size / 1048576).toFixed(2)} MB`);
  }
}

// Keeps the mock window still when a scene scrolls the page, and drops the frame that Cite for Chat
// draws around its own window: here it would run around the whole mock editor.
const SHELL = '.ide-shell,.ide-body,.ide-editor{overflow:clip!important}.sb-root.sb-review-mode::after{display:none!important}';
const HIDE_CHAT = '.ide-chat{display:none!important}.ide-body{grid-template-columns:44px 250px minmax(0,1fr)!important}#spec-editor-host .sb-link-modal-backdrop{left:294px!important;right:0!important}.clip-no-sidebar .ide-sidebar{display:none!important}.clip-no-sidebar .ide-body{grid-template-columns:44px minmax(0,1fr)!important}';
const BUTTONS = {
  sidebar: '.act-icon[title="Ultimate Spec Explorer"]',
  tab: '.ide-tab-action',
  status: '.ide-status-spec',
};
const closePanel = async (s) => {
  await s.page.click('#sb-right-panel-btn');
  await s.wait(400);
};

/** Each clip: `setup` runs before recording, `play` is what the reader sees. */
const CLIPS = {
  start: {
    file: '01-get-started',
    async setup(s) {
      await closePanel(s);
      await s.sidebar(false);
      await s.plainEditor(null);
    },
    async play(s) {
      await s.say('1. Click the Ultimate Spec Explorer icon');
      await s.ring(BUTTONS.sidebar);
      await s.wait(1300);
      await s.click(BUTTONS.sidebar, 200);
      await s.sidebar(true);
      await s.wait(500);
      await s.ring();
      await s.wait(700);
      await s.say('2. Pick a spec from the list');
      await s.click(s.row('specs/password-rules.md'), 0);
      await s.wait(300);
      await s.plainEditor(false);
      await s.wait(2000);
      await s.say('3. Or search for one');
      await s.click('.sb-addr-input', 300);
      await s.type('glossary', 80);
      await s.wait(1800);
    },
  },
  open: {
    file: '01-open-anywhere',
    url: `${IDE}?home`,
    async setup(s) {
      await s.sidebar(false);
      await s.plainEditor('specs/password-rules.md');
    },
    async play(s) {
      await s.say('Three buttons open Spec Explorer');
      await s.ring(BUTTONS.sidebar, BUTTONS.tab, BUTTONS.status);
      await s.wait(2800);
      await s.say('Left bar: opens your list of files');
      await s.ring(BUTTONS.sidebar);
      await s.wait(1300);
      await s.click(BUTTONS.sidebar, 200);
      await s.sidebar(true);
      await s.ring();
      await s.wait(1700);
      await s.plainEditor(null);
      await s.say('Bottom bar, no file open: opens the Home page');
      await s.ring(BUTTONS.status);
      await s.wait(1500);
      await s.click(BUTTONS.status, 200);
      await s.plainEditor(false);
      await s.page.evaluate(() => (document.getElementById('ide-active-tab-name').textContent = 'Ultimate Spec Explorer'));
      await s.ring();
      await s.wait(2200);
      await s.plainEditor('specs/password-rules.md');
      await s.say('Above an open file: opens that file');
      await s.ring(BUTTONS.tab);
      await s.wait(1500);
      await s.click(BUTTONS.tab, 100);
      await s.page.evaluate(() => window.__DEMO__.openSpec('specs/password-rules.md'));
      await s.wait(400);
      await s.plainEditor(false);
      await s.ring();
      await s.wait(2400);
    },
  },
  find: {
    file: '02-search',
    async setup(s) {
      await closePanel(s);
    },
    async play(s) {
      await s.say('Type in the search box, then press Enter');
      await s.click('.sb-addr-input', 300);
      await s.type('login', 90);
      await s.wait(1200);
      await s.page.keyboard.press('Enter');
      await s.say('Every match, on its own page');
      await s.wait(2300);
      const doc = await s.spot('#sb-doc');
      await s.move(doc.x, 380);
      for (let i = 0; i < 5; i++) {
        await s.page.mouse.wheel(0, 70);
        await s.wait(120);
      }
      await s.wait(900);
      await s.say('Click a match to open it there');
      await s.click(s.page.locator('.sb-sp-hit-row').nth(1), 2300);
    },
  },
  split: {
    file: '03-split-folders',
    async setup(s) {
      await closePanel(s);
    },
    async play(s) {
      const folder = s.page.locator('#spec-sidebar-host .sb-tree-item', { hasText: 'reference' });
      await s.say('Right-click a folder, then Open in Split View');
      await s.click(folder, 900, { button: 'right' });
      await s.click(s.page.getByText('Open in Split View', { exact: true }), 1600);
      await s.say('Drag a spec from one folder to the other');
      const from = await s.spot(s.row('specs/password-rules.md'));
      const to = await s.spot('.sb-fb-split-tree .sb-tree-item');
      await s.drag({ x: from.b.x + 70, y: from.y }, { x: to.b.x + 80, y: to.y });
      await s.page.locator('[data-modal-act="update"]').waitFor({ state: 'visible', timeout: 4000 });
      await s.say('Links to it are updated for you');
      await s.wait(1500);
      await s.click('[data-modal-act="update"]', 2300);
    },
  },
  board: {
    file: '04-board',
    size: WIDE,
    url: WEB_DEMO,
    async play(s) {
      await s.say('Switch the file list to Specs');
      await s.click(s.page.getByRole('button', { name: 'Specs', exact: true }), 1500);
      s.mark();
      await s.say('See every epic and story by status');
      await s.click(s.page.locator('.sb-tree-item[data-spec-key]', { hasText: 'Room Booking' }).locator('.sb-tree-item-label'), 2600);
      await s.say('Or read them as a list');
      await s.click(s.page.locator('[data-bp-view="list"]'), 2000);
      await s.click(s.page.locator('[data-bp-view="board"]'), 700);
      await s.say('Click a story to open its file');
      await s.click(s.page.locator('.sb-bp-cover', { hasText: 'Check in to a booking' }), 2400);
    },
  },
  cite: {
    file: '05-cite-for-chat',
    size: WIDE,
    chat: true,
    async setup(s) {
      await closePanel(s);
      await s.heading('2. User Stories', 'start', false);
    },
    async play(s) {
      await s.say('Turn on Cite for Chat');
      await s.click('#sb-review-btn', 700);
      await s.say('Select text and add a note');
      const c = await s.page.evaluate(() => {
        const li = [...document.querySelectorAll('#sb-doc li')].find((x) => x.textContent.includes('US-02'));
        const r = li.querySelector('strong').getBoundingClientRect();
        return { x: r.left + 2, x2: r.right - 2, y: r.top + r.height / 2 };
      });
      await s.move(c.x, c.y);
      await s.page.mouse.down();
      await s.move(c.x2, c.y);
      await s.page.mouse.up();
      await s.page.locator('.sb-review-textarea').first().waitFor({ state: 'visible' });
      await s.type('Add Apple login too?', 35);
      await s.click('.sb-review-composer .primary', 500);
      await s.say('Or click a table row');
      await s.heading('3. Business Rules');
      await s.click(s.page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }), 500);
      await s.type('Is 5 tries too many?', 35);
      await s.click('.sb-review-composer .primary', 600);
      s.mark();
      await s.say('Paste into your AI chat: file, lines and notes');
      await s.click('#chat-input', 300);
      await s.page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
      await s.wait(700);
      await s.click('#chat-send-btn', 900);
      await s.page.evaluate(() => {
        const box = document.querySelector('#chat-messages');
        window.__DEMO__.appendAgentReply('Apple login is planned for 1.1, so I added it to open questions. BR-01 now locks after 3 tries.', 'Edited sign-up-and-login.md');
        box.scrollTop = box.scrollHeight;
      });
      await s.wait(2600);
    },
  },
  review: {
    file: '06-review-changes',
    size: WIDE,
    chat: true,
    async setup(s) {
      await closePanel(s);
      await s.heading('3. Business Rules', 'start', false);
    },
    async play(s) {
      await s.say('Turn it on once: ⋯ → Settings');
      await s.click('#sb-settings-btn', 600);
      await s.hover('#sb-settings-submenu-btn', 700);
      await s.page.locator('[data-diff-flag="on"]').scrollIntoViewIfNeeded();
      await s.click('[data-diff-flag="on"]', 1000);
      await s.page.keyboard.press('Escape');
      await s.page.keyboard.press('Escape');
      await s.move(700, 520);
      s.mark();
      await s.say('Your AI edits the spec: old in red, new in green');
      await s.page.evaluate(() => window.__DEMO__.triggerAiBatchEdit());
      await s.wait(2600);
      await s.heading('3. Business Rules');
      await s.hover(s.page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }), 1500);
      await s.say('Accept or reject each change');
      // The row's own buttons sit past the right edge of this narrow window.
      await s.page.evaluate(() => document.querySelector('#sb-doc [data-diff-row-act="accept"]').scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'end' }));
      await s.wait(900);
      await s.click('#sb-doc [data-diff-row-act="accept"]', 2000);
    },
  },
  tables: {
    file: '07-tables',
    async setup(s) {
      await closePanel(s);
      await s.heading('3. Business Rules', 'start', false);
    },
    async play(s) {
      await s.say('Click a cell and type');
      const cell = s.page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).locator('td').nth(2);
      await s.click(cell, 500);
      await s.page.keyboard.press('Control+A');
      await s.type('3 tries', 80);
      await s.wait(1000);
      await s.say('Each column has a menu: insert, freeze, copy');
      for (let i = 0; i < 4 && !(await s.page.locator('.sb-col-handle-btn.visible').first().isVisible()); i++) {
        await s.hover(s.page.locator('#sb-doc table thead th').nth(3), 400);
      }
      await s.click('.sb-col-handle-btn.visible', 1700);
      await s.say('Or open the table full screen');
      await s.page.keyboard.press('Escape');
      await s.page.locator('#sb-doc h2', { hasText: '4. Screens' }).click();
      await s.heading('3. Business Rules');
      await s.hover(s.page.locator('#sb-doc table tbody td').nth(4), 400);
      await s.click('.sb-table-spotlight-btn', 2500);
    },
  },
  criteria: {
    file: '08-acceptance-criteria',
    async setup(s) {
      await closePanel(s);
      await s.open('specs/profile-settings.md');
      await s.heading('Acceptance criteria', 'start', false);
    },
    async play(s) {
      await s.say('Given / When / Then, in color');
      const block = s.page.locator('#sb-doc .sb-block', { hasText: 'Given' });
      await s.hover(block, 1400);
      await s.say('Show it as a table');
      await s.click(block.getByRole('button', { name: 'Table' }), 2800);
    },
  },
  diagrams: {
    file: '09-diagrams',
    size: WIDE,
    async setup(s) {
      await closePanel(s);
      await s.heading('5. Sign-up Flow', 'start', false);
      await s.wait(1500);
    },
    async play(s) {
      await s.say('Typed as text, shown as a diagram');
      await s.hover('#sb-doc .sb-diagram-card', 1700);
      await s.say('Open it full screen');
      await s.page.mouse.move(700, 80);
      await s.page.evaluate(() => {
        const btn = document.querySelector('#sb-doc .sb-diagram-card .sb-diagram-fullscreen-btn');
        btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      await s.wait(900);
      await s.click('#sb-doc .sb-diagram-card .sb-diagram-fullscreen-btn', 2600);
    },
  },
  wireframes: {
    file: '10-wireframes',
    async setup(s) {
      await closePanel(s);
      await s.open('specs/profile-settings.md');
      await s.heading('Screen', 'start', false);
    },
    async play(s) {
      await s.say('A screen typed as text, shown as a sketch');
      const sketch = s.page.locator('#sb-doc .sb-block', { hasText: 'Profile settings' }).last();
      await s.hover(sketch, 1700);
      await s.say('Switch to the text behind it');
      await s.click(sketch.getByRole('button', { name: 'ASCII' }), 2200);
      await s.say('And back');
      await s.hover(sketch, 300);
      await s.click(sketch.getByRole('button', { name: /Preview|Sketch|Wireframe/ }), 1900);
    },
  },
  comments: {
    file: '11-comments',
    async setup(s) {
      await s.open('specs/password-rules.md');
      await s.page.locator('#sb-right-panel button, #sb-right-panel [role="tab"]', { hasText: 'Comments' }).first().click();
      await s.heading('Password requirements', 'start', false);
    },
    async play(s) {
      await s.say('Comments sit next to the text they are about');
      await s.hover('#sb-doc .sb-comment-body-badge', 1500);
      const card = s.page.locator('#sb-right-panel .sb-comment-card');
      await s.say('Reply');
      await s.click(card.locator('.sb-comment-action-btn', { hasText: 'Reply' }), 500);
      await s.click(card.locator('.sb-comment-reply-form textarea'), 200);
      await s.type('Agreed, thanks.', 45);
      await s.wait(400);
      await s.click(card.locator('.sb-comment-reply-form button[type="submit"]'), 1500);
      await s.say('Then resolve');
      await s.click(card.locator('.sb-comment-action-btn', { hasText: 'Resolve' }), 1900);
    },
  },
  history: {
    file: '12-history',
    async play(s) {
      await s.say('Pick a version under File info → History');
      await s.click(s.page.locator('#sb-right-panel').getByText('Keep customers logged in for 30 days'), 1600);
      await s.say('See what that version changed');
      await s.page.evaluate(() => document.querySelector('#sb-doc .sb-diff-add, #sb-doc .sb-diff-added')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      await s.wait(900);
      await s.hover('#sb-doc .sb-diff-add, #sb-doc .sb-diff-added', 2400);
    },
  },
  commit: {
    file: '13-commit-and-push',
    url: `${IDE}?git`,
    async setup(s) {
      await closePanel(s);
    },
    async play(s) {
      await s.say('The Changes tab lists files you have not committed');
      await s.click('.sb-fb-changes-btn', 1700);
      await s.click('.sb-fb-commit-push-btn', 1500);
      await s.say('Check the message, then Commit & Push');
      await s.click('.sb-commit-dialog .is-primary', 2300);
    },
  },
  linked: {
    file: '14-linked-specs',
    async setup(s) {
      await closePanel(s);
      await s.heading('1. Overview', 'start', false);
    },
    async play(s) {
      await s.say('Click a link to another spec');
      await s.click(s.page.locator('#sb-doc a[data-spec-link="true"]', { hasText: 'Password Rules' }), 1200);
      await s.say('Read it without leaving your page');
      await s.wait(2000);
      await s.say('Close it to go on where you were');
      await s.click('.sb-link-modal [data-link-act="close"]', 1500);
    },
  },
};

async function recordClip(browser, name) {
  const clip = CLIPS[name];
  const ctx = await browser.newContext({ viewport: clip.size ?? NARROW, deviceScaleFactor: 1, colorScheme: 'light' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`${name}: page error: ${e.message}`));
  const stage = new Stage(page, name);
  try {
    await page.goto(clip.url ?? IDE);
    await page.waitForSelector(clip.url?.endsWith('?home') ? '#sb-doc > *' : '#sb-doc h1', { timeout: 40000 });
    await page.addStyleTag({ content: SHELL });
    if (!clip.chat && clip.url !== WEB_DEMO) await page.addStyleTag({ content: HIDE_CHAT });
    await page.waitForTimeout(2000);
    await stage.prepare();
    await clip.setup?.(stage);
    await stage.record();
    await clip.play(stage);
    await stage.stop();
    stage.encode();
  } catch (e) {
    await page.screenshot({ path: path.join(WORK, `${name}-failed.png`) }).catch(() => {});
    throw new Error(`${name}: ${e.message}`);
  } finally {
    await ctx.close();
  }
}

/** The clip at the top of the README: the best few seconds of three clips. */
function encodeTeaser() {
  const parts = Object.entries({ cite: 8, review: 5.5, board: 5.5 }).map(([name, sec]) => {
    const dir = path.join(WORK, name);
    const { start } = JSON.parse(fs.readFileSync(path.join(dir, 'teaser.json'), 'utf8'));
    return { list: path.join(dir, 'frames.txt'), start, sec };
  });
  const cut = parts.map((p, i) => `[${i}:v]fps=8,trim=start=${p.start.toFixed(2)}:duration=${p.sec},setpts=PTS-STARTPTS,scale=960:-2:flags=lanczos,setsar=1[v${i}]`);
  ffmpeg([
    ...parts.flatMap((p) => ['-f', 'concat', '-safe', '0', '-i', p.list]),
    '-filter_complex',
    `${cut.join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1:a=0,${PALETTE}`,
    '-loop', '0', TEASER,
  ]);
  console.log(`${path.basename(TEASER)}  ${(fs.statSync(TEASER).size / 1048576).toFixed(2)} MB`);
}

const only = process.argv.slice(2);
if (only.join() === 'teaser') {
  encodeTeaser();
  process.exit();
}
const unknown = only.filter((n) => !CLIPS[n]);
if (unknown.length) throw new Error(`Unknown clip: ${unknown.join(', ')}. Clips: ${Object.keys(CLIPS).join(', ')}`);
const queue = only.length ? [...only] : Object.keys(CLIPS);
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });

const servers = [];
let browser;
const errors = [];
try {
  servers.push(await serve(['--config', path.join(__dirname, 'vite.demo.config.mjs')], 4179));
  if (queue.includes('board')) servers.push(await serve(['packages/web', '--port', '4181', '--strictPort'], 4181));
  browser = await chromium.launch(process.env.DEMO_BROWSER_PATH ? { executablePath: process.env.DEMO_BROWSER_PATH } : {});
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        await recordClip(browser, name).catch((e) => errors.push(e.message));
      }
    })
  );
  if (!errors.length && !only.length) encodeTeaser();
} finally {
  await browser?.close();
  servers.forEach((s) => s.kill());
}
if (errors.length) {
  console.error(errors.join('\n\n'));
  process.exitCode = 1;
}
