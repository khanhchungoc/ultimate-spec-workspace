import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WIREFRAME_THRESHOLD,
  WIREFRAME_MAX_ROWS,
  detectWireframe,
  isWireframeCodeBlock,
  isWireframeFenceLang,
  isWithinWireframeLimits,
  renderWireframeBlock,
  renderWireframeSvg,
  resolveWireframePalette,
  splitIntoScreens,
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
│ ←  ⌂ › nto-source › [...] › specs      │
│              ┌───────────────────────┐ │
│    › user-st │ .workspace            │ │
│ 337556-prici │  └ cp-rework-project- │ │
├──────────────┤    base               ├─┤
│ ≡ 337556-pri └───────────────────────┘ │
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

test('splits multi-screen block and keeps nested tables intact', () => {
  const multi = splitIntoScreens(PRESET_MULTI_SCREEN);
  assert.equal(multi.length, 2);
  assert.equal(multi[0].title, 'Screen 1: Empty State Dialog');
  assert.equal(multi[1].title, 'Screen 2: Quick Settings');

  const singleWithTable = splitIntoScreens(PRESET_PRODUCER_SURVEY);
  assert.equal(singleWithTable.length, 1);
});

test('renders deterministic wiggly sketch paths and unique shadow filter IDs', () => {
  const a = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'fixed' });
  const b = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'fixed' });
  assert.equal(a.svg, b.svg);
  assert.ok(a.svg.includes('<path d="M'), 'expected wiggly sketch <path> elements');
  assert.ok(a.svg.includes('Q'), 'expected quadratic Bezier wobble segments');
  assert.ok(a.svg.includes('id="fixed"'), 'expected floating modal shadow filter');
  assert.ok(a.stats.floatingBoxes >= 1);

  const u1 = renderWireframeSvg(PRESET_CONFIRM_REJECT);
  const u2 = renderWireframeSvg(PRESET_CONFIRM_REJECT);
  const id1 = u1.svg.match(/id="(wf-shadow-\d+)"/)?.[1];
  const id2 = u2.svg.match(/id="(wf-shadow-\d+)"/)?.[1];
  assert.ok(id1 && id2 && id1 !== id2, `expected unique filter IDs, got ${id1} vs ${id2}`);
});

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
  assert.equal((analytics.svg.match(/<polyline /g) ?? []).length, 1);
});

test('keeps two separate line charts as two distinct polylines', () => {
  const twoCharts = `+-----------------------------------------------+
|  10 │   ●──╱ ╲       │  10 │   ●──╱ ╲         |
|   5 │ ╱       ╲──●   │   5 │ ╱       ╲──●     |
|   0 └─────────────   │   0 └─────────────     |
+-----------------------------------------------+`;
  const res = renderWireframeSvg(twoCharts, { filterIdPrefix: 'tc' });
  assert.equal((res.svg.match(/<polyline /g) ?? []).length, 2);
});

test('maps UTF-16 offsets accurately when a line contains surrogate-pair emoji', () => {
  const withEmoji = `+----------------------------------+
| 🚀 Status: [====--] ok           |
+----------------------------------+`;
  const withoutEmoji = `+----------------------------------+
| X Status: [====--] ok            |
+----------------------------------+`;
  const r1 = renderWireframeSvg(withEmoji, { filterIdPrefix: 'e1' });
  const r2 = renderWireframeSvg(withoutEmoji, { filterIdPrefix: 'e2' });
  assert.equal(r1.stats.progressBars, 1);
  assert.equal(r2.stats.progressBars, 1);
  // Both progress bars start at the exact same code-point column
  const barX1 = r1.svg.match(/<g class="wf-graphics"><rect x="([\d.]+)"/)?.[1];
  const barX2 = r2.svg.match(/<g class="wf-graphics"><rect x="([\d.]+)"/)?.[1];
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

  const block = renderWireframeBlock(PRESET_MULTI_SCREEN, { palette: dark, filterIdPrefix: 'blk' });
  assert.equal(block.screens.length, 2);
  assert.equal(block.combinedSvg.includes('var('), false);
});

test('does not stack drop shadows on table cells or nested modal inputs', () => {
  const modal = renderWireframeSvg(PRESET_CONFIRM_REJECT, { filterIdPrefix: 'm' });
  assert.equal((modal.svg.match(/filter="url\(#m\)"/g) ?? []).length, 1);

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
  assert.equal((tbl.svg.match(/filter="url\(#t\)"/g) ?? []).length, 0);
  assert.ok(tbl.svg.includes('fill="#f8fafc"'), 'expected subtle insetFill on table header cells');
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

test('vertical table separators span full row height and buttons are semi-bold', () => {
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
  // Header row 3 centre is y=24+3*28+14=122; the separator must start at its top edge (108), not mid-row.
  assert.ok(ys.some((y) => Math.abs(y - 108) < 3), `separator should start at row top, got ${ys.join(',')}`);
  assert.match(res.svg, /font-weight="600"[^>]*>Create</);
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
  assert.equal((svg.match(/stroke-width="1.6" stroke-linecap="round" \/>/g) ?? []).length, 3, 'three close crosses');
  assert.ok(svg.includes('Size 3 x 4'), 'x in plain text stays text');
  assert.ok(!svg.includes('>x<') && !svg.includes('>X<'), 'button x is not left as text');
  assert.ok(svg.includes('>Hoverboard<'), 'chip label still drawn');
});
