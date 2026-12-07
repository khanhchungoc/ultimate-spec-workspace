import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGherkinToTable, serializeTableToGherkin } from '../src/markdown/gherkinTable.ts';

test('parseGherkinToTable converts BA ACs, nested data tables, and Examples into 4-column table with links', () => {
  const gherkin = [
    'Feature: Auth',
    '',
    '@smoke',
    'AC1 : Valid login',
    '  Given the user submits:',
    '    | field | value |',
    '    | email | a@b.com |',
    '  When they click Login',
    '  Then they see dashboard',
    '  And session is active',
    '',
    'Scenario Outline: Rate limits',
    '  Given <role> user',
    '  Then limit is <max>',
    '  Examples:',
    '    | role | max |',
    '    | free | 10 |',
    '    | pro | 100 |',
  ].join('\n');

  const parsed = parseGherkinToTable(gherkin);
  assert.deepEqual(parsed.table.headers, ['AC', 'Given', 'When', 'Then']);
  assert.equal(parsed.table.rows.length, 2);

  assert.equal(parsed.table.rows[0][0], 'AC1 : Valid login');
  assert.match(parsed.table.rows[0][1], /the user submits:<br>\[Data table \(1 row\)\]\(#gh-table:t0\)/);
  assert.equal(parsed.table.rows[0][2], 'they click Login');
  assert.equal(parsed.table.rows[0][3], 'they see dashboard<br>And session is active');

  assert.match(parsed.table.rows[1][0], /Scenario Outline: Rate limits<br>\[Examples \(2 rows\)\]\(#gh-table:t1\)/);
  assert.equal(parsed.nestedById.get('t0')?.table.rows[0][1], 'a@b.com');
  assert.equal(parsed.nestedById.get('t1')?.table.rows.length, 2);
});

test('serializeTableToGherkin preserves preamble, tags, nested tables, and edits from Spotlight', () => {
  const gherkin = [
    'Feature: Auth',
    '',
    '@smoke',
    'AC1 : Valid login',
    '  Given the user submits:',
    '    | field | value |',
    '    | email | a@b.com |',
    '  When they click Login',
    '  Then they see dashboard',
  ].join('\n');

  const parsed = parseGherkinToTable(gherkin);
  const editedTable = {
    ...parsed.table,
    rows: [
      ['AC1 : Valid login', parsed.table.rows[0][1], 'they submit credentials', 'they see home'],
      ['New check', 'user is guest', 'they visit /admin', 'redirected to /login'],
    ],
  };
  const updatedNested = new Map([
    [
      't0',
      {
        headers: ['field', 'value'],
        alignments: ['left' as const, 'left' as const],
        rows: [['email', 'new@b.com']],
        freezeCols: 0,
        freezeRows: 0,
      },
    ],
  ]);

  const out = serializeTableToGherkin(parsed, editedTable, updatedNested);
  assert.match(out, /^Feature: Auth/);
  assert.match(out, /@smoke\nAC1 : Valid login/);
  assert.match(out, /\| email \| new@b\.com \|/);
  assert.match(out, /When they submit credentials/);
  assert.match(out, /Then they see home/);
  assert.match(out, /AC 2: New check/);
  assert.match(out, /Given user is guest/);
});
