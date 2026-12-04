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

/**
 * Draws guide marks over the page: an orange ring around each target and a large label beside it,
 * joined by a dashed line when the label is moved away (dx / dy).
 * A mark finds its target by `selector`, optionally the first match containing `text`.
 */
async function annotate(page, marks) {
  await page.evaluate((list) => {
    document.querySelectorAll('.readme-mark').forEach((el) => el.remove());
    const add = (el) => {
      el.classList.add('readme-mark');
      document.body.appendChild(el);
      return el;
    };
    for (const m of list) {
      const all = Array.from(document.querySelectorAll(m.selector));
      const target = m.text ? all.find((el) => el.textContent?.includes(m.text)) : all[0];
      if (!target) {
        console.warn(`annotate: no target for ${m.selector} ${m.text ?? ''}`);
        continue;
      }
      const r = target.getBoundingClientRect();
      const pad = m.pad ?? 5;
      if (m.ring !== false) {
        const ring = add(document.createElement('div'));
        Object.assign(ring.style, {
          position: 'fixed', zIndex: 99999, pointerEvents: 'none',
          left: `${r.left - pad}px`, top: `${r.top - pad}px`,
          width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
          border: '3px solid #f97316', borderRadius: `${m.radius ?? 10}px`,
          boxShadow: '0 0 0 5px rgba(249,115,22,0.2)',
        });
      }
      if (!m.label) continue;
      const size = m.size ?? 19;
      const tag = add(document.createElement('div'));
      tag.innerHTML =
        (m.step
          ? `<b style="display:inline-grid;place-items:center;width:${size + 9}px;height:${size + 9}px;border-radius:50%;background:#fff;color:#c2410c;margin-right:10px;font-size:${size - 3}px;flex:none">${m.step}</b>`
          : '') + `<span>${m.label}</span>`;
      Object.assign(tag.style, {
        position: 'fixed', zIndex: 100000, pointerEvents: 'none',
        background: '#ea580c', color: '#fff', font: `700 ${size}px/1.25 Inter, system-ui, sans-serif`,
        padding: '10px 16px', borderRadius: '12px', maxWidth: `${m.maxWidth ?? 420}px`,
        boxShadow: '0 8px 24px rgba(15,23,42,0.28)', display: 'flex', alignItems: 'center',
      });
      const tr = tag.getBoundingClientRect();
      const gap = 14;
      const side = m.side ?? 'right';
      const base = {
        right: [r.right + pad + gap, r.top + r.height / 2 - tr.height / 2],
        left: [r.left - pad - gap - tr.width, r.top + r.height / 2 - tr.height / 2],
        below: [r.left + r.width / 2 - tr.width / 2, r.bottom + pad + gap],
        above: [r.left + r.width / 2 - tr.width / 2, r.top - pad - gap - tr.height],
      }[side];
      const left = Math.max(8, base[0] + (m.dx ?? 0));
      const top = Math.max(8, base[1] + (m.dy ?? 0));
      tag.style.left = `${left}px`;
      tag.style.top = `${top}px`;
      if (m.dx || m.dy) {
        const anchor = {
          right: [r.right + pad, r.top + r.height / 2], left: [r.left - pad, r.top + r.height / 2],
          below: [r.left + r.width / 2, r.bottom + pad], above: [r.left + r.width / 2, r.top - pad],
        }[side];
        const end = [
          Math.min(Math.max(anchor[0], left + 12), left + tr.width - 12),
          anchor[1] < top ? top : anchor[1] > top + tr.height ? top + tr.height : top + tr.height / 2,
        ];
        const svg = add(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
        Object.assign(svg.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', zIndex: 99998, pointerEvents: 'none' });
        svg.innerHTML = `<path d="M${anchor[0]} ${anchor[1]} L ${end[0]} ${end[1]}" stroke="#ea580c" stroke-width="3" fill="none" stroke-dasharray="7 5"/>`;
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
    if (title) title.textContent = `${n} — mobile-app-specs`;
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
      { selector: '.act-icon[title="Ultimate Spec Explorer"]', step: 1, label: 'Click the Ultimate Spec Explorer button', pad: 3, side: 'below', dx: 150, dy: 400, size: 24, maxWidth: 330 },
      { selector: '#spec-sidebar-host .sb-tree-item[data-open-path="specs/sign-up-and-login.md"]', step: 2, label: 'Pick a spec', pad: 2, radius: 6, side: 'below', dx: 10, dy: 20, size: 24 },
      { selector: '.sb-addr-input', step: 3, label: 'Or search everything', side: 'below', pad: 4, dx: 200, dy: 20, size: 24 },
    ]);
    await shot(page, '01-get-started', { x: 0, y: 0, width: 1256, height: 640 });
  },

  // 2. Find your way: one search box for bookmarks, files, headings and text.
  async find(page) {
    await openFile(page, 'specs/sign-up-and-login.md');
    const input = page.locator('.sb-addr-input').first();
    await input.click();
    await input.type('login', { delay: 20 });
    await page.waitForTimeout(900);
    await annotate(page, [
      { selector: '.sb-addr-group', text: 'Headings', ring: false, label: 'Bookmarks, files, headings and text in one list', side: 'below', dx: 160, dy: 30, size: 20 },
      { selector: '.sb-addr-star', label: 'Star to bookmark', side: 'left', size: 20, pad: 4 },
      { selector: '#spec-sidebar-host .sb-bm-section, #spec-sidebar-host [class*="bookmarks"]', text: 'Release 1.0', label: 'Bookmarks, in folders', side: 'right', dx: 20, size: 20 },
    ]);
    await shot(page, '02-search-bookmarks', { x: 44, y: 36, width: 1210, height: 960 });
  },

  // 3. Review what changed: inline differences after an AI edit, Accept / Reject, and the Changes list.
  async review(page) {
    await page.evaluate(() => window.__DEMO__.triggerAiBatchEdit());
    await page.waitForTimeout(4500);
    await page.click('#sb-right-panel-btn');
    await page.waitForTimeout(500);
    await scrollDocTo(page, '3. Business Rules');
    await page.mouse.wheel(0, -60);
    await page.locator('.sb-changes-label').first().click();
    await page.waitForTimeout(700);
    await page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).first().hover();
    await page.waitForTimeout(400);
    await annotate(page, [
      { selector: '#sb-doc tbody tr', text: 'BR-01', ring: false, label: 'Old value struck out, new value in green', side: 'above', dx: -120, dy: -8, size: 20 },
      { selector: '#sb-doc [data-diff-row-act="accept"]', label: 'Accept or reject', side: 'below', dx: -80, dy: 185, size: 20, pad: 3 },
      { selector: '.sb-changes-panel', label: 'Every spec the AI changed, in one list', side: 'right', dy: -40, size: 20, pad: 2 },
    ]);
    await shot(page, '03-review-changes', { x: 0, y: 70, width: 1256, height: 920 }, false);
  },

  // 4. Version history: compare with an earlier commit.
  async history(page) {
    await page.locator('#sb-right-panel').getByText('Clarify supported platforms').first().click();
    await page.waitForTimeout(1500);
    await scrollDocTo(page, '1. Overview');
    await annotate(page, [
      { selector: '#sb-right-panel .sb-history-item.is-active, #sb-right-panel [aria-current="true"], #sb-right-panel li', text: 'Clarify supported platforms', label: 'Pick an earlier version', side: 'left', dx: -10, dy: -120, size: 20 },
      { selector: '#sb-doc p', text: 'New customers create', ring: false, label: 'See what changed since then', side: 'below', dx: 120, dy: 12, size: 20 },
    ]);
    await shot(page, '04-history', { x: 264, y: 70, width: 1000, height: 520 });
  },

  // 5. Cite for Chat: notes on text and a table row, pasted and sent to the AI chat.
  async cite(page) {
    await page.click('#sb-right-panel-btn');
    await page.waitForTimeout(400);
    await page.click('#sb-review-btn');
    await page.waitForTimeout(500);
    const coords = await page.evaluate(() => {
      const li = Array.from(document.querySelectorAll('#sb-doc li')).find((x) => x.textContent?.includes('US-02'));
      li.scrollIntoView({ behavior: 'instant', block: 'center' });
      window.scrollBy?.(0, 0);
      const s = li.querySelector('strong').getBoundingClientRect();
      return { x: s.left + 2, y: s.top + s.height / 2, x2: s.right - 2 };
    });
    await page.mouse.move(coords.x, coords.y);
    await page.mouse.down();
    await page.mouse.move(coords.x2, coords.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    await page.locator('.sb-review-textarea').first().fill('Should Apple login be in release 1.0 too?');
    await page.locator('.sb-review-composer .primary').first().click();
    await page.waitForTimeout(400);
    await page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).first().click();
    await page.waitForTimeout(400);
    await page.locator('.sb-review-textarea').first().fill('Is 3 tries too strict? Support worries about lockouts.');
    await page.locator('.sb-review-composer .primary').first().click();
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
    await page.click('#chat-send-btn');
    await page.evaluate(() => {
      window.__DEMO__.appendAgentReply('Good catches. Apple login is planned for 1.1, so I added it to open questions. For BR-01 I kept 3 tries and added a "Contact support" link to the lockout message.', 'Edited sign-up-and-login.md');
      const box = document.querySelector('#chat-messages');
      box.querySelectorAll('pre').forEach((pre) => (pre.style.maxHeight = '300px'));
      box.scrollTop = box.scrollHeight;
    });
    await page.waitForTimeout(500);
    await annotate(page, [
      { selector: '#sb-doc li', text: 'US-02', ring: false, step: 1, label: 'Select text', side: 'above', dx: 80, dy: 0, size: 20 },
      { selector: '#sb-doc tbody tr', text: 'BR-01', ring: false, step: 2, label: 'Or click a table row', side: 'below', dx: 60, dy: 10, size: 20 },
      { selector: '#chat-messages .chat-msg.user pre', step: 3, label: 'Paste into your AI chat: file, lines and notes', side: 'left', dx: -10, dy: 140, size: 20, maxWidth: 360, pad: 3 },
    ]);
    await shot(page, '05-cite-for-chat', { x: 264, y: 36, width: 1336, height: 900 });
    await page.locator('.sb-review-tray button', { hasText: 'Exit' }).first().click().catch(() => {});
  },

  // 6. Comments: a reviewer thread on a sentence.
  async comments(page) {
    await openFile(page, 'specs/password-rules.md');
    await page.locator('#sb-right-panel button, #sb-right-panel [role="tab"]', { hasText: 'Comments' }).first().click();
    await page.waitForTimeout(700);
    await scrollDocTo(page, 'Password requirements', 'start');
    await page.mouse.wheel(0, -260);
    await page.waitForTimeout(400);
    await annotate(page, [
      { selector: '#sb-doc .sb-comment-body-badge', label: 'Comment on any text, row or section', side: 'above', dx: -230, dy: -12, size: 20, pad: 3 },
      { selector: '#sb-right-panel .sb-comment-card', ring: false, label: 'Reply and resolve, like Word', side: 'below', dy: 10, size: 20 },
    ]);
    await shot(page, '06-comments', { x: 264, y: 70, width: 1000, height: 640 });
  },

  // 7. Tables: the column menu (insert, freeze, copy, full screen) on a live table.
  async tables(page) {
    await openFile(page, 'specs/sign-up-and-login.md');
    await page.waitForTimeout(2000);
    await scrollDocTo(page, '3. Business Rules');
    await page.waitForTimeout(400);
    await scrollDocTo(page, '3. Business Rules');
    const table = page.locator('#sb-doc .sb-block[data-block-type="table"]').first();
    await table.locator('thead th').nth(2).hover();
    await page.waitForTimeout(400);
    await page.locator('.sb-col-handle-btn.visible').first().click();
    await page.waitForTimeout(500);
    // Opening the menu jumps the page back to the top; scroll to the table again.
    await scrollDocTo(page, '3. Business Rules');
    await annotate(page, [
      { selector: '.sb-table-ctx-menu', label: 'Every column has a menu: insert, freeze, copy for Excel, full screen', side: 'below', dx: 260, dy: 40, size: 20, maxWidth: 380, pad: 3 },
    ]);
    await shot(page, '07-tables', { x: 264, y: 70, width: 1000, height: 560 }, false);
    await page.keyboard.press('Escape');
  },

  // 8. Diagrams: a Mermaid flow drawn from plain text.
  async diagrams(page) {
    await scrollDocTo(page, '5. Sign-up Flow');
    await page.mouse.wheel(0, -110);
    await page.waitForTimeout(300);
    await annotate(page, [
      { selector: '#sb-doc h2', text: '5. Sign-up Flow', ring: false, label: 'Typed as text, shown as a diagram', side: 'right', dx: 30, size: 20 },
      { selector: '#sb-doc button', text: 'Present', label: 'Present full screen', side: 'left', size: 20, pad: 3 },
    ]);
    await shot(page, '08-diagrams', { x: 264, y: 70, width: 1000, height: 760 });
  },

  // 9. Linked specs: expand a linked section right under the link.
  async linked(page) {
    await scrollDocTo(page, '1. Overview');
    const link = page.locator('#sb-doc a[data-spec-link="true"]', { hasText: 'Password Rules' }).first();
    await link.hover();
    await page.waitForTimeout(700);
    const expand = page.locator('[data-link-act="expand-below"]').first();
    if (await expand.count()) await expand.click();
    else await link.click();
    await page.waitForTimeout(1300);
    await scrollDocTo(page, '1. Overview');
    await annotate(page, [
      { selector: '#sb-doc a[data-spec-link="true"]', text: 'Password Rules', pad: 2 },
      { selector: '.sb-link-accordion', label: 'Click a link to another spec: its section opens right here', side: 'above', dx: 300, dy: 150, size: 20, maxWidth: 360, pad: 2 },
    ]);
    await shot(page, '09-linked-specs', { x: 264, y: 70, width: 1000, height: 640 });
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
