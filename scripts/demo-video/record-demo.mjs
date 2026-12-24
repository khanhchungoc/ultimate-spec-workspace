import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DESIGN_BOARD } from './designBoard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const WORK_DIR = path.resolve(
  process.env.DEMO_VIDEO_OUT || path.join(REPO_ROOT, 'scripts', 'demo-video', '.out')
);
const RAW_VIDEO_DIR = path.join(WORK_DIR, 'raw-video');
const SHOTS_DIR = path.join(WORK_DIR, 'keyframes');
const URL = 'http://localhost:4179/';

// Local playwright-core, DEMO_VIDEO_TOOLS_DIR, then a global playwright (same lookup as capture-readme-shots.mjs).
async function loadChromium() {
  const toolsDir = process.env.DEMO_VIDEO_TOOLS_DIR || __dirname;
  const req = createRequire(path.join(toolsDir, 'package.json'));
  for (const name of ['playwright-core', 'playwright']) {
    try {
      return req(name).chromium;
    } catch {}
  }
  const fallback = path.join(toolsDir, 'node_modules', 'playwright-core', 'index.mjs');
  return (await import(pathToFileURL(fallback).href)).chromium;
}
const chromium = await loadChromium();

function findBrowserExecutable() {
  if (process.env.DEMO_BROWSER_PATH && fs.existsSync(process.env.DEMO_BROWSER_PATH)) {
    return process.env.DEMO_BROWSER_PATH;
  }
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

fs.mkdirSync(WORK_DIR, { recursive: true });
fs.mkdirSync(RAW_VIDEO_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

for (const f of fs.readdirSync(RAW_VIDEO_DIR)) {
  if (f.endsWith('.webm')) fs.unlinkSync(path.join(RAW_VIDEO_DIR, f));
}

function startVite() {
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, '--config', path.join(__dirname, 'vite.demo.config.mjs')],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      const s = d.toString();
      out += s;
      if (s.includes('4179')) resolve(child);
    });
    child.stderr.on('data', (d) => {
      out += d.toString();
    });
    child.on('exit', (code) => reject(new Error(`Vite exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error(`Vite timeout: ${out}`)), 25000);
  });
}

let cursorX = 960;
let cursorY = 540;
let activeZoom = 1.0;
const cameraTrack = [];
let videoWallStart = 0;

function recCam(x, y, zoom = activeZoom, label = '') {
  activeZoom = zoom;
  const t = videoWallStart ? (Date.now() - videoWallStart) / 1000 : 0;
  cameraTrack.push({
    t: Number(t.toFixed(3)),
    x: Math.round(x),
    y: Math.round(y),
    zoom: Number(zoom.toFixed(2)),
    ...(label ? { label } : {}),
  });
}

/** `drawnOnly`: moves only the drawn cursor, not the real mouse (so nothing under it reacts to hover). */
async function moveTo(page, tx, ty, steps = 11, stepDelay = 11, followZoom = null, drawnOnly = false) {
  const sx = cursorX;
  const sy = cursorY;
  const z = followZoom ?? activeZoom;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const x = sx + (tx - sx) * e;
    const y = sy + (ty - sy) * e;
    if (!drawnOnly) await page.mouse.move(x, y);
    await page.evaluate(([cx, cy]) => window.__DEMO__.moveCursor(cx, cy), [x, y]);
    if (i === steps || i % 3 === 0) recCam(x, y, z);
    await page.waitForTimeout(stepDelay);
  }
  cursorX = tx;
  cursorY = ty;
}

async function clickAt(page, x, y, pauseAfter = 300, followZoom = null) {
  await moveTo(page, x, y, 11, 11, followZoom);
  await page.evaluate(([cx, cy]) => window.__DEMO__.clickPulse(cx, cy), [x, y]);
  await page.mouse.click(x, y);
  if (pauseAfter > 0) await page.waitForTimeout(pauseAfter);
}

async function clickLocator(page, locator, pauseAfter = 350, offset = null, followZoom = null) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target element not visible for click');
  const x = offset ? box.x + offset.x : box.x + box.width / 2;
  const y = offset ? box.y + offset.y : box.y + box.height / 2;
  await clickAt(page, x, y, pauseAfter, followZoom);
  return { x, y, box };
}

async function hoverLocator(page, locator, pauseAfter = 260, followZoom = null) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target element not visible for hover');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await moveTo(page, x, y, 11, 11, followZoom);
  if (pauseAfter > 0) await page.waitForTimeout(pauseAfter);
  return { x, y, box };
}

async function scrollEditorTo(page, selectorOrTop, pauseAfter = 480, block = 'center') {
  await page.evaluate(
    ({ target, blk }) => {
      const host = document.getElementById('spec-editor-host');
      if (!host) return;
      if (typeof target === 'number') {
        host.scrollTo({ top: target, behavior: 'smooth' });
        return;
      }
      const el = document.querySelector(target);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: blk });
    },
    { target: selectorOrTop, blk: block }
  );
  await page.waitForTimeout(pauseAfter);
}

async function typeFast(page, text, delay = 12) {
  await page.keyboard.type(text, { delay });
}


/** Clicks a link by a script click, with only the drawn cursor on it: a real hover opens the link's edit toolbar. */
async function scriptClick(page, locator, pauseAfter = 450, followZoom = null) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target element not visible for click');
  const x = box.x + Math.min(box.width / 2, 60);
  const y = box.y + box.height / 2;
  await page.mouse.move(960, 1060);
  await moveTo(page, x, y, 11, 11, followZoom, true);
  await page.evaluate(([cx, cy]) => window.__DEMO__.clickPulse(cx, cy), [x, y]);
  await locator.evaluate((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })));
  if (pauseAfter > 0) await page.waitForTimeout(pauseAfter);
}

async function scrollToHeading(page, text, block = 'start') {
  await page.evaluate(
    ([t, b]) => {
      const el = Array.from(document.querySelectorAll('#sb-doc h1, #sb-doc h2, #sb-doc h3')).find((h) => h.textContent?.includes(t));
      el?.scrollIntoView({ behavior: 'smooth', block: b });
    },
    [text, block]
  );
  await page.waitForTimeout(700);
}

async function setTab(page, name) {
  await page.evaluate((n) => {
    document.getElementById('ide-active-tab-name').textContent = n;
    const title = document.querySelector('.ide-title-center span');
    if (title) title.textContent = `${n} — mobile-app-specs`;
  }, name);
}

const treeRow = (page, relPath) => page.locator(`#spec-sidebar-host .sb-tree-item[data-open-path="${relPath}"]`).first();

async function openFromTree(page, relPath, zoom = 1.5) {
  await clickLocator(page, treeRow(page, relPath), 1300, null, zoom);
  await setTab(page, relPath.split('/').pop());
}

const caption = (page, tag, text) => page.evaluate(([a, b]) => window.__DEMO__.showCaption(a, b), [tag, text]);

const vite = await startVite();
const beatTimes = {};
// Moments the teaser GIF is cut from: start time (s), length (s) and the 16:9 area to show (1920x1080 frame).
const highlights = [];
const now = () => Number(((Date.now() - videoWallStart) / 1000).toFixed(2));
const logBeat = (name) => {
  beatTimes[name] = now();
  console.log(`[${beatTimes[name].toFixed(1)}s] ${name}`);
};
const highlight = (name, duration, crop) => highlights.push({ name, t: now(), duration, crop });

let videoPath = '';
try {
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--disable-gpu-sandbox', '--no-sandbox'],
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: { dir: RAW_VIDEO_DIR, size: { width: 1920, height: 1080 } },
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Web links in the spec open a sample design board instead of a real site.
  await context.route(/^https:\/\/[a-z]+\.example\.com\//, (route) =>
    route.fulfill({ contentType: 'text/html', body: DESIGN_BOARD })
  );

  videoWallStart = Date.now();
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sb-doc .spec-h1', { timeout: 25000 });
  await page.waitForTimeout(1500);
  await page.click('.sb-addr-home');
  await setTab(page, 'Ultimate Spec Explorer');
  await page.waitForTimeout(500);

  // ---------------------------------------------------------------------------
  // INTRO CARD
  // ---------------------------------------------------------------------------
  logBeat('intro');
  recCam(960, 540, 1.0, 'intro');
  await page.evaluate(() => {
    window.__DEMO__.hideCursor();
    window.__DEMO__.showCard(
      'Created by a BA, for BAs (and everyone else)',
      'Ultimate Spec Explorer',
      'Read, review and edit your specs like a real document, with your AI assistant right beside you.',
      ['VS Code · Cursor · Kiro · Antigravity', 'Or try it in your browser']
    );
  });
  await page.waitForTimeout(3200);
  await page.screenshot({ path: path.join(SHOTS_DIR, '00-intro.png') });
  await page.evaluate(() => window.__DEMO__.hideCard());
  await page.waitForTimeout(450);

  // ---------------------------------------------------------------------------
  // GET STARTED: the button on the left, the Spec Files list, the Home page
  // ---------------------------------------------------------------------------
  logBeat('start');
  await caption(page, 'Get started', 'Click the Ultimate Spec Explorer button, then pick a spec');
  await clickLocator(page, page.locator('.act-icon[title="Ultimate Spec Explorer"]'), 900, null, 1.7);
  await hoverLocator(page, page.locator('#spec-sidebar-host .sb-tree-item', { hasText: 'specs' }).first(), 500, 1.7);
  await openFromTree(page, 'specs/sign-up-and-login.md', 1.6);
  await page.screenshot({ path: path.join(SHOTS_DIR, '01-start.png') });

  // ---------------------------------------------------------------------------
  // FIND: one search box for bookmarks, files, headings and text
  // ---------------------------------------------------------------------------
  logBeat('find');
  await caption(page, 'Find', 'One search box for bookmarks, files, headings and text');
  const search = page.locator('.sb-addr-input').first();
  await clickLocator(page, search, 300, null, 1.55);
  await typeFast(page, 'business', 70);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(SHOTS_DIR, '02-find.png') });
  await clickLocator(page, page.locator('.sb-addr-group[aria-label="Headings"] .sb-addr-item').first(), 1200, null, 1.5);

  // ---------------------------------------------------------------------------
  // AI CHANGES: marked where they happened, Accept / Reject, the Changes list
  // ---------------------------------------------------------------------------
  logBeat('review');
  await caption(page, 'AI changes', 'See exactly what your AI changed, right in the spec');
  await moveTo(page, 1750, 140, 12, 12, 1.5);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__DEMO__.triggerAiBatchEdit());
  await page.waitForTimeout(1800);
  await moveTo(page, 160, 200, 12, 12, 1.6);
  await page.waitForTimeout(1500);
  await scrollToHeading(page, '3. Business Rules');
  await page.locator('.sb-changes-label').first().click().catch(() => {});
  await page.waitForTimeout(500);
  const br01 = page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).first();
  highlight('review', 3.2, { x: 300, y: 60, w: 1260, h: 709 });
  await hoverLocator(page, br01, 1500, 1.7);
  await page.screenshot({ path: path.join(SHOTS_DIR, '03-review.png') });
  await caption(page, 'AI changes', 'Accept or reject each change, or everything at once');
  await clickLocator(page, page.locator('#sb-doc [data-diff-row-act="accept"]').first(), 1300, null, 1.75);
  await hoverLocator(page, page.locator('.sb-changes-panel').first(), 1000, 1.4);
  // Accept the rest everywhere; the Changes list then folds away.
  await clickLocator(page, page.locator('.sb-changes-panel [data-act="accept-all"]').first(), 1200, null, 1.4);
  const ask = page.locator('.sb-confirm-dialog button.primary, [role="dialog"] button.primary').first();
  if (await ask.isVisible().catch(() => false)) await clickLocator(page, ask, 800, null, 1.4);
  const closeChanges = page.locator('.sb-changes-panel [data-act="close"]').first();
  if (await closeChanges.isVisible().catch(() => false)) await clickLocator(page, closeChanges, 500, null, 1.4);

  // ---------------------------------------------------------------------------
  // HISTORY: compare with an earlier version
  // ---------------------------------------------------------------------------
  logBeat('history');
  await caption(page, 'History', 'Pick an earlier version to see what changed since then');
  await clickLocator(page, page.locator('#sb-right-panel').getByText('Clarify supported platforms').first(), 1500, null, 1.6);
  await scrollToHeading(page, '1. Overview');
  await hoverLocator(page, page.locator('#sb-doc .sb-diff-add, #sb-doc .sb-diff-added').first(), 2000, 1.7);
  await page.screenshot({ path: path.join(SHOTS_DIR, '04-history.png') });

  // ---------------------------------------------------------------------------
  // CITE FOR CHAT: point at text and a table row, paste into the AI chat
  // ---------------------------------------------------------------------------
  logBeat('cite');
  await caption(page, 'Cite for Chat', 'Point at what needs work, add a note, paste it into your AI chat');
  await clickLocator(page, page.locator('#sb-review-btn'), 600, null, 1.6);
  const coords = await page.evaluate(() => {
    const li = Array.from(document.querySelectorAll('#sb-doc li')).find((x) => x.textContent?.includes('US-02'));
    li.scrollIntoView({ behavior: 'instant', block: 'center' });
    const s = li.querySelector('strong').getBoundingClientRect();
    return { x: s.left + 2, y: s.top + s.height / 2, x2: s.right - 2 };
  });
  await page.waitForTimeout(250);
  await moveTo(page, coords.x, coords.y, 10, 10, 1.7);
  await page.mouse.down();
  await moveTo(page, coords.x2, coords.y, 14, 14, 1.7);
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.locator('.sb-review-textarea').first().waitFor({ state: 'visible', timeout: 3000 });
  await typeFast(page, 'Should Apple login be in release 1.0 too?', 22);
  await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 500, null, 1.7);
  await scrollEditorTo(page, '#sb-doc .spec-table-wrap', 600, 'center');
  await clickLocator(page, page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).first(), 500, null, 1.65);
  await typeFast(page, 'Is 3 tries too strict? Support worries about lockouts.', 22);
  await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 600, null, 1.65);
  await clickLocator(page, page.locator('#chat-input'), 300, null, 1.6);
  await page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
  await page.waitForTimeout(1500);
  await clickLocator(page, page.locator('#chat-send-btn'), 600, null, 1.6);
  await page.evaluate(() => {
    window.__DEMO__.appendAgentReply(
      'Good catches. Apple login is planned for 1.1, so I added it to open questions. For BR-01 I kept 3 tries and added a "Contact support" link to the lockout message.',
      'Edited sign-up-and-login.md'
    );
    const box = document.querySelector('#chat-messages');
    box.querySelectorAll('pre').forEach((pre) => (pre.style.maxHeight = '300px'));
    box.scrollTop = box.scrollHeight;
  });
  highlight('cite', 3.0, { x: 1000, y: 300, w: 920, h: 518 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(SHOTS_DIR, '05-cite.png') });
  const exitCite = page.locator('.sb-review-tray button', { hasText: 'Exit' }).first();
  if (await exitCite.isVisible().catch(() => false)) await clickLocator(page, exitCite, 500, null, 1.4);

  // ---------------------------------------------------------------------------
  // COMMENTS: a reviewer thread on a sentence
  // ---------------------------------------------------------------------------
  logBeat('comments');
  await caption(page, 'Comments', 'Discuss with reviewers: reply and resolve, right in the spec');
  await openFromTree(page, 'specs/password-rules.md', 1.5);
  await page.locator('#sb-right-panel button, #sb-right-panel [role="tab"]', { hasText: 'Comments' }).first().click();
  await page.waitForTimeout(500);
  await hoverLocator(page, page.locator('#sb-doc .sb-comment-body-badge').first(), 900, 1.6);
  await hoverLocator(page, page.locator('#sb-right-panel .sb-comment-card').first(), 1800, 1.6);
  await page.screenshot({ path: path.join(SHOTS_DIR, '06-comments.png') });

  // ---------------------------------------------------------------------------
  // MOVE FILES: drag a spec into another folder, links are updated for you
  // ---------------------------------------------------------------------------
  logBeat('move');
  await caption(page, 'Move files', 'Drag a spec into another folder: links to it are updated for you');
  const folder = page.locator('#spec-sidebar-host .sb-tree-item', { hasText: 'reference' }).first();
  // Open the folder first: a folder that opens mid-drag re-draws the list and drops the drag.
  await clickLocator(page, folder, 600, null, 1.8);
  const from = await treeRow(page, 'specs/password-rules.md').boundingBox();
  const to = await folder.boundingBox();
  await moveTo(page, from.x + 70, from.y + from.height / 2, 11, 11, 1.8);
  await page.mouse.down();
  await moveTo(page, from.x + 74, from.y + from.height / 2 + 6, 4, 20, 1.8);
  await moveTo(page, to.x + 60, to.y + to.height / 2, 22, 22, 1.8);
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.locator('[data-modal-act="update"]').waitFor({ state: 'visible', timeout: 3000 });
  highlight('move', 3.0, { x: 0, y: 40, w: 1280, h: 720 });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: path.join(SHOTS_DIR, '07-move.png') });
  await clickLocator(page, page.locator('[data-modal-act="update"]'), 1300, null, 1.6);
  await hoverLocator(page, treeRow(page, 'specs/reference/password-rules.md'), 1200, 1.8);

  // ---------------------------------------------------------------------------
  // LINKED SPECS: the link still works, and opens the section right under it
  // ---------------------------------------------------------------------------
  logBeat('linked');
  await caption(page, 'Linked specs', 'Click a link to another spec: its section opens right under the link');
  await openFromTree(page, 'specs/sign-up-and-login.md', 1.5);
  await page.waitForTimeout(700);
  await scrollToHeading(page, '1. Overview');
  const link = page.locator('#sb-doc a[data-spec-link="true"]', { hasText: 'Password Rules' }).first();
  // Hovering a link to another spec offers to open its section right below it.
  await hoverLocator(page, link, 900, 1.7);
  const expand = page.locator('[data-link-act="expand-below"]:visible').first();
  await expand.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
  if (await expand.isVisible().catch(() => false)) await clickLocator(page, expand, 1000, null, 1.6);
  highlight('linked', 2.8, { x: 270, y: 120, w: 1100, h: 619 });
  await hoverLocator(page, page.locator('.sb-link-accordion-bar').first(), 2000, 1.5);
  await page.screenshot({ path: path.join(SHOTS_DIR, '08-linked.png') });
  const collapse = page.locator('#sb-doc [data-link-act="collapse"]').first();
  if (await collapse.isVisible().catch(() => false)) await clickLocator(page, collapse, 500, null, 1.5);

  // ---------------------------------------------------------------------------
  // WEB LINKS: a link in a table opens in a sheet over the spec
  // ---------------------------------------------------------------------------
  logBeat('external');
  await caption(page, 'Web links', 'A web link in a table opens in a sheet over your spec');
  await scrollToHeading(page, '8. References', 'center');
  const designLink = page.locator('#sb-doc a', { hasText: 'Design board' }).first();
  await scriptClick(page, designLink, 600, 1.6);
  const quick = page.locator('[data-link-act="quick-popup"]').first();
  await quick.waitFor({ state: 'visible', timeout: 2500 });
  await clickLocator(page, quick, 2400, null, 1.2);
  await page.screenshot({ path: path.join(SHOTS_DIR, '09-external.png') });
  await hoverLocator(page, page.locator('.sb-link-modal [data-link-act="open-tab"]').first(), 1000, 1.4);
  const closeSheet = page.locator('.sb-link-modal [data-link-act="close"]').first();
  if (await closeSheet.isVisible().catch(() => false)) await clickLocator(page, closeSheet, 600, null, 1.3);

  // ---------------------------------------------------------------------------
  // TABLES: a spreadsheet-like column menu and full screen
  // ---------------------------------------------------------------------------
  logBeat('tables');
  await caption(page, 'Tables', 'Tables work like a spreadsheet: insert, freeze, copy for Excel, full screen');
  await scrollToHeading(page, '3. Business Rules', 'center');
  const table = page.locator('#sb-doc .sb-block[data-block-type="table"]').first();
  // The column button shows on hover; hover again if the page was still scrolling the first time.
  const colHandle = page.locator('.sb-col-handle-btn.visible').first();
  for (let i = 0; i < 4 && !(await colHandle.isVisible().catch(() => false)); i++) {
    await hoverLocator(page, table.locator('thead th').nth(2), 500, 1.6);
  }
  await clickLocator(page, colHandle, 600, null, 1.6);
  // Opening the menu jumps the page back to the top; scroll to the table again.
  await scrollToHeading(page, '3. Business Rules', 'center');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS_DIR, '10-tables.png') });
  await clickLocator(page, page.locator('.sb-table-ctx-menu .sb-menu-item', { hasText: 'Open in Spotlight' }).first(), 2200, null, 1.1);
  const closeSpot = page.locator('.sb-table-spotlight-close').first();
  if (await closeSpot.isVisible().catch(() => false)) await clickLocator(page, closeSpot, 500, null, 1.3);

  // ---------------------------------------------------------------------------
  // DIAGRAMS: typed as text, shown as pictures
  // ---------------------------------------------------------------------------
  logBeat('diagrams');
  await caption(page, 'Diagrams', 'Diagrams typed as text, shown as pictures you can zoom and present');
  await scrollToHeading(page, '5. Sign-up Flow');
  const flow = page.locator('#sb-doc .sb-diagram-card').first();
  await hoverLocator(page, flow, 2200, 1.4);
  const fsBtn = flow.locator('.sb-diagram-fullscreen-btn').first();
  if (await fsBtn.isVisible().catch(() => false)) {
    await clickLocator(page, fsBtn, 2200, null, 1.0);
    await page.screenshot({ path: path.join(SHOTS_DIR, '11-diagram.png') });
    const exitFs = flow.locator('.sb-diagram-fullscreen-btn').first();
    if (await exitFs.isVisible().catch(() => false)) await clickLocator(page, exitFs, 600, null, 1.1);
  }

  // ---------------------------------------------------------------------------
  // END CARD
  // ---------------------------------------------------------------------------
  logBeat('end');
  recCam(960, 540, 1.0, 'end_card');
  await page.evaluate(() => {
    window.__DEMO__.hideCursor();
    window.__DEMO__.hideCaption();
    window.__DEMO__.showCard(
      'Created by a BA, for BAs (and everyone else)',
      'Ultimate Spec Explorer',
      'Install it in VS Code, Cursor, Kiro or Antigravity, or try it in your browser with nothing to install.',
      ['Install for VS Code', 'Try in your browser', 'github.com/khanhchungoc/ultimate-spec-workspace']
    );
  });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(SHOTS_DIR, '12-end.png') });

  logBeat('finished');
  const video = page.video();
  await context.close();
  videoPath = await video.path();
  await browser.close();

  fs.writeFileSync(
    path.join(WORK_DIR, 'camera-track.json'),
    JSON.stringify({ beatTimes, highlights, cameraTrack }, null, 2),
    'utf8'
  );
  console.log('RAW_VIDEO:', videoPath);
} finally {
  vite.kill();
}
