// Captures the still screenshots used in README.md and packages/ide-ext/README.md.
// Runs the demo app in `?shots` mode (bookmarks, comments, history and search fixtures).
//
//   npm run build --workspace=packages/ui-core
//   node scripts/demo-video/capture-readme-shots.mjs
//
// Writes PNGs to docs/media/readme/ (override with README_SHOTS_OUT).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const OUT = path.resolve(process.env.README_SHOTS_OUT || path.join(REPO_ROOT, 'docs', 'media', 'readme'));
const URL = 'http://localhost:4179/?shots';

// Same lookup as record-demo.mjs: local playwright-core, DEMO_VIDEO_TOOLS_DIR, then a global playwright.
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

function startVite() {
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, '--config', path.join(__dirname, 'vite.demo.config.mjs')], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('4179')) resolve(child);
    });
    child.stderr.on('data', (d) => (out += d.toString()));
    child.on('exit', (code) => reject(new Error(`Vite exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error(`Vite timeout: ${out}`)), 25000);
  });
}

/** Draws guide marks over the page: a ring around each target and a numbered label beside it. */
async function annotate(page, marks) {
  await page.evaluate((list) => {
    document.querySelectorAll('.readme-mark').forEach((el) => el.remove());
    for (const m of list) {
      const target = document.querySelector(m.selector);
      if (!target) continue;
      const r = target.getBoundingClientRect();
      const pad = m.pad ?? 4;
      const ring = document.createElement('div');
      ring.className = 'readme-mark';
      Object.assign(ring.style, {
        position: 'fixed', zIndex: 99999, pointerEvents: 'none',
        left: `${r.left - pad}px`, top: `${r.top - pad}px`,
        width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
        border: '2.5px solid #f97316', borderRadius: `${m.radius ?? 8}px`,
        boxShadow: '0 0 0 4px rgba(249,115,22,0.18)',
      });
      document.body.appendChild(ring);
      if (!m.label) continue;
      const tag = document.createElement('div');
      tag.className = 'readme-mark';
      tag.innerHTML = `${m.step ? `<b style="display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#fff;color:#c2410c;margin-right:8px;font-size:12px">${m.step}</b>` : ''}${m.label}`;
      const side = m.side ?? 'right';
      Object.assign(tag.style, {
        position: 'fixed', zIndex: 99999, pointerEvents: 'none',
        background: '#f97316', color: '#fff', font: '600 13px/1.2 Inter, system-ui, sans-serif',
        padding: '7px 12px', borderRadius: '8px', whiteSpace: 'nowrap',
        boxShadow: '0 4px 14px rgba(0,0,0,0.18)', display: 'flex', alignItems: 'center',
      });
      document.body.appendChild(tag);
      const tr = tag.getBoundingClientRect();
      const gap = 10;
      const pos = {
        right: [r.right + pad + gap, r.top + r.height / 2 - tr.height / 2],
        left: [r.left - pad - gap - tr.width, r.top + r.height / 2 - tr.height / 2],
        below: [r.left + r.width / 2 - tr.width / 2, r.bottom + pad + gap],
        above: [r.left + r.width / 2 - tr.width / 2, r.top - pad - gap - tr.height],
      }[side];
      const left = Math.max(6, pos[0] + (m.dx ?? 0));
      const top = Math.max(6, pos[1] + (m.dy ?? 0));
      tag.style.left = `${left}px`;
      tag.style.top = `${top}px`;
      if (m.dx || m.dy) {
        // Offset label: draw a line from the ring to the label.
        const x1 = r.left + r.width / 2, y1 = r.bottom + pad;
        const x2 = left + 14, y2 = top;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'readme-mark');
        Object.assign(svg.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', zIndex: 99998, pointerEvents: 'none' });
        svg.innerHTML = `<path d="M${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}" stroke="#f97316" stroke-width="2.5" fill="none" stroke-dasharray="5 4"/>`;
        document.body.appendChild(svg);
      }
    }
  }, marks);
}

async function clearMarks(page) {
  await page.evaluate(() => document.querySelectorAll('.readme-mark').forEach((el) => el.remove()));
}

async function setTab(page, name) {
  await page.evaluate((n) => {
    document.getElementById('ide-active-tab-name').textContent = n;
    const title = document.querySelector('.ide-title-center span');
    if (title) title.textContent = `${n} — payments-specs`;
  }, name);
}

async function openFile(page, relPath) {
  await page.locator(`#spec-sidebar-host .sb-tree-item[data-open-path="${relPath}"]`).first().click();
  await page.waitForTimeout(900);
  await setTab(page, relPath.split('/').pop());
}

async function scrollDocTo(page, text, block = 'start') {
  await page.evaluate(
    ([t, b]) => {
      const el = Array.from(document.querySelectorAll('#sb-doc h1, #sb-doc h2, #sb-doc h3')).find((h) =>
        h.textContent?.includes(t)
      );
      el?.scrollIntoView({ behavior: 'instant', block: b });
    },
    [text, block]
  );
  await page.waitForTimeout(400);
}

async function shot(page, name, clip, parkMouse = true) {
  if (parkMouse) await page.mouse.move(1, 999);
  await page.waitForTimeout(250);
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, clip });
  console.log(`  ${path.relative(REPO_ROOT, file)}`);
}

async function fresh(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForSelector('#sb-doc');
  await page.waitForTimeout(2200);
  return page;
}

const SHOTS = {
  // 1. Getting started: the activity-bar button, the Spec Files list and the Home page.
  async start(page) {
    await page.click('.sb-addr-home');
    await page.waitForTimeout(700);
    await setTab(page, 'Ultimate Spec Explorer');
    await annotate(page, [
      { selector: '.act-icon[title="Ultimate Spec Explorer"]', step: 1, label: 'Click the Ultimate Spec Explorer button', pad: 2, side: 'below', dx: 150, dy: 240 },
      { selector: '#spec-sidebar-host .sb-tree-item[data-open-path="specs/order-settlement.md"]', step: 2, label: 'Pick a spec', pad: 2, radius: 6 },
      { selector: '.sb-home-search, .sb-home .sb-addr-field, .sb-home input', step: 3, label: '…or search everything from Home', side: 'below', pad: 3, dx: 330 },
    ]);
    await shot(page, '01-get-started');
  },

  // 2. Find your way: address-bar search with grouped results, bookmarks in the sidebar.
  async find(page) {
    await openFile(page, 'specs/order-settlement.md');
    const input = page.locator('.sb-addr-input').first();
    await input.click();
    await input.type('settlement', { delay: 20 });
    await page.waitForTimeout(900);
    await shot(page, '02-search-bookmarks', { x: 0, y: 36, width: 1260, height: 930 });
  },

  // 3. Review what changed: inline differences after an AI edit, with Accept / Reject per row.
  async review(page) {
    await page.evaluate(() => window.__DEMO__.triggerAiBatchEdit());
    await page.waitForTimeout(4500);
    await page.click('#sb-right-panel-btn');
    await page.waitForTimeout(500);
    await scrollDocTo(page, '3. Currency Validation Matrix');
    await page.locator('#sb-doc tbody tr', { hasText: 'EU-SEPA' }).first().hover();
    await page.waitForTimeout(400);
    await shot(page, '03-review-changes', { x: 264, y: 70, width: 990, height: 380 }, false);
    await page.click('#sb-right-panel-btn');
    await page.waitForTimeout(400);
  },

  // 4. Version history: compare with an earlier commit.
  async history(page) {
    await page.locator('#sb-right-panel').getByText('Clarify scope after Treasury review').first().click();
    await page.waitForTimeout(1500);
    await scrollDocTo(page, '1. Business Overview');
    await shot(page, '04-history', { x: 264, y: 70, width: 1000, height: 480 });
  },

  // 5. Cite for Chat: notes on text and a table row, then paste into the AI chat.
  async cite(page) {
    await page.click('#sb-review-btn');
    await page.waitForTimeout(500);
    const coords = await page.evaluate(() => {
      const li = Array.from(document.querySelectorAll('#sb-doc li')).find((x) => x.textContent?.includes('BR-102'));
      li.scrollIntoView({ behavior: 'instant', block: 'center' });
      const s = li.querySelector('strong').getBoundingClientRect();
      return { x: s.left + 2, y: s.top + s.height / 2, x2: Math.min(s.left + 390, li.getBoundingClientRect().right - 16) };
    });
    await page.mouse.move(coords.x, coords.y);
    await page.mouse.down();
    await page.mouse.move(coords.x2, coords.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    await page.locator('.sb-review-textarea').first().fill('Is 2.5% still right for SGD after the January rate review?');
    await page.locator('.sb-review-composer .primary').first().click();
    await page.waitForTimeout(400);
    await page.locator('#sb-doc tbody tr', { hasText: 'EU-SEPA' }).first().click();
    await page.waitForTimeout(400);
    await page.locator('.sb-review-textarea').first().fill('Confirm the new 50,000 auto-release limit with Treasury.');
    await page.locator('.sb-review-composer .primary').first().click();
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
    await page.waitForTimeout(400);
    await shot(page, '05-cite-for-chat');
    await page.locator('.sb-review-tray button', { hasText: 'Exit' }).first().click().catch(() => {});
  },

  // 6. Comments: a reviewer thread on a sentence.
  async comments(page) {
    await openFile(page, 'specs/validation-rules.md');
    await page.locator('#sb-right-panel').getByRole('tab', { name: /Comments/ }).first().click().catch(async () => {
      await page.locator('#sb-right-panel button, #sb-right-panel [role="tab"]', { hasText: 'Comments' }).first().click();
    });
    await page.waitForTimeout(700);
    await scrollDocTo(page, 'Settlement Checks');
    await shot(page, '06-comments', { x: 264, y: 70, width: 1000, height: 640 });
  },

  // 7. Tables: the column menu (sort, insert, freeze, move) on a live table.
  async tables(page) {
    await openFile(page, 'specs/order-settlement.md');
    await scrollDocTo(page, '3. Currency Validation Matrix');
    const table = page.locator('#sb-doc .sb-block[data-block-type="table"]').first();
    await table.locator('thead th').nth(3).hover();
    await page.waitForTimeout(400);
    await page.locator('.sb-col-handle-btn.visible').first().click();
    await page.waitForTimeout(500);
    await shot(page, '07-tables', { x: 264, y: 70, width: 990, height: 360 }, false);
    await page.keyboard.press('Escape');
  },

  // 8. Diagrams: Mermaid flow in Present mode.
  async diagrams(page) {
    await scrollDocTo(page, '6. Clearing Sequence');
    await shot(page, '08-diagrams', { x: 320, y: 112, width: 590, height: 540 });
  },

  // 9. Linked specs: open a linked section in a preview sheet without leaving the page.
  async linked(page) {
    await scrollDocTo(page, '1. Business Overview');
    const link = page.locator('#sb-doc a[data-spec-link="true"]', { hasText: 'Settlement Validation Rules' }).first();
    await link.hover();
    await page.waitForTimeout(700);
    const quick = page.locator('[data-link-act="quick-popup"]').first();
    if (await quick.count()) await quick.click();
    else await link.click();
    await page.waitForTimeout(1300);
    await shot(page, '09-linked-specs', { x: 264, y: 36, width: 990, height: 520 });
  },
};

const only = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const vite = await startVite();
const chromium = await loadChromium();
const browser = await chromium.launch(process.env.DEMO_BROWSER_PATH ? { executablePath: process.env.DEMO_BROWSER_PATH } : {});
try {
  // Shots that build on each other share a page; the rest start fresh.
  const groups = [['start', 'find'], ['review'], ['history'], ['cite'], ['comments', 'tables', 'diagrams', 'linked']];
  for (const group of groups) {
    // A name on the command line re-captures that shot's whole group.
    if (only.length && !group.some((n) => only.includes(n))) continue;
    const page = await fresh(browser);
    for (const name of group) {
      await SHOTS[name](page);
      await clearMarks(page);
    }
    await page.context().close();
  }
} finally {
  await browser.close();
  vite.kill();
}
