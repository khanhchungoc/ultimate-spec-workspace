import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const WORK_DIR = path.resolve(
  process.env.DEMO_VIDEO_OUT || path.join(REPO_ROOT, 'scripts', 'demo-video', '.out')
);
const RAW_VIDEO_DIR = path.join(WORK_DIR, 'raw-video');
const SHOTS_DIR = path.join(WORK_DIR, 'keyframes');
const URL = 'http://localhost:4179/';

// Resolve playwright-core from local repo or optional DEMO_VIDEO_TOOLS_DIR
const toolsDir = process.env.DEMO_VIDEO_TOOLS_DIR || __dirname;
const req = createRequire(path.join(toolsDir, 'package.json'));
let chromium;
try {
  ({ chromium } = req('playwright-core'));
} catch {
  const fallbackMjs = path.join(toolsDir, 'node_modules', 'playwright-core', 'index.mjs');
  ({ chromium } = await import(pathToFileURL(fallbackMjs).href));
}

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

async function moveTo(page, tx, ty, steps = 11, stepDelay = 11, followZoom = null) {
  const sx = cursorX;
  const sy = cursorY;
  const z = followZoom ?? activeZoom;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const x = sx + (tx - sx) * e;
    const y = sy + (ty - sy) * e;
    await page.mouse.move(x, y);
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

const vite = await startVite();
const beatTimes = {};
const logBeat = (name) => {
  const sec = Number(((Date.now() - videoWallStart) / 1000).toFixed(2));
  beatTimes[name] = sec;
  console.log(`[${sec.toFixed(1)}s] ${name}`);
};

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
    recordVideo: {
      dir: RAW_VIDEO_DIR,
      size: { width: 1920, height: 1080 },
    },
  });

  videoWallStart = Date.now();
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sb-doc .spec-h1', { timeout: 25000 });
  await page.waitForTimeout(1300);

  // ---------------------------------------------------------------------------
  // BEAT 0: INTRO CARD (~2.8s)
  // ---------------------------------------------------------------------------
  logBeat('beat0_intro');
  recCam(960, 540, 1.0, 'intro');
  await page.evaluate(() => {
    window.__DEMO__.hideCursor();
    window.__DEMO__.showCard(
      'Created by a BA, for BAs (and everyone else)',
      'Ultimate Spec Explorer',
      'Read, edit, and review Markdown specs like Confluence — with visual AI diffs, interactive Mermaid diagrams, and one-paste citations.',
      ['VS Code · Cursor · Kiro · Antigravity', 'Free Local Web App']
    );
  });
  await page.waitForTimeout(2800);
  await page.screenshot({ path: path.join(SHOTS_DIR, '00-intro.png') });
  await page.evaluate(() => window.__DEMO__.hideCard());
  await page.waitForTimeout(420);

  // ---------------------------------------------------------------------------
  // BEAT 1: LIVE AI ACTIVITY (~5.2s)
  // ---------------------------------------------------------------------------
  logBeat('beat1_ai_activity');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Live AI Activity', 'Watch AI edit specs live — files light up & reload with zero scroll jump');
  });
  recCam(1690, 220, 1.6, 'ai_chat');
  await moveTo(page, 1710, 190, 10, 11, 1.6);
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__DEMO__.triggerAiBatchEdit());
  await page.waitForTimeout(1550);
  await moveTo(page, 185, 165, 13, 12, 1.85);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(SHOTS_DIR, '01-ai-activity.png') });

  // ---------------------------------------------------------------------------
  // BEAT 2: OUTLINE & METADATA (~6.0s)
  // ---------------------------------------------------------------------------
  logBeat('beat2_outline');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Outline & Metadata', 'Orient yourself in seconds — front-matter tags, file metadata & live outline');
  });
  const metaSummary = page.locator('#sb-right-panel .sb-file-meta-summary').first();
  await clickLocator(page, metaSummary, 950, null, 1.75);
  await page.screenshot({ path: path.join(SHOTS_DIR, '02-outline-meta.png') });

  // Outline labels can be shortened by the current panel width. Keep this beat
  // useful when a heading is hidden by the panel's responsive truncation.
  const outlineButtons = page.locator('#sb-right-panel .sb-outline-list button');
  const outlineCount = await outlineButtons.count();
  if (outlineCount > 2) {
    await clickLocator(page, outlineButtons.nth(Math.min(2, outlineCount - 1)), 850, null, 1.45);
    await clickLocator(page, outlineButtons.first(), 750, null, 1.45);
  }

  if (await metaSummary.isVisible().catch(() => false)) {
    await clickLocator(page, metaSummary, 320, null, 1.4);
  }

  // ---------------------------------------------------------------------------
  // BEAT 3: VISUAL DIFFS IN MARKDOWN VIEW (~9.5s)
  // ---------------------------------------------------------------------------
  logBeat('beat3_visual_diffs');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Visual Diffs', 'Review AI changes inline in formatted Markdown — accept or reject per block');
  });
  recCam(760, 440, 1.5, 'prose_diff');
  await page.waitForTimeout(750);
  await page.screenshot({ path: path.join(SHOTS_DIR, '03a-prose-diff.png') });

  const jumpNext = page.locator('.sb-jump-pill [data-jump-act="next"]').first();
  if (await jumpNext.isVisible()) {
    await clickLocator(page, jumpNext, 600, null, 1.55);
  }

  const firstAccept = page.locator('.sb-diff-block [data-diff-act="accept"]').first();
  if (await firstAccept.isVisible()) {
    await clickLocator(page, firstAccept, 600, null, 1.6);
  }

  await scrollEditorTo(page, '.sb-diff-table-wrap', 700, 'center');
  recCam(760, 560, 1.65, 'table_diff');
  await page.screenshot({ path: path.join(SHOTS_DIR, '03b-table-diff.png') });
  await page.waitForTimeout(850);

  const rowAccept = page.locator('[data-diff-row-act="accept"]').first();
  if (await rowAccept.isVisible()) {
    await clickLocator(page, rowAccept, 600, null, 1.75);
  }
  const rowReject = page.locator('[data-diff-row-act="reject"]').first();
  if (await rowReject.isVisible()) {
    await clickLocator(page, rowReject, 600, null, 1.75);
  }

  const acceptAllBtn = page.locator('.sb-jump-pill [data-jump-act="accept-all"]').first();
  if (await acceptAllBtn.isVisible()) {
    await clickLocator(page, acceptAllBtn, 500, null, 1.55);
  }

  // ---------------------------------------------------------------------------
  // BEAT 4: CITE FOR CHAT → PASTE INTO AI CHAT (~18s)
  // ---------------------------------------------------------------------------
  logBeat('beat4_cite_for_chat');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Cite for Chat', 'Collect text, table rows, image snips & whole files — one paste to AI');
  });

  await scrollEditorTo(page, 0, 460);

  const citeBtn = page.locator('#sb-review-btn');
  await clickLocator(page, citeBtn, 550, null, 1.65);

  // 4.1: Highlight text in BR-102
  const textCoords = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('#sb-doc li'));
    const target = items.find((li) => li.textContent?.includes('BR-102'));
    if (!target) return null;
    target.scrollIntoView({ behavior: 'instant', block: 'center' });
    const strong = target.querySelector('strong');
    const rStrong = strong ? strong.getBoundingClientRect() : target.getBoundingClientRect();
    const rLi = target.getBoundingClientRect();
    return {
      startX: rStrong.left + 2,
      startY: rStrong.top + rStrong.height / 2,
      endX: Math.min(rStrong.left + 390, rLi.right - 16),
      endY: rStrong.top + rStrong.height / 2,
    };
  });
  await page.waitForTimeout(200);
  if (textCoords) {
    await moveTo(page, textCoords.startX, textCoords.startY, 10, 10, 1.65);
    await page.mouse.down();
    await moveTo(page, textCoords.endX, textCoords.endY, 12, 12, 1.65);
    await page.mouse.up();
    await page.waitForTimeout(320);
    const ta1 = page.locator('.sb-review-textarea').first();
    if (await ta1.isVisible()) {
      await typeFast(page, 'Lower FX buffer to 1.8% for EUR and GBP.', 9);
      await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 360, null, 1.65);
    }
  }

  // 4.2: Click EU-SEPA table row
  await scrollEditorTo(page, '#sb-doc .spec-table-wrap', 520, 'center');
  const sepaRow = page.locator('#sb-doc tbody tr', { hasText: 'EU-SEPA' }).first();
  await clickLocator(page, sepaRow, 380, null, 1.6);
  const ta2 = page.locator('.sb-review-textarea').first();
  if (await ta2.isVisible()) {
    await typeFast(page, 'Confirm VOP compliance check applies to SEPA Instant.', 9);
    await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 380, null, 1.6);
  }

  // 4.3: Drag a snip box over the amber DUAL APPROVAL HOLD KPI card
  await scrollEditorTo(page, '#sb-doc img.spec-inline-img', 560, 'center');
  const imgBox = await page.locator('#sb-doc img.spec-inline-img').first().boundingBox();
  if (imgBox) {
    const sx = imgBox.x + imgBox.width * 0.49;
    const sy = imgBox.y + imgBox.height * 0.18;
    const ex = imgBox.x + imgBox.width * 0.75;
    const ey = imgBox.y + imgBox.height * 0.50;
    await moveTo(page, sx, sy, 10, 10, 1.75);
    await page.mouse.down();
    await moveTo(page, ex, ey, 16, 12, 1.75);
    await page.waitForTimeout(200);
    await page.mouse.up();
    const ta3 = page.locator('.sb-review-textarea').first();
    await ta3.waitFor({ state: 'visible', timeout: 3500 }).catch(() => {});
    if (await ta3.isVisible()) {
      await typeFast(page, 'Add dual-approval SLA countdown badge on this card.', 9);
      await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 420, null, 1.7);
    }
  }

  // 4.4: Whole-file citation from Spec Files sidebar
  const valTreeRow = page.locator('#spec-sidebar-host .sb-tree-item[data-open-path="specs/validation-rules.md"]').first();
  await hoverLocator(page, valTreeRow, 280, 1.8);
  const fileNoteBtn = valTreeRow.locator('[data-add-file-note]').first();
  await clickLocator(page, fileNoteBtn, 360, null, 1.8);
  const ta4 = page.locator('.sb-review-textarea').first();
  if (await ta4.isVisible()) {
    await typeFast(page, 'Sync VAL-01 threshold with order-settlement.md.', 9);
    await clickLocator(page, page.locator('.sb-review-composer .primary').first(), 420, null, 1.75);
  }

  // Expand the floating Cite tray so viewer sees all 4 collected items (text + row + image snip + file)
  const trayDetails = page.locator('.sb-review-copied-text summary').first();
  if (await trayDetails.isVisible()) {
    await clickLocator(page, trayDetails, 850, null, 1.65);
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, '04a-cite-tray.png') });

  // Paste clipboard into AI Chat on the right & hit Send
  const chatBox = page.locator('#chat-input');
  await clickLocator(page, chatBox, 260, null, 1.65);
  await page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
  await page.waitForTimeout(800);
  await clickLocator(page, page.locator('#chat-send-btn'), 750, null, 1.65);
  await page.evaluate(() => {
    window.__DEMO__.appendAgentReply(
      'Received all 4 citations (text, table row, cropped KPI snip & file note). Applying targeted updates.',
      'Applied 4 targeted updates'
    );
  });
  await page.screenshot({ path: path.join(SHOTS_DIR, '04b-pasted-to-chat.png') });
  await page.waitForTimeout(850);

  // Exit Cite for Chat cleanly
  const exitCite = page.locator('.sb-review-tray button', { hasText: 'Exit' }).first();
  if (await exitCite.isVisible()) {
    await clickLocator(page, exitCite, 450, null, 1.4);
  }
  const stillInReview = await page.locator('#sb-review-btn').getAttribute('aria-pressed');
  if (stillInReview === 'true') {
    await clickLocator(page, citeBtn, 420, null, 1.4);
  }

  // ---------------------------------------------------------------------------
  // BEAT 5: INTERACTIVE MERMAID DIAGRAMS — EXIT PRESENT, ZOOM, PAN, EDIT, SAVE + FULLSCREEN
  // ---------------------------------------------------------------------------
  logBeat('beat5_mermaid_interactive');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Interactive Mermaid Diagrams', 'Exit Present mode to zoom, pan, edit nodes directly & save back to Markdown');
  });

  const flowHeading = page.locator('#sb-doc h2', { hasText: '5. End-to-End Settlement Flow' }).first();
  await flowHeading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(550);
  const flowCard = page.locator('#sb-doc .sb-diagram-card').nth(0);
  await flowCard.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);

  // 5.1 Activate Flowchart iframe
  const flowCardBox = await flowCard.boundingBox();
  if (flowCardBox) {
    await clickAt(page, flowCardBox.x + flowCardBox.width * 0.5, flowCardBox.y + flowCardBox.height * 0.5, 420, 1.5);
  }

  // 5.2 Exit Present mode inside Flowchart iframe
  const flowFrame = flowCard.locator('iframe.sb-diagram-iframe').first().contentFrame();
  const presentBtn = flowFrame.locator('#btn-present');
  if (await presentBtn.isVisible().catch(() => false)) {
    const pBox = await presentBtn.boundingBox();
    if (pBox) {
      await clickAt(page, pBox.x + pBox.width / 2, pBox.y + pBox.height / 2, 650, 1.55);
    } else {
      await presentBtn.click();
      await page.waitForTimeout(650);
    }
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, '05a-mermaid-edit-mode.png') });

  // 5.3 Zoom in (Ctrl+Wheel) & Pan (Space+Drag), then Fit
  const flowBoxAfter = await flowCard.boundingBox();
  if (flowBoxAfter) {
    const cx = flowBoxAfter.x + flowBoxAfter.width * 0.52;
    const cy = flowBoxAfter.y + flowBoxAfter.height * 0.58;
    await moveTo(page, cx, cy, 10, 10, 1.65);

    await page.keyboard.down('Control');
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -160);
      await page.waitForTimeout(160);
    }
    await page.keyboard.up('Control');
    await page.waitForTimeout(380);

    const panStartX = flowBoxAfter.x + flowBoxAfter.width * 0.35;
    const panStartY = flowBoxAfter.y + flowBoxAfter.height * 0.78;
    await moveTo(page, panStartX, panStartY, 8, 10, 1.7);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await moveTo(page, panStartX + 115, panStartY - 14, 14, 15, 1.7);
    await moveTo(page, panStartX - 35, panStartY + 8, 14, 15, 1.7);
    await page.mouse.up();
    await page.keyboard.up('Space');
    await page.waitForTimeout(350);

    const fitBtn = flowFrame.locator('#btn-zoom-reset');
    if (await fitBtn.isVisible().catch(() => false)) {
      const fBox = await fitBtn.boundingBox();
      if (fBox) {
        await clickAt(page, fBox.x + fBox.width / 2, fBox.y + fBox.height / 2, 480, 1.55);
      }
    }
  }

  // 5.4 Edit a node label ("Treasury Review" -> "Dual Treasury Sign-Off") & Save to Markdown
  const nodeLabel = flowFrame.locator('.flow-node .node-label', { hasText: 'Treasury Review' }).first();
  if (await nodeLabel.isVisible().catch(() => false)) {
    const nBox = await nodeLabel.boundingBox();
    if (nBox) {
      const nx = nBox.x + nBox.width / 2;
      const ny = nBox.y + nBox.height / 2;
      await moveTo(page, nx, ny, 11, 11, 1.9);
      await page.evaluate(([cx, cy]) => window.__DEMO__.clickPulse(cx, cy), [nx, ny]);
      await page.mouse.dblclick(nx, ny);
      await page.waitForTimeout(350);
      await typeFast(page, 'Dual Treasury Sign-Off', 18);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(450);
    }
  }

  const diagramSaveBtn = flowFrame.locator('#btn-save');
  if (await diagramSaveBtn.isVisible().catch(() => false)) {
    const sBox = await diagramSaveBtn.boundingBox();
    if (sBox) {
      await clickAt(page, sBox.x + sBox.width / 2, sBox.y + sBox.height / 2, 700, 1.6);
    } else {
      await diagramSaveBtn.click();
      await page.waitForTimeout(700);
    }
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, '05b-mermaid-edited-saved.png') });

  // Return Flowchart to Present mode cleanly
  if (await presentBtn.isVisible().catch(() => false)) {
    const pBox2 = await presentBtn.boundingBox();
    if (pBox2) {
      await clickAt(page, pBox2.x + pBox2.width / 2, pBox2.y + pBox2.height / 2, 420, 1.4);
    }
  }

  // 5.5 Scroll to Sequence Diagram (Section 6)
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Interactive Mermaid Diagrams', 'Sequence diagrams & ERDs rendered natively — open fullscreen anytime');
  });
  const seqHeading = page.locator('#sb-doc h2', { hasText: '6. Clearing Sequence' }).first();
  await seqHeading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1050);
  recCam(760, 560, 1.45, 'sequence_diagram');
  await page.screenshot({ path: path.join(SHOTS_DIR, '05c-mermaid-seq.png') });

  // 5.6 Scroll to ERD (Section 7) & open Fullscreen
  const erdHeading = page.locator('#sb-doc h2', { hasText: '7. Core Data Model' }).first();
  await erdHeading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const erdCard = page.locator('#sb-doc .sb-diagram-card').nth(2);
  await erdCard.scrollIntoViewIfNeeded();
  await page.waitForTimeout(550);
  await hoverLocator(page, erdCard, 350, 1.45);
  const erdFsBtn = erdCard.locator('.sb-diagram-fullscreen-btn').first();
  if (await erdFsBtn.isVisible().catch(() => false)) {
    await clickLocator(page, erdFsBtn, 1250, null, 1.05);
    recCam(960, 540, 1.0, 'erd_fullscreen');
    await page.screenshot({ path: path.join(SHOTS_DIR, '05d-mermaid-erd-fs.png') });
    const exitFsBtn = erdCard.locator('.sb-diagram-fullscreen-btn').first();
    if (await exitFsBtn.isVisible().catch(() => false)) {
      await clickLocator(page, exitFsBtn, 450, null, 1.15);
    } else {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(450);
    }
  } else {
    await page.screenshot({ path: path.join(SHOTS_DIR, '05d-mermaid-erd-fs.png') });
    await page.waitForTimeout(700);
  }

  // ---------------------------------------------------------------------------
  // BEAT 6: LINKED SPEC AS BOTTOM SHEET (~7.0s)
  // ---------------------------------------------------------------------------
  logBeat('beat6_bottom_sheet');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Linked Specs', 'Peek linked specs & #sections in a bottom sheet — never lose your place');
  });

  await scrollEditorTo(page, 0, 600);
  // Click directly on the link anchor using real mouse click at the anchor center (avoiding any block-insert bar)
  const linkedSpec = page.locator('#sb-doc a[data-spec-link="true"]', { hasText: 'Settlement Validation Rules' }).first();
  await linkedSpec.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const linkPos = await linkedSpec.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + Math.min(r.width * 0.4, 80), y: r.top + r.height * 0.5 };
  });
  await clickAt(page, linkPos.x, linkPos.y, 480, 1.65);

  const quickPopupBtn = page.locator('.sb-link-action-popover [data-link-act="quick-popup"]').first();
  await quickPopupBtn.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
  if (await quickPopupBtn.isVisible().catch(() => false)) {
    await clickLocator(page, quickPopupBtn, 1100, null, 1.35);
  }
  recCam(880, 440, 1.35, 'bottom_sheet');
  await page.screenshot({ path: path.join(SHOTS_DIR, '06-bottom-sheet.png') });

  await page.evaluate(() => {
    const body = document.querySelector('.sb-link-modal-body');
    if (body) body.scrollTo({ top: 120, behavior: 'smooth' });
  });
  await page.waitForTimeout(950);

  const closeSheet = page.locator('.sb-link-modal [data-link-act="close"]').first();
  if (await closeSheet.isVisible().catch(() => false)) {
    await clickLocator(page, closeSheet, 480, null, 1.35);
  } else {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
  }

  // ---------------------------------------------------------------------------
  // BEAT 7: CONFLUENCE-LIKE EDITING + FULLSCREEN TABLE + CLEAN GIT DIFF (~10.5s)
  // ---------------------------------------------------------------------------
  logBeat('beat7_editing_spotlight');
  await page.evaluate(() => {
    window.__DEMO__.showCaption('Confluence-Like Editing', 'Edit prose, checklists & wide tables in fullscreen — surgical Git diffs');
  });

  const secondCheckbox = page.locator('#sb-doc input.spec-task-check').nth(1);
  if (await secondCheckbox.isVisible()) {
    await clickLocator(page, secondCheckbox, 450, null, 1.75);
  }

  const introPara = page.locator('#sb-doc .sb-block[data-block-type="paragraph"] p').first();
  if (await introPara.isVisible()) {
    await clickLocator(page, introPara, 420, null, 1.65);
    await page.keyboard.press('End');
    await typeFast(page, ' Supports instant & T+1 clearing.', 14);
    await page.waitForTimeout(420);
  }

  await scrollEditorTo(page, '#sb-doc .spec-table-wrap', 600, 'center');
  const tableBlock = page.locator('#sb-doc .sb-block[data-block-type="table"]').first();
  await hoverLocator(page, tableBlock, 320, 1.5);
  const spotlightBtn = tableBlock.locator('.sb-table-spotlight-btn').first();
  if (await spotlightBtn.isVisible().catch(() => false)) {
    await clickLocator(page, spotlightBtn, 950, null, 1.45);

    const spotlightCell = page.locator('.sb-table-spotlight-body tbody tr').nth(1).locator('td').nth(3);
    if (await spotlightCell.isVisible().catch(() => false)) {
      await clickLocator(page, spotlightCell, 900, null, 1.65);
    }
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, '07a-table-spotlight.png') });

  const closeSpot = page.locator('.sb-table-spotlight-close').first();
  if (await closeSpot.isVisible()) {
    await clickLocator(page, closeSpot, 450, null, 1.4);
  } else {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  const saveBtn = page.locator('#sb-save-btn');
  if ((await saveBtn.isVisible()) && !(await saveBtn.isDisabled())) {
    await clickLocator(page, saveBtn, 420, null, 1.5);
  }

  await page.evaluate(() => window.__DEMO__.showGitDiffCard(true));
  recCam(1280, 860, 1.6, 'git_diff');
  await page.waitForTimeout(1950);
  await page.screenshot({ path: path.join(SHOTS_DIR, '07b-git-diff.png') });
  await page.evaluate(() => window.__DEMO__.showGitDiffCard(false));
  await page.waitForTimeout(320);

  // ---------------------------------------------------------------------------
  // BEAT 8: END CARD (~3.5s)
  // ---------------------------------------------------------------------------
  logBeat('beat8_end_card');
  recCam(960, 540, 1.0, 'end_card');
  await page.evaluate(() => {
    window.__DEMO__.hideCursor();
    window.__DEMO__.hideCaption();
    window.__DEMO__.showCard(
      'Created by a BA, for BAs (and everyone else)',
      'Ultimate Spec Explorer',
      'Install in VS Code, Cursor, Kiro & Antigravity — or try the free local web app with zero install.',
      ['Try in Browser — No Install', 'Install for VS Code Marketplace', 'github.com/khanhchungoc/ultimate-spec-workspace']
    );
  });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(SHOTS_DIR, '08-end-card.png') });

  logBeat('finished');
  const video = page.video();
  await context.close();
  videoPath = await video.path();
  await browser.close();

  fs.writeFileSync(
    path.join(WORK_DIR, 'camera-track.json'),
    JSON.stringify({ beatTimes, cameraTrack }, null, 2),
    'utf8'
  );
  console.log('RAW_VIDEO:', videoPath);
} finally {
  vite.kill();
}
