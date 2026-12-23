# Spec: ASCII Wireframe Preview

Status: Approved decisions incorporated (2026-12-16)
Repo: `ultimate-spec-workspace` (`packages/ui-core`)
Related plan: [ascii-wireframe-preview-plan.md](./ascii-wireframe-preview-plan.md)
Source input: `WireMD` standalone HTML prototype

## 1. Goal

Render fenced ASCII and Unicode box-drawing wireframes in Markdown specs as preview-only, hand-drawn (wiggly sketch) SVG diagrams inside the Spec Browser. Keep the original Markdown file untouched on disk. Clicking a wireframe opens the raw Markdown block editor. Support both the web app (`packages/web`) and the VS Code extension (`packages/ide-ext`) with zero new third-party dependencies.

## 2. Approved Decisions

| # | Question | Decision |
|---|---|---|
| Q1 | Expose `Vector / Sketch` and `Compact / Relaxed / Airy` toggles in v1? | **No.** Use **wiggly sketch lines** and `relaxed` density as the single default style in v1. |
| Q2 | Support an explicit ```` ```wireframe ```` fence tag? | **No.** Auto-detect only from ```` ```text ```` or untagged ```` ``` ```` fenced blocks. Ignore `ascii`, `wireframe`, and all other language tags. |
| Q3 | Auto-detect unfenced raw ASCII boxes? | **No.** Fenced blocks only. |
| Q4 | Render wireframes inside standalone HTML export (`htmlExporter.ts`)? | **No.** Leave HTML export unchanged (plain code blocks). |
| Q5 | Resolve concrete theme colors when using `Copy SVG`? | **Yes.** `Copy SVG` outputs concrete hex/rgb colors matching the active light or dark theme so pasted SVGs render accurately in Figma and external browsers. |

## 3. User Experience

### 3.1 Automatic Detection

The renderer inspects fenced code blocks (`SpecBlock.type === 'code'`) with these rules:

- Language tag (trimmed, lowercase) must be `'text'` or `''` (empty). Any other language tag (including `'ascii'` and `'wireframe'`) stays a normal code block.
- Skip blocks matched by `isGherkinBlock`.
- Skip blocks exceeding the safety size cap (`300` rows, `300` columns, or `25,000` total cells).
- Run `detectWireframe(value, 4)`. If the block has at least 3 non-empty lines and scores `4` or higher out of `11`, render it as a wireframe preview. Otherwise, keep it as a normal code block.

The detector uses the 6 weighted signals from the `WireMD` prototype:

- Horizontal border run (`+---+`, `┌───┐`, `╔═══╗`): `+3`
- Vertical outer frame pair (`|...|`, `│...│`): `+2`
- Unicode box-drawing character: `+3`
- Bracketed control (`[...]`): `+1`
- Multiple pipe columns (`|...|...|`): `+1`
- Checkbox or radio token (`[ ]`, `[x]`, `[-]`, `(o)`, `( )`): `+1`

### 3.2 One Block, One Picture

A fenced block always renders as one SVG. Blank lines and caption lines do not split it into screens. A titled border such as `┌─ Modal ─┐` keeps its box, and the label is drawn on the top line.

Ragged input is tolerated. Top to bottom, each row edge (`|`, `┘`, `┴`) that continues a row above moves up to 3 columns onto its partner by trimming or adding blank space. Corners that only start downward (`┌`, `┬`) are the reference and do not move.

### 3.3 Wiggly Sketch Style and Visual Elements

All structural borders, divider lines, and `[...]` control rectangles use **deterministic wiggly sketch paths** (subtle seeded quadratic Bezier curves with round caps and joins):

- Structural lines use gentle perpendicular wobble (about `0.85px` amplitude, `~22px` segments).
- Control rectangles (`[...]`) use lighter wobble (about `0.5px` amplitude) so inline monospace labels stay crisp and legible.
- Small geometry (radio dots, toggle knobs, sparkline bars, and all text) stays un-wobbled for readability.
- Because the wobble seed comes from each element's grid coordinates, repeated renders are identical with zero jitter.
- No `<feTurbulence>` or `<feDisplacementMap>` filters are used, so lines remain sharp at any zoom level and survive `DOMPurify` and external SVG editors cleanly.

Supported elements (from the `WireMD` engine):

- Closed boxes, nested boxes, and floating modals or popups (muted backdrop fill on the outer frame, soft drop shadow on floating boxes).
- Continuous merged horizontal and vertical lines, including T-abutment connections for overlapping popups.
- Uniform rounded rectangles for `[...]` controls preserving exact monospace text.
- Split buttons and dropdown separators inside brackets (for example `[Jump Now |v]`, `[ Pilot |v ]`).
- Nested tag chips inside brackets (for example `[ [Hoverboard x] [Jacket x] + Add... ]`).
- Pill toggles (`[  |O]`, `[O|  ]`, and parenthesized toggles of length 5 or more such as `( O )`).
- Status and count pills: a tight `(Active)` or `(3)` of up to 20 characters at a cell edge or with 2 or more spaces on each side. A number that touches a control, such as `(3) [Inbox]`, is also a pill. Inline prose, field icon words such as `(eye)`, and amounts such as `(1,234.50)` stay text.
- Radio buttons (`( )`, `(o)`, `(O)`, `(*)`).
- Range sliders and audio scrubbers (`├───●───┤`, `[====(O)----]`, `[---o--]`).
- Horizontal progress bars (ASCII `[====--]`, `[========]` and Unicode `████░░`).
- Vertical bar charts (`█` primary, `░` secondary) merged into solid bars.
- Inline sparklines (`▁▂▃▄▅▆▇█` runs of 3 or more with at least one fractional block).
- Connected line charts (`╱`, `╲`, `●`, `─`), grouped by connected component so separate charts do not join.

### 3.4 Locked Preview, Editing, Citation, and Diff Mode

- **Locked preview (normal mode):** Clicking the rendered wireframe preview does not open the editor (cursor is `default`). The top-right floating action bar (`.sb-wireframe-actions`) sits just above the top-right edge (`top: -28px; right: 0;`), matching the table fullscreen (`.sb-table-spotlight-btn`) placement. It appears on hover, keyboard focus-within, and always on touch devices (`@media (hover: none)`), and contains:
  - **ASCII / Preview toggle:** Switches the block between rendered SVG preview and read-only raw `<pre class="spec-code">` view without opening the editor or editing the file.
  - **Copy SVG:** Copies the rendered SVG with concrete colors resolved for the active theme via `adapter.copyToClipboard`.
  - **Edit button:** Opens the existing inline raw Markdown block editor (`openBlockEditor`), showing the raw fenced code block text. Saving writes a surgical line-range splice (`+0/-0` diff on untouched lines) preserving the original fence language (`text` or empty). Hidden during edit mode and Cite mode.
- **Citation (Review Mode / Cite for Chat):**
  - Hovering a wireframe block highlights the entire `.sb-block` wrapper via `findReviewHoverTarget`.
  - Clicking a wireframe block during review mode calls `addReviewNoteFromClick`, creating a standard whole-block note quoting `block.raw` (the original Markdown/ASCII source) with exact `startLine..endLine`. It does not open the editor.
  - `.sb-wireframe-actions` is added to `REVIEW_PASSTHROUGH` so clicking `ASCII` or `Copy SVG` does not create a stray citation.
- **Diff mode (external changes and commit compare):**
  - Because wireframes remain `SpecBlock.type === 'code'`, `activeDiff` in `app.ts` renders the existing line-by-line code diff (`renderDiffBlockHtml`) with Accept/Reject actions and click-to-accept editing (disabled in read-only commit compare).
  - Once accepted or when no diff is active, the block returns to its rendered SVG wireframe preview.

### 3.5 Theming and Accessibility (Reusing Existing Tokens)

Live rendered SVGs reuse existing semantic tokens from `packages/ui-core/src/styles/tokens/semantic.css` and `primitives.css` directly (zero hardcoded `--vscode-*` variables, so light, dark, high-contrast, forced-colors, and custom VS Code themes update live without re-rendering):

| Wireframe role | Existing token | Light fallback | Dark fallback |
|---|---|---|---|
| Canvas and box surface | `var(--sb-bg)` | `#ffffff` | `#141415` |
| Outer backdrop (behind floating modal) | `var(--sb-raised)` | `#f1f5f9` | `#232325` |
| Nested inset surface (depth >= 2) | `var(--sb-surface)` | `#f8fafc` | `#19191b` |
| Primary text | `var(--sb-fg)` | `#0f172a` | `#ededed` |
| Muted text and structural stroke | `var(--sb-secondary)` | `#475569` | `#a1a1a6` |
| Control (`[...]`) stroke | `var(--sb-muted)` | `#59677b` | `#94949c` |
| Split-button internal separator | `var(--sb-quote-border)` | `rgba(15, 23, 42, 0.22)` | `rgba(237, 237, 237, 0.28)` |
| Nested tag chip fill / stroke | `var(--sb-toggle-bg)` / `var(--sb-toggle-border)` | `rgba(37, 99, 235, 0.14)` / `rgba(37, 99, 235, 0.55)` | `rgba(96, 165, 250, 0.18)` / `rgba(96, 165, 250, 0.6)` |
| Accent (radio, toggle on, slider, line chart) | `var(--sb-accent)` | `#2563eb` | `#3b82f6` |
| Track / inactive bar / secondary chart bar | `var(--sb-badge-bg)` | `rgba(15, 23, 42, 0.08)` | `rgba(237, 237, 237, 0.12)` |
| Progress fill / primary chart bar | `var(--sb-secondary)` | `#475569` | `#a1a1a6` |
| Focus ring | `var(--sb-focus)` | `#2563eb` | `#3b82f6` |
| Monospace font | `var(--sb-font-mono)` | `ui-monospace, monospace` | `ui-monospace, monospace` |

All body and muted text pairs stay above `4.5:1` contrast (`--sb-fg` and `--sb-secondary` on `--sb-bg` exceed `7:1` in both themes). When `Copy SVG` runs, the app resolves the computed CSS values from the wrapper element (falling back to the matching `light` or `dark` values above) so pasted SVGs carry concrete colors.

### 3.6 Security and Guardrails

- **Size cap:** Blocks over `300` rows, `300` columns, or `25,000` cells stay plain code blocks.
- **Error fallback:** If rendering throws or produces empty output, display the plain `<pre class="spec-code">` block.
- **Sanitization:** Pass every generated SVG through `DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } })` when a browser DOM is available (matching `renderer.ts:200` and `app.ts:10322`). Escape all text with `escapeHtml` from `packages/ui-core/src/markdown/renderer.ts`.
- **Unique filter IDs:** Use a monotonic counter (`wf-shadow-<n>`) for each SVG's floating-modal `<filter>`.
- **CSP compatibility:** Pure static SVG with no `<script>` or `on*` attributes. Compatible with both `packages/web/index.html` and `packages/ide-ext/src/extension.ts` CSP headers.

## 4. Prototype Reuse Matrix

| Prototype part | Decision | Target or reason |
|---|---|---|
| `DETECTION_PATTERNS`, `detectWireframe` | **Reuse** | Port to `packages/ui-core/src/markdown/asciiWireframe.ts`. Restrict to `text` and `''` fences via `isWireframeCodeBlock`. |
| `renderGridSVG` | **Reuse and adapt** | Port to TypeScript. Replace dashed sketch mode with deterministic wiggly quadratic Bezier paths. Fix unique filter IDs, semantic theme tokens, `DOMPurify`, preset-specific `hl =` regex, size cap, multi-chart connected-component grouping, and UTF-16 offset mapping. |
| `PRESETS` (6 sample wireframes) | **Reuse in tests only** | Store in `packages/ui-core/test/asciiWireframe.test.ts`. |
| `escapeHtml` | **Discard** | Reuse `escapeHtml` from `packages/ui-core/src/markdown/renderer.ts`. |
| `autoFenceRawWireframes` | **Discard** | Rejected in Q3; shifts source line numbers. |
| `renderMarkdown`, Tailwind CDN, Google Fonts CDN, HTML shell | **Discard** | App already uses `unified`, `remark`, plain CSS, and bundled fonts. |
| 4-tab debug card, threshold slider, style/density toggles | **Discard** | Rejected in Q1; replaced by lightweight `.sb-wireframe-actions` hover bar (`ASCII / Preview` and `Copy SVG`). |

## 5. Out of Scope (v1)

- `Vector / Sketch` and `Compact / Relaxed / Airy` UI controls.
- Explicit ```` ```wireframe ```` or ```` ```ascii ```` fence triggers.
- Unfenced raw ASCII detection.
- Standalone HTML export rendering.
- Pan/zoom canvas, fullscreen lightbox, or direct drag-and-drop editing of wireframes.
