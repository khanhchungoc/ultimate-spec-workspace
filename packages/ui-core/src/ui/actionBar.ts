import { iconSvg, type IconName } from './icons.ts';
import type { ConvertSyntaxKind, InsertSyntaxKind } from '../markdown/syntaxTransform.ts';

export type ActionBarMode = 'insert' | 'selection' | 'block';

export type ActionBarTarget =
  | 'prose'
  | 'heading'
  | 'list'
  | 'blockquote'
  | 'tableCell'
  | 'table'
  | 'code'
  | 'diagram'
  | 'comment'
  | 'divider'
  | 'empty';

export interface ActionBarContext {
  mode: ActionBarMode;
  target: ActionBarTarget;
  headingDepth?: number;
  listKind?: 'ul' | 'ol' | 'task';
  freezeCols?: number;
  freezeRows?: number;
  maxCols?: number;
  maxRows?: number;
  anchorEl?: HTMLElement;
}

export type InlineFormatCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'code'
  | 'link'
  | 'ul'
  | 'ol';

export type TableQuickAction = 'add-row-below' | 'add-col-right';

export interface ActionBarItem {
  id: string;
  label: string;
  ariaLabel: string;
  icon?: IconName;
  textBadge?: string;
  pressed?: boolean;
  danger?: boolean;
  hasSubmenu?: boolean;
}

export interface ActionBarGroup {
  id: string;
  ariaLabel: string;
  items: ActionBarItem[];
}

export interface ActionBarCallbacks {
  onInlineFormat: (cmd: InlineFormatCommand, triggerBtn: HTMLElement) => void;
  onInsertSyntax: (kind: InsertSyntaxKind) => void;
  onConvertSyntax: (kind: ConvertSyntaxKind) => void;
  onTableAction: (action: TableQuickAction) => void;
  onFreezeTable: (freezeCols: number, freezeRows: number) => void;
  onAddComment: (commentText: string) => void;
  onQuoteToChat: () => void;
  onEditBlock: () => void;
  onDeleteBlock: () => void;
  onOpenInsertBelow: (anchorEl: HTMLElement) => void;
}

export interface ActionBarController {
  element: HTMLElement;
  openAtRect: (rect: DOMRect, ctx: ActionBarContext) => void;
  openAtElement: (el: HTMLElement, ctx: ActionBarContext) => void;
  close: () => void;
  isOpen: () => boolean;
  getMode: () => ActionBarMode | null;
  contains: (node: Node | null) => boolean;
  destroy: () => void;
}

/**
 * Computes the context-filtered toolbar groups for the ActionBar.
 * Pure function so it can be unit-tested without a browser DOM.
 */
export function getActionBarGroups(ctx: ActionBarContext): ActionBarGroup[] {
  const groups: ActionBarGroup[] = [];

  if (ctx.mode === 'insert') {
    if (ctx.target === 'table') {
      groups.push({
        id: 'table-ops',
        ariaLabel: 'Table actions',
        items: [
          { id: 'table:add-row-below', label: '+ Row', ariaLabel: 'Add table row' },
          { id: 'table:add-col-right', label: '+ Col', ariaLabel: 'Add table column' },
        ],
      });
    }
    groups.push({
      id: 'insert-text',
      ariaLabel: 'Insert text or heading',
      items: [
        { id: 'insert:paragraph', label: 'Text', ariaLabel: 'Insert paragraph', textBadge: 'P' },
        {
          id: 'submenu:insert-heading',
          label: 'Heading',
          ariaLabel: 'Insert heading level 1 to 6',
          textBadge: 'H▾',
          hasSubmenu: true,
        },
      ],
    });
    groups.push({
      id: 'insert-lists',
      ariaLabel: 'Insert list',
      items: [
        { id: 'insert:bulletList', label: 'Bullet', ariaLabel: 'Insert bulleted list', icon: 'list-ul' },
        { id: 'insert:orderedList', label: 'Numbered', ariaLabel: 'Insert numbered list', icon: 'list-ol' },
        { id: 'insert:taskList', label: 'Task', ariaLabel: 'Insert task list', icon: 'task' },
      ],
    });
    groups.push({
      id: 'insert-blocks',
      ariaLabel: 'Insert block or diagram',
      items: [
        { id: 'insert:table', label: 'Table', ariaLabel: 'Insert table', icon: 'table' },
        { id: 'insert:code', label: 'Code', ariaLabel: 'Insert code block', icon: 'code' },
        { id: 'insert:mermaid', label: 'Mermaid', ariaLabel: 'Insert Mermaid diagram', icon: 'diagram' },
        { id: 'insert:blockquote', label: 'Quote', ariaLabel: 'Insert blockquote', icon: 'quote' },
        {
          id: 'submenu:insert-alert',
          label: 'Alert',
          ariaLabel: 'Insert callout alert',
          textBadge: '!▾',
          hasSubmenu: true,
        },
        { id: 'insert:divider', label: 'Divider', ariaLabel: 'Insert horizontal divider', icon: 'minus' },
      ],
    });
    groups.push({
      id: 'insert-review',
      ariaLabel: 'Review',
      items: [
        {
          id: 'submenu:comment',
          label: 'Comment',
          ariaLabel: 'Add comment',
          icon: 'comment',
          hasSubmenu: true,
        },
      ],
    });
    return groups;
  }

  if (ctx.mode === 'selection') {
    const isTextEditable =
      ctx.target === 'prose' ||
      ctx.target === 'heading' ||
      ctx.target === 'list' ||
      ctx.target === 'blockquote' ||
      ctx.target === 'tableCell';

    if (isTextEditable) {
      groups.push({
        id: 'text-style',
        ariaLabel: 'Text styles',
        items: [
          { id: 'fmt:bold', label: 'Bold', ariaLabel: 'Bold', icon: 'bold' },
          { id: 'fmt:italic', label: 'Italic', ariaLabel: 'Italic', icon: 'italic' },
          { id: 'fmt:underline', label: 'Underline', ariaLabel: 'Underline', icon: 'underline' },
          { id: 'fmt:strikethrough', label: 'Strike', ariaLabel: 'Strikethrough', icon: 'strikethrough' },
          { id: 'fmt:code', label: 'Code', ariaLabel: 'Inline code', icon: 'code' },
          { id: 'fmt:link', label: 'Link', ariaLabel: 'Insert link', icon: 'link' },
        ],
      });
    }

    if (ctx.target === 'tableCell') {
      groups.push({
        id: 'cell-lists',
        ariaLabel: 'Cell lists',
        items: [
          { id: 'fmt:ul', label: 'Bullet', ariaLabel: 'Bulleted list in cell', icon: 'list-ul' },
          { id: 'fmt:ol', label: 'Numbered', ariaLabel: 'Numbered list in cell', icon: 'list-ol' },
        ],
      });
      groups.push({
        id: 'table-ops',
        ariaLabel: 'Table actions',
        items: [
          { id: 'table:add-row-below', label: '+ Row', ariaLabel: 'Add table row below' },
          { id: 'table:add-col-right', label: '+ Col', ariaLabel: 'Add table column right' },
          {
            id: 'submenu:freeze',
            label: 'Freeze',
            ariaLabel: 'Freeze custom columns and rows',
            icon: 'pin',
            hasSubmenu: true,
          },
        ],
      });
    } else if (
      ctx.target === 'prose' ||
      ctx.target === 'heading' ||
      ctx.target === 'list' ||
      ctx.target === 'blockquote'
    ) {
      groups.push({
        id: 'heading-level',
        ariaLabel: 'Heading level',
        items: [
          {
            id: 'submenu:convert-heading',
            label: ctx.target === 'heading' ? `H${ctx.headingDepth ?? 1}▾` : 'H▾',
            ariaLabel: 'Change heading level',
            textBadge: ctx.target === 'heading' ? `H${ctx.headingDepth ?? 1}▾` : 'H▾',
            pressed: ctx.target === 'heading',
            hasSubmenu: true,
          },
        ],
      });
      groups.push({
        id: 'block-syntax',
        ariaLabel: 'Block syntax',
        items: [
          {
            id: 'convert:bulletList',
            label: 'Bullet',
            ariaLabel: 'Convert to bulleted list',
            icon: 'list-ul',
            pressed: ctx.target === 'list' && ctx.listKind === 'ul',
          },
          {
            id: 'convert:orderedList',
            label: 'Numbered',
            ariaLabel: 'Convert to numbered list',
            icon: 'list-ol',
            pressed: ctx.target === 'list' && ctx.listKind === 'ol',
          },
          {
            id: 'convert:taskList',
            label: 'Task',
            ariaLabel: 'Convert to task list',
            icon: 'task',
            pressed: ctx.target === 'list' && ctx.listKind === 'task',
          },
          {
            id: 'convert:blockquote',
            label: 'Quote',
            ariaLabel: 'Convert to blockquote',
            icon: 'quote',
            pressed: ctx.target === 'blockquote',
          },
          {
            id: 'submenu:convert-alert',
            label: 'Alert',
            ariaLabel: 'Convert to callout alert',
            textBadge: '!▾',
            hasSubmenu: true,
          },
          {
            id: 'convert:code',
            label: 'Code Block',
            ariaLabel: 'Convert to code block',
            icon: 'code',
          },
          {
            id: 'convert:mermaid',
            label: 'Mermaid',
            ariaLabel: 'Convert to Mermaid diagram',
            icon: 'diagram',
          },
        ],
      });
    } else if (ctx.target === 'code' || ctx.target === 'diagram') {
      groups.push({
        id: 'code-diagram',
        ariaLabel: 'Diagram and code actions',
        items: [
          { id: 'block:edit', label: 'Edit', ariaLabel: 'Edit source', icon: 'edit' },
          { id: 'block:delete', label: 'Delete', ariaLabel: 'Delete block', icon: 'trash', danger: true },
        ],
      });
    }

    groups.push({
      id: 'review',
      ariaLabel: 'Comments and quote',
      items: [
        {
          id: 'submenu:comment',
          label: 'Comment',
          ariaLabel: 'Add comment',
          icon: 'comment',
          hasSubmenu: true,
        },
        { id: 'action:quote', label: 'Quote', ariaLabel: 'Quote to Chat', icon: 'copy' },
      ],
    });
    return groups;
  }

  // mode === 'block'
  if (ctx.target === 'table') {
    groups.push({
      id: 'table-ops',
      ariaLabel: 'Table actions',
      items: [
        { id: 'table:add-row-below', label: '+ Row', ariaLabel: 'Add table row' },
        { id: 'table:add-col-right', label: '+ Col', ariaLabel: 'Add table column' },
        {
          id: 'submenu:freeze',
          label: 'Freeze',
          ariaLabel: 'Freeze custom columns and rows',
          icon: 'pin',
          hasSubmenu: true,
        },
      ],
    });
  } else if (ctx.target === 'code' || ctx.target === 'diagram') {
    groups.push({
      id: 'diagram-ops',
      ariaLabel: 'Diagram and code actions',
      items: [{ id: 'block:edit', label: 'Edit', ariaLabel: 'Edit source', icon: 'edit' }],
    });
  } else if (
    ctx.target === 'prose' ||
    ctx.target === 'heading' ||
    ctx.target === 'list' ||
    ctx.target === 'blockquote'
  ) {
    groups.push({
      id: 'block-convert',
      ariaLabel: 'Change syntax',
      items: [
        {
          id: 'submenu:convert-heading',
          label: ctx.target === 'heading' ? `H${ctx.headingDepth ?? 1}▾` : 'H▾',
          ariaLabel: 'Change heading level',
          textBadge: ctx.target === 'heading' ? `H${ctx.headingDepth ?? 1}▾` : 'H▾',
          pressed: ctx.target === 'heading',
          hasSubmenu: true,
        },
        { id: 'convert:bulletList', label: 'Bullet', ariaLabel: 'Convert to bulleted list', icon: 'list-ul' },
        { id: 'convert:orderedList', label: 'Numbered', ariaLabel: 'Convert to numbered list', icon: 'list-ol' },
        { id: 'convert:taskList', label: 'Task', ariaLabel: 'Convert to task list', icon: 'task' },
        { id: 'convert:blockquote', label: 'Quote', ariaLabel: 'Convert to blockquote', icon: 'quote' },
        {
          id: 'submenu:convert-alert',
          label: 'Alert',
          ariaLabel: 'Convert to callout alert',
          textBadge: '!▾',
          hasSubmenu: true,
        },
        { id: 'convert:code', label: 'Code', ariaLabel: 'Convert to code block', icon: 'code' },
        { id: 'convert:mermaid', label: 'Mermaid', ariaLabel: 'Convert to Mermaid diagram', icon: 'diagram' },
      ],
    });
  }

  groups.push({
    id: 'block-crud',
    ariaLabel: 'Block actions',
    items: [
      { id: 'block:add-below', label: 'Add', ariaLabel: 'Add new content below', icon: 'plus' },
      {
        id: 'submenu:comment',
        label: 'Comment',
        ariaLabel: 'Add comment',
        icon: 'comment',
        hasSubmenu: true,
      },
      { id: 'action:quote', label: 'Quote', ariaLabel: 'Quote to Chat', icon: 'copy' },
      { id: 'block:delete', label: 'Delete', ariaLabel: 'Delete block', icon: 'trash', danger: true },
    ],
  });

  return groups;
}

function renderItemHtml(item: ActionBarItem): string {
  const classes = ['sb-btn', 'sb-btn-compact', 'sb-actionbar-btn'];
  if (item.danger) classes.push('sb-btn-danger');
  const pressedAttr = item.pressed !== undefined ? ` aria-pressed="${String(item.pressed)}"` : '';
  const hasPopupAttr = item.hasSubmenu ? ' aria-expanded="false"' : '';
  const content = item.icon
    ? `${iconSvg(item.icon, 14)}<span class="sb-actionbar-label">${item.label}</span>`
    : `<span class="sb-actionbar-badge">${item.textBadge ?? item.label}</span>`;
  return `<button type="button" class="${classes.join(' ')}" data-act-id="${item.id}" aria-label="${item.ariaLabel}" title="${item.ariaLabel}"${pressedAttr}${hasPopupAttr}>${content}</button>`;
}

export function createActionBar(
  container: HTMLElement,
  callbacks: ActionBarCallbacks
): ActionBarController {
  const bar = document.createElement('div');
  bar.className = 'sb-actionbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('focusgroup', 'toolbar wrap');
  bar.setAttribute('aria-label', 'Context actions');
  bar.hidden = true;

  const subPop = document.createElement('div');
  subPop.className = 'sb-actionbar-popover';
  subPop.hidden = true;

  container.append(bar, subPop);

  let currentCtx: ActionBarContext | null = null;
  let openSubmenuId: string | null = null;
  const supportsFocusGroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

  const closeSubmenu = () => {
    openSubmenuId = null;
    subPop.hidden = true;
    subPop.innerHTML = '';
    bar.querySelectorAll<HTMLElement>('[aria-expanded="true"]').forEach((btn) => {
      btn.setAttribute('aria-expanded', 'false');
    });
  };

  const close = () => {
    closeSubmenu();
    bar.hidden = true;
    bar.classList.remove('open');
    currentCtx = null;
  };

  const positionFloatingBox = (box: HTMLElement, anchorRect: DOMRect) => {
    const boxW = box.offsetWidth || 260;
    const boxH = box.offsetHeight || 38;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - boxW - 8, anchorRect.left + anchorRect.width / 2 - boxW / 2)
    );
    const top =
      anchorRect.top >= boxH + 56 ? anchorRect.top - boxH - 8 : anchorRect.bottom + 8;
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(Math.max(8, Math.min(window.innerHeight - boxH - 8, top)))}px`;
  };

  const positionSubPopover = (triggerBtn: HTMLElement) => {
    const tRect = triggerBtn.getBoundingClientRect();
    const pW = subPop.offsetWidth || 220;
    const pH = subPop.offsetHeight || 120;
    const left = Math.max(8, Math.min(window.innerWidth - pW - 8, tRect.left));
    const fitsBelow = tRect.bottom + 6 + pH <= window.innerHeight - 8;
    const top = fitsBelow ? tRect.bottom + 6 : Math.max(8, tRect.top - pH - 6);
    subPop.style.left = `${Math.round(left)}px`;
    subPop.style.top = `${Math.round(top)}px`;
  };

  const syncRovingTabindex = () => {
    if (supportsFocusGroup) return;
    const items = Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]'));
    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });
  };

  const renderBar = (ctx: ActionBarContext) => {
    const groups = getActionBarGroups(ctx);
    const parts: string[] = [];
    groups.forEach((g, idx) => {
      if (idx > 0) {
        parts.push('<span class="sb-actionbar-sep" role="separator" aria-orientation="vertical"></span>');
      }
      parts.push(
        `<div class="sb-actionbar-group" role="group" aria-label="${g.ariaLabel}">${g.items
          .map(renderItemHtml)
          .join('')}</div>`
      );
    });
    bar.innerHTML = parts.join('');
    syncRovingTabindex();
  };

  const openSubmenu = (submenuId: string, triggerBtn: HTMLElement) => {
    if (openSubmenuId === submenuId && !subPop.hidden) {
      closeSubmenu();
      return;
    }
    closeSubmenu();
    openSubmenuId = submenuId;
    triggerBtn.setAttribute('aria-expanded', 'true');

    if (submenuId === 'submenu:insert-heading' || submenuId === 'submenu:convert-heading') {
      const isInsert = submenuId === 'submenu:insert-heading';
      const levels: Array<{ id: string; label: string }> = [
        ...(isInsert ? [] : [{ id: 'paragraph', label: 'Paragraph' }]),
        { id: 'heading1', label: 'H1 — Title' },
        { id: 'heading2', label: 'H2 — Section' },
        { id: 'heading3', label: 'H3 — Subsection' },
        { id: 'heading4', label: 'H4' },
        { id: 'heading5', label: 'H5' },
        { id: 'heading6', label: 'H6' },
      ];
      subPop.innerHTML = `<div class="sb-actionbar-menu">${levels
        .map(
          (lvl) =>
            `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item" data-sub-kind="${lvl.id}">${lvl.label}</button>`
        )
        .join('')}</div>`;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      subPop.querySelectorAll<HTMLButtonElement>('[data-sub-kind]').forEach((b) => {
        b.addEventListener('click', () => {
          const kind = b.dataset.subKind as InsertSyntaxKind | ConvertSyntaxKind;
          close();
          if (isInsert) callbacks.onInsertSyntax(kind as InsertSyntaxKind);
          else callbacks.onConvertSyntax(kind as ConvertSyntaxKind);
        });
      });
      (subPop.querySelector('button') as HTMLButtonElement | null)?.focus();
      return;
    }

    if (submenuId === 'submenu:insert-alert' || submenuId === 'submenu:convert-alert') {
      const isInsert = submenuId === 'submenu:insert-alert';
      const alerts: Array<{ id: ConvertSyntaxKind; label: string }> = [
        { id: 'alertNote', label: 'NOTE' },
        { id: 'alertTip', label: 'TIP' },
        { id: 'alertImportant', label: 'IMPORTANT' },
        { id: 'alertWarning', label: 'WARNING' },
        { id: 'alertCaution', label: 'CAUTION' },
      ];
      subPop.innerHTML = `<div class="sb-actionbar-menu">${alerts
        .map(
          (a) =>
            `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item" data-sub-kind="${a.id}">${a.label}</button>`
        )
        .join('')}</div>`;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      subPop.querySelectorAll<HTMLButtonElement>('[data-sub-kind]').forEach((b) => {
        b.addEventListener('click', () => {
          const kind = b.dataset.subKind as ConvertSyntaxKind;
          close();
          if (isInsert) callbacks.onInsertSyntax(kind);
          else callbacks.onConvertSyntax(kind);
        });
      });
      (subPop.querySelector('button') as HTMLButtonElement | null)?.focus();
      return;
    }

    if (submenuId === 'submenu:freeze') {
      const cols = Math.max(1, currentCtx?.freezeCols ?? 1);
      const rows = Math.max(1, currentCtx?.freezeRows ?? 1);
      const maxCols = Math.max(1, currentCtx?.maxCols ?? 12);
      const maxRows = Math.max(1, currentCtx?.maxRows ?? 12);
      subPop.innerHTML = `
        <form class="sb-actionbar-form" id="sb-freeze-form">
          <label class="sb-actionbar-field">
            <span>Freeze columns</span>
            <input type="number" min="1" max="${maxCols}" value="${cols}" id="sb-freeze-cols-input" />
          </label>
          <label class="sb-actionbar-field">
            <span>Freeze rows</span>
            <input type="number" min="1" max="${maxRows}" value="${rows}" id="sb-freeze-rows-input" />
          </label>
          <div class="sb-actionbar-form-actions">
            <button type="submit" class="sb-btn sb-btn-compact primary">Apply</button>
            <button type="button" class="sb-btn sb-btn-compact" data-freeze-cancel>Cancel</button>
          </div>
        </form>
      `;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      const colsInput = subPop.querySelector('#sb-freeze-cols-input') as HTMLInputElement;
      const rowsInput = subPop.querySelector('#sb-freeze-rows-input') as HTMLInputElement;
      subPop.querySelector('[data-freeze-cancel]')?.addEventListener('click', () => closeSubmenu());
      subPop.querySelector('#sb-freeze-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextCols = Math.max(1, Math.min(maxCols, Number(colsInput.value) || 1));
        const nextRows = Math.max(1, Math.min(maxRows, Number(rowsInput.value) || 1));
        close();
        callbacks.onFreezeTable(nextCols, nextRows);
      });
      colsInput.focus();
      return;
    }

    if (submenuId === 'submenu:comment') {
      subPop.innerHTML = `
        <form class="sb-actionbar-form" id="sb-comment-form">
          <label class="sb-actionbar-field">
            <span>Add comment</span>
            <input type="text" placeholder="Write review note..." id="sb-comment-input" />
          </label>
          <div class="sb-actionbar-form-actions">
            <button type="submit" class="sb-btn sb-btn-compact primary">Add</button>
            <button type="button" class="sb-btn sb-btn-compact" data-comment-cancel>Cancel</button>
          </div>
        </form>
      `;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      const input = subPop.querySelector('#sb-comment-input') as HTMLInputElement;
      subPop.querySelector('[data-comment-cancel]')?.addEventListener('click', () => closeSubmenu());
      subPop.querySelector('#sb-comment-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        close();
        callbacks.onAddComment(text);
      });
      input.focus();
    }
  };

  bar.addEventListener('mousedown', (e) => {
    // Keep text selection alive when clicking toolbar buttons in selection mode
    if ((e.target as HTMLElement).closest('button')) {
      e.preventDefault();
    }
  });

  if (!supportsFocusGroup) {
    bar.addEventListener('focusin', (e) => {
      const target = (e.target as HTMLElement).closest('button[data-act-id]') as HTMLButtonElement | null;
      if (!target) return;
      bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]').forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    });
    bar.addEventListener('keydown', (e) => {
      const items = Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]'));
      if (items.length === 0) return;
      const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (curIdx < 0) return;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + (rtl ? -1 : 1) + items.length) % items.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx + (rtl ? 1 : -1) + items.length) % items.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        items[nextIdx].focus();
      }
    });
  }

  bar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-act-id]') as HTMLButtonElement | null;
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
    const actId = btn.dataset.actId ?? '';

    if (actId.startsWith('submenu:')) {
      openSubmenu(actId, btn);
      return;
    }

    if (actId.startsWith('fmt:')) {
      const cmd = actId.slice(4) as InlineFormatCommand;
      if (cmd === 'link') {
        // Keep bar open or let link popover anchor to btn; callback handles closing
        callbacks.onInlineFormat(cmd, btn);
        return;
      }
      callbacks.onInlineFormat(cmd, btn);
      close();
      return;
    }

    if (actId.startsWith('insert:')) {
      const kind = actId.slice(7) as InsertSyntaxKind;
      close();
      callbacks.onInsertSyntax(kind);
      return;
    }

    if (actId.startsWith('convert:')) {
      const kind = actId.slice(8) as ConvertSyntaxKind;
      close();
      callbacks.onConvertSyntax(kind);
      return;
    }

    if (actId.startsWith('table:')) {
      const action = actId.slice(6) as TableQuickAction;
      close();
      callbacks.onTableAction(action);
      return;
    }

    if (actId === 'action:quote') {
      close();
      callbacks.onQuoteToChat();
      return;
    }

    if (actId === 'block:edit') {
      close();
      callbacks.onEditBlock();
      return;
    }

    if (actId === 'block:delete') {
      close();
      callbacks.onDeleteBlock();
      return;
    }

    if (actId === 'block:add-below') {
      const anchor = currentCtx?.anchorEl ?? btn;
      close();
      callbacks.onOpenInsertBelow(anchor);
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !bar.hidden) {
      if (!subPop.hidden) {
        e.stopPropagation();
        closeSubmenu();
      } else {
        close();
      }
    }
  };
  document.addEventListener('keydown', onKeyDown);

  return {
    element: bar,
    openAtRect: (rect, ctx) => {
      closeSubmenu();
      currentCtx = ctx;
      renderBar(ctx);
      bar.hidden = false;
      bar.classList.add('open');
      positionFloatingBox(bar, rect);
    },
    openAtElement: (el, ctx) => {
      closeSubmenu();
      currentCtx = { ...ctx, anchorEl: el };
      renderBar(currentCtx);
      bar.hidden = false;
      bar.classList.add('open');
      positionFloatingBox(bar, el.getBoundingClientRect());
    },
    close,
    isOpen: () => !bar.hidden,
    getMode: () => (bar.hidden ? null : currentCtx?.mode ?? null),
    contains: (node) => Boolean(node && (bar.contains(node) || subPop.contains(node))),
    destroy: () => {
      document.removeEventListener('keydown', onKeyDown);
      bar.remove();
      subPop.remove();
    },
  };
}
