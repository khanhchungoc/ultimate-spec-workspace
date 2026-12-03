import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasVsCodeViewer, matchesFilePattern } from '../src/editorAssociations.ts';

test('file patterns', () => {
  assert.ok(matchesFilePattern('*.pdf', 'docs/Brief.PDF'));
  assert.ok(matchesFilePattern('**/*.docx', 'a/b/c.docx'));
  assert.ok(matchesFilePattern('*.{doc,docx}', 'x.doc'));
  assert.ok(!matchesFilePattern('*.pdf', 'x.pdf.md'));
  assert.ok(matchesFilePattern('reports/*.pdf', 'reports/q1.pdf'));
  assert.ok(!matchesFilePattern('reports/*.pdf', 'other/q1.pdf'));
});

const pdfPlugin = { viewType: 'pdf.preview', selector: [{ filenamePattern: '*.pdf' }] };

test('an installed extension with an editor for the type', () => {
  assert.equal(hasVsCodeViewer('a.pdf', {}, [pdfPlugin]), true);
  assert.equal(hasVsCodeViewer('a.docx', {}, [pdfPlugin]), false);
  assert.equal(hasVsCodeViewer('a.pdf', {}, [{ ...pdfPlugin, priority: 'option' }]), false);
  assert.equal(hasVsCodeViewer('a.pdf', {}, [pdfPlugin], ['pdf.preview']), false);
});

test("the user's Open With choice wins", () => {
  assert.equal(hasVsCodeViewer('a.docx', { '*.docx': 'docx.viewer' }, []), true);
  assert.equal(hasVsCodeViewer('a.pdf', { '*.pdf': 'default' }, [pdfPlugin]), false);
  assert.equal(hasVsCodeViewer('a.pdf', [{ viewType: 'x', filenamePattern: '*.pdf' }], []), true);
});
