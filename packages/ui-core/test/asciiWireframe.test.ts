import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WIREFRAME_THRESHOLD,
  WIREFRAME_MAX_ROWS,
  detectWireframe,
  isWireframeCodeBlock,
  isWireframeFenceLang,
  isWithinWireframeLimits,
  renderWireframeSvg,
  resolveWireframePalette,
} from '../src/markdown/asciiWireframe.ts';

const PRESET_CONTROLS = `+------------------------------------------------------------------------------+
| [LOGO]  Home  Dashboard*  Reports   [ Search...            (Q) ]  (3) [JD |v]|
+------------------------------------------------------------------------------+
| [i] System maintenance scheduled for Sunday at 2:00 AM.                  [x] |
+------------------+-----------------------------------------------------------+
| NAVIGATION       | Home > Workspace > Dispatch Console                       |
| [x] Flux Shield  | Gear Tags:         [ [Hoverboard x] [Jacket x] + Add... ] |
| (o) Round-Trip   | Power Limit:       0% [========(O)-------------] 100%     |
| ( ) One-Way      | Storage: 75%       [======--]     Ready: [========] 100%  |
| Safety Lock [  |O]| Actions:  [Jump Now |v]  [ Dry Run ]                     |
| Auto-Sync   [O|  ]| Dark Mode ( O )                                          |
+------------------+-----------------------------------------------------------+`;

const PRESET_ANALYTICS = `┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ {AgriPulse} BI  [Env: Prod v]  [01/11 - 16/12/2026 v]  [Search metrics...____]    [!] [?]  [ Export |v] [Admin v]│
├──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  ┌────────────────────────┐                                                                                      │
│  │ Total Revenue    +14%  │                                                                                      │
│  │ $482,900      ▁▂▃▄▆▇█  │                                                                                      │
│  └────────────────────────┘                                                                                      │
├────────────────────────────────────────────────────────────────────┬─────────────────────────────────────────────┤
│  40k │  ██       ██ ░░                                             │ North Basin   ██████████████░░░   82%  +6%  │
│  30k │  ██ ░░    ██ ░░                                             │  20 │          ●                            │
│   0  └──┴──┴─────┴──┴─────                                         │  15 │        ╱   ╲      ●                 │
│                                                                    │  10 │   ●──╱       ╲──╱                     │
│ Confidence:  ├─────────●──────────┤  85%                           │   0 └───────────────────────────────────    │
└────────────────────────────────────────────────────────────────────┴─────────────────────────────────────────────┘`;

const PRESET_OVERLAPPING = `┌────────────────────────────────────────┐
│ [All] Changes 0              Q  >< ... │
├────────────────────────────────────────┤
│ ←  ⌂ › app-source › [...] › specs      │
│              ┌───────────────────────┐ │
│    › user-st │ .workspace            │ │
│ 100001-searc │  └ demo-shop-project- │ │
├──────────────┤    base               ├─┤
│ ≡ 100001-sea └───────────────────────┘ │
│   and-review.md                        │
└────────────────────────────────────────┘`;

const PRESET_CONFIRM_REJECT = `+------------------------------------------------------------------------------+
|                                                                              |
|              +------------------------------------------------+              |
|              | Confirm Reject                             [X] |              |
|              +------------------------------------------------+              |
|              | Are you sure you want to reject?               |              |
|              | +--------------------------------------------+ |              |
|              | | Input your comment                         | |              |
|              | +--------------------------------------------+ |              |
|              |                                          0/500 |              |
|              +------------------------------------------------+              |
|              |                          [ Cancel ] [ Reject ] |              |
|              +------------------------------------------------+              |
|                                                                              |
+------------------------------------------------------------------------------+`;

const PRESET_PRODUCER_SURVEY = `+--------------------------------------------------------------------------------------------------+
| {Product A}        | {Retailer} - {Scheme}                                 [ Export current tab ] |
| - Dashboard        | +---+-------+-----------+------+                                             |
| - Report           | |Hl | ID    | Trading Nm| Site |                                             |
| > Form Mgmt        | +---+-------+-----------+------+                                             |
|                    | |   | P0001 | Trader A  |Site A|                                             |
|                    | +---+-------+-----------+------+                                             |
|                    | Hl = row highlight: O = orange, R = red                                      |
+--------------------------------------------------------------------------------------------------+`;

const PRESET_MULTI_SCREEN = `Screen 1: Empty State Dialog
+--------------------------------------+
| Bookings                         [X] |
|--------------------------------------|
|        No access to Bookings         |
| [             Sign out             ] |
+--------------------------------------+

Screen 2: Quick Settings
+--------------------------------------+
| Preferences                      [X] |
|--------------------------------------|
| Email Alerts                 [  |O]  |
| Weekly Digest                [O|  ]  |
+--------------------------------------+`;

test('fence language gating only accepts empty and text fences', () => {
  assert.equal(isWireframeFenceLang(''), true);
  assert.equal(isWireframeFenceLang(undefined), true);
  assert.equal(isWireframeFenceLang(null), true);
  assert.equal(isWireframeFenceLang('text'), true);
  assert.equal(isWireframeFenceLang('  TEXT  '), true);

  for (const denied of ['wireframe', 'ascii', 'mermaid', 'mmd', 'gherkin', 'json', 'ts', 'svg', 'md']) {
    assert.equal(isWireframeFenceLang(denied), false, `expected ${denied} to be rejected`);
    assert.equal(isWireframeCodeBlock(PRESET_CONTROLS, denied), false);
  }
});

test('detects all 6 prototype presets at default threshold', () => {
  const presets = [
    PRESET_CONTROLS,
    PRESET_ANALYTICS,
    PRESET_OVERLAPPING,
    PRESET_CONFIRM_REJECT,
    PRESET_PRODUCER_SURVEY,
    PRESET_MULTI_SCREEN,
  ];
  for (const preset of presets) {
    const det = detectWireframe(preset, DEFAULT_WIREFRAME_THRESHOLD);
    assert.equal(det.isWireframe, true, `expected score >= ${DEFAULT_WIREFRAME_THRESHOLD}, got ${det.score}`);
    assert.equal(isWireframeCodeBlock(preset, 'text'), true);
    assert.equal(isWireframeCodeBlock(preset, ''), true);
  }
});

test('rejects plain text, Markdown tables, Gherkin, short blocks, and oversized blocks', () => {
  assert.equal(
    isWireframeCodeBlock('Note: [Jump Now |v] draws a crisp separator.\nSecond line.\nThird line.', 'text'),
    false
  );
  assert.equal(
    isWireframeCodeBlock('| Col A | Col B |\n| --- | --- |\n| 1 | 2 |', 'text'),
    false
  );
  assert.equal(
    isWireframeCodeBlock('Feature: Login\n  Scenario: Valid\n    Given a user\n    When they click [Login]\n    Then ok', 'text'),
    false
  );
  assert.equal(isWireframeCodeBlock('+----+\n| hi |', 'text'), false);
  assert.equal(isWireframeCodeBlock('', 'text'), false);

  const tooTall = Array.from({ length: WIREFRAME_MAX_ROWS + 5 }, () => '| x |').join('\n');
  assert.equal(isWithinWireframeLimits(tooTall), false);
  assert.equal(isWireframeCodeBlock(tooTall, 'text'), false);
  assert.equal(renderWireframeSvg(tooTall).svg, '');
});

test('renders a block with several framed parts as one picture', () => {
  const r = renderWireframeSvg(PRESET_MULTI_SCREEN, { filterIdPrefix: 'one' });
  assert.equal(r.stats.boxes >= 2, true);
  assert.equal((r.svg.match(/<svg/g) ?? []).length, 1);
  assert.ok(r.svg.includes('Screen 1: Empty State Dialog'), 'caption lines stay in the picture as text');
});

test('a titled border keeps its box: the label is text on the top line', () => {
  const titled = [
    '┌─ Modal: Export report ─────┐',
    '│  Export report         ✕   │',
    '│  Format   (●) PDF          │',
    '└────────────────────────────┘',
  ].join('\n');
  const plain = titled.replace(' Modal: Export report ', '─'.repeat(21));
  const a = renderWireframeSvg(titled, { filterIdPrefix: 't' });
  const b = renderWireframeSvg(plain, { filterIdPrefix: 't' });
  assert.equal(a.stats.boxes, 1);
  assert.equal(a.stats.boxes, b.stats.boxes);
  assert.ok(a.svg.includes('>Modal:<') || a.svg.includes('Modal: Export report'), 'label is drawn');
});

test('tolerates inner edges and corners that are a few columns off the row above', () => {
  const tidy = [
    '┌──────────┐ ┌────────┐',
    '│ Revenue  │ │ Churn  │',
    '│ £128.4k  │ │ 1.2%   │',
    '└──────────┘ └────────┘',
  ];
  // Missing spaces and one extra: every row drifts differently, as in hand-typed or generated text.
  const ragged = [
    tidy[0],
    '│ Revenue │ │ Churn   │',
    '│ £128.4k   │ │ 1.2% │',
    '└──────────┘ └────────┘',
  ];
  const opts = { palette: resolveWireframePalette('light'), filterIdPrefix: 'g' };
  assert.equal(renderWireframeSvg(ragged.join('\n'), opts).svg, renderWireframeSvg(tidy.join('\n'), opts).svg);
});

test('a lone plus in text is not treated as a box edge', () => {
  const rows = ['┌─────────────┐', '│ Total + tax │', '└─────────────┘'];
  const opts = { palette: resolveWireframePalette('light'), filterIdPrefix: 'p' };
  assert.ok(renderWireframeSvg(rows.join('\n'), opts).svg.includes('Total + tax'));
});

test('renders deterministic wiggly sketch paths and never emits shadows or filters', () => {
  const a = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'fixed' });
  const b = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'fixed' });
  assert.equal(a.svg, b.svg);
  assert.ok(a.svg.includes('<path d="M'), 'expected wiggly sketch <path> elements');
  assert.ok(a.svg.includes('Q'), 'expected quadratic Bezier wobble segments');
  assert.ok(a.stats.floatingBoxes >= 1);
  assert.doesNotMatch(a.svg, /<filter|filter=|feDropShadow/, 'no shadows');
});

const CHART_LINE_RE = /fill="none" stroke="[^"]+" stroke-width="2" stroke-linecap="round"/g;

test('renders controls, charts, sliders, progress bars, and sparklines', () => {
  const ctrl = renderWireframeSvg(PRESET_CONTROLS, { filterIdPrefix: 'c' });
  assert.equal(ctrl.stats.sliders, 1);
  assert.equal(ctrl.stats.progressBars, 2);
  assert.ok(ctrl.svg.includes('>Hoverboard<'), 'chip label is drawn; its trailing x becomes a close cross');
  assert.ok(ctrl.svg.includes('Jump Now'));
  assert.equal(ctrl.svg.includes('<circle '), false, 'expected radios, toggles, and sliders to use sketchy paths');

  const analytics = renderWireframeSvg(PRESET_ANALYTICS, { filterIdPrefix: 'a' });
  assert.equal(analytics.stats.sparklines, 1);
  assert.equal(analytics.stats.sliders, 1);
  assert.ok(analytics.stats.progressBars >= 1);
  assert.equal((analytics.svg.match(CHART_LINE_RE) ?? []).length, 1);
  assert.equal(analytics.svg.includes('<polyline '), false, 'chart lines are hand-drawn paths');
});

test('keeps two separate line charts as two distinct polylines', () => {
  const twoCharts = `+-----------------------------------------------+
|  10 │   ●──╱ ╲       │  10 │   ●──╱ ╲         |
|   5 │ ╱       ╲──●   │   5 │ ╱       ╲──●     |
|   0 └─────────────   │   0 └─────────────     |
+-----------------------------------------------+`;
  const res = renderWireframeSvg(twoCharts, { filterIdPrefix: 'tc' });
  assert.equal((res.svg.match(CHART_LINE_RE) ?? []).length, 2);
});

test('maps UTF-16 offsets accurately when a line contains surrogate-pair emoji', () => {
  const withEmoji = `+----------------------------------+
| 🚀 Status: [====--] ok           |
+----------------------------------+`;
  const withoutEmoji = `+----------------------------------+
| XX Status: [====--] ok           |
+----------------------------------+`;
  const r1 = renderWireframeSvg(withEmoji, { filterIdPrefix: 'e1' });
  const r2 = renderWireframeSvg(withoutEmoji, { filterIdPrefix: 'e2' });
  assert.equal(r1.stats.progressBars, 1);
  assert.equal(r2.stats.progressBars, 1);
  // A colour emoji takes two columns, so the bar starts where it does after two plain letters
  const barX1 = r1.svg.match(/<g class="wf-graphics"><path d="M([\d.]+)/)?.[1];
  const barX2 = r2.svg.match(/<g class="wf-graphics"><path d="M([\d.]+)/)?.[1];
  assert.ok(barX1 && barX1 === barX2, `expected aligned progress bar x, got ${barX1} vs ${barX2}`);
});

test('does not dim preset-specific hl = text and escapes untrusted markup', () => {
  const res = renderWireframeSvg(PRESET_PRODUCER_SURVEY, {
    palette: resolveWireframePalette('light'),
    filterIdPrefix: 'hl',
  });
  const hlMatch = res.svg.match(/<text[^>]*fill="([^"]+)"[^>]*>Hl = row highlight/);
  assert.ok(hlMatch, 'expected Hl = text element');
  assert.equal(hlMatch[1], '#0f172a');

  const xss = `+------------------------------------+
| [<script>alert(1)</script>]        |
| <img src=x onerror=alert(2)>       |
+------------------------------------+`;
  const safe = renderWireframeSvg(xss, { filterIdPrefix: 'xss' });
  assert.equal(safe.svg.includes('<script>'), false);
  assert.equal(safe.svg.includes('<img'), false);
  assert.ok(safe.svg.includes('&lt;script&gt;'));
  assert.ok(safe.svg.includes('&lt;img src=x onerror=alert(2)&gt;'));
});

test('resolveWireframePalette emits concrete portable colors without var() or color-mix()', () => {
  const light = resolveWireframePalette('light');
  const dark = resolveWireframePalette('dark');
  assert.notEqual(light.bg, dark.bg);
  assert.notEqual(light.text, dark.text);
  for (const val of [...Object.values(light), ...Object.values(dark)]) {
    assert.equal(val.includes('var('), false);
    assert.equal(val.includes('color-mix('), false);
  }

  const fakeComputed = {
    getPropertyValue: (name: string) =>
      name === '--sb-bg'
        ? '#101820'
        : name === '--sb-fg'
          ? 'color-mix(in oklab, #ededed 60%, #ffffff)'
          : '',
  };
  const resolved = resolveWireframePalette('dark', fakeComputed);
  assert.equal(resolved.bg, '#101820');
  assert.equal(resolved.text, dark.text, 'color-mix() should fall back to portable hex');

  const block = renderWireframeSvg(PRESET_MULTI_SCREEN, { palette: dark, filterIdPrefix: 'blk' });
  assert.equal(block.svg.includes('var('), false);
});

test('draws no shadows: modals, cards and table cells use the subtle fill instead', () => {
  const modal = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'm' });
  assert.doesNotMatch(modal.svg, /filter=|<filter/);

  const tableOnly = `+----------------------------------------+
| +------+--------+--------+             |
| | ID   | Name   | Status |             |
| +------+--------+--------+             |
| | 1    | Alpha  | Active |             |
| +------+--------+--------+             |
+----------------------------------------+`;
  const tbl = renderWireframeSvg(tableOnly, {
    palette: resolveWireframePalette('light'),
    filterIdPrefix: 't',
  });
  assert.doesNotMatch(tbl.svg, /filter=/);
  assert.ok(tbl.svg.includes('fill="#f8fafc" fill-opacity="0.5"'), 'expected a light subtle fill on table cells');
});

test('renders tab bars with active accent underline and no stray vertical stub', () => {
  const tabs = `+--------------------------------------------------+
| [ Overview ] |  Form Controls  |  Data Table     |
| -------------+---------------------------------- |
+--------------------------------------------------+`;
  const res = renderWireframeSvg(tabs, {
    palette: resolveWireframePalette('light'),
    filterIdPrefix: 'tab',
  });
  assert.ok(res.svg.includes('stroke="#2563eb" stroke-width="2.6"'), 'expected accent underline under active tab');
  // Structural lines should be only the 4 outer frame sides + 1 horizontal tab rule = 5
  const linesGroup = res.svg.match(/<g class="wf-lines">([\s\S]*?)<\/g>/)?.[1] ?? '';
  assert.equal((linesGroup.match(/<path /g) ?? []).length, 5);
});

test('vertical table separators span full row height and buttons are medium-weight', () => {
  const src = `+------------------------------+
| [ Create ]  [ Search___ ]    |
|                              |
| ID   | Name                  |
|------+-----------------------|
| 1    | Group A               |
| 2    | Group B               |
+------------------------------+`;
  const res = renderWireframeSvg(src, { palette: resolveWireframePalette('light'), filterIdPrefix: 'v' });
  const linesGroup = res.svg.match(/<g class="wf-lines">([\s\S]*?)<\/g>/)?.[1] ?? '';
  const ys = [...linesGroup.matchAll(/ d="M[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  // Row 2 is a short spacer (10), so header row 3 starts at y=18+16+32+10=76; the separator must start at its top edge, not mid-row.
  assert.ok(ys.some((y) => Math.abs(y - 76) < 3), `separator should start at row top, got ${ys.join(',')}`);
  assert.match(res.svg, /font-weight="500"[^>]*>Create</);
  assert.match(res.svg, /font-weight="400"[^>]*>Search___/);
});

test('draws arrows and dropdown chevrons as glyphs and marks required asterisks red', () => {
  const src = `+------------------------------------+
| [ <- ] Back   Step 1 -> Step 2     |
| Result => Done   Undo <= Prev      |
| Kill Date *   [ Select producer v ]|
| Dashboard*   a-b  v1  Ver v        |
| Home > Docs   [ < ] [ > ] ^ up     |
+------------------------------------+`;
  const palette = resolveWireframePalette('light');
  const svg = renderWireframeSvg(src, { palette, filterIdPrefix: 'g' }).svg;
  for (const raw of ['-&gt;', '=&gt;', '&lt;-', '&lt;=']) assert.ok(!svg.includes(raw), `${raw} should not stay as text`);
  assert.equal((svg.match(/stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/g) ?? []).length, 4, 'four arrows');
  assert.equal((svg.match(/stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/g) ?? []).length, 6, 'v v > < > ^ chevrons');
  for (const raw of ['>&gt;<', '>&lt;<', '>^<']) assert.ok(!svg.includes(raw), `${raw} should not stay as text`);
  assert.match(svg, new RegExp(`fill="${palette.danger}"[^>]*>\\*</text>`));
  assert.equal((svg.match(/>\*<\/text>/g) ?? []).length, 1, 'only the label asterisk is red; Dashboard* stays text');
  assert.ok(svg.includes('>Dashboard*<'), 'attached asterisk is untouched');
  assert.ok(svg.includes('>v1<'), 'v1 is not a chevron');
});

test('tolerates a closing border that is a character or two off', () => {
  const inner = [' Orders          [ Create ] ', ' Page 1/3   [ < ]  [ > ]  ', ' Total 3                   '];
  const width = Math.max(...inner.map((l) => l.length));
  const bar = `+${'-'.repeat(width)}+`;
  const build = (drift: number[]) =>
    [bar, ...inner.map((l, k) => `|${l.padEnd(width + drift[k]).slice(0, width + drift[k])}|`), bar].join('\n');
  const opts = { palette: resolveWireframePalette('light'), filterIdPrefix: 'r' };
  const aligned = renderWireframeSvg(build([0, 0, 0]), opts).svg;
  const ragged = renderWireframeSvg(build([0, -1, 2]), opts).svg;
  assert.equal(ragged, aligned, 'ragged right edge renders like the aligned one');
  assert.ok(!ragged.includes('stroke-width="2.6"'), 'no accidental tab underline');
});

test('draws a lone x inside a button as a cross but leaves other x text alone', () => {
  const src = `+----------------------------------------+
| [ x ]  [Hoverboard x]  Size 3 x 4  [X] |
+----------------------------------------+`;
  const svg = renderWireframeSvg(src, { palette: resolveWireframePalette('light'), filterIdPrefix: 'x' }).svg;
  assert.equal((svg.match(/stroke-width="1.25" stroke-linecap="round" \/>/g) ?? []).length, 3, 'three close crosses');
  assert.ok(svg.includes('Size 3 x 4'), 'x in plain text stays text');
  assert.ok(!svg.includes('>x<') && !svg.includes('>X<'), 'button x is not left as text');
  assert.ok(svg.includes('>Hoverboard<'), 'chip label still drawn');
});

test('draws blank spacer rows shorter than text rows', () => {
  const height = (src: string): number => Number(renderWireframeSvg(src, { filterIdPrefix: 'b' }).svg.match(/ height="(\d+)"/)?.[1]);
  const tight = `+------+
| Hi   |
| Yo   |
+------+`;
  const spaced = `+------+
| Hi   |
|      |
| Yo   |
+------+`;
  assert.equal(height(spaced) - height(tight), 10);
});

const edge = 2 * (18 + 16); // outer top and bottom border rows incl. their margin

test('draws inner border-only rows shorter but keeps the outer first and last rows full height', () => {
  const height = (src: string): number => Number(renderWireframeSvg(src, { filterIdPrefix: 'i' }).svg.match(/ height="(\d+)"/)?.[1]);
  const flat = `+----------+
| Hello    |
| World    |
+----------+`;
  const inner = `+----------+
| Hello    |
| +------+ |
| | Box  | |
| +------+ |
| World    |
+----------+`;
  // 7 rows: 2 outer edges (16 + 12 extra margin each) + 3 plain-text rows (20) + 2 inner border rows (16)
  assert.equal(height(inner), edge + 3 * 20 + 2 * 16);
  assert.equal(height(flat), edge + 2 * 20);
});

test('draws {placeholders} in italics on the grid and tints buttons but not inputs', () => {
  const palette = resolveWireframePalette('light');
  const src = `+------------------------------------+
| Hi {Scheme} and {{Part Name}} done |
| [ Go {Client} ]  [ Name___ ]       |
+------------------------------------+`;
  const svg = renderWireframeSvg(src, { palette, filterIdPrefix: 'p' }).svg;
  const italics = [...svg.matchAll(/font-style="italic"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(italics, ['{Scheme}', '{{Part Name}}', '{Client}']);
  assert.match(svg, />Hi</);
  assert.match(svg, />and</);
  const tinted = svg.split(`fill="${palette.mutedText}" fill-opacity="0.08"`).length - 1;
  assert.equal(tinted, 1, 'only the button is tinted');
});

test('keeps button, input and table-separator rows at full height while plain text rows are tighter', () => {
  const height = (src: string): number => Number(renderWireframeSvg(src, { filterIdPrefix: 't' }).svg.match(/ height="(\d+)"/)?.[1]);
  const wrap = (row: string): string => `+----------+\n${row}\n+----------+`;
  const text = height(wrap('| Hello    |'));
  assert.equal(text, edge + 20);
  assert.equal(height(wrap('| [ OK ]   |')), edge + 32, 'button rows are taller than text rows');
  const table = `+----+-----+
| a  | b   |
| c  | d   |
+----+-----+`;
  assert.equal(height(table), edge + 2 * 28);
});

test('styles the screen header and footer in bold on a light fill, not the body', () => {
  const palette = resolveWireframePalette('light');
  const src = `+------------------------+
| Top title              |
+------------------------+
| Body text              |
| More body              |
| Even more body         |
+------------------------+
| Footer note            |
+------------------------+`;
  const svg = renderWireframeSvg(src, { palette, filterIdPrefix: 'c' }).svg;
  assert.match(svg, /font-weight="600"[^>]*>Top title</);
  assert.match(svg, /font-weight="400"[^>]*>Body text</);
  assert.match(svg, /font-weight="600"[^>]*>Footer note</);
  assert.equal(svg.split(`fill="${palette.insetFill}"`).length - 1, 2, 'one fill for the header, one for the footer');
});

test('styles only the header when there is one divider, and nothing without a divider', () => {
  const palette = resolveWireframePalette('light');
  const one = `+------------------------+
| Top title              |
+------------------------+
| Body text              |
+------------------------+`;
  const svgOne = renderWireframeSvg(one, { palette, filterIdPrefix: 'c1' }).svg;
  assert.match(svgOne, /font-weight="600"[^>]*>Top title</);
  assert.match(svgOne, /font-weight="400"[^>]*>Body text</);
  const none = `+------------------------+
| Body text              |
+------------------------+`;
  assert.doesNotMatch(renderWireframeSvg(none, { palette, filterIdPrefix: 'c0' }).svg, /font-weight="600"/);
});

test('does not treat an inner card border as a screen divider', () => {
  const src = `+------------------------+
| Body text              |
| +--------------------+ |
| | Card text          | |
| +--------------------+ |
+------------------------+`;
  assert.doesNotMatch(renderWireframeSvg(src, { filterIdPrefix: 'd' }).svg, /font-weight="600"/);
});

test('keeps a white body for a screen with a header divider but tints a modal backdrop frame', () => {
  const palette = resolveWireframePalette('light');
  const card = `| +--------+ |
| | Card   | |
| +--------+ |`;
  const withHeader = `+--------------+
| Title        |
+--------------+
${card}
+--------------+`;
  const modal = `+--------------+
${card}
+--------------+`;
  const count = (src: string, id: string): number =>
    renderWireframeSvg(src, { palette, filterIdPrefix: id }).svg.split(`fill="${palette.backdropFill}"`).length - 1;
  assert.equal(count(withHeader, 'w1'), 0);
  assert.equal(count(modal, 'w2'), 1);
});

const buttonBox = (label: string): string => `+${'-'.repeat(38)}+\n${`| [ ${label} ]`.padEnd(39)}|\n+${'-'.repeat(38)}+`;
test('colours buttons by their wording and makes unmatched buttons neutral grey', () => {
  const palette = resolveWireframePalette('light');
  const tone = (label: string): string =>
    renderWireframeSvg(buttonBox(label), { palette, filterIdPrefix: 'bt' }).svg;
  const has = (svg: string, color: string): boolean => svg.includes(`fill="${color}" fill-opacity="0.12"`);
  assert.ok(has(tone('Save'), palette.success), 'positive');
  assert.ok(has(tone('Delete'), palette.danger), 'negative');
  assert.ok(has(tone('Retry'), palette.warning), 'warning');
  assert.ok(tone('Cancel').includes(`fill="${palette.mutedText}" fill-opacity="0.08"`), 'neutral');
  assert.ok(tone('Plans').includes(`fill="${palette.mutedText}" fill-opacity="0.08"`), 'no match is neutral grey');
  assert.ok(has(tone('!'), palette.warning), '[!] is a warning');
  assert.ok(!tone('Name___').includes('fill-opacity'), 'inputs are not coloured');
});

test('gives every card and modal a subtle fill and no shadow', () => {
  const card = `+--------------------------+
| Title                    |
+--------------------------+
| +----------------------+ |
| | MODAL DIALOG         | |
| |                      | |
| +----------------------+ |
| [ Toast: Saved! (Undo) ] |
+--------------------------+`;
  const svg = renderWireframeSvg(card, { palette: resolveWireframePalette('light'), filterIdPrefix: 'k' }).svg;
  assert.match(svg, /fill="#f8fafc" fill-opacity="0.5"/, 'a card gets the subtle fill');
  assert.doesNotMatch(svg, /filter=|<filter/, 'no shadows, not even for a modal or toast');
});

test('does not style a tall last section as a footer', () => {
  const src = `+------------------------+
| Top title              |
+------------------------+
| Body text              |
| More body              |
+------------------------+
| Form field one         |
| Form field two         |
| Form field three       |
+------------------------+`;
  const svg = renderWireframeSvg(src, { filterIdPrefix: 'f' }).svg;
  assert.match(svg, /font-weight="600"[^>]*>Top title</);
  assert.match(svg, /font-weight="400"[^>]*>Form field one</);
});

test('matches button words exactly and treats field-like brackets as inputs, not buttons', () => {
  const palette = resolveWireframePalette('light');
  const svgOf = (label: string): string =>
    renderWireframeSvg(buttonBox(label), { palette, filterIdPrefix: 'ex' }).svg;
  const tone = (svg: string): string | null =>
    svg.includes(`fill="${palette.danger}" fill-opacity`) ? 'negative'
    : svg.includes(`fill="${palette.success}" fill-opacity`) ? 'positive'
    : svg.includes(`fill="${palette.warning}" fill-opacity`) ? 'warning'
    : svg.includes(`fill="${palette.mutedText}" fill-opacity`) ? 'neutral'
    : null;
  assert.equal(tone(svgOf('Del')), 'negative');
  assert.equal(tone(svgOf('x Delete')), 'negative');
  assert.equal(tone(svgOf('+ Create')), 'positive');
  assert.equal(tone(svgOf('Delivery date')), 'neutral', 'a word that only starts with del is not Del');
  assert.equal(tone(svgOf('Resave')), 'neutral', 'keyword must be the first word');
  for (const field of ['Search...', 'Add tag...', 'Select a role (v)', '2026-12-16 (cal)', 'Name______', 'Role v', 'Search     (Q)', 'Jane Doe       ']) {
    assert.equal(tone(svgOf(field)), null, `${field} is a field, not a button`);
  }
});

test('draws a trailing (v) inside a bracket as a dropdown chevron but leaves prose (v) as text', () => {
  const chevrons = (src: string): number =>
    (renderWireframeSvg(src, { filterIdPrefix: 'dv' }).svg.match(/stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/g) ?? []).length;
  const field = `+------------------------+\n| [ Select a role... (v) ] |\n+------------------------+`;
  assert.equal(chevrons(field), 1);
  assert.match(renderWireframeSvg(field, { filterIdPrefix: 'dv1' }).svg, />Select a role\.\.\.</);
  const prose = `+------------------------+\n| Item (v) of the list     |\n+------------------------+`;
  assert.equal(chevrons(prose), 0);
  assert.match(renderWireframeSvg(prose, { filterIdPrefix: 'dv2' }).svg, /\(v\)/);
});

test('styles padded { text } and ( text ) as buttons, leaves tight {placeholders} alone and draws (badges) as pills', () => {
  const palette = resolveWireframePalette('light');
  const render = (row: string): string =>
    renderWireframeSvg(`+------------------------------------+\n${`| ${row}`.padEnd(37)}|\n+------------------------------------+`, { palette, filterIdPrefix: 'bb' }).svg;
  const brace = render('{ Save }  {Scheme}');
  assert.ok(brace.includes(`fill="${palette.success}" fill-opacity="0.12"`), '{ Save } is a positive button');
  assert.match(brace, /font-style="italic"[^>]*>\{Scheme\}</, 'tight braces stay italic placeholders');
  assert.ok(!/>\{ ?Save/.test(brace), 'braces are not drawn as text');
  const paren = render('( Secondary )  (Active)  (A)');
  assert.ok(paren.includes(`stroke="${palette.mutedText}" stroke-opacity="0.7"`), '( text ) is an outlined button');
  assert.ok(!paren.includes('fill-opacity="0.08"'), 'outline has no fill tint');
  assert.equal((paren.match(/class="wf-pill"/g) ?? []).length, 2, 'tight (Active) and (A) are pills, not buttons');
  const disabled = render('~Disab~');
  assert.match(disabled, /stroke-dasharray="3 2.5"/);
  assert.match(disabled, />Disab</);
});

test('draws (eye) and (cal) as field icons and tints nested chips like buttons', () => {
  const palette = resolveWireframePalette('light');
  const svg = renderWireframeSvg(`+----------------------------+\n| [ ************     (eye) ] |\n| [ 2026-12-16     (cal) ]   |\n+----------------------------+`, { palette, filterIdPrefix: 'ic' }).svg;
  assert.ok(!svg.includes('(eye)') && !svg.includes('(cal)'), 'icon words are not drawn as text');
  const chips = renderWireframeSvg(`+--------------------------+\n| [ [UI x] [Design x] Add ] |\n+--------------------------+`, { palette, filterIdPrefix: 'nc' }).svg;
  assert.ok(!chips.includes(palette.chipStroke), 'nested chips are no longer accent blue');
});

test('padded ( text ), { text } and ~text~ inside a sentence stay plain text', () => {
  const svg = renderWireframeSvg(`+------------------------------------------+
| See ( optional ) fields and { a, b } or ~x~ here |
+------------------------------------------+`, { filterIdPrefix: 'ps' }).svg;
  assert.ok(!svg.includes('stroke-dasharray'), 'no disabled outline');
  assert.ok(!svg.includes('stroke-opacity="0.7"'), 'no button outline or tint');
  assert.match(svg, /\( optional \)/);
});

test('field vs button: a button keyword beats padding, and Label: before a bracket marks a field', () => {
  const palette = resolveWireframePalette('light');
  const render = (row: string): string =>
    renderWireframeSvg(`+------------------------------------------+\n${`| ${row}`.padEnd(43)}|\n+------------------------------------------+`, { palette, filterIdPrefix: 'fb' }).svg;
  const tinted = (svg: string): boolean => /fill-opacity="0\.(08|12)"/.test(svg);
  assert.ok(tinted(render('[ Save changes      ]')), 'wide left-aligned Save button stays a button');
  assert.ok(!tinted(render('Name:   [ Jane Doe ]')), 'a bracket after "Label:" is a field');
  assert.ok(tinted(render('Buttons:   [ Primary ]')), '"Buttons:" announces buttons');
  assert.ok(tinted(render('Plate:   [____]  [ Look up ]')), 'a second bracket after a bracket is still a button');
  assert.ok(!render('[ Search...      ]').includes('fill-opacity'), 'explicit field marks still win');
  const long = render('[ Start the whole thing over now ]');
  assert.ok(long.includes(`fill="${palette.mutedText}" fill-opacity="0.08"`) && !long.includes(`fill="${palette.success}"`), 'long text is not coloured');
});

test('a tight (Cancel) touching a control is a secondary button; alone it is a pill', () => {
  const palette = resolveWireframePalette('light');
  const render = (row: string): string =>
    renderWireframeSvg(`+------------------------------------------+\n${`| ${row}`.padEnd(43)}|\n+------------------------------------------+`, { palette, filterIdPrefix: 'tp' }).svg;
  assert.ok(
    render('(Cancel) [Confirm]').includes(`fill="${palette.rectFill}" stroke="${palette.mutedText}" stroke-opacity="0.7"`),
    '(Cancel) is an outlined neutral button'
  );
  assert.doesNotMatch(render('(Cancel) [Confirm]'), />\(Cancel\)</, 'touching a control: drawn as a button, not text');
  assert.match(render('(Active)  [Edit]'), /class="wf-pill"/, 'two spaces apart: a pill');
  assert.match(render('Status (Active) here'), />Status \(Active\) here</, 'inside prose: stays text');
});

test('a short (text) or (number) that stands alone is a pill; prose, amounts, notes and other controls are not', () => {
  const render = (row: string): string =>
    renderWireframeSvg(`+------------------------------------------+\n${`| ${row}`.padEnd(43)}|\n+------------------------------------------+`, { filterIdPrefix: 'pl' }).svg;
  const pills = (row: string): number => (render(row).match(/class="wf-pill"/g) ?? []).length;
  assert.equal(pills('(123123)'), 1);
  assert.equal(pills('Payment  (In review)  (3)'), 2);
  assert.equal(pills('Alerts (3) [Open]'), 1, 'a number touching a control is a count');
  assert.match(render('(Active)'), />Active</, 'parentheses are not drawn');
  assert.equal(pills('(12345678901234567890)'), 1, '20 characters is the limit');
  for (const row of [
    '(123456789012345678901)', 'Status (Active) here', 'Items (3) in cart', 'f(x)', '(Cancel) [Confirm]', '( Secondary )',
    '(o) A  ( ) B', '(-)  (+)', '( O )', '(1,234.50)', '($500)', '(5%)', '(v)', '(eye)', '(no results found, try again)', '()',
  ]) {
    assert.equal(pills(row), 0, row);
  }
});

test('draws (search), (Q), (bell) and (star) as field icons', () => {
  for (const icon of ['(search)', '(Q)', '(bell)', '(star)']) {
    const svg = renderWireframeSvg(`+--------------------------+\n| [ Find stuff     ${icon} ] |\n+--------------------------+`, { filterIdPrefix: 'ci' }).svg;
    assert.ok(!svg.includes(icon), `${icon} is not drawn as text`);
  }
});

test('checkboxes after a Label: look the same as the other checkboxes in the row', () => {
  const svg = renderWireframeSvg(`+------------------------------------------+
| Cover types:   [x] A   [x] B   [ ] C      |
+------------------------------------------+`, { palette: resolveWireframePalette('light'), filterIdPrefix: 'cb' }).svg;
  const tinted = (svg.match(/fill-opacity="0\.08"/g) ?? []).length;
  assert.equal(tinted, 3, 'all three checkboxes are tinted chips');
});

test('draws arrows of any length as arrows, with heads on the right ends', () => {
  const arrowPaths = (svg: string): number =>
    (svg.match(/stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/g) ?? []).length;
  const src = `+--------------------------------------------+
| A ----> B   C ====> D   E <-- F   G <==== H |
| I <---> J   K <===> L   M --> N   O ==> P   |
+--------------------------------------------+`;
  const svg = renderWireframeSvg(src, { filterIdPrefix: 'ar' }).svg;
  assert.equal(arrowPaths(svg), 8, 'eight arrows');
  for (const raw of ['----', '====', '--&gt;', '==&gt;', '&lt;--', '&lt;==']) {
    assert.ok(!svg.includes(raw), `${raw} is not drawn as text`);
  }
  // A plain dash rule, a box border and an in-bracket progress bar are not arrows.
  const notArrows = `+--------------------+
| ------------------ |
| [====>      ]      |
+--------------------+`;
  assert.equal(arrowPaths(renderWireframeSvg(notArrows, { filterIdPrefix: 'na' }).svg), 0);
});

test('draws standalone (+) (-) (<) (>) as round icon buttons, but not inside prose', () => {
  const count = (src: string) => {
    const svg = renderWireframeSvg(src).svg;
    return (svg.match(/stroke-width="1.4" stroke-linecap="round"/g) ?? []).length;
  };
  const icons = `+----------------------+\n| (o) Qty  (-) (+) Go  |\n+----------------------+`;
  const prose = `+----------------------+\n| Call f(+) or a(-)b   |\n+----------------------+`;
  assert.ok(count(icons) >= 2);
  assert.equal(count(prose), 0);
  const svg = renderWireframeSvg(icons).svg;
  assert.ok(!svg.includes('>(-)<') && !svg.includes('>(+)<'));
});

test('draws [+] [-] and {+} {-} as icon shapes, but keeps {x} placeholders and longer labels as text', () => {
  const svgOf = (line: string) => renderWireframeSvg(`+------------------------+\n| ${line} |\n+------------------------+`).svg;
  const strokes = (svg: string) => (svg.match(/stroke-width="1.4" stroke-linecap="round"/g) ?? []).length;
  assert.equal(strokes(svgOf('Qty  [-] 2 [+]         ')), 2);
  assert.equal(strokes(svgOf('Qty  {-} 2 {+}         ')), 2);
  assert.equal(strokes(svgOf('Hi {x} [ Add + ] {name}')), 0);
});

test('rows with only minor icon buttons use the standard height; a CTA button makes the row taller', () => {
  const h = (line: string) => {
    const frame = (l: string) => `+------------------------+\n| ${l} |\n+------------------------+`;
    const a = Number(/viewBox="0 0 \S+ (\S+)"/.exec(renderWireframeSvg(frame(line)).svg)?.[1]);
    const b = Number(/viewBox="0 0 \S+ (\S+)"/.exec(renderWireframeSvg(frame('Qty only text here   ')).svg)?.[1]);
    return a - b;
  };
  const std = h('Qty  [-] 2 [+]        ') ;
  assert.equal(std, 8, 'standard 28 vs text 20');
  assert.equal(h('Qty  (-) 2 (+)        '), 8);
  assert.equal(h('Qty  [-] 2 [ Save ]   '), 12, 'CTA row is 32 vs text 20');
});

test('draws bars as hand-drawn paths and a run of == inside a button as a continuous line', () => {
  const svg = renderWireframeSvg(`+------------------------------+\n| [=== skeleton ==]  [====--]  |\n+------------------------------+`).svg;
  const graphics = svg.match(/<g class="wf-graphics">([\s\S]*?)<\/g>/)?.[1] ?? '';
  assert.equal(graphics.includes('<rect '), false, 'bars are sketch paths, not plain rectangles');
  assert.equal(svg.includes('>===<'), false, '=== is not drawn as text');
  assert.equal(svg.includes('>==<'), false);
  assert.ok(/stroke-width="1.6" stroke-linecap="round"/.test(svg), 'the run is a line');
});

test('draws (●) as a selected radio, like (o) and (*)', () => {
  const rows = ['┌──────────────────────┐', '│ Format (●) PDF ( ) CSV │', '└──────────────────────┘'];
  const svg = renderWireframeSvg(rows.join('\n'), { palette: resolveWireframePalette('light'), filterIdPrefix: 'rd' }).svg;
  assert.ok(!svg.includes('(●)'), 'the bullet is drawn as a radio, not as text');
});

test('rounded corners ╭ ╮ ╰ ╯ make a box with bent corners; square corners stay square', () => {
  const rounded = ['╭──────────╮', '│ Revenue  │', '│ £128.4k  │', '╰──────────╯'];
  const square = rounded.map((l) => l.replace('╭', '┌').replace('╮', '┐').replace('╰', '└').replace('╯', '┘'));
  const opts = { palette: resolveWireframePalette('light'), filterIdPrefix: 'rc' };
  const a = renderWireframeSvg(rounded.join('\n'), opts);
  const b = renderWireframeSvg(square.join('\n'), opts);
  assert.equal(a.stats.boxes, 1);
  assert.equal(b.stats.boxes, 1);
  assert.ok(a.svg.includes(' rx="7"'), 'fill follows the rounded outline');
  assert.equal(a.stats.lines - b.stats.lines, 4, 'one extra bend path per corner');
  assert.ok(!b.svg.includes(' rx="7"'));
});

test('a row of bars above a corner is a connector line, not a stray tab stub', () => {
  const rows = ['┌──────┐', '│ Step │', '└──────┘', '   │', '   └──── next ────►'];
  const svg = renderWireframeSvg(rows.join('\n'), { palette: resolveWireframePalette('light'), filterIdPrefix: 'cn' }).svg;
  assert.ok(!svg.includes('>│<'), 'the connector bar is a drawn line, not text');
});

test('symbol icons and primary action boxes use the accent colour, emoji stay emoji', () => {
  const rows = [
    '┌───────────────┐ ┌───────────────┐',
    '│ ⚙ Settings 🔒 │ │ Total  £56.00 │',
    '└───────────────┘ └───────────────┘',
    '┌───────────────┐ ┌───────────────┐',
    '│  Continue  →  │ │   Pay £56.00  │',
    '└───────────────┘ └───────────────┘',
  ];
  const palette = { ...resolveWireframePalette('light'), accent: '#123abc' };
  const svg = renderWireframeSvg(rows.join('\n'), { palette, filterIdPrefix: 'ac' }).svg;
  const texts = svg.match(/<text[^>]*>[^<]*<\/text>/g) ?? [];
  const accentOf = (needle: string): boolean => texts.some((t) => t.includes(needle) && t.includes('fill="#123abc"'));
  assert.ok(accentOf('⚙'), 'symbol glyphs are accent, in text shape');
  const lock = texts.find((t) => t.includes('🔒')) ?? '';
  assert.ok(lock.includes('\uFE0F') && !lock.includes('fill='), 'a colour emoji stays an emoji, not an accent glyph');
  assert.ok(accentOf('Continue') && accentOf('Pay £56.00'), 'both action boxes are accent');
  assert.ok(!accentOf('Total'), 'plain text keeps the text colour');
});

test('an emoji counts as two columns when that is how the rows line up', () => {
  const rows = ['┌──────────────┐ ┌──────────┐', '│ 😀 😂 😍 👍  │ │ Reply    │', '│ Recent       │ │ Pin      │', '└──────────────┘ └──────────┘'];
  const r = renderWireframeSvg(rows.join('\n'), { palette: resolveWireframePalette('light'), filterIdPrefix: 'em' });
  assert.equal(r.stats.boxes, 2);
  assert.equal(r.stats.cols, 29);
});

test('a block that is mostly round text art is not previewed, even with one box in it', () => {
  const dial = [
    '   ,.-"""""""-.,',
    "  ,-'   Thu 18:42 `-.",
    ' /      21.5°      \\',
    ';     current       ;',
    ' \\     [ Edit ]    /',
    "  `-..,,___,,..-'",
    '┌────────────────┐',
    '│ Rotary : turn  │',
    '└────────────────┘',
  ].join('\n');
  assert.equal(isWireframeCodeBlock(dial, 'text'), false);
  assert.equal(isWireframeCodeBlock(PRESET_PRODUCER_SURVEY, 'text'), true);
});

test('a block of ▒ is drawn as one light filled shape, not as text', () => {
  const rows = ['┌──────────┐', '│▒▒▒▒▒▒▒▒▒▒│', '│▒▒▒▒▒▒▒▒▒▒│', '└──────────┘'];
  const svg = renderWireframeSvg(rows.join('\n'), { palette: resolveWireframePalette('light'), filterIdPrefix: 'ph' }).svg;
  assert.ok(!svg.includes('▒'), 'no hatch characters are left as text');
  assert.match(svg, /<g class="wf-graphics"><path /, 'the block is a drawn shape');
});

test('a row that is a few characters too long or short is fitted by trimming or adding blanks and ▒ runs', () => {
  const tidy = ['┌────────────────────┐', '│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒│', '│ Title        (art) │', '│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒│', '└────────────────────┘'];
  const ragged = [tidy[0], '│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒│', '│ Title        (art)      │', tidy[3], tidy[4]];
  const opts = { palette: resolveWireframePalette('light'), filterIdPrefix: 'fit' };
  const a = renderWireframeSvg(ragged.join('\n'), opts);
  const b = renderWireframeSvg(tidy.join('\n'), opts);
  assert.equal(a.stats.cols, b.stats.cols);
  assert.equal(a.stats.boxes, 1);
});

test('rows of a box that start and end on ▒ become one block, text included', () => {
  const rows = ['┌────────────┐', '│▒▒▒▒▒▒▒▒▒▒▒▒│', '│▒▒ Title   ▒▒│', '│▒▒▒▒▒▒▒▒▒▒▒▒│', '└────────────┘'];
  const svg = renderWireframeSvg(rows.join('\n'), { palette: resolveWireframePalette('light'), filterIdPrefix: 'bl' }).svg;
  assert.equal((svg.match(/<g class="wf-graphics">(<path [^>]*\/>\s*)+/g)?.[0].match(/<path /g) ?? []).length, 1, 'one filled shape');
  assert.ok(svg.includes('Title'));
});

test('large plain grids stay code blocks and rendering them stays bounded', () => {
  const grid = (rows: number, cols: number) => {
    const rule = `+${'---+'.repeat(cols)}`;
    return `${Array(rows).fill(`${rule}\n|${' x |'.repeat(cols)}`).join('\n')}\n${rule}`;
  };
  assert.equal(isWireframeCodeBlock(grid(3, 3), 'text'), true, 'a small grid is still previewed');
  const dense = Array(300).fill(`${'+-'.repeat(41)}+`).join('\n');
  for (const text of [grid(30, 10), grid(40, 12), dense]) {
    assert.equal(isWireframeCodeBlock(text, ''), false);
    const started = performance.now();
    const { stats, svg } = renderWireframeSvg(text);
    assert.ok(stats.boxes <= 2000, `boxes: ${stats.boxes}`);
    assert.ok(svg.length < 1_000_000);
    // Generous bound for slow machines; the unbounded search took seconds or ran out of memory.
    assert.ok(performance.now() - started < 1500);
  }
});
