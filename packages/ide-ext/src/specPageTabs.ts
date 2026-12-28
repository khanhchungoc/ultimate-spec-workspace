/** What a new editor tab needs to start on a tab of a spec page, and to lead back. */
import * as path from 'node:path';
import * as vscode from 'vscode';
import { SPEC_PAGE_VIEWS, type SpecPageSpot, type SpecPageView } from '../../shared/src/specs.ts';

const backPages = new WeakMap<vscode.WebviewPanel, SpecPageSpot>();
const initialViews = new WeakMap<vscode.WebviewPanel, SpecPageView>();
/** Tabs that took the place of a tab with a board, and that board: Back opens it. */
const backBoards = new WeakMap<vscode.WebviewPanel, string>();

const readSpecPageView = (value: unknown): SpecPageView | undefined => SPEC_PAGE_VIEWS.find((v) => v === value);

/** Where Back leads from a tab that replaced another. The page sends it, so each field is checked. */
function readSpecPageSpot(value: unknown): SpecPageSpot | undefined {
  const spot = value as Partial<Record<keyof SpecPageSpot, unknown>> | null | undefined;
  if (typeof spot?.path !== 'string' || !spot.path) return undefined;
  return {
    path: spot.path.slice(0, 2000),
    headingSlug: typeof spot.headingSlug === 'string' ? spot.headingSlug.slice(0, 2000) : null,
    view: readSpecPageView(spot.view),
  };
}

export function rememberSpecPage(panel: vscode.WebviewPanel, view: unknown, from: unknown, boardScope: string): void {
  if (boardScope) backBoards.set(panel, boardScope);
  const shown = readSpecPageView(view);
  if (shown) initialViews.set(panel, shown);
  const spot = readSpecPageSpot(from);
  if (spot) backPages.set(panel, spot);
}

/** The part of the first message of a page. */
export const specPageBootstrap = (panel: vscode.WebviewPanel) => ({ backBoard: backBoards.get(panel), backPage: backPages.get(panel), initialView: initialViews.get(panel) });

/** An editor tab for a tab of a spec page, also if a tab already shows the file. The caller binds its page. */
export function createSpecPageTab(file: string, requested: unknown, prepare: () => unknown): vscode.WebviewPanel | null {
  const view = readSpecPageView(requested);
  if (!view) return null;
  prepare();
  const panel = vscode.window.createWebviewPanel(
    'baSpecBrowser.panel',
    path.basename(file),
    { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
    { enableScripts: true, retainContextWhenHidden: true }
  );
  initialViews.set(panel, view);
  return panel;
}
