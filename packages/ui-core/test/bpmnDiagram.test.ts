import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUltimateBpmnHtml } from '../src/diagrams/ultimateDiagram/renderer.ts';
import { mountBpmnDiagram } from '../src/diagrams/bpmnDiagram.ts';
import { mountDiagramCard } from '../src/diagrams/diagramRouter.ts';
import { SANDBOX_CSP_META } from '../src/diagrams/htmlPreview.ts';

class MockClassList {
  private set = new Set<string>();
  syncFromClassName(className: string): void {
    this.set = new Set(className.split(/\s+/).filter(Boolean));
  }
  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
  }
  toggle(token: string, force?: boolean): boolean {
    if (force === true) {
      this.set.add(token);
      return true;
    }
    if (force === false) {
      this.set.delete(token);
      return false;
    }
    if (this.set.has(token)) {
      this.set.delete(token);
      return false;
    }
    this.set.add(token);
    return true;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockElement {
  tagName: string;
  ownerDocument: MockDocument;
  children: MockElement[] = [];
  parentNode: MockElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(ev: unknown) => void>>();
  style: Record<string, string> = {};
  classList = new MockClassList();
  hidden = false;
  tabIndex = 0;
  type = '';
  srcdoc = '';
  contentWindow: { postMessage: (msg: unknown, origin: string) => void } | null = null;
  posted: unknown[] = [];
  private _className = '';
  private _textContent = '';
  private _innerHTML = '';

  constructor(tagName: string, doc: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
    if (this.tagName === 'IFRAME') {
      this.contentWindow = {
        postMessage: (msg: unknown) => {
          this.posted.push(msg);
        },
      };
    }
  }

  get className(): string {
    return this._className;
  }
  set className(val: string) {
    this._className = val;
    this.classList.syncFromClassName(val);
  }

  get textContent(): string {
    return this._textContent + this.children.map((c) => c.textContent).join('');
  }
  set textContent(val: string) {
    this._textContent = val;
    this.children = [];
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(val: string) {
    this._innerHTML = val;
    this.children = [];
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  prepend(...nodes: MockElement[]): void {
    for (const n of nodes) n.remove();
    this.children = [...nodes, ...this.children];
    for (const n of nodes) n.parentNode = this;
  }

  append(...nodes: MockElement[]): void {
    for (const n of nodes) this.appendChild(n);
  }

  appendChild(child: MockElement): MockElement {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: MockElement[]): void {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  addEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (ev: unknown) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((l) => l !== listener));
  }

  findAll(predicate: (el: MockElement) => boolean): MockElement[] {
    const out: MockElement[] = [];
    if (predicate(this)) out.push(this);
    for (const child of this.children) out.push(...child.findAll(predicate));
    return out;
  }
}

class MockDocument {
  body: MockElement;
  defaultView: unknown = null;
  fullscreenElement: MockElement | null = null;
  activeElement: MockElement | null = null;
  constructor() {
    this.body = new MockElement('body', this);
  }
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

const MINIMAL_BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="defs" targetNamespace="urn:example:min">
  <process id="p1" name="Order Flow" isExecutable="false">
    <startEvent id="start" name="Start"/>
    <userTask id="review" name="Review order"/>
    <endEvent id="end" name="Done"/>
    <sequenceFlow id="f1" sourceRef="start" targetRef="review"/>
    <sequenceFlow id="f2" sourceRef="review" targetRef="end"/>
  </process>
</definitions>`;

const COLLAB_BPMN = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="defs" targetNamespace="urn:example:claim">
  <collaboration id="collab" name="Insurance Claim Handling">
    <participant id="insurer" name="Insurer" processRef="claim"/>
    <participant id="customer" name="Customer"/>
    <messageFlow id="m_submit" name="Claim form" sourceRef="customer" targetRef="received"/>
  </collaboration>
  <process id="claim" isExecutable="false">
    <laneSet id="lanes">
      <lane id="handler" name="Claim Handler">
        <flowNodeRef>received</flowNodeRef>
        <flowNodeRef>register</flowNodeRef>
        <flowNodeRef>closed</flowNodeRef>
      </lane>
    </laneSet>
    <startEvent id="received" name="Claim received"/>
    <userTask id="register" name="Register claim"/>
    <boundaryEvent id="withdrawn" name="Withdrawn" attachedToRef="register">
      <messageEventDefinition id="withdrawn_def"/>
    </boundaryEvent>
    <endEvent id="closed" name="Claim closed"/>
    <sequenceFlow id="f1" sourceRef="received" targetRef="register"/>
    <sequenceFlow id="f2" sourceRef="register" targetRef="closed"/>
  </process>
</definitions>`;

function extractDiagramData(html: string): Record<string, unknown> {
  const m = /<script id="diagram-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'expected #diagram-data script');
  return JSON.parse(m[1].replace(/<\\\//g, '</')) as Record<string, unknown>;
}

test('buildUltimateBpmnHtml builds self-contained laid-out HTML for valid BPMN XML', async () => {
  const built = await buildUltimateBpmnHtml(MINIMAL_BPMN, { theme: 'dark' });
  assert.equal(built.title, 'Order Flow');
  assert.ok(built.html.includes('data-theme","dark"'));
  assert.ok(built.html.includes('Order Flow'));
  assert.ok(!built.html.includes('__SB_DATA__'));
  assert.ok(!built.html.includes('__SB_TITLE__'));
  assert.ok(!built.html.includes('__SB_THEME__'));
  assert.doesNotMatch(built.html, /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|127\.0\.0\.1/);

  const data = extractDiagramData(built.html);
  assert.equal(data.diagramType, 'bpmn');
  assert.ok(data.geo && typeof data.geo === 'object', 'expected layout geometry on BPMN data');

  const collabBuilt = await buildUltimateBpmnHtml(COLLAB_BPMN, { theme: 'light' });
  assert.equal(collabBuilt.title, 'Insurance Claim Handling');
  const collabData = extractDiagramData(collabBuilt.html);
  assert.equal(Array.isArray(collabData.participants), true);
  assert.equal((collabData.participants as unknown[]).length, 1);
  assert.equal((collabData.messages as unknown[]).length, 1);
});

test('buildUltimateBpmnHtml rejects damaged XML and unsafe <!DOCTYPE> declarations with BpmnError', async () => {
  await assert.rejects(
    () => buildUltimateBpmnHtml('<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><unclosed></definitions>'),
    (err: unknown) => err instanceof Error && err.name === 'BpmnError' && err.message.length > 0
  );

  await assert.rejects(
    () =>
      buildUltimateBpmnHtml(
        '<?xml version="1.0"?><!DOCTYPE definitions [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><definitions/>'
      ),
    (err: unknown) => err instanceof Error && err.name === 'BpmnError' && /DOCTYPE/i.test(err.message)
  );
});

test('mountBpmnDiagram mounts read-only sandboxed iframe, supports setTheme and updateContent', async () => {
  const doc = new MockDocument() as unknown as Document;
  const host = doc.createElement('div');

  const handle = mountDiagramCard(
    host,
    { kind: 'bpmn', source: 'embed', title: 'Claim', path: './claim.bpmn' },
    COLLAB_BPMN,
    { theme: 'light', fill: true }
  );

  await new Promise((r) => setTimeout(r, 30));

  const card = handle.getCard() as unknown as MockElement;
  assert.equal(card.classList.contains('sb-diagram-fill'), true);
  assert.equal(handle.isDirty(), false);
  assert.equal(await handle.requestSave(), true);

  const iframe = handle.getIframe() as unknown as MockElement | null;
  assert.ok(iframe, 'expected BPMN iframe');
  assert.equal(iframe.getAttribute('sandbox'), 'allow-scripts allow-downloads');
  assert.equal(iframe.getAttribute('sandbox')?.includes('allow-same-origin'), false);
  assert.equal(iframe.getAttribute('data-ultimate-kind'), 'bpmn');
  assert.ok(iframe.srcdoc.includes(SANDBOX_CSP_META));
  assert.ok(iframe.srcdoc.includes('Insurance Claim Handling'));
  const editBtns = card.findAll((el) => el.classList.contains('sb-diagram-edit-btn'));
  assert.ok(editBtns.every((b) => b.hidden === true), 'expected Edit button to be hidden for read-only BPMN');

  handle.setTheme?.('dark');
  assert.deepEqual(iframe.posted, [{ type: 'set-theme', theme: 'dark' }]);

  handle.updateContent(MINIMAL_BPMN);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(iframe.srcdoc.includes('Order Flow'));

  handle.destroy();
});

test('mountBpmnDiagram renders safe error + raw XML on missing or damaged content and recovers on updateContent', async () => {
  const doc = new MockDocument() as unknown as Document;
  const host = doc.createElement('div');

  const handle = mountBpmnDiagram(host, { path: './broken.bpmn', content: undefined }, { standalone: true });
  assert.equal(handle.getIframe(), null);
  const card = handle.getCard() as unknown as MockElement;
  const initialAlerts = card.findAll((el) => el.classList.contains('sb-diagram-bpmn-error'));
  assert.equal(initialAlerts.length, 1);
  assert.match(initialAlerts[0].textContent, /missing/i);

  const xssBroken = '<definitions><script>alert(1)</script>';
  handle.updateContent(xssBroken);
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(handle.getIframe(), null);
  const errorAlerts = card.findAll((el) => el.classList.contains('sb-diagram-bpmn-error'));
  assert.equal(errorAlerts.length, 1);
  assert.ok(errorAlerts[0].textContent.length > 0);
  const codeEls = card.findAll((el) => el.tagName === 'CODE');
  assert.equal(codeEls.length, 1);
  assert.equal(codeEls[0].textContent, xssBroken);
  assert.equal(card.findAll((el) => el.tagName === 'SCRIPT').length, 0);

  handle.updateContent(MINIMAL_BPMN);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(handle.getIframe(), 'expected BPMN iframe after valid updateContent');

  handle.destroy();
});
