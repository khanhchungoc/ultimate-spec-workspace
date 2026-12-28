import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAGRAM_TYPE_OPTIONS,
  OTHER_MERMAID_OPTION,
  filterDiagramMenuChoices,
  getDiagramStarterCode,
  insertDiagramFenceAtLine
} from '../src/diagrams/diagramStarters.ts';
import {
  buildUltimateDiagramHtml,
  detectUltimateDiagram
} from '../src/diagrams/ultimateDiagram/renderer.ts';

test('all 7 visual diagram starters match detectUltimateDiagram and build clean HTML', async () => {
  assert.equal(DIAGRAM_TYPE_OPTIONS.length, 7);
  for (const option of DIAGRAM_TYPE_OPTIONS) {
    const code = getDiagramStarterCode(option.id);
    const detected = detectUltimateDiagram(code);
    assert.equal(detected.kind, option.id, `Expected kind ${option.id} for ${option.title}`);
    assert.equal(detected.unsupported, '', `Expected ${option.id} starter to be supported, got: ${detected.unsupported}`);
    const built = await buildUltimateDiagramHtml(option.id, code);
    assert.ok(built, `Expected HTML build for ${option.id}`);
    assert.equal(built.warnings.length, 0, `Unexpected warnings for ${option.id}: ${built.warnings.join(', ')}`);
    assert.equal(built.infos.length, 0, `Unexpected infos for ${option.id}: ${built.infos.join(', ')}`);
  }
});

test('other-mermaid starter is not detected as a visual Ultimate Diagram kind', () => {
  const code = getDiagramStarterCode(OTHER_MERMAID_OPTION.id);
  const detected = detectUltimateDiagram(code);
  assert.equal(detected.kind, '');
  assert.ok(detected.unsupported.length > 0, 'Expected unsupported reason for mindmap starter');
});

test('filterDiagramMenuChoices matches direct slash queries across all 8 diagram choices', () => {
  const expectations: Array<[string, string[]]> = [
    ['flowchart', ['flowchart']],
    ['gantt', ['gantt']],
    ['sequence', ['sequence']],
    ['erd', ['erd']],
    ['c4', ['c4']],
    ['state', ['state']],
    ['usecase', ['usecase']],
    ['use case', ['usecase']],
    ['mermaid', ['other-mermaid']],
    ['mindmap', ['other-mermaid']],
    ['pie', ['other-mermaid']],
    ['class', ['other-mermaid']]
  ];

  for (const [query, expectedChoices] of expectations) {
    const matchedChoices = filterDiagramMenuChoices(query).map((item) => item.choice);
    for (const expectedChoice of expectedChoices) {
      assert.ok(
        matchedChoices.includes(expectedChoice as (typeof matchedChoices)[number]),
        `Query "${query}" should include "${expectedChoice}", got [${matchedChoices.join(', ')}]`
      );
    }
  }

  const diagramMatches = filterDiagramMenuChoices('diagram');
  assert.equal(diagramMatches.length, 8);
  assert.deepEqual(filterDiagramMenuChoices('blockquote'), []);
});

test('insertDiagramFenceAtLine inserts cleanly into empty, middle (LF and CRLF), and end of document', () => {
  const emptyRes = insertDiagramFenceAtLine('', 0, 'flowchart');
  assert.equal(emptyRes.startLine, 1);
  assert.ok(emptyRes.text.startsWith('```mermaid\n'));
  assert.equal(emptyRes.text.split('\n')[emptyRes.endLine - 1], '```');

  const lfDoc = ['# Title', '', 'Intro line.', '', 'Footer line.'].join('\n');
  const midRes = insertDiagramFenceAtLine(lfDoc, 3, 'sequence');
  const midLines = midRes.text.split('\n');
  assert.equal(midLines[0], '# Title');
  assert.equal(midLines[2], 'Intro line.');
  assert.equal(midLines[midRes.startLine - 1], '```mermaid');
  assert.equal(midLines[midRes.endLine - 1], '```');
  assert.equal(midLines[midLines.length - 1], 'Footer line.');

  const crlfDoc = ['# Title', 'Intro line.', 'Footer line.'].join('\r\n');
  const crlfRes = insertDiagramFenceAtLine(crlfDoc, 1, 'erd');
  assert.ok(crlfRes.text.includes('\r\n```mermaid\r\n'));
  assert.ok(crlfRes.text.endsWith('Footer line.'));
  assert.equal(crlfRes.text.split('\r\n')[crlfRes.startLine - 1], '```mermaid');
  assert.equal(crlfRes.text.split('\r\n')[crlfRes.endLine - 1], '```');

  const endDoc = ['# Title', 'Last line'].join('\n');
  const endRes = insertDiagramFenceAtLine(endDoc, 99, 'gantt');
  const endLines = endRes.text.split('\n');
  assert.equal(endLines[0], '# Title');
  assert.equal(endLines[1], 'Last line');
  assert.equal(endLines[endRes.startLine - 1], '```mermaid');
  assert.equal(endLines[endRes.endLine - 1], '```');
});
