import * as path from 'node:path';

export interface WorkspaceNameInput {
  /** The saved `.code-workspace` file. */
  workspaceFile?: string;
  /** The open folders. */
  folders: readonly string[];
  /** A Git repo here is not the project: some people keep their settings in one. */
  home: string;
  exists(file: string): boolean;
}

/**
 * The name of the project: the saved workspace, else the Git root folder, else the open folder.
 * The name of an open subfolder, such as `docs`, says little.
 */
export function workspaceName({ workspaceFile, folders, home, exists }: WorkspaceNameInput): string {
  if (workspaceFile) return path.basename(workspaceFile, '.code-workspace');
  const names = folders.map((folder) => {
    for (let dir = folder; dir !== home && dir !== path.dirname(dir); dir = path.dirname(dir)) {
      if (exists(path.join(dir, '.git'))) return path.basename(dir);
    }
    return path.basename(folder);
  });
  return [...new Set(names)].join(', ');
}
