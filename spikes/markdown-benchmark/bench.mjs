import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createPatch } from 'diff';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

// Setup minimal DOM globals for ProseMirror/TipTap/Milkdown in Node
const dom = new JSDOM('<!doctype html><html><body><div id="editor"></div></body></html>', {
  url: 'http://localhost/',
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
globalThis.Element = dom.window.Element;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window);
globalThis.dispatchEvent = dom.window.dispatchEvent.bind(dom.window);
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.Event = dom.window.Event;
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
}

const { Editor } = await import('@tiptap/core');
const { default: StarterKit } = await import('@tiptap/starter-kit');
const { Table } = await import('@tiptap/extension-table');
const { TableRow } = await import('@tiptap/extension-table-row');
const { TableHeader } = await import('@tiptap/extension-table-header');
const { TableCell } = await import('@tiptap/extension-table-cell');
const { TaskList } = await import('@tiptap/extension-task-list');
const { TaskItem } = await import('@tiptap/extension-task-item');
const { Markdown } = await import('tiptap-markdown');

const { Editor: MilkdownEditor, rootCtx, defaultValueCtx } = await import('@milkdown/core');
const { commonmark } = await import('@milkdown/preset-commonmark');
const { gfm } = await import('@milkdown/preset-gfm');
const { getMarkdown, replaceAll } = await import('@milkdown/utils');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(__dirname, 'fixtures', 'payment-settlement-spec.md');
const original = fs.readFileSync(fixturePath, 'utf8').replace(/\r\n/g, '\n');

function diffStats(a, b) {
  if (a === b) return { added: 0, removed: 0, patch: '' };
  const patch = createPatch('spec.md', a, b, 'original', 'saved', { context: 1 });
  const lines = patch.split('\n');
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) added++;
    else if (line.startsWith('-')) removed++;
  }
  return { added, removed, patch };
}

function checkPreservation(md) {
  return {
    tableConfigComment: md.includes('<!-- table-config: freeze=2 -->'),
    inlineComment: md.includes('<!-- @comment[open]: id=c-101 Confirm cutoff time with Ops -->'),
    mermaidFence: md.includes('```mermaid'),
    githubAlert: md.includes('> [!IMPORTANT]'),
    taskCheckboxes: md.includes('- [x]') && md.includes('- [ ]'),
    htmlDiagramLink: md.includes('![Settlement Sequence](./diagrams/settlement-sequence.html)'),
    escapedDollar: md.includes('\\$0.30'),
  };
}

// --- Engine 1: TipTap ---
function runTipTap() {
  const editor = new Editor({
    element: document.querySelector('#editor'),
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Markdown.configure({ html: true, transformPastedText: true }),
    ],
    content: original,
  });

  const caseA = editor.storage.markdown.getMarkdown();

  // Case B: single word edit (MUST -> SHOULD in Overview)
  const editedProse = original.replace(
    'The Settlement Engine **MUST** process all captured transactions',
    'The Settlement Engine **SHOULD** process all captured transactions'
  );
  editor.commands.setContent(editedProse);
  const caseB = editor.storage.markdown.getMarkdown();

  // Case C: single table cell edit
  const editedTable = original.replace('| `STL-004` | Payment Gateway | `capture.currency` | `currency_code` | `CHAR(3)` | No | ISO-4217 uppercase | `USD` |',
    '| `STL-004` | Payment Gateway | `capture.currency` | `currency_code` | `CHAR(3)` | No | ISO-4217 uppercase | `EUR` |');
  editor.commands.setContent(editedTable);
  const caseC = editor.storage.markdown.getMarkdown();

  editor.destroy();
  return {
    name: 'TipTap (tiptap-markdown)',
    caseA: diffStats(original, caseA),
    caseB: diffStats(original, caseB),
    caseC: diffStats(original, caseC),
    preserved: checkPreservation(caseA),
  };
}

// --- Engine 2: Milkdown ---
async function runMilkdown() {
  const root = document.createElement('div');
  document.body.appendChild(root);

  const editor = await MilkdownEditor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, original);
    })
    .use(commonmark)
    .use(gfm)
    .create();

  const caseA = editor.action(getMarkdown());

  const editedProse = original.replace(
    'The Settlement Engine **MUST** process all captured transactions',
    'The Settlement Engine **SHOULD** process all captured transactions'
  );
  editor.action(replaceAll(editedProse));
  const caseB = editor.action(getMarkdown());

  const editedTable = original.replace(
    '| `STL-004` | Payment Gateway | `capture.currency` | `currency_code` | `CHAR(3)` | No | ISO-4217 uppercase | `USD` |',
    '| `STL-004` | Payment Gateway | `capture.currency` | `currency_code` | `CHAR(3)` | No | ISO-4217 uppercase | `EUR` |'
  );
  editor.action(replaceAll(editedTable));
  const caseC = editor.action(getMarkdown());

  await editor.destroy();
  root.remove();
  return {
    name: 'Milkdown (commonmark + gfm)',
    caseA: diffStats(original, caseA),
    caseB: diffStats(original, caseB),
    caseC: diffStats(original, caseC),
    preserved: checkPreservation(caseA),
  };
}

// --- Engine 3: Surgical Section/Table Edit (Fallback Control) ---
function runSurgicalControl() {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(original);
  const lines = original.split('\n');

  function spliceNode(targetLine, replacer) {
    const node = tree.children.find(
      (n) => n.position && targetLine >= n.position.start.line && targetLine <= n.position.end.line
    );
    if (!node) throw new Error('Node not found at line ' + targetLine);
    const startIdx = node.position.start.line - 1;
    const endIdx = node.position.end.line - 1;
    const slice = lines.slice(startIdx, endIdx + 1).join('\n');
    const updatedSlice = replacer(slice).split('\n');
    const nextLines = [...lines.slice(0, startIdx), ...updatedSlice, ...lines.slice(endIdx + 1)];
    return nextLines.join('\n');
  }

  const caseA = original;
  const proseLine = lines.findIndex((l) => l.includes('The Settlement Engine **MUST** process')) + 1;
  const caseB = spliceNode(proseLine, (s) => s.replace('**MUST**', '**SHOULD**'));

  const tableLine = lines.findIndex((l) => l.includes('| `STL-004` |')) + 1;
  const caseC = spliceNode(tableLine, (s) => s.replace('| `USD` |', '| `EUR` |'));

  return {
    name: 'Surgical Section/Table Splice (Fallback)',
    caseA: diffStats(original, caseA),
    caseB: diffStats(original, caseB),
    caseC: diffStats(original, caseC),
    preserved: checkPreservation(caseA),
  };
}

const results = [];
results.push(runTipTap());
results.push(await runMilkdown());
results.push(runSurgicalControl());

console.log(JSON.stringify(results.map((r) => ({
  name: r.name,
  caseA_noop: { added: r.caseA.added, removed: r.caseA.removed },
  caseB_prose: { added: r.caseB.added, removed: r.caseB.removed },
  caseC_table: { added: r.caseC.added, removed: r.caseC.removed },
  preserved: r.preserved,
})), null, 2));

const mdLines = [
  '# Spike 1: Markdown Round-Trip Benchmark Results',
  '',
  `Fixture: \`fixtures/payment-settlement-spec.md\` (${original.split('\n').length} lines)`,
  '',
  '| Engine | Case A: No-Op (`+`/`-`) | Case B: 1-Word Prose (`+`/`-`) | Case C: 1-Cell Table (`+`/`-`) |',
  '| :--- | :--- | :--- | :--- |',
  ...results.map((r) =>
    `| ${r.name} | +${r.caseA.added} / -${r.caseA.removed} | +${r.caseB.added} / -${r.caseB.removed} | +${r.caseC.added} / -${r.caseC.removed} |`
  ),
  '',
  '## Preservation Checks (Case A)',
  '',
  '| Engine | `table-config` comment | `@comment` | `mermaid` fence | `> [!IMPORTANT]` | Task list | HTML diagram link | Escaped `\\$0.30` |',
  '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |',
  ...results.map((r) => {
    const p = r.preserved;
    const yn = (v) => (v ? 'PASS' : 'FAIL');
    return `| ${r.name} | ${yn(p.tableConfigComment)} | ${yn(p.inlineComment)} | ${yn(p.mermaidFence)} | ${yn(p.githubAlert)} | ${yn(p.taskCheckboxes)} | ${yn(p.htmlDiagramLink)} | ${yn(p.escapedDollar)} |`;
  }),
  '',
];

fs.writeFileSync(path.join(__dirname, 'RESULTS.md'), mdLines.join('\n'), 'utf8');
