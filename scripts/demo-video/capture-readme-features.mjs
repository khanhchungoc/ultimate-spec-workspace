// The feature pictures of README.md. Run through capture-readme-shots.mjs: `... feature-search`.
// `web` shots use the built web app (demos, or a private folder), `ide` shots the mock IDE with
// data that this file injects. Nothing on screen is drawn by hand except the labels.
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** The look of the two Office fixtures and the PDF, made here so that no binary file is in Git. */
async function officeFiles() {
  const JSZip = require('jszip');
  const xml = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`;
  const rels = (items) =>
    xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
      .map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`)
      .join('')}</Relationships>`);
  const types = (parts) =>
    xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts
      .map(([name, type]) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`)
      .join('')}</Types>`);

  const run = (text, size, extra = '') => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>${extra}<w:sz w:val="${size}"/></w:rPr><w:t>${text}</w:t></w:r>`;
  const para = (text, size = 26, extra = '') => `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr>${run(text, size, extra)}</w:p>`;
  const bold = '<w:b/><w:color w:val="1F4E99"/>';
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="888888"/>`).join('');
  const table = [['Plan', 'Refund window'], ['Basic', '14 days'], ['Pro', '30 days']]
    .map((row) => `<w:tr>${row.map((c) => `<w:tc><w:tcPr><w:tcW w:w="2600" w:type="dxa"/></w:tcPr>${para(c, 24)}</w:tc>`).join('')}</w:tr>`)
    .join('');
  const docx = new JSZip();
  docx.file('[Content_Types].xml', types([['word/document.xml', 'wordprocessingml.document.main']]));
  docx.file('_rels/.rels', rels([['officeDocument', 'word/document.xml']]));
  docx.file('word/document.xml', xml(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    ${para('Refund Policy', 44, bold)}${para('A customer can ask for a refund within 30 days of the purchase.')}
    ${para('The support team answers each request within two working days.')}
    ${para('Exceptions', 32, bold)}${para('Gift cards are not refundable.')}
    <w:tbl><w:tblPr><w:tblBorders>${border}</w:tblBorders></w:tblPr>${table}</w:tbl>
    <w:sectPr><w:pgSz w:w="8400" w:h="10400"/><w:pgMar w:top="700" w:right="700" w:bottom="700" w:left="700"/></w:sectPr></w:body></w:document>`));

  const sheet = (rows) =>
    xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows
      .map((row, r) => `<row r="${r + 1}">${row
        .map((v, c) => {
          const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
          return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
        })
        .join('')}</row>`)
      .join('')}</sheetData></worksheet>`);
  const xlsx = new JSZip();
  xlsx.file('[Content_Types].xml', types([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['xl/worksheets/sheet2.xml', 'spreadsheetml.worksheet']]));
  xlsx.file('_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']]));
  xlsx.file('xl/workbook.xml', xml('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plans" sheetId="1" r:id="rId1"/><sheet name="Limits" sheetId="2" r:id="rId2"/></sheets></workbook>'));
  xlsx.file('xl/_rels/workbook.xml.rels', rels([['worksheet', 'worksheets/sheet1.xml'], ['worksheet', 'worksheets/sheet2.xml']]));
  xlsx.file('xl/worksheets/sheet1.xml', sheet([['Plan', 'Price per month', 'Refund days', 'Support'], ['Basic', 9, 14, 'Email'], ['Pro', 19, 30, 'Email and chat'], ['Team', 49, 30, 'Chat and phone'], ['School', 29, 30, 'Email and chat']]));
  xlsx.file('xl/worksheets/sheet2.xml', sheet([['Item', 'Maximum'], ['Projects', 10]]));

  const lines = ['Checkout Brief', 'The buyer sees the total price before payment.', 'The buyer can pay by card or bank transfer.', 'The buyer gets a receipt by email.', 'A manual refund needs a second approver.'];
  const content = `BT ${lines.map((t, i) => `/F1 ${i ? 14 : 24} Tf 1 0 0 1 40 ${470 - i * 40} Tm (${t}) Tj`).join(' ')} ET`;
  const pdf =
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 520]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF';

  return {
    'refund-policy.docx': await docx.generateAsync({ type: 'nodebuffer' }),
    'plans.xlsx': await xlsx.generateAsync({ type: 'nodebuffer' }),
    'checkout-brief.pdf': Buffer.from(pdf),
  };
}

const SIGN_IN_FEATURE = `# Sign in

## Acceptance Criteria

\`\`\`gherkin
Scenario: Correct password
  Given a registered customer
  When the customer enters the correct password
  Then the home page opens

Scenario Outline: Account lock
  Given a registered customer
  When the customer enters a wrong password <tries> times
  Then the account is <state>

  Examples:
    | tries | state  |
    | 4     | open   |
    | 5     | locked |
\`\`\`
`;

const WIREFRAME = `# Sign-in screen

\`\`\`text
+--------------------------------+
|            RoomFlow            |
+--------------------------------+
|  Email                         |
|  [___________________________] |
|                                |
|  Password                      |
|  [___________________________] |
|                                |
|  [x] Keep me signed in         |
|                                |
|          [  Sign in  ]         |
|                                |
|  Forgot password?              |
+--------------------------------+
\`\`\`
`;

const EDIT_SPEC = `# Booking rules

A booking holds one room for one team.

## Limits

| Rule | Limit | Message shown | Owner |
| :--- | :--- | :--- | :--- |
| Longest booking | 4 hours | Choose a shorter time. | Office |
| Days ahead | 14 days | This date is not open yet. | Office |
| Check-in time | 10 minutes | The room is free again. | Product |

- [x] Agree the limits with the office team
- [ ] Confirm the message texts
`;

const TICKET_SPEC = (field, url) => `---
title: Check in to a booking
${field}: ${url}
---

# Check in to a booking

The booking page shows **Check in** 10 minutes before the start.

- The employee selects Check in.
- The room stays booked.
- Without a check-in, the room is free again.
`;

const TRACKERS = [
  {
    platform: 'jira',
    name: 'Jira',
    url: 'https://roomflow.atlassian.net/browse/RF-42',
    comments: [
      ['1', 'Maya Tran', '2026-12-21T09:10:00Z', 'Can a team member check in for the organizer?'],
      ['2', 'Jonas Berg', '2026-12-21T11:30:00Z', 'Yes. Any invited person can check in.', '1'],
      ['3', 'Priya Nair', '2026-12-22T08:05:00Z', 'Please add the message for a late check-in.'],
    ],
  },
  {
    platform: 'ado',
    name: 'Azure DevOps',
    url: 'https://dev.azure.com/contoso/RoomFlow/_workitems/edit/1287',
    comments: [
      ['1', 'Sam Okafor', '2026-12-18T14:00:00Z', 'The door QR code must open the same page.'],
      ['2', 'Lena Fischer', '2026-12-19T09:45:00Z', 'Added to the acceptance criteria.', '1'],
      ['3', 'Maya Tran', '2026-12-23T10:20:00Z', 'Test on an old phone before release.'],
    ],
  },
];

export function readmeFeatures({ OUT, WEB_PORT, IDE_PORT, annotate, shot, checkLabels }) {
  const web = `http://localhost:${WEB_PORT}`;
  const save = (name) => path.join(OUT, `${name}.png`);

  async function newPage(browser, viewport) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    return context.newPage();
  }

  /** Takes the whole window, with `marks` as labels, and closes the page. */
  async function finish(page, name, marks = [], height = page.viewportSize().height) {
    const clip = { x: 0, y: 0, width: page.viewportSize().width, height };
    await annotate(page, marks, clip);
    await shot(page, name, clip, false);
    await page.context().close();
  }

  /** A picture of the window without labels, for a sheet of several. */
  async function part(page, clip) {
    await page.mouse.move(1, page.viewportSize().height - 1);
    await page.waitForTimeout(250);
    const png = await page.screenshot({ clip });
    await page.context().close();
    return png;
  }

  /** Lays captioned pictures out in rows and saves them as one. */
  async function sheet(browser, name, rows, width = 1132) {
    const page = await newPage(browser, { width, height: 400 });
    const src = (png) => `data:image/png;base64,${png.toString('base64')}`;
    const row = (figures) =>
      `<div class="row" style="grid-template-columns:repeat(${figures.length}, minmax(0, 1fr))">${figures
        .map((f) => `<figure><figcaption>${f.caption}</figcaption><img src="${src(f.png)}"></figure>`)
        .join('')}</div>`;
    await page.setContent(`<style>
      body { margin: 0; padding: 16px; background: #eef1f6; font: 700 22px/1.3 Inter, system-ui, sans-serif; color: #0f172a; }
      .row { display: grid; gap: 16px; align-items: start; } .row + .row { margin-top: 16px; }
      figure { margin: 0; text-align: center; } figcaption { margin-bottom: 8px; }
      img { display: block; width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 10px; }
      </style>${rows.map(row).join('')}`);
    await page.screenshot({ path: save(name), fullPage: true });
    await page.context().close();
  }

  async function openDemo(browser, demo, viewport) {
    const page = await newPage(browser, viewport);
    await page.goto(`${web}/demo/${demo}/`);
    await page.waitForSelector('#sb-doc');
    await page.waitForTimeout(1500);
    return page;
  }

  /** The web app on a private browser folder that holds `files`, showing `file`. */
  async function openFolder(browser, files, viewport, file) {
    const page = await newPage(browser, viewport);
    await page.addInitScript(() => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('booking-specs', { create: true });
    });
    await page.goto(`${web}/`);
    const encoded = Object.entries(files).map(([name, data]) => [name, Buffer.from(data).toString('base64')]);
    await page.evaluate(async (list) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('booking-specs', { create: true });
      for (const [name, base64] of list) {
        const parts = name.split('/');
        let dir = root;
        for (const segment of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(segment, { create: true });
        const writable = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable();
        await writable.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
        await writable.close();
      }
    }, encoded);
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await page.waitForSelector('#app .sb-root');
    if (file) {
      await page.evaluate((name) => {
        location.hash = new URLSearchParams({ file: name }).toString();
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, file);
    }
    await page.waitForTimeout(2000);
    return page;
  }

  /** The mock IDE. `data` adds files and settings, and a tracker with comments, to its mock host. */
  async function openIde(browser, viewport, { data = null, chat = true, sidebar = true } = {}) {
    const page = await newPage(browser, viewport);
    if (data) {
      await page.addInitScript((value) => (window.__SHOT__ = value), data);
      await page.route('**/demoMain.ts*', async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const hook = `{
          const shotData = window.__SHOT__;
          for (const [p, content] of Object.entries(shotData.files ?? {})) files.set(p, { content, modifiedAt: '2026-12-20T09:00:00Z' });
          settings = { ...settings, ...shotData.settings };
          if (shotData.activePath) activePath = shotData.activePath;
          window.__shotOpen = (p) => switchFileListeners.forEach((cb) => cb(p, null));
          if (shotData.comments) {
            adapter.readMarkdownFiles = async (paths) => paths.map((p) => ({ path: p, text: files.get(p)?.content ?? '', modifiedAt: files.get(p)?.modifiedAt ?? '' }));
            adapter.capabilities.remoteComments = true;
            adapter.remoteComments = {
              checkStatus: async (platform) => ({ platform, installed: true, extensionInstalled: true, authenticated: true }),
              fetchComments: async (ticket) => ({ ok: true, ticket, comments: shotData.comments, fetchedAt: new Date().toISOString() }),
              runAction: async () => ({ ok: false }),
              postComment: async () => ({ ok: false }),
            };
          }
        }\n`;
        const marker = 'mountFileBrowserView(sidebarHost';
        if (!source.includes(marker)) throw new Error('demoMain.ts changed: no place for the shot data');
        await route.fulfill({ response, body: source.replace(marker, () => hook + marker) });
      });
    }
    await page.goto(`http://localhost:${IDE_PORT}/`);
    await page.waitForSelector('#sb-doc');
    await page.waitForTimeout(2200);
    const columns = ['44px', sidebar && '250px', 'minmax(0,1fr)', chat && '300px'].filter(Boolean).join(' ');
    await page.addStyleTag({
      content: `.ide-shell,.ide-body,.ide-editor{overflow:clip!important}.sb-root.sb-review-mode::after{display:none!important}
        .ide-body{grid-template-columns:${columns}!important}${sidebar ? '' : '.ide-sidebar{display:none!important}'}${chat ? '' : '.ide-chat{display:none!important}'}`,
    });
    await page.waitForTimeout(300);
    return page;
  }

  async function closeSidebar(page) {
    await page.click('#sb-drawer-btn');
    await page.waitForTimeout(800);
  }

  /** A web demo at its "All specs" board. */
  async function openBoard(browser, demo, viewport) {
    const page = await openDemo(browser, demo, viewport);
    await page.locator('.sb-tree-item[data-open-path=":specs/%3Aall"]').click();
    await page.waitForSelector('.sb-bp-card');
    return page;
  }

  const WEB = {
    // One large BMAD board with a label, above three small boards of other frameworks.
    async 'feature-board'(browser) {
      const page = await openBoard(browser, 'bmad', { width: 1100, height: 640 });
      await page.locator('.sb-fb-specs .sb-tree-item', { hasText: 'RoomFlow' }).first().click();
      await page.waitForSelector('[data-bp-col]');
      await closeSidebar(page);
      const panel = page.locator('#sb-right-panel-btn[aria-expanded="true"], #sb-right-panel-btn[aria-pressed="true"], #sb-right-panel-btn.active');
      if (await panel.count()) await panel.click();
      await page.locator('[data-bp-col="in-progress"] .sb-bp-card, [data-bp-col="progress"] .sb-bp-card').first().hover();
      await page.waitForTimeout(400);
      const clip = { x: 0, y: 44, width: 1100, height: 464 };
      await annotate(page, [{ selector: '.sb-bp-card:hover [data-bp-pin]', label: 'Pin to the top', at: [790, 420], size: 22, pad: 3 }], clip);
      await checkLabels(page, 'feature-board', clip);
      const rows = [[{ caption: 'BMAD Method', png: await page.screenshot({ clip }) }], []];
      await page.context().close();
      for (const [demo, caption] of [['ai-dlc', 'AWS AI-DLC'], ['spec-kit', 'Spec Kit'], ['kiro', 'Kiro']]) {
        const small = await openBoard(browser, demo, { width: 780, height: 640 });
        await closeSidebar(small);
        rows[1].push({ caption, png: await part(small, { x: 0, y: 44, width: 780, height: 480 }) });
      }
      await sheet(browser, 'feature-board', rows);
    },

    async 'feature-story-map'(browser) {
      const page = await openDemo(browser, 'bmad', { width: 1100, height: 700 });
      await closeSidebar(page);
      await page.locator('.sb-addr-home, [title^="Home"]').first().click();
      await page.waitForTimeout(1500);
      await finish(page, 'feature-story-map', [], 626);
    },

    // Word and PDF side by side, above the workbook.
    async 'feature-previews'(browser) {
      const files = await officeFiles();
      const take = async (file, width, height) => {
        const page = await openFolder(browser, files, { width, height }, file);
        await closeSidebar(page);
        await page.waitForTimeout(1000);
        return part(page, { x: 0, y: 44, width: width - 14, height: height - 44 });
      };
      await sheet(browser, 'feature-previews', [
        [
          { caption: 'Word', png: await take('refund-policy.docx', 600, 500) },
          { caption: 'PDF', png: await take('checkout-brief.pdf', 600, 500) },
        ],
        [{ caption: 'Excel', png: await take('plans.xlsx', 900, 300) }],
      ]);
    },

    // The swimlane flowchart and the data model of the BMAD demo story, each full screen.
    async 'feature-mermaid'(browser) {
      const story = '_bmad-output/initiative-roomflow/tickets/epic-booking-and-check-in/tickets/story-check-in.md';
      const full = async (index) => {
        const page = await openDemo(browser, 'bmad', { width: 1200, height: 900 });
        await page.evaluate((file) => {
          location.hash = new URLSearchParams({ file });
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, story);
        await page.waitForTimeout(4000);
        await page.locator('button[title="Full screen"]').nth(index).evaluate((button) => button.click());
        await page.waitForTimeout(3000);
        return page;
      };
      const flow = await full(0);
      await flow.mouse.click(638, 501); // The step "Still valid?".
      await flow.waitForTimeout(1500);
      // The diagram is in a frame, so the label points at an empty box over the clicked step.
      await flow.evaluate(() => {
        const spot = document.createElement('div');
        spot.id = 'readme-spot';
        spot.style.cssText = 'position:fixed;left:612px;top:485px;width:52px;height:32px;pointer-events:none';
        document.body.appendChild(spot);
      });
      const flowClip = { x: 6, y: 144, width: 1188, height: 652 };
      await annotate(flow, [{ selector: '#readme-spot', ring: false, label: 'Click a step to trace its paths', size: 22, at: [120, 580] }], flowClip);
      const flowPng = await flow.screenshot({ clip: flowClip });
      await flow.context().close();
      const data = await full(1);
      const dataPng = await part(data, { x: 140, y: 270, width: 920, height: 400 });
      await sheet(browser, 'feature-mermaid', [[{ caption: 'Swimlane flowchart', png: flowPng }], [{ caption: 'Data model', png: dataPng }]], 1220);
    },

    async 'feature-gherkin'(browser) {
      const take = async (table) => {
        const page = await openFolder(browser, { 'sign-in.md': SIGN_IN_FEATURE }, { width: 900, height: 640 }, 'sign-in.md');
        await closeSidebar(page);
        if (table) {
          await page.locator('.sb-gherkin-mode-btn').first().evaluate((button) => button.click());
          await page.waitForTimeout(800);
        }
        return part(page, { x: 0, y: 172, width: 900, height: table ? 236 : 398 });
      };
      await sheet(browser, 'feature-gherkin', [[{ caption: 'Steps in color', png: await take(false) }], [{ caption: 'Table', png: await take(true) }]], 932);
    },

    async 'feature-wireframe'(browser) {
      const take = async (ascii) => {
        const page = await openFolder(browser, { 'sign-in-screen.md': WIREFRAME }, { width: 560, height: 640 }, 'sign-in-screen.md');
        await closeSidebar(page);
        if (ascii) {
          await page.locator('.sb-wireframe-mode-btn').first().evaluate((button) => button.click());
          await page.waitForTimeout(800);
        }
        return part(page, { x: 0, y: 88, width: 560, height: 452 });
      };
      await sheet(browser, 'feature-wireframe', [[{ caption: 'The text in the file', png: await take(true) }, { caption: 'What you see', png: await take(false) }]]);
    },

    async 'feature-search'(browser) {
      const page = await openDemo(browser, 'bmad', { width: 1100, height: 700 });
      await closeSidebar(page);
      await page.keyboard.press('Control+l');
      await page.locator('.sb-colb-field input').fill('check in');
      await page.waitForTimeout(800);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        getSelection().removeAllRanges();
        document.activeElement?.blur();
      });
      await finish(page, 'feature-search');
    },

    // Two folders in one list, and the question before a move changes links.
    async 'feature-split'(browser) {
      const files = {
        'index.md': '# Booking specs\n\n- [Check in](drafts/check-in.md)\n- [Booking rules](ready/booking-rules.md)\n',
        'drafts/check-in.md': '# Check in\n\nSee the [booking rules](../ready/booking-rules.md).\n',
        'drafts/visitor-pass.md': '# Visitor pass\n\nA visitor gets a pass at the desk.\n',
        'ready/booking-rules.md': EDIT_SPEC,
        'ready/search-rooms.md': '# Search rooms\n\nSee [check in](../drafts/check-in.md).\n',
      };
      const page = await openFolder(browser, files, { width: 1000, height: 640 }, 'index.md');
      await page.locator('.sb-tree-item', { hasText: 'ready' }).first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Open in Split View' }).click();
      await page.waitForTimeout(1000);
      await page.locator('.sb-tree-item', { hasText: 'drafts' }).first().click();
      await page.waitForTimeout(600);
      await page.locator('.sb-tree-item[data-open-path="drafts/check-in.md"]').first()
        .dragTo(page.locator('.sb-tree-item[data-open-path="ready/booking-rules.md"]').last());
      await page.waitForTimeout(1500);
      await finish(page, 'feature-split');
    },

    async 'feature-edit'(browser) {
      const page = await openFolder(browser, { 'booking-rules.md': EDIT_SPEC }, { width: 1000, height: 700 }, 'booking-rules.md');
      await closeSidebar(page);
      await page.click('#sb-right-panel-btn');
      // One real edit that is not saved, so that the Save button shows.
      await page.locator('#sb-doc tbody td').filter({ hasText: '4 hours' }).first().dblclick();
      await page.waitForTimeout(600);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('3 hours');
      await page.mouse.click(700, 600); // A click outside ends the edit. Enter would add a line in the cell.
      await page.waitForTimeout(800);
      await page.locator('#sb-doc thead th').nth(1).hover();
      await page.waitForTimeout(400);
      await page.locator('.sb-col-handle-btn.visible').first().click();
      await page.waitForTimeout(600);
      await finish(page, 'feature-edit', [{ selector: '#sb-save-btn', label: 'Saves only the lines you edit', maxWidth: 220, at: [700, 130] }]);
    },
  };

  const IDE = {
    // The mock IDE without its file sidebar: the spec, the folder columns and the AI chat.
    async 'feature-folder-columns'(browser) {
      const page = await openIde(browser, { width: 1180, height: 640 }, { sidebar: false });
      await page.click('#sb-right-panel-btn');
      await page.waitForTimeout(500);
      await page.locator('.sb-crumb-file').click();
      await page.locator('.sb-colb-row', { hasText: 'sign-up-and-login.md' }).click();
      await page.waitForTimeout(1200);
      await page.mouse.move(1, 639);
      await finish(page, 'feature-folder-columns', [
        { selector: '.sb-addr-crumbs .sb-crumb-row', label: 'Click the path to browse', pad: 3, at: [472, 30] },
        // A benefit, not a control: inside its target and without a ring, so no line is drawn.
        { selector: '.sb-colb-panel', ring: false, label: 'No sidebar: more room for spec and AI chat', maxWidth: 260, at: [600, 270] },
      ]);
    },

    async 'feature-cite'(browser) {
      const page = await openIde(browser, { width: 1180, height: 840 }, { sidebar: false });
      await page.click('#sb-right-panel-btn');
      await page.click('#sb-review-btn');
      const note = async (text) => {
        await page.locator('.sb-review-textarea').first().fill(text);
        await page.locator('.sb-review-composer .primary').first().click();
        await page.waitForTimeout(500);
      };
      const item = page.locator('#sb-doc li', { hasText: 'US-02' }).locator('strong');
      await item.scrollIntoViewIfNeeded();
      const box = await item.boundingBox();
      await page.mouse.move(box.x + 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      await note('Should Apple login be in release 1.0 too?');
      await page.locator('#sb-doc tbody tr', { hasText: 'BR-01' }).first().click();
      await note('Is 5 tries too strict? Support worries about lockouts.');
      await page.evaluate(() => {
        window.__DEMO__.pasteClipboardToChat();
        document.getElementById('chat-send-btn').click();
        document.querySelectorAll('#chat-messages pre').forEach((pre) => (Object.assign(pre.style, { whiteSpace: 'pre-wrap', maxHeight: 'none' })));
      });
      await page.locator('#sb-doc h2', { hasText: '2. User Stories' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(600);
      await finish(page, 'feature-cite', [{ selector: '.ide-chat', ring: false, label: 'One paste: file, lines and notes', maxWidth: 260, at: [900, 545] }]);
    },

    // The same spec twice, once with a Jira ticket and once with an Azure DevOps work item.
    async 'feature-tickets'(browser) {
      const figures = [];
      for (const { platform, name, url, comments } of TRACKERS) {
        const data = {
          // An OpenSpec layout: ticket comments show only for a file that is part of a spec.
          files: { 'openspec/project.md': '# RoomFlow\n', 'openspec/changes/add-check-in/proposal.md': TICKET_SPEC(platform, url) },
          activePath: 'openspec/project.md',
          settings: { rightPanelCollapsed: false, rightPanelTab: 'comments', remoteComments: { platform }, rightPanelWidth: 320 },
          comments: comments.map(([id, author, createdAt, bodyText, parentId]) => ({ id, parentId, author, createdAt, bodyText, bodyHtml: `<p>${bodyText}</p>` })),
        };
        const page = await openIde(browser, { width: 660, height: 660 }, { data, chat: false, sidebar: false });
        // The spec opens after the list of specs is ready, or the comments do not load.
        await page.waitForTimeout(2500);
        await page.evaluate(() => window.__shotOpen('openspec/changes/add-check-in/proposal.md'));
        await page.waitForTimeout(800);
        await page.click('#sb-right-panel-btn');
        await page.waitForTimeout(1500);
        await page.locator('#sb-rp-remote-comments button', { hasText: name }).first().evaluate((button) => button.click());
        await page.waitForTimeout(2000);
        figures.push({ caption: name, png: await part(page, { x: 44, y: 70, width: 616, height: 380 }) });
      }
      await sheet(browser, 'feature-tickets', [figures]);
    },

    async 'feature-bookmarks'(browser) {
      // A taller Bookmarks section, so that the groups and all bookmarks show.
      const data = { settings: { bookmarksHeight: 340 } };
      const page = await openIde(browser, { width: 1180, height: 700 }, { data, chat: false });
      await page.click('#sb-right-panel-btn');
      const row = page.locator('#spec-sidebar-host').getByText('Password requirements').last();
      await row.click();
      await page.waitForTimeout(2500);
      await row.hover();
      await finish(page, 'feature-bookmarks', [{ selector: '#spec-sidebar-host .sb-bm-row[data-bookmark-id="bm-2"]', pad: 1, label: 'Opens at the exact section', maxWidth: 200, at: [62, 596] }]);
    },

    async 'feature-history'(browser) {
      const page = await openIde(browser, { width: 1180, height: 640 }, { chat: false, sidebar: false });
      await page.locator('#sb-right-panel').getByText('Keep customers logged in for 30 days').first().click();
      await page.waitForTimeout(1500);
      await page.locator('#sb-doc h2', { hasText: '3. Business Rules' }).evaluate((el) => el.scrollIntoView({ block: 'start' })); // The change of this version is in this table.
      await page.waitForTimeout(500);
      await finish(page, 'feature-history');
    },

    async 'feature-references'(browser) {
      const page = await openIde(browser, { width: 1180, height: 640 }, { chat: false });
      await page.locator('#spec-sidebar-host .sb-tree-item[data-open-path="specs/password-rules.md"]').first().click();
      await page.waitForTimeout(1200);
      await page.locator('#sb-rp-tab-references').click();
      await page.waitForTimeout(1500);
      await finish(page, 'feature-references');
    },
  };

  return { web: WEB, ide: IDE };
}
