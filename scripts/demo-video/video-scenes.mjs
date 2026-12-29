// What the two videos of record-videos.mjs show. A scene ends with `expect`, so that a missed step stops the run.
import { READ_MS } from './video-stage.mjs';

const ACTIVITY = '.act-icon[title="Ultimate Spec Explorer"]';
const HOME_LINK = 'khanhchungoc.github.io/ultimate-spec-workspace';
const END_CARD = {
  kicker: 'ULTIMATE SPEC EXPLORER',
  title: 'Start with your own specs',
  lines: ['VS Code: search "Ultimate Spec Explorer" in Extensions, then Install', `Or try it in your browser: ${HOME_LINK}`],
};

const title = (s, text) => s.page.locator('#sb-doc h1', { hasText: text });
const columnRow = (s, name) => s.page.locator('.sb-colb .sb-tree-item-label').getByText(name, { exact: true });

/** Folder by folder from the path at the top. */
async function browseTo(s, names) {
  await s.click('.sb-crumb-root', 500);
  await s.zoom('.sb-colb-panel', '.sb-addr-bar');
  for (const name of names) await s.click(columnRow(s, name), 350);
  await closeColumns(s);
}

/** The menu stays open over the file that it opened. Escape shows the file. */
async function closeColumns(s) {
  if (!(await s.page.locator('.sb-colb-drop').isVisible())) return;
  await s.still(500);
  await s.page.keyboard.press('Escape');
  await s.page.locator('.sb-colb-drop').waitFor({ state: 'hidden', timeout: 4000 });
}

async function bookmark(s) {
  await s.zoom('.sb-addr-bar');
  await s.hover('.sb-addr-field', 200);
  await s.click('.sb-addr-bookmark', 500);
  await s.expect('.sb-addr-bookmark.is-bookmarked');
}

async function closeSidebar(s) {
  await s.click(ACTIVITY, 100);
  await s.sidebar(false);
  // Long enough to read the caption twice.
  await s.still(1800);
}

/** Selects the text of an element with the mouse. */
async function selectText(s, locator) {
  const r = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const b = range.getClientRects()[0];
    return { x: b.left + 1, x2: b.right - 1, y: b.top + b.height / 2 };
  });
  await s.dragFrom(r, { x: r.x2, y: r.y });
}

async function note(s, text) {
  await s.expect('.sb-review-textarea');
  await s.type(text);
  await s.still(300);
  await s.click('.sb-review-composer .primary', 500);
}

const PRODUCT = [
  async function storyMap(s) {
    await s.say('Story map: one row for each epic, one tile for each story');
    await s.zoom('.sb-home-map', '.sb-home-header h1');
    await s.hover(s.page.locator('.sb-home-map-row').first().locator('.sb-home-sheet').nth(1), 600);
    await s.hover(s.page.locator('.sb-home-map-row').first().locator('.sb-home-sheet').nth(2), 600);
    await s.expect('.sb-home-map');
    await s.still(READ_MS);
  },
  async function boardAndList(s) {
    await s.zoom();
    await s.say('Click an epic to open its board (here: a BMAD project)');
    await s.click(s.page.locator('.sb-home-map-name', { hasText: 'Booking and Check-in' }), 600);
    await s.expect('.sb-bp-cover');
    await s.zoom('.sb-bp-head', '[data-bp-tab="board"]', s.page.locator('.sb-bp-cover', { hasText: 'Cancel or change' }));
    await s.still();
    await s.say('Or read the same stories as a list');
    await s.click('[data-bp-tab="list"]', 500);
    await s.still();
    await s.say('Also works with AWS AI-DLC, Spec Kit, OpenSpec, Kiro and more');
    await s.still(2600);
    await s.expect('[data-bp-tab="list"]');
  },
  async function folderColumns(s) {
    await s.zoom();
    await s.click(s.page.locator('#sb-doc').getByText('Check in to a booking', { exact: true }), 700);
    await s.click(s.page.getByRole('button', { name: 'Open', exact: true }), 600);
    await s.expect(title(s, 'Check in to a booking'));
    await s.say('Close the sidebar: more room for your spec and AI chat');
    await closeSidebar(s);
    await s.say('Browse folders from the path at the top');
    await browseTo(s, ['_bmad-output', 'initiative-roomflow', 'prd-roomflow', 'prd-roomflow.md']);
    await s.zoom();
    await s.expect(title(s, 'Product Requirements'));
    await s.still();
  },
  async function search(s) {
    await s.say('Full search: type a word, then press Enter');
    await s.click('.sb-addr-field .sb-addr-icon', 350);
    await s.zoom('.sb-addr-bar', '.sb-colb-panel');
    await s.type('check in');
    await s.still(600);
    await s.page.keyboard.press('Enter');
    await s.expect('.sb-sp-hit-row');
    await s.zoom();
    await s.still(READ_MS);
    await s.say('Click a match to open the spec at that line');
    await s.click(s.page.locator('.sb-sp-hit-row', { hasText: 'E01-REQ-03' }), 600);
    await s.expect(title(s, 'Check in to a booking'));
    await s.still();
  },
  async function bookmarks(s) {
    await s.say('Bookmark the specs you use often');
    await bookmark(s);
    await s.zoom();
    await s.say('Open a bookmark from the path at the top');
    await s.click('.sb-crumb-root', 400);
    await s.zoom('.sb-colb-panel', '.sb-addr-bar');
    await s.click(s.page.locator('.sb-addr-recent-chip', { hasText: 'Architecture' }), 500);
    await closeColumns(s);
    await s.zoom();
    await s.expect(title(s, 'Architecture Spine'));
    await s.still();
  },
  async function citeToAi(s) {
    await s.say('Turn on Cite to AI');
    await s.click('#sb-review-btn', 500);
    await s.say('Select a sentence and add a note');
    const sentence = s.page.locator('#sb-doc p', { hasText: 'RoomFlow has a web app' }).first();
    await s.zoom(sentence, '#sb-doc h2', '.sb-addr-bar');
    await selectText(s, sentence);
    await note(s, 'Add a mobile app?');
    await s.say('Or click a table row and add a note');
    await s.zoom();
    await s.heading('Core Architectural Decisions');
    const row = s.page.locator('#sb-doc tbody tr', { hasText: 'No-show' });
    await s.zoom(s.page.locator('#sb-doc table', { hasText: 'No-show' }), s.page.locator('#sb-doc h2', { hasText: 'Core Architectural' }));
    await s.click(row, 500);
    await note(s, 'Run it every 30 seconds?');
    await s.zoom();
    await s.say('Paste into your AI chat: file, lines and notes');
    await s.click('#chat-input', 200);
    await s.page.evaluate(() => window.__DEMO__.pasteClipboardToChat());
    await s.zoom('.ide-chat .chat-composer', '.ide-chat .chat-msg');
    await s.still(900);
    await s.click('#chat-send-btn', 800);
    await s.page.evaluate(() => {
      window.__DEMO__.appendAgentReply('Done. The release job now runs every 30 seconds. I added the mobile app as an open question.', 'Edited arch-spine-roomflow.md');
      const box = document.querySelector('#chat-messages');
      box.scrollTop = box.scrollHeight;
    });
    await s.expect('.chat-msg.assistant');
    await s.still(READ_MS);
    await s.zoom();
    await s.click('#sb-review-btn', 300);
  },
  async function givenWhenThen(s) {
    await s.click('#sb-nav-back', 500);
    await s.expect(title(s, 'Check in to a booking'));
    await s.say('Given, When and Then steps show in color');
    await s.heading('Acceptance Criteria');
    const block = s.page.locator('#sb-doc .sb-block', { has: s.page.locator('.sb-gherkin-mode-btn') }).first();
    await s.zoom('.sb-gherkin-mode-btn', block.locator('.gh-line').first(), block.locator('.gh-line').nth(8));
    await s.still();
    await s.say('Switch to table mode');
    await s.hover('.sb-gherkin-mode-btn', 200);
    await s.click('.sb-gherkin-mode-btn', 600);
    await s.expect('#sb-doc a[href^="#gh-table:"]');
    await s.zoom(s.page.locator('#sb-doc table', { has: s.page.locator('a[href^="#gh-table:"]') }));
    await s.still(READ_MS);
    await s.say('Open the Examples table');
    await s.click('#sb-doc a[href^="#gh-table:"]', 500);
    await s.expect('.sb-table-spotlight-dialog');
    await s.zoom('.sb-table-spotlight-body table', '.sb-table-spotlight-close');
    await s.still(READ_MS);
    await s.zoom();
    await s.click('.sb-table-spotlight-close', 400);
  },
  async function mermaid(s) {
    await s.say('Mermaid: flowcharts with swimlanes');
    await s.heading('Check-in Flow');
    const card = s.page.locator('#sb-doc .sb-diagram-card').first();
    await s.zoom(card);
    await s.still();
    await s.say('Open it full screen, then zoom and drag');
    const full = card.locator('.sb-diagram-fullscreen-btn');
    // The button is at the foot of the diagram.
    await s.zoom();
    await full.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await s.wait(500);
    await s.click(full, 500);
    await s.expect(s.page.getByText('Exit Fullscreen'));
    await s.still(500);
    // Three steps make the text of a step readable.
    const zoomIn = s.page.locator('.sb-diagram-fullscreen .sb-diagram-zoom-in-btn');
    for (let i = 0; i < 3; i++) await s.click(zoomIn, 150);
    await s.still(600);
    // Along the flow in two drags. The first also lifts the last lane into view.
    await s.dragFrom({ x: 1100, y: 440 }, { x: 750, y: 402 }, 1200);
    await s.still();
    await s.dragFrom({ x: 1100, y: 420 }, { x: 750, y: 420 }, 1200);
    await s.still();
    // Without this the diagram stays dragged to one side in the page.
    await s.click(s.page.locator('.sb-diagram-fullscreen .sb-diagram-zoom-reset-btn'), 300);
    await s.click(s.page.getByText('Exit Fullscreen'), 500);
  },
  async function dataModel(s) {
    await s.say('Data models too');
    const erd = s.page.locator('#sb-doc .sb-diagram-card').nth(1);
    await erd.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'end' }));
    await s.wait(800);
    await s.zoom(erd);
    await s.still(2600);
    await s.zoom();
  },
  async function wireframe(s) {
    await s.say('A screen typed as text shows as a sketch');
    await s.heading('Check-in Screen', 'start');
    const doc = s.page.locator('#sb-doc');
    const block = s.page.locator('#sb-doc .sb-block', { has: s.page.getByRole('button', { name: 'ASCII' }) }).last();
    await s.zoom(
      s.page.locator('#sb-doc h2', { hasText: 'Check-in Screen' }),
      doc.getByRole('button', { name: 'ASCII' }),
      '#sb-doc h2:has-text("Verification")'
    );
    await s.still();
    await s.say('Switch between the sketch and its text');
    await s.hover(block, 150);
    await s.click(doc.getByRole('button', { name: 'ASCII' }), 500);
    await s.still(READ_MS);
    await s.click(doc.getByRole('button', { name: 'Preview' }), 500);
    await s.expect(doc.getByRole('button', { name: 'ASCII' }));
    await s.still();
    await s.zoom();
  },
];

const START = [
  async function twoWaysToOpen(s) {
    await s.say('Open it from the icon in the left bar');
    await s.ring(ACTIVITY);
    await s.still(400);
    await s.click(ACTIVITY, 100);
    await s.sidebar(true);
    await s.ring();
    await s.expect('#spec-sidebar-host .sb-tree-item');
    await s.still();
    await s.say('Or from "Spec Browser" in the bottom bar');
    await s.zoom('.ide-status-spec', '.ide-activity');
    await s.ring('.ide-status-spec');
    await s.still(400);
    await s.click('.ide-status-spec', 100);
    await s.plainEditor(false);
    await s.ring();
    await s.zoom();
    await s.expect('.sb-home-map');
    await s.still(READ_MS);
  },
  async function pickSpec(s) {
    await s.say('Home: pick a story from the story map');
    await s.zoom('.sb-home-map', '.sb-home-header h1');
    await s.click(s.page.locator('.sb-home-map-row').first().locator('.sb-home-sheet').nth(1), 300);
    await s.zoom();
    await s.expect(title(s, 'Book a room'));
    await s.still();
  },
  async function folderColumns(s) {
    await s.say('Close the sidebar: more room for your spec and AI chat');
    await closeSidebar(s);
    await s.say('Go to another spec from the path at the top');
    await browseTo(s, ['_bmad-output', 'initiative-roomflow', 'prd-roomflow', 'prd-roomflow.md']);
    await s.zoom();
    await s.expect(title(s, 'Product Requirements'));
    await s.still();
  },
  async function editAndSave(s) {
    await s.say('Click in the text and change a word');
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
    await s.dragFrom(word, { x: word.x2, y: word.y });
    await s.still(500);
    await s.type('staff');
    await s.still(700);
    await s.zoom();
    await s.say('Save: only the lines you changed go to the file');
    await s.zoom('#sb-save-btn', '.sb-addr-bar');
    await s.click('#sb-save-btn', 600);
    await s.page.waitForFunction(() => document.getElementById('status-sync').textContent.startsWith('Saved'));
    await s.zoom();
    await s.still();
  },
  async function bookmarkIt(s) {
    await s.say('Bookmark the spec to find it again');
    await bookmark(s);
    await s.still(READ_MS);
    await s.zoom();
  },
];

/** Runs the scenes in order, each noted by its name. */
const play = (scenes) => async (s) => {
  await s.still(300);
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
    play: play(PRODUCT),
  },
  start: {
    file: 'getting-started.mp4',
    title: { kicker: 'GETTING STARTED', title: 'Ultimate Spec Explorer', lines: ['Open, read and edit your first spec'] },
    endCard: END_CARD,
    async setup(s) {
      await s.sidebar(false);
      await s.plainEditor(null);
    },
    play: play(START),
  },
};
