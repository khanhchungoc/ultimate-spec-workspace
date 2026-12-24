import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpecVisuals, visualsMarkdown, wireframesMarkdown } from '../src/markdown/specVisuals.ts';

const SCREEN = ['```', '+----------------------+', '| Book a room          |', '| [ Date ]  [ Time ]   |', '| ( ) Small ( ) Large  |', '| [ Save ]  [ Cancel ] |', '+----------------------+', '```'].join('\n');
const find = (md: string) => findSpecVisuals(md, 'epics/rooms/us-1.md');

test('drawings in the text take the name of the heading above', () => {
  const found = find(`---\nid: 1\n---\n# Story\n\n## **Booking** screen\n\n${SCREEN}\n\n${SCREEN}\n\n## Flow\n\n\`\`\`mermaid\ngraph TD; A-->B\n\`\`\`\n`);
  assert.deepEqual(found.map((v) => [v.name, v.path, v.shown, v.line]), [
    ['Booking screen', null, true, 8],
    ['Booking screen 2', null, true, 17],
    ['Flow', null, true, 28],
  ]);
  assert.deepEqual(found.map((v) => v.heading), ['booking-screen', 'booking-screen', 'flow']);
  assert.equal(find(SCREEN)[0].heading, undefined);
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

test('a linked Markdown file counts once if it has ASCII wireframes', () => {
  const files: Record<string, string> = {
    'epics/rooms/wireframes/wf-1.md': `# Screens\n\n## Desktop\n\n${SCREEN}\n\n## Mobile\n\n${SCREEN}\n`,
    'epics/rooms/one.md': `# One\n\n${SCREEN}\n`,
    'epics/rooms/design.md': '## Flow\n\n```mermaid\ngraph TD; A-->B\n```\n',
  };
  const text = '- ASCII wireframe: [wf-1.md](wireframes/wf-1.md)\n| 2 | [again](wireframes/wf-1.md) |\n[One](one.md) [Design](design.md) [Gone](gone.md) [Self](us-1.md#x)';
  const found = findSpecVisuals(text, 'epics/rooms/us-1.md', (path) => wireframesMarkdown(files[path] ?? SCREEN.slice(0, 3), path));
  assert.deepEqual(found.map((v) => [v.name, v.path, v.shown, v.line]), [
    ['wf-1.md', 'epics/rooms/wireframes/wf-1.md', false, 1],
    ['One', 'epics/rooms/one.md', false, 3],
  ]);
  assert.equal(found[0].source, `#### Desktop\n\n${SCREEN}\n\n#### Mobile\n\n${SCREEN}`);
  assert.equal(found[1].source, SCREEN);
  assert.deepEqual(find(text), [], 'without the files, links to Markdown do not count');
});
