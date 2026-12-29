// Captures the still screenshots used in README.md and packages/ide-ext/README.md.
// Runs the demo app in `?shots` mode (bookmarks, comments, history and search fixtures).
//
//   npm run build --workspace=packages/ui-core
//   node scripts/demo-video/capture-readme-shots.mjs [shot names]
//
// `feature-board` uses the web demos, `feature-folder-columns` the mock IDE.
// Writes PNGs to docs/media/readme/ (override with README_SHOTS_OUT).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DESIGN_BOARD } from './designBoard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const OUT = path.resolve(process.env.README_SHOTS_OUT || path.join(REPO_ROOT, 'docs', 'media', 'readme'));
const URL = 'http://localhost:4179/';
const IDE_PORT = 4192;
const WEB_PORT = 4193;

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

function startVite(args = ['--config', path.join(__dirname, 'vite.demo.config.mjs')], port = 4179) {
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  // `--bypass-lock`: another dev server for this repository may run on its own port.
  const child = spawn(process.execPath, [viteBin, ...args, '--port', String(port), '--strictPort', '--bypass-lock'], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes(String(port))) resolve(child);
    });
    child.stderr.on('data', (d) => (out += d.toString()));
    child.on('exit', (code) => reject(new Error(`Vite exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error(`Vite timeout: ${out}`)), 25000);
  });
}

/**
 * Draws guide marks over the page: an orange ring around each target and a large label near it.
 * A mark finds its target by `selector`, optionally the first match containing `text`.
 * Each label is placed automatically: of many spots around its target, it takes the closest one
 * that stays inside `clip` and hides no visible text, no other target and no other label
 * (`side` is only a preference; `at: [left, top]` pins it by hand). A dashed line joins a label that ends up away from its target.
 */
async function annotate(page, marks, clip) {
  await page.evaluate(
    ([list, c]) => {
      document.querySelectorAll('.readme-mark').forEach((el) => el.remove());
      const add = (el) => {
        el.classList.add('readme-mark');
        document.body.appendChild(el);
        return el;
      };
      const overlap = (a, b) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

      // Obstacles: every visible line of text inside the crop.
      const textRects = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const p = n.parentElement;
        if (!n.textContent.trim() || !p || p.closest('.readme-mark')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const t of range.getClientRects()) {
          if (t.width < 2 || t.height < 2 || t.right < c.x || t.left > c.x + c.width || t.bottom < c.y || t.top > c.y + c.height) continue;
          const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
          if (hit && (hit === p || p.contains(hit) || hit.contains(p))) textRects.push(t);
        }
      }

      // Dashed line from the target's edge to the nearest point of the label.
      const connector = (r, pad, box, cx, cy) => {
        const ex = Math.min(Math.max(cx, box.left + 12), box.right - 12);
        const ey = Math.min(Math.max(cy, box.top), box.bottom);
        const sx = Math.min(Math.max(ex, r.left - pad), r.right + pad);
        const sy = Math.min(Math.max(ey, r.top - pad), r.bottom + pad);
        return [sx, sy, ex, ey];
      };

      // Small controls and icons count as obstacles too, and whatever the shot asks to keep clear (`c.avoid`).
      for (const el of document.querySelectorAll(c.avoid ?? '#none')) textRects.push(el.getBoundingClientRect());
      for (const el of document.querySelectorAll('button, svg, input, img, [role="button"]')) {
        if (el.closest('.readme-mark')) continue;
        const t = el.getBoundingClientRect();
        if (t.width < 4 || t.height < 4 || (el.tagName !== 'INPUT' && (t.width > 160 || t.height > 80))) continue;
        if (t.right < c.x || t.left > c.x + c.width || t.bottom < c.y || t.top > c.y + c.height) continue;
        const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
        if (hit && (hit === el || el.contains(hit) || hit.contains(el))) textRects.push(t);
      }

      const resolved = list.map((m) => {
        // Visible matches only: some menus keep a hidden copy in the page.
        const all = Array.from(document.querySelectorAll(m.selector)).filter((el) => el.getClientRects().length > 0);
        const target = m.text ? all.find((el) => el.textContent?.includes(m.text)) : all[0];
        if (!target) console.warn(`annotate: no target for ${m.selector} ${m.text ?? ''}`);
        return { m, r: target?.getBoundingClientRect() };
      });
      const targets = resolved.filter((x) => x.r).map((x) => x.r);
      const placed = [];

      for (const { m, r } of resolved) {
        if (!r) continue;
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
        const size = m.size ?? 20;
        const tag = add(document.createElement('div'));
        tag.classList.add('readme-label');
        tag.innerHTML =
          (m.step
            ? `<b style="display:inline-grid;place-items:center;width:${size + 9}px;height:${size + 9}px;border-radius:50%;background:#fff;color:#c2410c;margin-right:10px;font-size:${size - 3}px;flex:none">${m.step}</b>`
            : '') + `<span>${m.label}</span>`;
        Object.assign(tag.style, {
          position: 'fixed', zIndex: 100000, pointerEvents: 'none', left: '0px', top: '0px',
          background: '#ea580c', color: '#fff', font: `700 ${size}px/1.25 Inter, system-ui, sans-serif`,
          padding: '10px 16px', borderRadius: '12px', maxWidth: `${m.maxWidth ?? 420}px`,
          boxShadow: '0 8px 24px rgba(15,23,42,0.28)', display: 'flex', alignItems: 'center',
        });
        const { width: tw, height: th } = tag.getBoundingClientRect();

        // Candidate spots: each side of the target, at growing distances, slid along that side.
        const sides = ['below', 'above', 'right', 'left'];
        const order = [m.side ?? 'below', ...sides.filter((s) => s !== (m.side ?? 'below'))];
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        let best = null;
        for (const side of order) {
          for (const d of [14, 40, 80, 130, 190, 260, 340, 430, 530]) {
            const along = side === 'below' || side === 'above' ? tw : th;
            for (const k of [0, -0.35, 0.35, -0.7, 0.7, -1.1, 1.1]) {
              let left, top;
              if (side === 'below') [left, top] = [cx - tw / 2 + k * along, r.bottom + pad + d];
              if (side === 'above') [left, top] = [cx - tw / 2 + k * along, r.top - pad - d - th];
              if (side === 'right') [left, top] = [r.right + pad + d, cy - th / 2 + k * along];
              if (side === 'left') [left, top] = [r.left - pad - d - tw, cy - th / 2 + k * along];
              const box = { left, top, right: left + tw, bottom: top + th };
              if (box.left < c.x + 8 || box.top < c.y + 8 || box.right > c.x + c.width - 8 || box.bottom > c.y + c.height - 8) continue;
              const grown = { left: left - 3, top: top - 3, right: box.right + 3, bottom: box.bottom + 3 };
              let covered = 0;
              let lineHits = 0;
              for (const t of textRects) covered += overlap(grown, t);
              for (const t of targets) covered += overlap(grown, { left: t.left - pad, top: t.top - pad, right: t.right + pad, bottom: t.bottom + pad }) * 4;
              for (const t of placed) covered += overlap(grown, t) * 10;
              // A dashed line through text reads as clutter too.
              const [sx, sy, ex, ey] = connector(r, pad, box, cx, cy);
              const steps = Math.ceil(Math.hypot(ex - sx, ey - sy) / 6);
              for (let i = 1; i < steps; i++) {
                const x = sx + ((ex - sx) * i) / steps;
                const y = sy + ((ey - sy) * i) / steps;
                if (textRects.some((t) => x > t.left && x < t.right && y > t.top && y < t.bottom)) lineHits += 1;
              }
              const dist = Math.hypot(left + tw / 2 - cx, top + th / 2 - cy) + (side === order[0] ? 0 : 60);
              const score = covered * 1000 + lineHits * 400 + dist;
              if (!best || score < best.score) best = { score, box, side, d };
            }
          }
        }
        // `at: [left, top]` pins a label by hand (page pixels) where the search finds no good spot.
        if (m.at) best = { box: { left: m.at[0], top: m.at[1], right: m.at[0] + tw, bottom: m.at[1] + th }, side: 'above', d: 99 };
        if (!best) {
          console.warn(`annotate: no room inside the crop for "${m.label}"`);
          best = { box: { left: r.right + 14, top: r.top, right: r.right + 14 + tw, bottom: r.top + th }, side: 'right', d: 14 };
        }
        tag.style.left = `${best.box.left}px`;
        tag.style.top = `${best.box.top}px`;
        placed.push(best.box);

        const near = best.d <= 14 && Math.abs(best.box.left + tw / 2 - cx) < tw / 2 && (best.side === 'below' || best.side === 'above');
        if (!near) {
          const [sx, sy, ex, ey] = connector(r, pad, best.box, cx, cy);
          const svg = add(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
          Object.assign(svg.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', zIndex: 99998, pointerEvents: 'none' });
          svg.innerHTML = `<path d="M${sx} ${sy} L ${ex} ${ey}" stroke="#ea580c" stroke-width="3" fill="none" stroke-dasharray="7 5"/>`;
        }
      }
    },
    [marks, clip]
  );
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

/** Warns when a label runs outside the crop or hides text of the page underneath it. */
async function checkLabels(page, name, clip) {
  const problems = await page.evaluate((c) => {
    const out = [];
    const labels = Array.from(document.querySelectorAll('.readme-label'));
    for (const el of labels) {
      const r = el.getBoundingClientRect();
      const text = el.textContent.trim();
      if (r.left < c.x || r.top < c.y || r.right > c.x + c.width || r.bottom > c.y + c.height) out.push(`"${text}" is cut off by the crop`);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const hidden = new Set();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim() || n.parentElement?.closest('.readme-mark')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const t of range.getClientRects()) {
          const w = Math.min(t.right, r.right) - Math.max(t.left, r.left);
          const h = Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top);
          if (w <= 4 || h <= 4) continue;
          // Only text that is really on screen there (labels ignore the pointer, so hit-testing skips them).
          const top = document.elementFromPoint(Math.max(t.left, r.left) + w / 2, Math.max(t.top, r.top) + h / 2);
          const p = n.parentElement;
          if (top && (top === p || p.contains(top) || top.contains(p))) hidden.add(n.textContent.trim().slice(0, 40));
        }
      }
      if (hidden.size) out.push(`"${text}" covers: ${[...hidden].join(' | ')}`);
    }
    return out;
  }, clip);
  for (const p of problems) console.warn(`  ! ${name}: ${p}`);
}

async function shot(page, name, clip, parkMouse = true) {
  if (parkMouse) await page.mouse.move(1, 999);
  await page.waitForTimeout(250);
  await checkLabels(page, name, clip);
  const file = path.join(OUT, `${name}.png`);
  const { x, y, width, height } = clip;
  await page.screenshot({ path: file, clip: { x, y, width, height } });
  console.log(`  ${path.relative(REPO_ROOT, file)}`);
}

async function fresh(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ctx.route(/^https:\/\/[a-z]+\.example\.com\//, (route) => route.fulfill({ contentType: 'text/html', body: DESIGN_BOARD }));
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
    const clip = { x: 0, y: 0, width: 1256, height: 640 };
    await annotate(page, [
      { selector: '.act-icon[title="Ultimate Spec Explorer"]', step: 1, label: 'Click the Ultimate Spec Explorer button', pad: 3, side: 'below', size: 24, maxWidth: 330 },
      { selector: '#spec-sidebar-host .sb-tree-item[data-open-path="specs/sign-up-and-login.md"]', step: 2, label: 'Pick a spec', pad: 2, radius: 6, side: 'below', size: 24 },
      { selector: '.sb-addr-field', step: 3, label: 'Or search everything', side: 'below', pad: 4, size: 24 },
    ], clip);
    await shot(page, '01-get-started', clip);
  },

  // 2. Find your way: one search box for bookmarks, files, headings and text.
  async find(page) {
    await openFile(page, 'specs/sign-up-and-login.md');
    await page.locator('.sb-addr-open').first().click();
    await page.locator('.sb-colb-field input').type('login', { delay: 20 });
    await page.waitForTimeout(900);
    const clip = { x: 44, y: 36, width: 1556, height: 960 };
    await annotate(page, [
      { selector: '.sb-addr-group', text: 'Text matches', ring: false, label: 'Bookmarks, files, headings and text in one list', side: 'below' },
      { selector: '.sb-addr-bookmark', label: 'Bookmark this page', side: 'left', pad: 4 },
      { selector: '#spec-sidebar-host .sb-bm-section, #spec-sidebar-host [class*="bookmarks"]', text: 'Release 1.0', label: 'Bookmarks, in folders', side: 'right' },
    ], clip);
    await shot(page, '02-search-bookmarks', clip);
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
    const clip = { x: 0, y: 70, width: 1256, height: 920, avoid: '#sb-doc img' };
    await annotate(page, [
      { selector: '#sb-doc tbody td', text: '3 tries', pad: 3, label: 'Old struck out, new in green', maxWidth: 560, at: [540, 118], side: 'above' },
      { selector: '#sb-doc [data-diff-row-act="accept"]', label: 'Accept or reject', side: 'below', pad: 3 },
      { selector: '.sb-changes-panel', label: 'Every spec the AI changed, in one list', side: 'right', pad: 2 },
    ], clip);
    await shot(page, '03-review-changes', clip, false);
  },

  // 4. Version history: compare with an earlier commit.
  async history(page) {
    await page.locator('#sb-right-panel').getByText('Clarify supported platforms').first().click();
    await page.waitForTimeout(1500);
    await scrollDocTo(page, '1. Overview');
    const clip = { x: 264, y: 70, width: 1000, height: 560 };
    await annotate(page, [
      { selector: '#sb-right-panel .sb-history-item.is-active, #sb-right-panel [aria-current="true"], #sb-right-panel li', text: 'Clarify supported platforms', label: 'Pick an earlier version', side: 'left' },
      { selector: '#sb-doc .sb-diff-add, #sb-doc .sb-diff-added', pad: 3, label: 'See what changed since then', side: 'below' },
    ], clip);
    await shot(page, '04-history', clip);
  },

  // 5. Cite to AI: notes on text and a table row, pasted and sent to the AI chat.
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
    const clip = { x: 264, y: 36, width: 1336, height: 900 };
    await annotate(page, [
      { selector: '#sb-doc li', text: 'US-02', ring: false, step: 1, label: 'Select text', side: 'above' },
      { selector: '#sb-doc tbody tr', text: 'BR-01', ring: false, step: 2, label: 'Or click a table row', side: 'below' },
      { selector: '#chat-messages .chat-msg.user pre', step: 3, label: 'Paste into your AI chat: file, lines and notes', side: 'below', maxWidth: 330, pad: 3 },
    ], clip);
    await shot(page, '05-cite-for-chat', clip);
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
    const clip = { x: 264, y: 70, width: 1000, height: 640 };
    await annotate(page, [
      { selector: '#sb-doc .sb-comment-body-badge', label: 'Comment on any text, row or section', side: 'above', pad: 3 },
      { selector: '#sb-right-panel .sb-comment-card', ring: false, label: 'Reply and resolve, like Word', side: 'below' },
    ], clip);
    await shot(page, '06-comments', clip);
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
    const clip = { x: 264, y: 70, width: 1000, height: 560, avoid: '#sb-doc img' };
    await annotate(page, [
      { selector: '.sb-table-ctx-menu', label: 'Every column has a menu: insert, freeze, copy for Excel, full screen', side: 'below', maxWidth: 380, pad: 3 },
    ], clip);
    await shot(page, '07-tables', clip, false);
    await page.keyboard.press('Escape');
  },

  // 8. Diagrams: a Mermaid flow drawn from plain text.
  async diagrams(page) {
    await scrollDocTo(page, '5. Sign-up Flow');
    await page.mouse.wheel(0, -110);
    await page.waitForTimeout(300);
    const clip = { x: 264, y: 70, width: 1000, height: 760, avoid: '#sb-doc iframe, #sb-doc img' };
    await annotate(page, [
      { selector: '#sb-doc h2', text: '5. Sign-up Flow', ring: false, label: 'Typed as text, shown as a diagram you can zoom and present', side: 'right' },
    ], clip);
    await shot(page, '08-diagrams', clip);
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
    const clip = { x: 264, y: 70, width: 1000, height: 640 };
    await annotate(page, [
      { selector: '#sb-doc a[data-spec-link="true"]', text: 'Password Rules', pad: 2 },
      { selector: '.sb-link-accordion-bar', label: 'Click a link to another spec: its section opens right here', side: 'right', maxWidth: 280, pad: 2 },
    ], clip);
    await shot(page, '09-linked-specs', clip);
  },

  // 10. Web links: a link in a table opens the page in a bottom sheet over the spec.
  async external(page) {
    await page.locator('#sb-doc [data-link-act="collapse"]').first().click().catch(() => {});
    await scrollDocTo(page, '8. References');
    // A real mouse hover opens the link's edit toolbar first; a plain click shows the open / preview choice.
    await page.evaluate(() => {
      const a = Array.from(document.querySelectorAll('#sb-doc a')).find((x) => x.textContent?.includes('Design board'));
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    });
    await page.waitForTimeout(500);
    await page.locator('[data-link-act="quick-popup"]').first().click();
    await page.waitForTimeout(1800);
    const clip = { x: 264, y: 0, width: 1336, height: 1000, avoid: '.sb-link-modal-body iframe' };
    await annotate(page, [
      { selector: '.sb-link-modal-body iframe', ring: false, label: 'A web link in a table opens here, over your spec', side: 'right', maxWidth: 300 },
      { selector: '.sb-link-modal [data-link-act="open-tab"]', label: 'Open it in your browser when you need more', side: 'right', pad: 3, maxWidth: 300 },
    ], clip);
    await shot(page, '10-external-links', clip);
  },
};

/** A web demo at its "All specs" board, with the file sidebar and the right panel closed. */
async function openBoard(browser, demo, viewport) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: 2 })).newPage();
  await page.goto(`http://localhost:${WEB_PORT}/demo/${demo}/`);
  await page.locator('.sb-tree-item[data-open-path=":specs/%3Aall"]').click();
  await page.waitForSelector('.sb-bp-card');
  return page;
}

async function closeSidebar(page) {
  await page.click('#sb-drawer-btn');
  await page.waitForTimeout(800);
}

/** Shots of the features in README.md: each starts its own server and browser pages. */
const FEATURES = {
  // One large BMAD board with labels, above three small boards of other frameworks.
  'feature-board': {
    server: () => startVite(['packages/web'], WEB_PORT),
    async capture(browser) {
      const page = await openBoard(browser, 'bmad', { width: 1100, height: 640 });
      await page.locator('.sb-fb-specs .sb-tree-item', { hasText: 'RoomFlow' }).first().click();
      await page.waitForSelector('[data-bp-col]');
      await closeSidebar(page);
      const panel = page.locator('#sb-right-panel-btn[aria-expanded="true"], #sb-right-panel-btn[aria-pressed="true"], #sb-right-panel-btn.active');
      if (await panel.count()) await panel.click();
      const card = page.locator('[data-bp-col="in-progress"] .sb-bp-card, [data-bp-col="progress"] .sb-bp-card').first();
      await card.hover();
      await page.waitForTimeout(400);
      const clip = { x: 0, y: 44, width: 1100, height: 464 };
      await annotate(page, [{ selector: '.sb-bp-card:hover [data-bp-pin]', label: 'Pin to the top', at: [790, 420], size: 22, pad: 3 }], clip);
      await checkLabels(page, 'feature-board', clip);
      const big = await page.screenshot({ clip });
      await page.context().close();

      const small = [];
      for (const [demo, name] of [['ai-dlc', 'AWS AI-DLC'], ['spec-kit', 'Spec Kit'], ['kiro', 'Kiro']]) {
        const p = await openBoard(browser, demo, { width: 780, height: 640 });
        await closeSidebar(p);
        await p.mouse.move(1, 639);
        small.push({ name, png: await p.screenshot({ clip: { x: 0, y: 44, width: 780, height: 480 } }) });
        await p.context().close();
      }

      const src = (png) => `data:image/png;base64,${png.toString('base64')}`;
      const sheet = await (await browser.newContext({ viewport: { width: 1132, height: 400 }, deviceScaleFactor: 2 })).newPage();
      await sheet.setContent(`<style>
        body { margin: 0; padding: 16px; background: #eef1f6; font: 700 22px/1.3 Inter, system-ui, sans-serif; color: #0f172a; }
        img { display: block; width: 100%; border: 1px solid #cbd5e1; border-radius: 10px; }
        .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 16px; }
        figure { margin: 0; text-align: center; } figcaption { margin-bottom: 8px; }
        </style><figure><figcaption>BMAD Method</figcaption><img src="${src(big)}"></figure>
        <div class="row">${small.map((s) => `<figure><figcaption>${s.name}</figcaption><img src="${src(s.png)}"></figure>`).join('')}</div>`);
      await sheet.screenshot({ path: path.join(OUT, 'feature-board.png'), fullPage: true });
      await sheet.context().close();
    },
  },

  // The mock IDE without its file sidebar: the spec, the folder columns and the AI chat.
  'feature-folder-columns': {
    server: () => startVite(undefined, IDE_PORT),
    async capture(browser) {
      const page = await (await browser.newContext({ viewport: { width: 1180, height: 640 }, deviceScaleFactor: 2 })).newPage();
      await page.goto(`http://localhost:${IDE_PORT}/`);
      await page.waitForSelector('#sb-doc');
      await page.waitForTimeout(2200);
      await page.addStyleTag({ content: '.clip-no-sidebar .ide-sidebar{display:none!important}.clip-no-sidebar .ide-body{grid-template-columns:44px minmax(0,1fr) 300px!important}' });
      await page.evaluate(() => document.querySelector('.ide-shell').classList.add('clip-no-sidebar'));
      await page.click('#sb-right-panel-btn');
      await page.waitForTimeout(500);
      await page.locator('.sb-crumb-file').click();
      await page.locator('.sb-colb-row', { hasText: 'sign-up-and-login.md' }).click();
      await page.waitForTimeout(1200);
      await page.mouse.move(1, 639);
      const clip = { x: 0, y: 0, width: 1180, height: 640 };
      await annotate(page, [
        { selector: '.sb-addr-crumbs .sb-crumb-row', label: 'Click the path to browse', pad: 3, at: [472, 30] },
        // A benefit, not a control: inside its target and without a ring, so no line is drawn.
        { selector: '.sb-colb-panel', ring: false, label: 'No sidebar: more room for spec and AI chat', maxWidth: 260, at: [600, 270] },
      ], clip);
      await shot(page, 'feature-folder-columns', clip, false);
      await page.context().close();
    },
  },
};

const only = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const chromium = await loadChromium();
const browser = await chromium.launch(process.env.DEMO_BROWSER_PATH ? { executablePath: process.env.DEMO_BROWSER_PATH } : {});
// Shots that build on each other share a page; the rest start fresh.
const groups = [['start', 'find'], ['review'], ['history'], ['cite'], ['comments', 'tables', 'diagrams', 'linked', 'external']]
  // A name on the command line re-captures that shot's whole group.
  .filter((group) => !only.length || group.some((n) => only.includes(n)));
let vite;
try {
  for (const [name, feature] of Object.entries(FEATURES)) {
    if (only.length && !only.includes(name)) continue;
    vite = await feature.server();
    await feature.capture(browser);
    console.log(`  ${name}`);
    vite.kill();
  }
  if (groups.length) vite = await startVite();
  for (const group of groups) {
    const page = await fresh(browser);
    for (const name of group) {
      await SHOTS[name](page);
      await clearMarks(page);
    }
    await page.context().close();
  }
} finally {
  await browser.close();
  vite?.kill();
}
