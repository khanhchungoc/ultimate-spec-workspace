# Plan: ASCII Wireframe Preview

Status: Approved, ready to implement (2026-12-16)
Repo: `ultimate-spec-workspace`
Branch: `feat/ascii-wireframe-preview` (worktree from `origin/main`)
Spec: [ascii-wireframe-preview-spec.md](./ascii-wireframe-preview-spec.md)

## 1. Architecture Choice

Keep wireframes as `SpecBlock.type === 'code'` and enhance them in `packages/ui-core/src/ui/app.ts` using the existing Gherkin code-block pattern (instead of adding a new `DiagramKind` to `diagramRouter.ts`).

Why this fits every approved requirement with the smallest change:

- **Click-to-edit works natively:** The `docEl` click listener (`app.ts:7718-7750`) already opens `openBlockEditor` for `block.type === 'code'`, showing the raw Markdown fence and preserving `lang` (`text` or `''`) with `+0/-0` untouched diffs.
- **Diff mode works natively:** `app.ts:8315` renders `renderDiffBlockHtml` line-by-line for `activeDiff && !activeDiff.isDiagram`, with Accept/Reject actions and click-to-accept editing (disabled in commit compare).
- **Citation (review mode) works natively:** `findReviewHoverTarget` highlights the `.sb-block` wrapper and `addReviewNoteFromClick` quotes `block.raw` with exact `startLine..endLine`.
- **HTML export stays untouched (Q4):** `parser.ts`, `diagramRouter.ts`, and `htmlExporter.ts` require zero changes.
- **Zero adapter changes:** Both `packages/web` and `packages/ide-ext` consume `packages/ui-core` through `StorageAdapter`.

## 2. File-by-File Changes

### 2.1 New Files

1. `packages/ui-core/src/markdown/asciiWireframe.ts`
   - Constants: `DEFAULT_WIREFRAME_THRESHOLD = 4`, `WIREFRAME_MAX_ROWS = 300`, `WIREFRAME_MAX_COLS = 300`, `WIREFRAME_MAX_CELLS = 25_000`.
   - Types: `WireframeDetection`, `WireframeScreen`, `WireframePalette`, `WireframeRenderOptions` (`theme: 'light' | 'dark'`, optional `palette?: Partial<WireframePalette>`), `WireframeRenderResult`.
   - Functions:
     - `isWireframeFenceLang(lang: string | null | undefined): boolean` (true only for `'text'` or `''`).
     - `isWithinWireframeLimits(text: string): boolean`.
     - `detectWireframe(text: string, threshold?: number): WireframeDetection`.
     - `isWireframeCodeBlock(code: string, lang: string | null | undefined): boolean` (checks lang, `!isGherkinBlock`, size limits, and `detectWireframe`).
     - `splitIntoScreens(rawText: string): WireframeScreen[]`.
     - `resolveWireframePalette(theme: 'light' | 'dark', computed?: CSSStyleDeclaration | null): WireframePalette` (returns concrete colors from computed `--sb-*` tokens or `semantic.css` light/dark fallbacks).
     - `renderWireframeSvg(ascii: string, options?: WireframeRenderOptions): WireframeRenderResult`.
     - `renderWireframeBlock(rawCode: string, options?: WireframeRenderOptions): { screens: Array<{ title: string; svg: string }>; combinedSvg: string }`.
   - Deterministic wiggly sketch helpers:
     - `sketchLinePath(x1, y1, x2, y2, amplitude, seed)`
     - `sketchRectPath(x, y, w, h, rx, amplitude, seed)`
   - Reuse `escapeHtml` from `./renderer.ts` and `isGherkinBlock` from `./gherkin.ts`.
   - Sanitize every generated SVG with `DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } })` when `window` and `document` exist.
   - Fixes from Spec Section 4: unique monotonic `wf-shadow-<n>` filter IDs, semantic `--sb-*` token defaults (with concrete fallback hexes), remove `hl\s*=` from muted check, BFS connected-component grouping for `isChartGlyph` polylines, UTF-16-to-code-point index mapping when `rowStr.length !== cols`, and `300 x 300` / `25,000` cell guard.

2. `packages/ui-core/test/asciiWireframe.test.ts`
   - All 6 `WireMD` presets as test fixtures.
   - Tests:
     - Detection passes on all 6 presets for `text` and `''` fences.
     - Rejects `ascii`, `wireframe`, `mermaid`, `ts`, `json`, `gherkin` fences.
     - Rejects plain text, Markdown tables, directory trees (`├──`, `└──`), and blocks exceeding size limits.
     - `splitIntoScreens` handles single-screen, multi-screen, and nested tables.
     - Deterministic output (same input + same `filterIdPrefix` produces identical SVG) and unique default `wf-shadow-*` IDs.
     - Wiggly `<path>` elements generated for structural lines and `[...]` controls.
     - Controls rendered: split button separator, nested tag chips, toggles, radios, sliders, progress bars, sparklines, vertical bars, floating modal shadow.
     - Two separate line charts produce two `<polyline>` elements.
     - Emoji (surrogate pair) earlier on a line does not shift slider/progress bar columns.
     - `hl =` is not dimmed.
     - `resolveWireframePalette('light')` and `resolveWireframePalette('dark')` return distinct concrete colors with no `var(...)`.
     - Untrusted text (`<script>`, `<img onerror=...>`) is escaped cleanly.

### 2.2 Modified Files

1. `packages/ui-core/src/ui/app.ts`
   - Import `isWireframeCodeBlock`, `renderWireframeBlock`, `resolveWireframePalette` from `../markdown/asciiWireframe.ts`.
   - Add `const wireframeRawBlocks = new Set<string>();` next to `gherkinTableBlocks` (line 621).
   - In `computeBlockRenderKey` (`extraKey` at line 8286): include `'wf:raw'` when `wireframeRawBlocks.has(block.id)` so toggling between preview and raw ASCII always re-renders without losing reuse on untouched blocks.
   - In the `docEl` click handler (line 7734): ignore clicks inside `.sb-wireframe-actions`.
   - In `REVIEW_PASSTHROUGH` (line 10718): append `.sb-wireframe-actions` so review clicks on toolbar buttons do not create stray citations.
   - In the `else` branch right after Gherkin (line 8799): add `else if (block.type === 'code' && isWireframeCodeBlock(block.value ?? '', block.lang))`:
     - Build hover actions bar (`.sb-wireframe-actions`) with `ASCII` / `Preview` toggle button and `Copy SVG` icon button (each calling `e.stopPropagation()`).
     - When `wireframeRawBlocks.has(block.id)`: render `renderBlockHtml(block)`, append `.sb-wireframe-actions` to `pre.spec-code`.
     - Otherwise: call `renderWireframeBlock(block.value ?? '')`, wrap screens in `.sb-wireframe-preview` with `.sb-wireframe-screen` and `.sb-wireframe-screen-title`, append `.sb-wireframe-actions`, add `.sb-wireframe-wrap` class to `wrapper`.
     - If `renderWireframeBlock` throws or returns empty screens, fall back to `renderBlockHtml(block)`.
     - On `Copy SVG` click: resolve palette via `resolveWireframePalette(resolveEffectiveTheme(), getComputedStyle(wrapper))`, render `combinedSvg` with that concrete palette, call `adapter.copyToClipboard(combinedSvg, 'SVG copied')`, and call `flashStatus('Copied SVG')`.

2. `packages/ui-core/src/styles/spec-browser.css`
   - Reuse `.sb-gherkin-actions` positioning and reveal rules (share selector or add `.sb-wireframe-actions` right beside `.sb-gherkin-actions`).
   - Add minimal styles for `.sb-wireframe-wrap`, `.sb-wireframe-preview`, `.sb-wireframe-screen`, `.sb-wireframe-screen-title`, and `.sb-wireframe-preview svg` using only existing `--sb-*` and `--space-*` / `--radius-*` tokens.
   - Add `cursor: pointer` (or `cursor: text` matching other editable blocks) on `.sb-wireframe-preview` when not in `.sb-review-mode`, plus visible `2px solid var(--sb-focus)` focus ring and subtle border hover tint.

## 3. Verification

- Run `npm test --workspace=packages/ui-core` (verifies `asciiWireframe.test.ts` and `designTokens.test.ts`).
- Run `npm run build --workspace=packages/ui-core`.
- Verify `git diff` is minimal and no unrelated files were modified.
