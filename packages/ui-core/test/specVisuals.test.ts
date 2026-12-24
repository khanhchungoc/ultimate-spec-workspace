import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpecVisuals, visualsMarkdown } from '../src/markdown/specVisuals.ts';

const SCREEN = ['```', '+----------------------+', '| Book a room          |', '| [ Date ]  [ Time ]   |', '| ( ) Small ( ) Large  |', '| [ Save ]  [ Cancel ] |', '+----------------------+', '```'].join('\n');
const find = (md: string) => findSpecVisuals(md, 'epics/rooms/us-1.md');

test('drawings in the text take the name of the heading above', () => {
  const found = find(`---\nid: 1\n---\n# Story\n\n## **Booking** screen\n\n${SCREEN}\n\n${SCREEN}\n\n## Flow\n\n\`\`\`mermaid\ngraph TD; A-->B\n\`\`\`\n`);
  assert.deepEqual(found.map((v) => [v.name, v.path, v.shown, v.line]), [
    ['Booking screen', null, true, 8],
    ['Booking screen 2', null, true, 17],
    ['Flow', null, true, 28],
  ]);
  assert.ok(visualsMarkdown(found).startsWith(`### Booking screen\n\n${SCREEN}\n`));
});

test('linked pages, diagrams and images count once, with their workspace path', () => {
  const found = find([
    '| Design | [Booking page](../../wireframes/booking.html#top) and [flow](./flow.mmd) |',
    'Again: [the page](../../wireframes/booking.html)',
    '![Photo](<my room.png>)',
    '![](/pages/plan.html)',
  ].join('\n'));
  assert.deepEqual(found.map((v) => [v.name, v.path, v.shown]), [
    ['Booking page', 'wireframes/booking.html', false],
    ['flow', 'epics/rooms/flow.mmd', false],
    ['Photo', 'epics/rooms/my room.png', true],
    ['plan.html', 'pages/plan.html', true],
  ]);
});

test('other links, web links, code and normal code blocks do not count', () => {
  assert.deepEqual(find([
    '[Epic](epic.md) [Data](data.xlsx) [Web](https://example.com/a.html) ![Badge](https://example.com/b.svg)',
    'Use `[x](a.html)` to link.',
    '```json\n{ "a": "[x](b.html)" }\n```',
    '```\nnpm install\n```',
    '```\n[x](never-closed.html)',
  ].join('\n')), []);
});
