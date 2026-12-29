// What the two videos of record-videos.mjs show. A scene ends with `expect`, so that a missed step stops the run.
import { READ_MS } from './video-stage.mjs';

const ACTIVITY = '.act-icon[title="Ultimate Spec Explorer"]';
const HOME_LINK = 'khanhchungoc.github.io/ultimate-spec-workspace';
const END_CARD = {
  kicker: 'ULTIMATE SPEC EXPLORER',
  title: 'Install from the marketplace in',
  names: 'VS Code · Cursor · Kiro · Antigravity',
  lines: ['Search "Ultimate Spec Explorer"', `Or try it in your browser: ${HOME_LINK}`],
};
// What the product demo does not show, listed on one card before the end.
const MORE = {
  title: 'And more',
  items: [
    'Word, Excel and PDF previews',
    'Jira and Azure DevOps comments',
    'Two folders side by side',
    'Move files, links stay correct',
    'Edit like a document',
    'Version history',
    'Referenced specs',
    'AI change review (Beta)',
    'Comments in the file',
    'Commit & Push',
  ],
};

const title = (s, text) => s.page.locator('#sb-doc h1', { hasText: text });
const columnRow = (s, name) => s.page.locator('.sb-colb .sb-tree-item-label').getByText(name, { exact: true });

/** Folder by folder from the path at the top. */
async function browseTo(s, names) {
  await s.say('Click the path to browse folders', '.sb-crumb-root', { side: 'above' });
  await s.click('.sb-crumb-root', 250);
  await s.zoom('.sb-colb-panel', '.sb-addr-bar');
  for (const [i, name] of names.entries()) {
    await s.click(columnRow(s, name), 200);
    if (i === 1) s.hush();
  }
  await closeColumns(s);
}

/** The menu stays open over the file that it opened. Escape shows the file. */
async function closeColumns(s) {
  if (!(await s.page.locator('.sb-colb-drop').isVisible())) return;
  await s.still(350);
  await s.page.keyboard.press('Escape');
  await s.page.locator('.sb-colb-drop').waitFor({ state: 'hidden', timeout: 4000 });
}

async function bookmark(s, caption) {
  // The button shows while the pointer is on the address bar.
  await s.hover('.sb-addr-field', 100);
  if (caption) await s.say(caption, '.sb-addr-bookmark', { side: 'below' });
  await s.click('.sb-addr-bookmark', 250);
  await s.expect('.sb-addr-bookmark.is-bookmarked');
}

async function closeSidebar(s) {
  await s.say('No sidebar: more room for spec and AI chat', ACTIVITY, { side: 'right' });
  await s.click(ACTIVITY, 50);
  await s.sidebar(false);
  // Long enough to read the bubble and see the wider page.
  await s.still(1300);
  s.hush();
}

/** Selects the text of an element with the mouse. */
async function selectText(s, locator) {
  const r = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const b = range.getClientRects()[0];
    return { x: b.left + 1, x2: b.right - 1, y: b.top + b.height / 2 };
  });
  await s.dragFrom(r, { x: r.x2, y: r.y }, 500);
}

async function note(s, text) {
  await s.expect('.sb-review-textarea');
  await s.type(text);
  const typed = await s.page.locator('.sb-review-textarea').inputValue();
  if (typed !== text) throw new Error(`Note reads "${typed}"`);
  await s.still(200);
  await s.click('.sb-review-composer .primary', 300);
}

/** The rectangle of the text itself, which can be much narrower than its element. */
const textBox = (locator) =>
  locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });

const PRODUCT = [
  async function storyMap(s) {
    const tiles = s.page.locator('.sb-home-map-row').first().locator('.sb-home-sheet');
    await s.zoom('.sb-home-map', '.sb-home-header h1');
    await s.say('One tile for each story', tiles.last(), { side: 'right' });
    await s.hover(tiles.nth(1), 450);
    await s.hover(tiles.nth(2), 450);
    await s.expect('.sb-home-map');
    await s.still(READ_MS - 500);
  },
  async function boardAndList(s) {
    const epic = s.page.locator('.sb-home-map-name', { hasText: 'Booking and Check-in' });
    await s.say('Click an epic for its board', epic, { side: 'above' });
    await s.click(epic, 200);
    s.hush();
    await s.expect('.sb-bp-cover');
    await s.still(300);
    s.poster();
    await s.zoom('.sb-bp-head', '[data-bp-tab="board"]', s.page.locator('.sb-bp-cover', { hasText: 'Cancel or change' }));
    const name = s.page.locator('.sb-bp-head').getByText('Booking and Check-in', { exact: true });
    await s.say('Also works with AWS AI-DLC, Spec Kit, Kiro and more', name, { side: 'right' });
    await s.still(1500);
    await s.click('[data-bp-tab="list"]', 300);
    await s.still(READ_MS);
    s.hush();
    await s.expect('[data-bp-tab="list"]');
  },
  async function folderColumns(s) {
    await s.click(s.page.locator('.sb-bp-page, #sb-doc').getByText('Check in to a booking', { exact: true }).first(), 350);
    await s.zoom();
    await s.click(s.page.getByRole('button', { name: 'Open', exact: true }), 300);
    await s.expect(title(s, 'Check in to a booking'));
    await closeSidebar(s);
    await browseTo(s, ['_bmad-output', 'initiative-roomflow', 'prd-roomflow', 'prd-roomflow.md']);
    await s.zoom();
    await s.expect(title(s, 'Product Requirements'));
    await s.still();
  },
  async function search(s) {
    await s.say('Search all your specs', '.sb-addr-field .sb-addr-icon', { side: 'above' });
    await s.click('.sb-addr-field .sb-addr-icon', 200);
    await s.zoom('.sb-addr-bar', '.sb-colb-panel');
    await s.type('check in');
    await s.still(350);
    s.hush();
    await s.page.keyboard.press('Enter');
    await s.expect('.sb-sp-hit-row');
    await s.zoom();
    await s.still(600);
    const hit = s.page.locator('.sb-sp-hit-row', { hasText: 'E01-REQ-03' });
    const found = hit.locator('mark').last();
    await s.say('Jump to the exact line', await textBox(found.locator('xpath=..')), { side: 'right' });
    await s.click(found, 300);
    s.hush();
    await s.expect(title(s, 'Check in to a booking'));
    await s.still();
  },
  async function bookmarks(s) {
    await s.zoom('.sb-addr-bar');
    await bookmark(s, 'Bookmark specs you use often');
    await s.still();
    s.hush();
    await s.click('.sb-crumb-root', 200);
    await s.zoom('.sb-colb-panel', '.sb-addr-bar');
    await s.click(s.page.locator('.sb-addr-recent-chip', { hasText: 'Architecture' }), 250);
    await closeColumns(s);
    await s.zoom();
    await s.expect(title(s, 'Architecture Spine'));
    await s.still(400);
  },
  async function citeToAi(s) {
    await s.say('Cite lines to your AI', '#sb-review-btn', { side: 'below' });
    await s.click('#sb-review-btn', 500);
    const sentence = s.page.locator('#sb-doc p', { hasText: 'RoomFlow has a web app' }).first();
    await s.zoom(sentence, '#sb-doc h2', '.sb-addr-bar');
    await s.say('Select text, add a note', await textBox(sentence), { side: 'right' });
    await selectText(s, sentence);
    await note(s, 'Add a mobile app?');
    s.hush();
    await s.zoom();
    await s.heading('Core Architectural Decisions');
    const row = s.page.locator('#sb-doc tbody tr', { hasText: 'No-show' });
    await s.zoom(s.page.locator('#sb-doc table', { hasText: 'No-show' }), s.page.locator('#sb-doc h2', { hasText: 'Core Architectural' }));
    await s.click(row, 300);
    await note(s, 'Run it every 30 seconds?');
    await s.zoom();
    await s.say('Paste: file, lines and notes', '#chat-input', { side: 'above' });
    await s.click('#chat-input', 150);
    await s.page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
    await s.zoom('.ide-chat .chat-composer', '.ide-chat .chat-msg');
    await s.still(600);
    await s.click('#chat-send-btn', 400);
    s.hush();
    await s.page.evaluate(() => {
      window.__DEMO__.appendAgentReply('Done. The release job now runs every 30 seconds. I added the mobile app as an open question.', 'Edited arch-spine-roomflow.md');
      const box = document.querySelector('#chat-messages');
      box.scrollTop = box.scrollHeight;
    });
    await s.expect('.chat-msg.assistant');
    await s.still(READ_MS);
    await s.zoom();
    await s.click('#sb-review-btn', 100);
  },
  async function givenWhenThen(s) {
    await s.click('#sb-nav-back', 300);
    await s.expect(title(s, 'Check in to a booking'));
    await s.heading('Acceptance Criteria');
    const block = s.page.locator('#sb-doc .sb-block', { has: s.page.locator('.sb-gherkin-mode-btn') }).first();
    await s.zoom('.sb-gherkin-mode-btn', block.locator('.gh-line').first(), block.locator('.gh-line').nth(8));
    await s.say('Read steps in color or table', '.sb-gherkin-mode-btn', { side: 'left' });
    await s.still(1100);
    await s.click('.sb-gherkin-mode-btn', 300);
    s.hush();
    await s.expect('#sb-doc a[href^="#gh-table:"]');
    await s.zoom(s.page.locator('#sb-doc table', { has: s.page.locator('a[href^="#gh-table:"]') }));
    await s.still(READ_MS);
    await s.click('#sb-doc a[href^="#gh-table:"]', 300);
    await s.expect('.sb-table-spotlight-dialog');
    await s.zoom('.sb-table-spotlight-body table', '.sb-table-spotlight-close');
    await s.still();
    await s.zoom();
    await s.click('.sb-table-spotlight-close', 200);
  },
  async function mermaid(s) {
    await s.heading('Check-in Flow');
    const card = s.page.locator('#sb-doc .sb-diagram-card').first();
    const chart = card.frameLocator('iframe.sb-diagram-ultimate-iframe');
    const lane = chart.getByText('Email sender', { exact: true });
    await s.expect(lane);
    await s.zoom(card);
    // The pointer on the chart also brings up its full screen button.
    await s.hover(card, 0);
    await s.say('Flowcharts with swimlanes', lane, { side: 'right' });
    await s.still(1000);
    s.hush();
    // The whole window first, so the camera does not move over the full screen view.
    await s.zoom();
    await s.click(card.locator('.sb-diagram-fullscreen-btn'), 100);
    await s.expect(s.page.getByText('Exit Fullscreen'));
    await s.still(600);
    const step = chart.getByText('Within 10 min?', { exact: true });
    await s.say('Click a step to trace its paths', step, { side: 'below' });
    await s.click(step, 300);
    await s.still(1600);
    s.hush();
    const edit = s.page.locator('.sb-diagram-fullscreen .sb-diagram-edit-btn');
    await s.say('Or edit it right here', edit, { side: 'below' });
    await s.click(edit, 300);
    s.hush();
    const done = chart.getByRole('button', { name: 'Done' });
    await s.expect(done);
    await s.still(1400);
    // Done also leaves full screen.
    await s.click(done, 500);
    await s.expect(card.locator('.sb-diagram-fullscreen-btn'));
  },
  async function dataModel(s) {
    const erd = s.page.locator('#sb-doc .sb-diagram-card').nth(1);
    await erd.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'end' }));
    await s.wait(500);
    await s.zoom(erd);
    await s.say('Data models too', s.page.locator('#sb-doc h2', { hasText: 'Data Model' }), { side: 'right' });
    await s.still(1800);
    s.hush();
  },
  async function wireframe(s) {
    await s.zoom();
    await s.heading('Check-in Screen');
    const doc = s.page.locator('#sb-doc');
    const ascii = doc.getByRole('button', { name: 'ASCII' });
    await s.zoom(s.page.locator('#sb-doc h2', { hasText: 'Check-in Screen' }), ascii, '#sb-doc h2:has-text("Verification")');
    await s.say('Text wireframes show as sketches', doc.locator('svg[aria-label="ASCII wireframe preview"]'), { side: 'right' });
    await s.still(1000);
    await s.click(ascii, 200);
    s.hush();
    await s.still(READ_MS);
    await s.click(doc.getByRole('button', { name: 'Preview' }), 300);
    await s.expect(ascii);
    await s.still(400);
  },
];

const START = [
  async function twoWaysToOpen(s) {
    await s.say('Open it from the left bar', ACTIVITY, { side: 'right' });
    await s.ring(ACTIVITY);
    await s.click(ACTIVITY, 100);
    await s.sidebar(true);
    await s.ring();
    await s.expect('#spec-sidebar-host .sb-tree-item');
    await s.still(1100);
    await s.zoom('.ide-status-spec', '.ide-activity');
    await s.say('Or from the bottom bar', '.ide-status-spec', { side: 'right' });
    await s.ring('.ide-status-spec');
    await s.still(400);
    await s.click('.ide-status-spec', 100);
    s.hush();
    await s.plainEditor(false);
    await s.ring();
    await s.zoom();
    await s.expect('.sb-home-map');
    await s.still(READ_MS);
    s.poster();
  },
  async function pickSpec(s) {
    await s.zoom('.sb-home-map', '.sb-home-header h1');
    await s.click(s.page.locator('.sb-home-map-row').first().locator('.sb-home-sheet').nth(1), 200);
    await s.zoom();
    await s.expect(title(s, 'Book a room'));
    await s.still();
  },
  async function folderColumns(s) {
    await closeSidebar(s);
    await browseTo(s, ['_bmad-output', 'initiative-roomflow', 'prd-roomflow', 'prd-roomflow.md']);
    await s.zoom();
    await s.expect(title(s, 'Product Requirements'));
    await s.still();
  },
  async function editAndSave(s) {
    const para = s.page.locator('#sb-doc p', { hasText: 'RoomFlow lets' }).first();
    await s.zoom(para, '#sb-doc h1', '.sb-addr-bar');
    const word = await para.evaluate((el) => {
      const range = document.createRange();
      const at = el.firstChild.textContent.indexOf('employees');
      range.setStart(el.firstChild, at);
      range.setEnd(el.firstChild, at + 'employees'.length);
      const b = range.getBoundingClientRect();
      return { x: b.left + 2, x2: b.right - 1, y: b.top + b.height / 2 };
    });
    // After the end of the line, where it covers no text.
    await s.say('Click the text to edit it', await textBox(para), { side: 'right' });
    await s.dragFrom(word, { x: word.x2, y: word.y }, 400);
    await s.still(300);
    await s.type('staff');
    await s.expect(s.page.locator('#sb-doc', { hasText: 'RoomFlow lets staff search' }));
    await s.still();
    s.hush();
    await s.zoom('#sb-save-btn', '.sb-addr-bar');
    await s.say('Only changed lines are saved', '#sb-save-btn', { side: 'below' });
    await s.click('#sb-save-btn', 300);
    await s.page.waitForFunction(() => document.getElementById('status-sync').textContent.startsWith('Saved'));
    await s.still();
    s.hush();
  },
  async function bookmarkIt(s) {
    await s.zoom('.sb-addr-bar');
    await bookmark(s);
    await s.still(READ_MS);
    await s.zoom();
  },
];

/** Runs the scenes in order, each noted by its name. */
const play = (scenes) => async (s) => {
  await s.still(200);
  for (const scene of scenes) {
    s.scene(scene.name);
    await scene(s);
  }
};

export const VIDEOS = {
  product: {
    file: 'product-demo.mp4',
    title: { kicker: 'PRODUCT DEMO', title: 'Ultimate Spec Explorer', lines: ['Read, search and review your specs'] },
    endCard: END_CARD,
    more: MORE,
    poster: { file: 'product-demo-poster.png', title: 'Watch the product demo' },
    play: play(PRODUCT),
  },
  start: {
    file: 'getting-started.mp4',
    title: { kicker: 'GETTING STARTED', title: 'Ultimate Spec Explorer', lines: ['Open, read and edit your first spec'] },
    endCard: END_CARD,
    poster: { file: 'getting-started-poster.png', title: 'Watch: getting started' },
    async setup(s) {
      await s.sidebar(false);
      await s.plainEditor(null);
    },
    play: play(START),
  },
};
