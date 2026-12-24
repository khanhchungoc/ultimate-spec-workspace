import {
  addFrontmatterField,
  deleteFrontmatterField,
  formatPickedDate,
  parseDateValue,
  renameFrontmatterField,
  spliceFrontmatterList,
  spliceFrontmatterMultiline,
  spliceFrontmatterValue,
} from '../markdown/frontmatter.ts';
import type { DateValue } from '../markdown/frontmatter.ts';
import { renderFrontmatterValueHtml, splitInlineList, type FrontmatterEntry, type FrontmatterLinkResolver } from '../markdown/renderer.ts';
import { iconSvg } from './icons.ts';
import {
  computeRowHandlePosition,
  computeTableMenuPosition,
} from './tableSelection.ts';

export interface FrontmatterTableOptions {
  entries: FrontmatterEntry[];
  /** Current full markdown of the file. */
  getText: () => string;
  /** Writes the new markdown and refreshes the page. */
  apply: (next: string) => void;
  /** Which values are links to other files or pages (see `resolveFrontmatterLink`). */
  linkFor?: FrontmatterLinkResolver;
}

const KEY_RE = /^[A-Za-z0-9_.-]+$/;

/** Strips the shared child indent from lines 1..N (line 0 was trimmed by parseYamlFrontmatter). */
function dedentMultilineText(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length <= 1) return raw;
  const tailIndents = lines
    .slice(1)
    .filter((l) => l.trim() !== '')
    .map((l) => l.match(/^(\s*)/)?.[1].length ?? 0);
  const strip = tailIndents.length > 0 ? Math.min(...tailIndents) : 0;
  if (strip === 0) return lines.join('\n');
  return [lines[0], ...lines.slice(1).map((l) => (l.trim() === '' ? '' : l.slice(strip)))].join('\n');
}

/** What a value shows while it is being edited: the text, or a list as `a, b, c`. */
const editText = (entry: FrontmatterEntry): string =>
  entry.items ? entry.items.map((item) => (/[,"']/.test(item) ? `"${item.replace(/"/g, "'")}"` : item)).join(', ') : (entry.text ?? '');

/** Message for a new field that cannot be added (empty, invalid or duplicate name). */
export function describeFieldNameProblem(key: string): string {
  if (!key) return 'Enter a field name.';
  if (!KEY_RE.test(key)) return 'Field names can use letters, numbers, "_", "-" and "." only.';
  return `"${key}" already exists. Edit its value in the table.`;
}

/**
 * The Details table: a Key / Value table that behaves like a Markdown table in the page body.
 * Hover a row for its ⋮ handle (click for Insert Above / Insert Below / Delete Row, drag to move the
 * row), hover a row border for the + marker, click a value to edit it (a list as comma-separated text).
 * A new field is a blank row you type into.
 */
export function createFrontmatterTable(opts: FrontmatterTableOptions): HTMLElement {
  const { entries, getText, apply, linkFor } = opts;

  const host = document.createElement('div');
  host.className = 'sb-fm-table-host';
  host.style.position = 'relative';

  const wrapEl = document.createElement('div');
  wrapEl.className = 'spec-table-wrap sb-table-grid-wrap sb-fm-table-wrap';

  const rowHandleBtn = document.createElement('button');
  rowHandleBtn.type = 'button';
  rowHandleBtn.className = 'sb-row-handle-btn';
  rowHandleBtn.setAttribute('aria-label', 'Row actions');
  rowHandleBtn.setAttribute('aria-expanded', 'false');
  rowHandleBtn.title = 'Row actions';
  rowHandleBtn.innerHTML = iconSvg('more', 14).replace(
    /<circle cx="12" cy="12" r="1"\/>.*$/,
    '<circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/></svg>'
  );
  rowHandleBtn.style.display = 'none';

  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'sb-menu sb-table-ctx-menu';
  ctxMenu.setAttribute('role', 'menu');
  ctxMenu.style.display = 'none';

  const errorEl = document.createElement('div');
  errorEl.className = 'sb-fm-add-error';
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = true;

  host.append(wrapEl, errorEl, rowHandleBtn, ctxMenu);

  /** `undefined`: no new-field row open. `null`: open at the end. A key: open above that field. */
  let draftBefore: string | null | undefined;
  let activeRowIdx: number | null = null;
  let menuIdx: number | null = null;
  let hideHandlesTimer: ReturnType<typeof setTimeout> | null = null;

  const setError = (message: string) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
  };

  const cancelHideHandles = () => {
    if (hideHandlesTimer !== null) clearTimeout(hideHandlesTimer);
    hideHandlesTimer = null;
  };

  const hideRowHandle = () => {
    rowHandleBtn.classList.remove('visible');
    rowHandleBtn.style.display = 'none';
  };

  const scheduleHideHandles = () => {
    if (menuIdx !== null) return;
    cancelHideHandles();
    hideHandlesTimer = setTimeout(() => {
      hideHandlesTimer = null;
      hideRowHandle();
    }, 180);
  };

  const onOutsideMouseDown = (e: MouseEvent) => {
    const target = e.target as Node;
    if (!host.isConnected || !(ctxMenu.contains(target) || rowHandleBtn.contains(target))) closeMenu();
  };
  const onMenuKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeMenu();
  };

  function closeMenu(): void {
    menuIdx = null;
    ctxMenu.style.display = 'none';
    ctxMenu.innerHTML = '';
    host.style.minHeight = '';
    rowHandleBtn.setAttribute('aria-expanded', 'false');
    wrapEl.querySelectorAll('.sb-table-row-selected').forEach((el) => el.classList.remove('sb-table-row-selected'));
    document.removeEventListener('mousedown', onOutsideMouseDown, true);
    document.removeEventListener('keydown', onMenuKeyDown, true);
  }

  const startDraft = (beforeKey: string | null) => {
    closeMenu();
    hideRowHandle();
    setError('');
    draftBefore = beforeKey;
    render();
  };

  const buildDraftRow = (): HTMLTableRowElement => {
    const row = document.createElement('tr');
    row.className = 'sb-fm-draft';
    const keyCell = document.createElement('td');
    const valueCell = document.createElement('td');
    const keyEl = document.createElement('div');
    const valueEl = document.createElement('div');
    for (const [el, label, hint] of [
      [keyEl, 'New field name', 'field name'],
      [valueEl, 'New field value', 'value'],
    ] as const) {
      el.className = 'sb-cell-editable sb-fm-crud-value';
      el.contentEditable = 'true';
      el.setAttribute('role', 'textbox');
      el.setAttribute('aria-label', label);
      el.dataset.placeholder = hint;
    }
    keyCell.appendChild(keyEl);
    valueCell.appendChild(valueEl);
    row.append(keyCell, valueCell);

    let finished = false;
    const cancel = () => {
      if (finished) return;
      finished = true;
      draftBefore = undefined;
      setError('');
      render();
    };
    const commit = (refocus: boolean) => {
      if (finished) return;
      const key = (keyEl.textContent ?? '').trim();
      const value = valueEl.textContent ?? '';
      if (!key && !value.trim()) {
        cancel();
        return;
      }
      const next = key ? addFrontmatterField(getText(), key, value, draftBefore ?? null) : null;
      if (next === null) {
        setError(describeFieldNameProblem(key));
        keyEl.setAttribute('aria-invalid', 'true');
        if (refocus) keyEl.focus();
        return;
      }
      finished = true;
      apply(next);
    };

    keyEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        valueEl.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });
    valueEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        commit(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });
    row.addEventListener('focusout', (e) => {
      if (!row.contains(e.relatedTarget as Node | null)) commit(false);
    });
    return row;
  };

  /**
   * The value plus a calendar icon. The browser's own date (or date and time) field sits invisibly over the
   * icon, so a real click on it opens the picker; that works in a VS Code panel too, where a script cannot.
   */
  const buildDatePicker = (key: string, value: HTMLElement, date: DateValue): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'sb-fm-value-wrap';
    const picker = document.createElement('span');
    picker.className = 'sb-fm-icon-btn sb-icon-btn sb-fm-date-picker';
    const label = date.input === 'date' ? 'Pick a date' : 'Pick a date and time';
    const icon = document.createElement('span');
    icon.className = 'sb-fm-date-icon';
    icon.innerHTML = iconSvg('calendar', 14);
    const input = document.createElement('input');
    input.type = date.input;
    input.value = date.pickerValue;
    input.className = 'sb-fm-date-input';
    input.title = label;
    input.setAttribute('aria-label', `${label} for ${key}`);
    input.addEventListener('click', () => {
      try {
        input.showPicker();
      } catch {
        // The native icon click inside the field already opened it.
      }
    });
    input.addEventListener('change', () => {
      if (!input.value || input.value === date.pickerValue) return;
      const next = spliceFrontmatterValue(getText(), key, formatPickedDate(input.value, date.sep, date.suffix));
      if (next !== null && next !== getText()) apply(next);
    });
    picker.append(icon, input);
    wrap.append(value, picker);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) value.focus();
    });
    return wrap;
  };

  /** The link value plus a pencil button that turns it into editable text. */
  const buildEditButton = (entry: FrontmatterEntry, value: HTMLElement): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'sb-fm-value-wrap';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sb-fm-icon-btn sb-icon-btn';
    btn.title = 'Edit value';
    btn.setAttribute('aria-label', `Edit ${entry.key} value`);
    btn.innerHTML = iconSvg('edit', 14);
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      value.contentEditable = 'true';
      value.tabIndex = 0;
      value.textContent = editText(entry);
      value.focus();
      const selection = window.getSelection();
      selection?.selectAllChildren(value);
      selection?.collapseToEnd();
    });
    wrap.append(value, btn);
    return wrap;
  };

  type FmTabTarget = { rowIdx: number; col: 'key' | 'value' } | { addButton: true };

  const getAdjacentTabTarget = (
    rowIdx: number,
    col: 'key' | 'value',
    dir: 1 | -1
  ): FmTabTarget | null => {
    if (dir === 1) {
      if (col === 'key') return { rowIdx, col: 'value' };
      if (rowIdx + 1 < entries.length) return { rowIdx: rowIdx + 1, col: 'key' };
      return { addButton: true };
    }
    if (col === 'value') return { rowIdx, col: 'key' };
    if (rowIdx > 0) return { rowIdx: rowIdx - 1, col: 'value' };
    return null;
  };

  const focusTargetInScope = (scope: ParentNode, target: FmTabTarget): boolean => {
    if ('addButton' in target) {
      const btn = scope.querySelector('.sb-fm-add-btn') as HTMLElement | null;
      if (btn) {
        btn.focus();
        return true;
      }
      return false;
    }
    const row = scope.querySelector(`tr[data-row-idx="${target.rowIdx}"]`) as HTMLElement | null;
    if (!row) return false;
    if (target.col === 'key') {
      const keyEl = row.querySelector('.sb-fm-crud-key') as HTMLElement | null;
      if (keyEl) {
        keyEl.focus();
        return true;
      }
      return false;
    }
    const valEl = row.querySelector('.sb-fm-crud-value') as HTMLElement | null;
    if (valEl && (valEl.contentEditable === 'true' || valEl.tabIndex >= 0)) {
      valEl.focus();
      return true;
    }
    const editBtn = row.querySelector('.sb-fm-icon-btn') as HTMLElement | null;
    if (editBtn) {
      editBtn.focus();
      return true;
    }
    return false;
  };

  const restoreTabFocusAfterApply = (parent: HTMLElement | null, target: FmTabTarget) => {
    if (!host.isConnected && parent) {
      focusTargetInScope(parent, target);
      return;
    }
    focusTargetInScope(host, target);
    queueMicrotask(() => {
      const asyncScope = host.isConnected ? host : parent;
      if (asyncScope) focusTargetInScope(asyncScope, target);
    });
  };

  const buildEntryRow = (entry: FrontmatterEntry, idx: number): HTMLTableRowElement => {
    const row = document.createElement('tr');
    row.dataset.rowIdx = String(idx);
    row.dataset.fmKey = entry.key;
    const keyCell = document.createElement('td');
    const key = document.createElement('div');
    key.className = 'sb-fm-crud-key sb-cell-editable';
    key.textContent = entry.key;
    key.contentEditable = 'true';
    key.setAttribute('role', 'textbox');
    key.setAttribute('aria-label', `${entry.key} key`);
    key.tabIndex = 0;
    {
      let done = false;
      const commitKey = (tabTarget?: FmTabTarget | null) => {
        if (done) return;
        done = true;
        const nextKey = (key.textContent ?? '').trim();
        if (nextKey === entry.key) {
          key.textContent = entry.key;
          if (tabTarget) focusTargetInScope(host, tabTarget);
          return;
        }
        if (!KEY_RE.test(nextKey) || entries.some((e) => e.key === nextKey)) {
          setError(describeFieldNameProblem(nextKey));
          key.textContent = entry.key;
          return;
        }
        setError('');
        const next = renameFrontmatterField(getText(), entry.key, nextKey);
        if (next !== null && next !== getText()) {
          const parent = host.parentElement;
          apply(next);
          if (tabTarget) restoreTabFocusAfterApply(parent, tabTarget);
        } else {
          key.textContent = entry.key;
          if (tabTarget) focusTargetInScope(host, tabTarget);
        }
      };
      key.addEventListener('focus', () => {
        done = false;
      });
      key.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
          e.stopPropagation();
          return;
        }
        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
          const tabTarget = getAdjacentTabTarget(idx, 'key', e.shiftKey ? -1 : 1);
          if (tabTarget) {
            e.preventDefault();
            commitKey(tabTarget);
          }
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          commitKey();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done = true;
          setError('');
          key.textContent = entry.key;
          key.blur();
        }
      });
      key.addEventListener('blur', () => commitKey());
    }
    keyCell.appendChild(key);
    keyCell.addEventListener('click', (e) => {
      if (e.target === keyCell) key.focus();
    });

    const valueCell = document.createElement('td');
    const value = document.createElement('div');
    value.className = 'sb-fm-crud-value sb-cell-editable';
    const editable = !entry.multiline;
    const dateValue = editable && entry.text ? parseDateValue(entry.text) : null;
    // A link value opens on click; the pencil button switches it to text for editing.
    const isLink =
      editable &&
      !dateValue &&
      (entry.items ? entry.items.some((item) => linkFor?.(entry.key, item)) : Boolean(entry.text && linkFor?.(entry.key, entry.text)));
    // Same tag / status styling as the rendered view; empty editable values stay truly empty.
    if (editable && !entry.text && !entry.items?.length) value.textContent = '';
    else value.innerHTML = renderFrontmatterValueHtml(entry, linkFor);
    value.contentEditable = String(editable && !isLink);
    value.setAttribute('role', 'textbox');
    value.setAttribute('aria-label', `${entry.key} value`);
    value.tabIndex = (editable || entry.multiline) && !isLink ? 0 : -1;
    if (editable) {
      value.dataset.placeholder = 'value';
    } else if (entry.multiline) {
      value.title = 'Click to edit';
    } else {
      value.title = 'Edit this value in Raw YAML';
      value.setAttribute('aria-readonly', 'true');
    }
    if (dateValue) {
      valueCell.appendChild(buildDatePicker(entry.key, value, dateValue));
    } else if (isLink) {
      valueCell.appendChild(buildEditButton(entry, value));
    } else {
      valueCell.appendChild(value);
    }
    row.append(keyCell, valueCell);

    if (editable) {
      let original = value.textContent ?? '';
      let done = false;
      const commit = (tabTarget?: FmTabTarget | null) => {
        if (done) return;
        done = true;
        const text = value.textContent ?? '';
        const next = entry.items
          ? spliceFrontmatterList(getText(), entry.key, text.trim() ? splitInlineList(text) : [])
          : spliceFrontmatterValue(getText(), entry.key, text);
        if (next !== null && next !== getText()) {
          const parent = host.parentElement;
          apply(next);
          if (tabTarget) restoreTabFocusAfterApply(parent, tabTarget);
        } else {
          if (editable && !entry.text && !entry.items?.length) value.textContent = '';
          else value.innerHTML = renderFrontmatterValueHtml(entry, linkFor);
          if (tabTarget) focusTargetInScope(host, tabTarget);
        }
      };
      value.addEventListener('focus', () => {
        // Lists and formatted dates render as chips; while editing they become plain raw text.
        if (value.querySelector('.spec-frontmatter-tags, .spec-frontmatter-empty, .spec-frontmatter-date')) {
          value.textContent = editText(entry);
          const selection = window.getSelection();
          selection?.selectAllChildren(value);
          selection?.collapseToEnd();
        }
        original = value.textContent ?? '';
        done = false;
      });
      value.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
          e.stopPropagation();
          return;
        }
        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
          const tabTarget = getAdjacentTabTarget(idx, 'value', e.shiftKey ? -1 : 1);
          if (tabTarget) {
            e.preventDefault();
            commit(tabTarget);
          }
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done = true;
          render();
        }
      });
      value.addEventListener('blur', () => commit());
    } else if (entry.multiline) {
      const startMultilineEdit = () => {
        if (valueCell.querySelector('.sb-fm-multiline-input')) return;
        const initialBody = dedentMultilineText(entry.text ?? '');
        const ta = document.createElement('textarea');
        ta.className = 'sb-fm-multiline-input';
        ta.value = initialBody;
        ta.rows = Math.max(2, initialBody.split('\n').length);
        ta.spellcheck = false;
        ta.setAttribute('aria-label', `${entry.key} YAML value`);
        let done = false;
        const commit = (tabTarget?: FmTabTarget | null) => {
          if (done) return;
          done = true;
          const next = spliceFrontmatterMultiline(getText(), entry.key, ta.value);
          if (next !== null && next !== getText()) {
            const parent = host.parentElement;
            apply(next);
            if (tabTarget) restoreTabFocusAfterApply(parent, tabTarget);
          } else {
            valueCell.replaceChildren(value);
            if (tabTarget) focusTargetInScope(host, tabTarget);
          }
        };
        ta.addEventListener('input', () => {
          ta.rows = Math.max(2, ta.value.split('\n').length);
        });
        ta.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
            e.stopPropagation();
            return;
          }
          if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
            const tabTarget = getAdjacentTabTarget(idx, 'value', e.shiftKey ? -1 : 1);
            if (tabTarget) {
              e.preventDefault();
              commit(tabTarget);
            }
            return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            done = true;
            render();
          }
        });
        ta.addEventListener('blur', () => commit());
        valueCell.replaceChildren(ta);
        ta.focus();
      };
      value.addEventListener('click', startMultilineEdit);
      value.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startMultilineEdit();
        }
      });
    }
    return row;
  };

  function render(): void {
    cancelHideHandles();
    hideRowHandle();
    closeMenu();
    wrapEl.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'sb-edit-table sb-fm-table';
    const tbody = document.createElement('tbody');

    const draftIdx =
      draftBefore === undefined
        ? -1
        : draftBefore === null
          ? entries.length
          : Math.max(0, entries.findIndex((entry) => entry.key === draftBefore));
    entries.forEach((entry, idx) => {
      if (idx === draftIdx) tbody.appendChild(buildDraftRow());
      tbody.appendChild(buildEntryRow(entry, idx));
    });
    if (draftIdx === entries.length) tbody.appendChild(buildDraftRow());

    if (draftIdx < 0) {
      const addRow = document.createElement('tr');
      addRow.className = 'sb-fm-add-trigger';
      const cell = document.createElement('td');
      cell.colSpan = 2;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sb-fm-add-btn';
      btn.innerHTML = `${iconSvg('plus', 12)}<span>${entries.length ? 'New field' : 'Add a field. Front matter is created at the top of the file.'}</span>`;
      btn.addEventListener('click', () => startDraft(null));
      cell.appendChild(btn);
      addRow.appendChild(cell);
      tbody.appendChild(addRow);
    }

    table.appendChild(tbody);
    wrapEl.appendChild(table);
    // A new-field row only opens after the table is on the page, so it can take focus right away.
    if (draftIdx >= 0) (tbody.querySelector('.sb-fm-draft .sb-cell-editable') as HTMLElement | null)?.focus();
  }

  const positionRowHandle = (idx: number) => {
    const tr = wrapEl.querySelector(`tbody tr[data-row-idx="${idx}"]`) as HTMLElement | null;
    if (!tr) return;
    const hostRect = host.getBoundingClientRect();
    const trRect = tr.getBoundingClientRect();
    const pos = computeRowHandlePosition({
      trTop: trRect.top,
      trHeight: trRect.height,
      gridLeft: wrapEl.getBoundingClientRect().left,
      wrapLeft: hostRect.left,
      wrapTop: hostRect.top,
    });
    rowHandleBtn.style.display = 'inline-flex';
    rowHandleBtn.classList.add('visible');
    rowHandleBtn.style.top = `${pos.top}px`;
    rowHandleBtn.style.left = `${pos.left}px`;
  };

  const openMenu = (idx: number) => {
    if (menuIdx === idx) {
      closeMenu();
      return;
    }
    closeMenu();
    menuIdx = idx;
    rowHandleBtn.setAttribute('aria-expanded', 'true');
    wrapEl.querySelector(`tbody tr[data-row-idx="${idx}"]`)?.classList.add('sb-table-row-selected');
    ctxMenu.innerHTML = `
      <button type="button" class="sb-menu-item is-danger" data-menu-act="row-del">${iconSvg('trash', 14)}<span>Delete Row</span></button>
    `;
    ctxMenu.style.display = 'block';
    const hostRect = host.getBoundingClientRect();
    const btnRect = rowHandleBtn.getBoundingClientRect();
    const pos = computeTableMenuPosition(
      btnRect,
      { top: hostRect.top, left: hostRect.left, width: host.clientWidth },
      { width: ctxMenu.offsetWidth || 180, height: ctxMenu.offsetHeight || 120 },
      window.innerHeight || 720
    );
    ctxMenu.classList.toggle('is-open-up', pos.flipped);
    ctxMenu.style.top = `${pos.top}px`;
    ctxMenu.style.left = `${pos.left}px`;
    // The Details panel clips anything past its edge (it animates open / closed), so grow it to hold the menu.
    host.style.minHeight = pos.flipped ? '' : `${pos.top + ctxMenu.offsetHeight + 4}px`;
    document.addEventListener('mousedown', onOutsideMouseDown, true);
    document.addEventListener('keydown', onMenuKeyDown, true);
  };

  host.addEventListener('mousemove', (e) => {
    const target = e.target as HTMLElement;
    if (menuIdx !== null || draftBefore !== undefined) return;
    if (target.closest('.sb-row-handle-btn, .sb-table-ctx-menu')) {
      cancelHideHandles();
      return;
    }
    const tr = target.closest('tbody tr[data-row-idx]') as HTMLElement | null;
    if (tr) {
      cancelHideHandles();
      activeRowIdx = Number(tr.dataset.rowIdx);
      positionRowHandle(activeRowIdx);
    } else {
      scheduleHideHandles();
    }
  });
  host.addEventListener('mouseleave', () => {
    scheduleHideHandles();
  });
  rowHandleBtn.addEventListener('mouseenter', cancelHideHandles);
  rowHandleBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  ctxMenu.addEventListener('mousedown', (e) => e.stopPropagation());

  rowHandleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeRowIdx !== null && activeRowIdx < entries.length) openMenu(activeRowIdx);
  });
  ctxMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest('button[data-menu-act]') as HTMLButtonElement | null;
    if (!btn || menuIdx === null) return;
    const idx = menuIdx;
    const act = btn.dataset.menuAct;
    if (act === 'row-del') {
      closeMenu();
      const next = deleteFrontmatterField(getText(), entries[idx].key);
      if (next !== null) apply(next);
    }
  });

  render();
  return host;
}
